// Cosmicstar v3.4.12: cập nhật .env ngay từ lệnh /env của chủ bot.
// Chỉ cho phép các biến bot thật sự dùng, ghi nguyên tử, sao lưu một
// bản .env.bak và không bao giờ trả giá trị bí mật ra Discord.
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const ENV_KEYS = [
	"TOKEN",
	"MULTI_PLAYER_TOKEN",
	"MONGO",
	"SQLITE_DATABASE_URL",
	"WEATHER_API_KEY",
	"GEMINI_API_KEY",
	"SERVER_PORT",
	"SERVER_HOST",
	"CORS_ORIGIN",
	"AUTO_UPDATE",
	"AUTO_UPDATE_INTERVAL_MINUTES",
	"AUTO_UPDATE_CHANNEL_ID",
	"AUTO_UPDATE_REPO",
	"AUTO_UPDATE_BRANCH",
	"AUTO_UPDATE_PM2_NAME",
	"NGROK_AUTHTOKEN",
	"CloudflaredToken",
	"OCR_API_KEY",
	"DASHBOARD_URL",
	"DISCORD_CLIENT_SECRET",
	"API_URL",
	"JWT_SECRET",
	"HOYO_COOKIE_SECRET",
	"NODE_ENV",
	"FFMPEG_PATH",
];
const ENV_KEY_SET = new Set(ENV_KEYS);
const SECRET_KEYS = new Set([
	"TOKEN",
	"MULTI_PLAYER_TOKEN",
	"MONGO",
	"WEATHER_API_KEY",
	"GEMINI_API_KEY",
	"NGROK_AUTHTOKEN",
	"CloudflaredToken",
	"OCR_API_KEY",
	"DISCORD_CLIENT_SECRET",
	"JWT_SECRET",
	"HOYO_COOKIE_SECRET",
]);
const RESTART_KEYS = new Set([
	"TOKEN",
	"MULTI_PLAYER_TOKEN",
	"MONGO",
	"SQLITE_DATABASE_URL",
	"GEMINI_API_KEY",
	"SERVER_PORT",
	"SERVER_HOST",
	"CORS_ORIGIN",
	"NGROK_AUTHTOKEN",
	"CloudflaredToken",
	"DASHBOARD_URL",
	"API_URL",
	"NODE_ENV",
	"FFMPEG_PATH",
]);

let writeQueue = Promise.resolve();

function isSecretKey(key) {
	return SECRET_KEYS.has(key);
}

