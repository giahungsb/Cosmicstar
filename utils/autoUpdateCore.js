// Cosmicstar v3.2: tự cập nhật an toàn từ GitHub (thay auto-update
// git-pull nguy hiểm của bản gốc Zibot).
//
// Cách hoạt động:
// - Định kỳ hỏi GitHub API commit mới nhất của repo chính thức
//   (mặc định giahungsb/Cosmicstar, nhánh main; đổi bằng .env).
// - Có commit mới -> tải zip codeload, giải nén bằng zlib có sẵn
//   (không cần unzip/tar trên Termux), kiểm tra index.js +
//   package.json hợp lệ rồi mới chép đè code.
// - GIỮ NGUYÊN: .env, config.js, jsons/ (Star/thú/DB), node_modules/,
//   .git/, thư mục backup/tmp của chính auto-update.
// - Trước khi chép đè: sao lưu code cũ vào .auto-update-backups/
//   (giữ tối đa 2 bản). Bước nào lỗi -> khôi phục backup, bot chạy
//   tiếp bản cũ, không để bot chết.
// - Sau chép đè: npm install --ignore-scripts (Termux: tránh lỗi
//   ffmpeg-static) + npm run prisma:generate, ghi SHA đã cập nhật
//   vào jsons/auto-update-state.json rồi tự khởi động lại
//   (pm2 dựng dậy khi process thoát; không có pm2 thì báo tay).
// - Khóa chống hai lượt cập nhật song song (bộ nhớ + file khóa).
// - Lần đầu chưa có SHA ghi lại: so version trong package.json với
//   bản trên GitHub; bằng/thấp hơn thì ghi SHA làm mốc, không cập
//   nhật vòng lặp. Vì vậy mỗi bản phát hành phải tăng "version"
//   trong package.json.

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const zlib = require("node:zlib");
const { spawn } = require("node:child_process");

const DEFAULT_REPO = "giahungsb/Cosmicstar";
const DEFAULT_BRANCH = "main";
const DEFAULT_INTERVAL_MINUTES = 45;
const MIN_INTERVAL_MINUTES = 5;
const MAX_INTERVAL_MINUTES = 1440;
const MAX_BACKUPS = 2;
const LOCK_STALE_MS = 30 * 60 * 1000;
const COMMAND_TIMEOUT_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 60 * 1000;

// Không bao giờ chép đè / xóa các mục này (so theo đường dẫn tương
// đối từ thư mục gốc bot, dùng dấu /).
const PRESERVED_PATHS = [
	".env",
	"config.js",
	"jsons",
	"node_modules",
	".git",
	".auto-update-backups",
	".auto-update-tmp",
	".auto-update.lock",
];

function isPreserved(relPath) {
	const rel = relPath.split(path.sep).join("/").replace(/^\.\//, "");
	return PRESERVED_PATHS.some((p) => rel === p || rel.startsWith(`${p}/`));
}

function parseConfig(env = process.env) {
	const repoRaw = String(env.AUTO_UPDATE_REPO || DEFAULT_REPO).trim();
	// Chỉ nhận dạng owner/repo, tránh .env bị sửa thành URL lạ.
	const repo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoRaw) ? repoRaw : DEFAULT_REPO;
	const branchRaw = String(env.AUTO_UPDATE_BRANCH || DEFAULT_BRANCH).trim();
	const branch = /^[A-Za-z0-9_.\-/]+$/.test(branchRaw) ? branchRaw : DEFAULT_BRANCH;
	// Cosmicstar v3.3.0: nhận mọi cách viết tắt quen thuộc của .env
	// (false/0/no/off), không chỉ "false" — trước đây AUTO_UPDATE=0
	// vẫn bị hiểu là BẬT.
	const enabled = !["false", "0", "no", "off"].includes(String(env.AUTO_UPDATE ?? "true").trim().toLowerCase());
	let intervalMinutes = Number.parseInt(env.AUTO_UPDATE_INTERVAL_MINUTES, 10);
	if (!Number.isFinite(intervalMinutes)) {
		intervalMinutes = DEFAULT_INTERVAL_MINUTES;
	} else {
		// Clamp [5, 1440]: quá nhỏ thì spam GitHub API, quá lớn thì
		// setInterval tràn số/trì hoãn cập nhật nhiều ngày.
		intervalMinutes = Math.min(MAX_INTERVAL_MINUTES, Math.max(MIN_INTERVAL_MINUTES, intervalMinutes));
	}
	return {
		enabled,
		repo,
		branch,
		intervalMinutes,
		channelId: String(env.AUTO_UPDATE_CHANNEL_ID || "").trim(),
		pm2Name: String(env.AUTO_UPDATE_PM2_NAME || "cosmicstar").trim() || "cosmicstar",
	};
}

