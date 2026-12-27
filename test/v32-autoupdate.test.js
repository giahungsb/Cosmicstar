// Cosmicstar v3.2: test tự cập nhật bằng thư mục giả + fetch giả,
// không cần mạng thật.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const core = require("../utils/autoUpdateCore.js");

// --- Tạo zip tối thiểu (store/deflate) để test extractZip ---
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
function crc32(buf) {
	let crc = 0xffffffff;
	for (const byte of buf) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}
function makeZip(entries) {
	const locals = [];
	const centrals = [];
	let offset = 0;
	for (const [name, contentRaw] of Object.entries(entries)) {
		const content = Buffer.from(contentRaw);
		const compressed = zlib.deflateRawSync(content);
		const nameBuf = Buffer.from(name);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(8, 8); // deflate
		local.writeUInt32LE(crc32(content), 14);
		local.writeUInt32LE(compressed.length, 18);
		local.writeUInt32LE(content.length, 22);
		local.writeUInt16LE(nameBuf.length, 26);
		locals.push(local, nameBuf, compressed);
		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(20, 4);
		central.writeUInt16LE(20, 6);
		central.writeUInt16LE(8, 10);
		central.writeUInt32LE(crc32(content), 16);
		central.writeUInt32LE(compressed.length, 20);
		central.writeUInt32LE(content.length, 24);
		central.writeUInt16LE(nameBuf.length, 28);
		central.writeUInt32LE(offset, 42);
		centrals.push(central, nameBuf);
		offset += 30 + nameBuf.length + compressed.length;
	}
	const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(Object.keys(entries).length, 8);
	eocd.writeUInt16LE(Object.keys(entries).length, 10);
	eocd.writeUInt32LE(centralSize, 12);
	eocd.writeUInt32LE(offset, 16);
	return Buffer.concat([...locals, ...centrals, eocd]);
}

function makeRoot(version = "3.2.0") {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "cosmicstar-update-"));
	fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "cosmicstar", version }));
	fs.writeFileSync(path.join(root, "index.js"), "// old");
	fs.writeFileSync(path.join(root, ".env"), "TOKEN=secret-cua-chi");
	fs.writeFileSync(path.join(root, "config.js"), "module.exports={OwnerID:['1']}");
	fs.mkdirSync(path.join(root, "jsons"), { recursive: true });
	fs.writeFileSync(path.join(root, "jsons", "ziDB.json"), JSON.stringify({ sao: 12345 }));
	fs.mkdirSync(path.join(root, "node_modules", "x"), { recursive: true });
	fs.writeFileSync(path.join(root, "node_modules", "x", "keep.js"), "keep");
	fs.mkdirSync(path.join(root, "commands"), { recursive: true });
	fs.writeFileSync(path.join(root, "commands", "old.js"), "// old command");
	return root;
}

function newVersionZip(version = "3.3.0") {
	return makeZip({
		"Cosmicstar-abc/index.js": "// new",
		"Cosmicstar-abc/package.json": JSON.stringify({ name: "cosmicstar", version }),
		"Cosmicstar-abc/commands/new.js": "// new command",
		// Bản mới cố tình chứa .env/config/jsons giả — phải bị bỏ qua.
		"Cosmicstar-abc/.env": "TOKEN=gia-mao",
		"Cosmicstar-abc/config.js": "module.exports={}",
		"Cosmicstar-abc/jsons/ziDB.json": JSON.stringify({ sao: 0 }),
	});
}

function mockFetch({ sha = "abc1234567890", version = "3.3.0", zip = newVersionZip() } = {}) {
	return async (url) => {
		if (url.includes("api.github.com")) {
			return { ok: true, status: 200, json: async () => ({ sha, commit: { message: "v3.3", committer: { date: "2026-12-28T00:00:00Z" } } }) };
		}
		if (url.includes("raw.githubusercontent.com")) {
			return { ok: true, status: 200, json: async () => ({ name: "cosmicstar", version }) };
		}
		if (url.includes("codeload.github.com")) {
			return { ok: true, status: 200, arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length) };
		}
		return { ok: false, status: 404, json: async () => ({}) };
	};
}

const okRun = async () => ({ ok: true, code: 0, output: "" });
const okRestart = async () => ({ restarted: true, via: "test" });
const silent = { info() {}, warn() {}, error() {} };