function parseEnvValue(raw) {
	let value = String(raw ?? "").trim();
	if (!value) return "";
	const quote = value[0];
	if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) {
		value = value.slice(1, -1);
		if (quote === '"') {
			value = value
				.replace(/\\n/g, "\n")
				.replace(/\\r/g, "\r")
				.replace(/\\t/g, "\t")
				.replace(/\\"/g, '"')
				.replace(/\\\\/g, "\\");
		}
		return value;
	}
	// Bỏ chú thích cuối dòng kiểu KEY=value # note khi value không đóng ngoặc.
	const commentAt = value.search(/\s+#/);
	if (commentAt >= 0) value = value.slice(0, commentAt).trim();
	return value;
}

function parseEnvText(text) {
	const values = new Map();
	for (const line of String(text || "").split(/\r?\n/)) {
		const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
		if (!match) continue;
		values.set(match[1], parseEnvValue(match[2]));
	}
	return values;
}

function quoteEnvValue(value) {
	return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`;
}

function updateEnvText(text, key, value) {
	const newline = String(text || "").includes("\r\n") ? "\r\n" : "\n";
	const lines = String(text || "").split(/\r?\n/);
	const pattern = new RegExp(`^\\s*(?:export\\s+)?${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=`);
	let replaced = false;
	const out = [];
	for (const line of lines) {
		if (!pattern.test(line)) {
			out.push(line);
			continue;
		}
		if (value !== null && !replaced) {
			out.push(`${key}=${quoteEnvValue(value)}`);
			replaced = true;
		}
		// Bỏ các dòng trùng key phía sau: dotenv và bot chỉ còn một giá trị rõ ràng.
	}
	if (value !== null && !replaced) {
		while (out.length && out[out.length - 1] === "") out.pop();
		out.push(`${key}=${quoteEnvValue(value)}`);
	}
	while (out.length > 1 && out[out.length - 1] === "" && out[out.length - 2] === "") out.pop();
	if (out.length && out[out.length - 1] !== "") out.push("");
	return out.join(newline);
}

function validateEnvValue(key, rawValue) {
	if (!ENV_KEY_SET.has(key)) throw new Error(`Biến ${key} không nằm trong danh sách cho phép.`);
	const value = String(rawValue ?? "").trim();
	if (/[\0\r\n]/.test(value)) throw new Error("Giá trị không được chứa ký tự xuống dòng.");
	if (value.length > 4000) throw new Error("Giá trị quá dài (tối đa 4000 ký tự).");
	if (key === "TOKEN" && !value) throw new Error("Không được để trống TOKEN của bot.");

	if (key === "AUTO_UPDATE" && !["true", "false"].includes(value.toLowerCase())) {
		throw new Error("AUTO_UPDATE chỉ nhận true hoặc false.");
	}
	if (key === "SERVER_PORT") {
		const port = Number(value);
		if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("SERVER_PORT phải là số nguyên từ 1 đến 65535.");
	}
	if (key === "AUTO_UPDATE_INTERVAL_MINUTES") {
		const minutes = Number(value);
		if (!Number.isInteger(minutes) || minutes < 5 || minutes > 10080) {
			throw new Error("AUTO_UPDATE_INTERVAL_MINUTES phải là số nguyên từ 5 đến 10080.");
		}
	}
	if (key === "AUTO_UPDATE_CHANNEL_ID" && value && !/^\d{17,20}$/.test(value)) {
		throw new Error("AUTO_UPDATE_CHANNEL_ID phải để trống hoặc là ID kênh Discord gồm 17-20 chữ số.");
	}
	if (key === "AUTO_UPDATE_REPO" && value && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) {
		throw new Error("AUTO_UPDATE_REPO phải có dạng chủ-repo/tên-repo.");
	}
	if (key === "AUTO_UPDATE_BRANCH" && value && !/^[A-Za-z0-9._\/-]+$/.test(value)) {
		throw new Error("AUTO_UPDATE_BRANCH chứa ký tự không hợp lệ.");
	}
	if (key === "MONGO" && value && !/^mongodb(\+srv)?:\/\//i.test(value)) {
		throw new Error("MONGO phải để trống hoặc bắt đầu bằng mongodb:// hay mongodb+srv://.");
	}
	if (key === "SQLITE_DATABASE_URL" && value && !/^file:/i.test(value)) {
		throw new Error("SQLITE_DATABASE_URL phải để trống hoặc bắt đầu bằng file:.");
	}
	if (["DASHBOARD_URL", "API_URL"].includes(key) && value) {
		let url;
		try { url = new URL(value); } catch { throw new Error(`${key} phải là URL http/https hợp lệ.`); }
		if (!["http:", "https:"].includes(url.protocol)) throw new Error(`${key} phải là URL http/https hợp lệ.`);
	}
	if (key === "CORS_ORIGIN" && value && value !== "*") {
		for (const origin of value.split(",").map((part) => part.trim()).filter(Boolean)) {
			let url;
			try { url = new URL(origin); } catch { throw new Error("CORS_ORIGIN phải là * hoặc danh sách origin http/https cách nhau bằng dấu phẩy."); }
			if (!["http:", "https:"].includes(url.protocol)) throw new Error("CORS_ORIGIN phải là * hoặc danh sách origin http/https cách nhau bằng dấu phẩy.");
		}
	}
	if (key === "SERVER_HOST" && value && !/^[A-Za-z0-9._:-]+$/.test(value)) {
		throw new Error("SERVER_HOST chỉ nhận địa chỉ IP hoặc tên máy hợp lệ.");
	}
	if (key === "NODE_ENV" && value && !["development", "production", "test"].includes(value)) {
		throw new Error("NODE_ENV chỉ nhận development, production hoặc test.");
	}
	if (key === "FFMPEG_PATH" && value && !/^[A-Za-z0-9._~\/:\\-]+$/.test(value)) {
		throw new Error("FFMPEG_PATH phải để trống hoặc là đường dẫn tới file ffmpeg.");
	}
	return key === "AUTO_UPDATE" ? value.toLowerCase() : value;
}

async function readEnvFile(envPath) {
	try {
		return await fsp.readFile(envPath, "utf8");
	} catch (error) {
		if (error.code === "ENOENT") return "";
		throw error;
	}
}

async function writeEnvAtomic(envPath, text) {
	const dir = path.dirname(envPath);
	await fsp.mkdir(dir, { recursive: true });
	const tmpPath = path.join(dir, `.env.tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`);
	try {
		await fsp.writeFile(tmpPath, text, { encoding: "utf8", mode: 0o600 });
		await fsp.rename(tmpPath, envPath);
		await fsp.chmod(envPath, 0o600).catch(() => {});
	} finally {
		await fsp.rm(tmpPath, { force: true }).catch(() => {});
	}
}

async function mutateEnv({ rootDir = path.join(__dirname, ".."), key, value, env = process.env } = {}) {
	const normalized = value === null ? null : validateEnvValue(key, value);
	if (value === null && key === "TOKEN") throw new Error("Không được xóa TOKEN của bot bằng lệnh này.");
	if (!ENV_KEY_SET.has(key)) throw new Error(`Biến ${key} không nằm trong danh sách cho phép.`);

	const task = writeQueue.then(async () => {
		const envPath = path.join(rootDir, ".env");
		const before = await readEnvFile(envPath);
		const after = updateEnvText(before, key, normalized);
		if (before) {
			await fsp.writeFile(`${envPath}.bak`, before, { encoding: "utf8", mode: 0o600 });
			await fsp.chmod(`${envPath}.bak`, 0o600).catch(() => {});
		}
		await writeEnvAtomic(envPath, after);
		if (normalized === null) delete env[key];
		else env[key] = normalized;
		return {
			key,
			value: normalized,
			deleted: normalized === null,
			needsRestart: RESTART_KEYS.has(key),
			backupPath: before ? `${envPath}.bak` : null,
		};
	});
	writeQueue = task.catch(() => {});
	return task;
}

async function envStatus({ rootDir = path.join(__dirname, ".."), env = process.env } = {}) {
	const envPath = path.join(rootDir, ".env");
	const fileValues = parseEnvText(await readEnvFile(envPath));
	return ENV_KEYS.map((key) => {
		const inFile = fileValues.has(key);
		const value = inFile ? fileValues.get(key) : env[key];
		const hasValue = value !== undefined && String(value).length > 0;
		return {
			key,
			inFile,
			hasValue,
			display: !hasValue
				? "chưa đặt/trống"
				: isSecretKey(key)
					? `đã đặt ••• (${String(value).length} ký tự)`
					: String(value).slice(0, 120),
			needsRestart: RESTART_KEYS.has(key),
		};
	});
}

module.exports = {
	ENV_KEYS,
	SECRET_KEYS,
	RESTART_KEYS,
	isSecretKey,
	parseEnvText,
	updateEnvText,
	validateEnvValue,
	mutateEnv,
	envStatus,
};