function compareVersions(a, b) {
	const pa = String(a || "0").split(".").map((n) => Number.parseInt(n, 10) || 0);
	const pb = String(b || "0").split(".").map((n) => Number.parseInt(n, 10) || 0);
	for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
		if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
	}
	return 0;
}

// Quyết định có cập nhật hay không từ SHA đã ghi + version hai phía.
function decideUpdate({ stateSha, remoteSha, localVersion, remoteVersion, force = false }) {
	if (!remoteSha) return { update: false, reason: "no_remote_sha" };
	if (force) return { update: true, reason: "forced" };
	if (stateSha) {
		return stateSha === remoteSha
			? { update: false, reason: "up_to_date" }
			: { update: true, reason: "new_commit" };
	}
	// Chưa có mốc SHA (mới cài tay bản này): chỉ cập nhật khi version
	// trên GitHub cao hơn bản đang chạy, còn lại ghi mốc để khỏi lặp.
	if (remoteVersion && compareVersions(remoteVersion, localVersion) > 0) {
		return { update: true, reason: "newer_version" };
	}
	return { update: false, reason: "baseline" };
}

async function fetchWithTimeout(fetchFn, url, options = {}) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
	try {
		return await fetchFn(url, { ...options, signal: controller.signal });
	} finally {
		clearTimeout(timer);
	}
}

async function fetchLatestCommit(fetchFn, config) {
	const url = `https://api.github.com/repos/${config.repo}/commits/${encodeURIComponent(config.branch)}`;
	const res = await fetchWithTimeout(fetchFn, url, {
		headers: { Accept: "application/vnd.github+json", "User-Agent": "Cosmicstar-AutoUpdate" },
	});
	if (!res?.ok) throw new Error(`GitHub API trả HTTP ${res?.status ?? "?"} khi kiểm tra commit mới`);
	const data = await res.json();
	if (!data?.sha) throw new Error("GitHub API không trả SHA commit");
	return {
		sha: data.sha,
		message: String(data.commit?.message || "").split("\n")[0],
		date: data.commit?.committer?.date || data.commit?.author?.date || null,
	};
}

async function fetchRemoteVersion(fetchFn, config) {
	const url = `https://raw.githubusercontent.com/${config.repo}/${config.branch}/package.json`;
	const res = await fetchWithTimeout(fetchFn, url, {
		headers: { "User-Agent": "Cosmicstar-AutoUpdate" },
	});
	if (!res?.ok) return null;
	const data = await res.json().catch(() => null);
	return data?.version || null;
}

function zipUrl(config, sha) {
	// Tải đúng commit đã kiểm tra, không tải nhánh trôi giữa chừng.
	return `https://codeload.github.com/${config.repo}/zip/${sha}`;
}