test("parseConfig: mặc định bật, repo lạ bị đưa về chính thức, tắt được", () => {
	assert.equal(core.parseConfig({}).enabled, true);
	assert.equal(core.parseConfig({}).repo, "giahungsb/Cosmicstar");
	assert.equal(core.parseConfig({ AUTO_UPDATE: "false" }).enabled, false);
	assert.equal(core.parseConfig({ AUTO_UPDATE_REPO: "https://evil.example/x" }).repo, "giahungsb/Cosmicstar");
	// v3.3.0: interval được clamp vào [5, 1440] thay vì rơi về mặc định.
	assert.equal(core.parseConfig({ AUTO_UPDATE_INTERVAL_MINUTES: "1" }).intervalMinutes, 5);
	assert.equal(core.parseConfig({ AUTO_UPDATE_INTERVAL_MINUTES: "30" }).intervalMinutes, 30);
});

test("decideUpdate: SHA trùng thì thôi, SHA mới thì cập nhật, chưa có mốc so version", () => {
	assert.deepEqual(core.decideUpdate({ stateSha: "a", remoteSha: "a" }), { update: false, reason: "up_to_date" });
	assert.deepEqual(core.decideUpdate({ stateSha: "a", remoteSha: "b" }), { update: true, reason: "new_commit" });
	assert.equal(core.decideUpdate({ remoteSha: "b", localVersion: "3.2.0", remoteVersion: "3.2.0" }).reason, "baseline");
	assert.equal(core.decideUpdate({ remoteSha: "b", localVersion: "3.2.0", remoteVersion: "3.3.0" }).update, true);
	assert.equal(core.decideUpdate({ stateSha: "a", remoteSha: "a", force: true }).update, true);
});

test("extractZip: giải nén deflate, chặn path traversal", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cosmicstar-zip-"));
	const files = core.extractZip(makeZip({ "a/b.txt": "xin chao", "c.txt": "hi" }), dir);
	assert.deepEqual(files.sort(), ["a/b.txt", "c.txt"]);
	assert.equal(fs.readFileSync(path.join(dir, "a", "b.txt"), "utf8"), "xin chao");
	assert.throws(() => core.extractZip(makeZip({ "../evil.txt": "x" }), dir), /nguy hiểm/);
	assert.throws(() => core.extractZip(Buffer.from("khong phai zip"), dir), /zip/);
});

test("cập nhật thành công: chép đè code, giữ nguyên .env/config/jsons/node_modules", async () => {
	const root = makeRoot();
	core.writeState(root, { sha: "oldsha", version: "3.2.0", manifest: ["commands/old.js", "index.js", "package.json"] });
	const commands = [];
	const result = await core.checkAndUpdate({
		rootDir: root,
		env: {},
		fetchFn: mockFetch(),
		runCommand: async (cmd, args) => {
			commands.push([cmd, ...args].join(" "));
			return okRun();
		},
		restart: okRestart,
		logger: silent,
	});
	assert.equal(result.status, "updated");
	assert.equal(fs.readFileSync(path.join(root, "index.js"), "utf8"), "// new");
	assert.equal(fs.readFileSync(path.join(root, "commands", "new.js"), "utf8"), "// new command");
	assert.equal(fs.existsSync(path.join(root, "commands", "old.js")), false, "file bản cũ đã gỡ phải bị xóa theo manifest");
	assert.equal(fs.readFileSync(path.join(root, ".env"), "utf8"), "TOKEN=secret-cua-chi");
	assert.equal(fs.readFileSync(path.join(root, "config.js"), "utf8"), "module.exports={OwnerID:['1']}");
	assert.equal(JSON.parse(fs.readFileSync(path.join(root, "jsons", "ziDB.json"), "utf8")).sao, 12345);
	assert.equal(fs.readFileSync(path.join(root, "node_modules", "x", "keep.js"), "utf8"), "keep");
	assert.deepEqual(commands, ["npm install --ignore-scripts", "npm run prisma:generate"]);
	const state = core.readState(root);
	assert.equal(state.sha, "abc1234567890");
	assert.equal(state.version, "3.3.0");
	assert.ok(fs.readdirSync(path.join(root, ".auto-update-backups")).length >= 1, "phải có backup");
});

test("đã ở bản mới nhất: không tải, không chép đè", async () => {
	const root = makeRoot();
	core.writeState(root, { sha: "abc1234567890", version: "3.3.0" });
	let downloaded = false;
	const fetchFn = async (url) => {
		if (url.includes("codeload")) downloaded = true;
		return mockFetch()(url);
	};
	const result = await core.checkAndUpdate({ rootDir: root, env: {}, fetchFn, runCommand: okRun, restart: okRestart, logger: silent });
	assert.equal(result.status, "up_to_date");
	assert.equal(downloaded, false);
});

test("lần đầu chưa có mốc, version bằng nhau: ghi mốc, không cập nhật vòng lặp", async () => {
	const root = makeRoot("3.3.0");
	const result = await core.checkAndUpdate({
		rootDir: root,
		env: {},
		fetchFn: mockFetch({ version: "3.3.0" }),
		runCommand: okRun,
		restart: okRestart,
		logger: silent,
	});
	assert.equal(result.status, "baseline");
	assert.equal(core.readState(root).sha, "abc1234567890");
	assert.equal(fs.readFileSync(path.join(root, "index.js"), "utf8"), "// old");
});

test("npm install lỗi: rollback về code cũ, dữ liệu nguyên vẹn, báo lỗi", async () => {
	const root = makeRoot();
	core.writeState(root, { sha: "oldsha", version: "3.2.0" });
	const notes = [];
	const result = await core.checkAndUpdate({
		rootDir: root,
		env: {},
		fetchFn: mockFetch(),
		runCommand: async () => ({ ok: false, code: 1, output: "npm loi" }),
		restart: okRestart,
		logger: silent,
		notify: async (text) => notes.push(text),
	});
	assert.equal(result.status, "error");
	assert.equal(result.rolledBack, true);
	assert.equal(fs.readFileSync(path.join(root, "index.js"), "utf8"), "// old", "code phải khôi phục bản cũ");
	assert.equal(JSON.parse(fs.readFileSync(path.join(root, "jsons", "ziDB.json"), "utf8")).sao, 12345);
	assert.equal(core.readState(root).sha, "oldsha", "không ghi mốc SHA mới khi cập nhật lỗi");
	assert.ok(notes.some((t) => t.includes("thất bại")));
	assert.equal(core.isUpdating(), false, "khóa phải được thả sau lỗi");
});

test("zip hỏng/thiếu index.js: hủy trước khi đụng code đang chạy", async () => {
	const root = makeRoot();
	core.writeState(root, { sha: "oldsha", version: "3.2.0" });
	const badZip = makeZip({ "Cosmicstar-abc/readme.md": "thieu index" });
	// Đệm cho qua ngưỡng kích thước tối thiểu.
	const padded = Buffer.concat([badZip, Buffer.alloc(2048)]);
	const result = await core.checkAndUpdate({
		rootDir: root,
		env: {},
		fetchFn: mockFetch({ zip: padded }),
		runCommand: okRun,
		restart: okRestart,
		logger: silent,
	});
	assert.equal(result.status, "error");
	assert.equal(fs.readFileSync(path.join(root, "index.js"), "utf8"), "// old");
});

test("khóa chống song song: lượt thứ hai bị chặn khi đang cập nhật", async () => {
	const root = makeRoot();
	core.writeState(root, { sha: "oldsha", version: "3.2.0" });
	let release;
	const slowRun = () => new Promise((resolve) => { release = () => resolve({ ok: true, code: 0, output: "" }); });
	const first = core.checkAndUpdate({ rootDir: root, env: {}, fetchFn: mockFetch(), runCommand: slowRun, restart: okRestart, logger: silent });
	// Chờ lượt đầu vào tới bước chạy lệnh (đã giữ khóa).
	for (let i = 0; i < 100 && !core.isUpdating(); i += 1) await new Promise((r) => setTimeout(r, 10));
	assert.equal(core.isUpdating(), true);
	const second = await core.checkAndUpdate({ rootDir: root, env: {}, fetchFn: mockFetch(), runCommand: okRun, restart: okRestart, logger: silent });
	assert.equal(second.status, "busy");
	release();
	// npm run prisma:generate cũng gọi runCommand chậm lần hai.
	for (let i = 0; i < 100 && core.isUpdating(); i += 1) {
		release?.();
		await new Promise((r) => setTimeout(r, 10));
	}
	const firstResult = await first;
	assert.equal(firstResult.status, "updated");
	assert.equal(core.isUpdating(), false);
});

test("AUTO_UPDATE=false: không kiểm tra, không tải", async () => {
	const root = makeRoot();
	let called = false;
	const result = await core.checkAndUpdate({
		rootDir: root,
		env: { AUTO_UPDATE: "false" },
		fetchFn: async () => { called = true; throw new Error("khong duoc goi"); },
		logger: silent,
	});
	assert.equal(result.status, "disabled");
	assert.equal(called, false);
});