// --- Giải nén zip tối thiểu (store + deflate) bằng zlib có sẵn ---
// Chặn path traversal (../), đường dẫn tuyệt đối và symlink.
function extractZip(buffer, destDir) {
	if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new Error("File zip tải về không hợp lệ");
	// Tìm End Of Central Directory từ cuối file.
	let eocd = -1;
	for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65536); i -= 1) {
		if (buffer.readUInt32LE(i) === 0x06054b50) {
			eocd = i;
			break;
		}
	}
	if (eocd < 0) throw new Error("Không tìm thấy mục lục zip (file hỏng?)");
	const total = buffer.readUInt16LE(eocd + 10);
	let offset = buffer.readUInt32LE(eocd + 16);
	const files = [];
	for (let n = 0; n < total; n += 1) {
		if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("Mục lục zip hỏng");
		const method = buffer.readUInt16LE(offset + 10);
		const compressedSize = buffer.readUInt32LE(offset + 20);
		const nameLen = buffer.readUInt16LE(offset + 28);
		const extraLen = buffer.readUInt16LE(offset + 30);
		const commentLen = buffer.readUInt16LE(offset + 32);
		const externalAttrs = buffer.readUInt32LE(offset + 38);
		const localOffset = buffer.readUInt32LE(offset + 42);
		const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLen);
		offset += 46 + nameLen + extraLen + commentLen;
		if (name.endsWith("/")) continue;
		const mode = (externalAttrs >> 16) & 0xffff;
		if ((mode & 0o170000) === 0o120000) continue; // bỏ symlink
		if (name.startsWith("/") || name.split("/").includes("..")) {
			throw new Error(`Zip chứa đường dẫn nguy hiểm: ${name}`);
		}
		if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error("Header file trong zip hỏng");
		const localNameLen = buffer.readUInt16LE(localOffset + 26);
		const localExtraLen = buffer.readUInt16LE(localOffset + 28);
		const dataStart = localOffset + 30 + localNameLen + localExtraLen;
		const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
		let content;
		if (method === 0) content = Buffer.from(compressed);
		else if (method === 8) content = zlib.inflateRawSync(compressed);
		else throw new Error(`Zip dùng thuật toán nén không hỗ trợ (${method})`);
		const target = path.join(destDir, name);
		if (!target.startsWith(path.resolve(destDir) + path.sep)) {
			throw new Error(`Zip chứa đường dẫn thoát thư mục: ${name}`);
		}
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, content);
		files.push(name);
	}
	if (!files.length) throw new Error("Zip rỗng, không có file nào");
	return files;
}

// Thư mục gốc của bản mới trong thư mục giải nén: zip GitHub bọc
// trong một thư mục con (Cosmicstar-<sha>/). Tìm nơi có đủ
// index.js + package.json.
function findSourceRoot(extractDir) {
	const candidates = [extractDir];
	for (const entry of fs.readdirSync(extractDir, { withFileTypes: true })) {
		if (entry.isDirectory()) candidates.push(path.join(extractDir, entry.name));
	}
	for (const dir of candidates) {
		if (fs.existsSync(path.join(dir, "index.js")) && fs.existsSync(path.join(dir, "package.json"))) {
			return dir;
		}
	}
	return null;
}

function validateSource(sourceRoot) {
	if (!sourceRoot) throw new Error("Bản tải về thiếu index.js/package.json, hủy cập nhật");
	let pkg;
	try {
		pkg = JSON.parse(fs.readFileSync(path.join(sourceRoot, "package.json"), "utf8"));
	} catch {
		throw new Error("package.json của bản mới không đọc được, hủy cập nhật");
	}
	if (!pkg?.name || !pkg?.version) throw new Error("package.json của bản mới thiếu name/version, hủy cập nhật");
	return pkg;
}

function listFiles(root, base = root, out = []) {
	for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
		const full = path.join(root, entry.name);
		const rel = path.relative(base, full).split(path.sep).join("/");
		if (entry.isDirectory()) {
			if (!isPreserved(rel)) listFiles(full, base, out);
		} else if (entry.isFile() && !isPreserved(rel)) {
			out.push(rel);
		}
	}
	return out;
}

function copyTree(sourceRoot, targetRoot, { skipPreserved = true } = {}) {
	const copied = [];
	for (const rel of listFiles(sourceRoot)) {
		if (skipPreserved && isPreserved(rel)) continue;
		const dest = path.join(targetRoot, rel);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.copyFileSync(path.join(sourceRoot, rel), dest);
		copied.push(rel);
	}
	return copied;
}

// Xóa file thuộc bản cũ (theo manifest lần cập nhật trước) mà bản
// mới không còn, để lệnh/tính năng đã gỡ không sống sót. Không bao
// giờ đụng mục được giữ nguyên.
function removeStaleFiles(targetRoot, oldManifest, newFiles) {
	if (!Array.isArray(oldManifest)) return [];
	const keep = new Set(newFiles);
	const removed = [];
	for (const rel of oldManifest) {
		if (keep.has(rel) || isPreserved(rel)) continue;
		const full = path.join(targetRoot, rel);
		if (!full.startsWith(path.resolve(targetRoot) + path.sep)) continue;
		try {
			fs.rmSync(full, { force: true });
			removed.push(rel);
		} catch {
			/* file đang bị khóa thì bỏ qua, không chặn cập nhật */
		}
	}
	return removed;
}

function stateFilePath(rootDir) {
	return path.join(rootDir, "jsons", "auto-update-state.json");
}

function readState(rootDir) {
	try {
		return JSON.parse(fs.readFileSync(stateFilePath(rootDir), "utf8"));
	} catch {
		return {};
	}
}

function writeState(rootDir, state) {
	const file = stateFilePath(rootDir);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify(state, null, 2));
}

function localVersion(rootDir) {
	try {
		return JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8")).version || null;
	} catch {
		return null;
	}
}

function pruneBackups(backupRoot) {
	if (!fs.existsSync(backupRoot)) return;
	const dirs = fs
		.readdirSync(backupRoot, { withFileTypes: true })
		.filter((e) => e.isDirectory())
		.map((e) => e.name)
		.sort();
	while (dirs.length > MAX_BACKUPS) {
		fs.rmSync(path.join(backupRoot, dirs.shift()), { recursive: true, force: true });
	}
}

function defaultRunCommand(command, args, cwd) {
	return new Promise((resolve) => {
		const child = spawn(command, args, { cwd, shell: process.platform === "win32" });
		let tail = "";
		const timer = setTimeout(() => child.kill("SIGKILL"), COMMAND_TIMEOUT_MS);
		const collect = (chunk) => {
			tail = (tail + chunk.toString()).slice(-4000);
		};
		child.stdout?.on("data", collect);
		child.stderr?.on("data", collect);
		child.on("error", (error) => {
			clearTimeout(timer);
			resolve({ ok: false, code: null, output: `${error.message}\n${tail}` });
		});
		child.on("close", (code) => {
			clearTimeout(timer);
			resolve({ ok: code === 0, code, output: tail });
		});
	});
}

// Khóa chống cập nhật song song: cờ bộ nhớ + file khóa (phòng khi
// lệnh admin và lịch tự động cùng lúc, hoặc hai tiến trình).
let updating = false;
function acquireLock(rootDir) {
	if (updating) return false;
	const lockFile = path.join(rootDir, ".auto-update.lock");
	try {
		const stat = fs.statSync(lockFile);
		if (Date.now() - stat.mtimeMs < LOCK_STALE_MS) return false;
		fs.rmSync(lockFile, { force: true }); // khóa cũ quá hạn, coi như tiến trình trước đã chết
	} catch {
		/* chưa có khóa */
	}
	fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
	updating = true;
	return true;
}
function releaseLock(rootDir) {
	updating = false;
	try {
		fs.rmSync(path.join(rootDir, ".auto-update.lock"), { force: true });
	} catch {
		/* bỏ qua */
	}
}
function isUpdating() {
	return updating;
}

/**
 * Kiểm tra + (nếu có bản mới) cập nhật.
 * options: { rootDir, env, fetchFn, runCommand, restart, notify, logger, force, checkOnly }
 * Trả về { status: "up_to_date"|"baseline"|"updated"|"check_only"|"busy"|"disabled"|"error", ... }
 */
async function checkAndUpdate(options = {}) {
	const rootDir = options.rootDir || path.join(__dirname, "..");
	const config = options.config || parseConfig(options.env || process.env);
	const fetchFn = options.fetchFn || globalThis.fetch;
	const runCommand = options.runCommand || defaultRunCommand;
	const logger = options.logger || console;
	const notify = options.notify || (async () => {});
	const log = (level, msg) => logger?.[level]?.(`[AutoUpdate] ${msg}`);

	if (!config.enabled && !options.force) return { status: "disabled", config };
	if (typeof fetchFn !== "function") return { status: "error", error: "Môi trường không có fetch" };

	let latest;
	try {
		latest = await fetchLatestCommit(fetchFn, config);
	} catch (error) {
		log("warn", `Kiểm tra bản mới thất bại: ${error.message}`);
		return { status: "error", error: error.message, config };
	}

	const state = readState(rootDir);
	const localVer = localVersion(rootDir);
	let remoteVer = null;
	if (!state.sha && !options.force) {
		remoteVer = await fetchRemoteVersion(fetchFn, config).catch(() => null);
	}
	const decision = decideUpdate({
		stateSha: state.sha,
		remoteSha: latest.sha,
		localVersion: localVer,
		remoteVersion: remoteVer,
		force: Boolean(options.force),
	});

	if (!decision.update) {
		if (decision.reason === "baseline") {
			writeState(rootDir, { ...state, sha: latest.sha, version: localVer, baselineAt: new Date().toISOString() });
			log("info", `Đã ghi mốc phiên bản hiện tại (${latest.sha.slice(0, 7)}), từ nay có bản mới sẽ tự cập nhật.`);
			return { status: "baseline", latest, config };
		}
		return { status: "up_to_date", latest, config };
	}

	if (options.checkOnly) return { status: "check_only", latest, config, reason: decision.reason };

	if (!acquireLock(rootDir)) return { status: "busy", latest, config };

	const tmpDir = path.join(rootDir, ".auto-update-tmp");
	const backupRoot = path.join(rootDir, ".auto-update-backups");
	let backupDir = null;
	try {
		await notify(
			`🔄 Cosmicstar có bản mới (\`${latest.sha.slice(0, 7)}\`${latest.message ? ` — ${latest.message}` : ""}), bot đang tự cập nhật, lát nữa sẽ khởi động lại nha!`,
		).catch(() => {});
		log("info", `Có bản mới ${latest.sha.slice(0, 7)}, bắt đầu cập nhật...`);

		// 1) Tải zip đúng commit.
		const res = await fetchWithTimeout(fetchFn, zipUrl(config, latest.sha), {
			headers: { "User-Agent": "Cosmicstar-AutoUpdate" },
		});
		if (!res?.ok) throw new Error(`Tải bản mới thất bại (HTTP ${res?.status ?? "?"})`);
		const buffer = Buffer.from(await res.arrayBuffer());
		if (buffer.length < 22 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
			throw new Error("File bản mới tải về không phải zip hợp lệ");
		}

		// 2) Giải nén + kiểm tra trước khi đụng vào code đang chạy.
		await fsp.rm(tmpDir, { recursive: true, force: true });
		fs.mkdirSync(tmpDir, { recursive: true });
		extractZip(buffer, tmpDir);
		const sourceRoot = findSourceRoot(tmpDir);
		const pkg = validateSource(sourceRoot);

		// 3) Sao lưu code cũ để rollback.
		const stamp = new Date().toISOString().replace(/[:.]/g, "-");
		backupDir = path.join(backupRoot, `backup-${stamp}`);
		fs.mkdirSync(backupDir, { recursive: true });
		copyTree(rootDir, backupDir);
		pruneBackups(backupRoot);

		// 4) Chép đè code mới, giữ nguyên dữ liệu/cấu hình.
		const copied = copyTree(sourceRoot, rootDir);
		removeStaleFiles(rootDir, state.manifest, copied);

		// 5) Cài thư viện + sinh Prisma client.
		for (const [cmd, args] of [
			["npm", ["install", "--ignore-scripts"]],
			["npm", ["run", "prisma:generate"]],
		]) {
			log("info", `Chạy ${cmd} ${args.join(" ")}...`);
			const result = await runCommand(cmd, args, rootDir);
			if (!result.ok) {
				throw new Error(`Lệnh "${cmd} ${args.join(" ")}" lỗi (mã ${result.code}): ${String(result.output || "").slice(-500)}`);
			}
		}

		// 6) Ghi mốc SHA + manifest rồi khởi động lại.
		writeState(rootDir, {
			sha: latest.sha,
			version: pkg.version,
			manifest: copied,
			updatedAt: new Date().toISOString(),
			backup: path.basename(backupDir),
		});
		await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
		releaseLock(rootDir);
		log("info", `Cập nhật xong lên ${latest.sha.slice(0, 7)} (v${pkg.version}), khởi động lại...`);
		await notify(`✅ Cosmicstar đã cập nhật lên bản \`${latest.sha.slice(0, 7)}\` (v${pkg.version}), đang khởi động lại!`).catch(
			() => {},
		);

		const restart = options.restart || defaultRestart;
		const restartResult = await restart(config, logger).catch((error) => ({ restarted: false, error: error.message }));
		if (!restartResult?.restarted) {
			await notify(
				"⚠️ Đã cập nhật xong nhưng bot chưa tự khởi động lại được (không thấy pm2). Chị chạy `bot2-start` trong Termux một lần để dùng bản mới nha!",
			).catch(() => {});
		}
		return { status: "updated", latest, config, version: pkg.version, restarted: Boolean(restartResult?.restarted) };
	} catch (error) {
		log("error", `Cập nhật lỗi: ${error.message}`);
		// Rollback code cũ nếu đã sao lưu; dữ liệu jsons/.env không bị đụng.
		let rolledBack = false;
		if (backupDir && fs.existsSync(backupDir)) {
			try {
				copyTree(backupDir, rootDir);
				rolledBack = true;
				log("info", "Đã khôi phục code bản cũ từ backup.");
			} catch (rollbackError) {
				log("error", `Khôi phục backup cũng lỗi: ${rollbackError.message}`);
			}
		}
		await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
		releaseLock(rootDir);
		await notify(
			`❌ Cập nhật Cosmicstar thất bại: ${error.message}. ${rolledBack ? "Bot đã khôi phục bản cũ và chạy tiếp bình thường." : "Bot vẫn chạy bản cũ."}`,
		).catch(() => {});
		return { status: "error", error: error.message, rolledBack, latest, config };
	}
}

// Khởi động lại: đang chạy dưới pm2 (có pm_id) thì thoát để pm2
// dựng dậy bản mới; không thì thử pm2 restart <tên>; cả hai không
// được thì báo cần khởi động tay (không tự thoát kẻo bot chết hẳn).
async function defaultRestart(config, logger = console) {
	if (process.env.pm_id !== undefined) {
		logger?.info?.("[AutoUpdate] Đang chạy dưới pm2, thoát để pm2 khởi động lại bản mới...");
		setTimeout(() => process.exit(0), 500).unref?.();
		return { restarted: true, via: "pm2-exit" };
	}
	const result = await defaultRunCommand("pm2", ["restart", config.pm2Name], process.cwd());
	if (result.ok) return { restarted: true, via: "pm2-restart" };
	return { restarted: false, via: "none" };
}

module.exports = {
	DEFAULT_REPO,
	DEFAULT_BRANCH,
	PRESERVED_PATHS,
	isPreserved,
	parseConfig,
	compareVersions,
	decideUpdate,
	fetchLatestCommit,
	fetchRemoteVersion,
	zipUrl,
	extractZip,
	findSourceRoot,
	validateSource,
	listFiles,
	copyTree,
	removeStaleFiles,
	readState,
	writeState,
	localVersion,
	acquireLock,
	releaseLock,
	isUpdating,
	checkAndUpdate,
	defaultRestart,
};
