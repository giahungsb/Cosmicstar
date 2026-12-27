/**
 * Pure security helpers shared by the web routes (config setup, OAuth, transcripts).
 * Kept dependency-free (node:crypto / node:fs only) so the logic can be unit-tested
 * without booting the bot or installing the full dependency tree.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

/** Transcript links live for 7 days, then the file is deleted / no longer served. */
const TRANSCRIPT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const TRANSCRIPT_FILE_PATTERN = /^transcript-[^/\\]+\.html$/;

const isTranscriptFileName = (name) =>
	typeof name === "string" && TRANSCRIPT_FILE_PATTERN.test(name) && !name.includes("..");

/** URL-safe random token (default 32 bytes = 256 bits). */
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");

/** SHA-256 hex digest, for storing session tokens server-side without keeping the raw value. */
const hashToken = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");

/**
 * Constant-time string comparison. Both sides are hashed first so the comparison
 * never throws on length mismatch and does not leak the expected length.
 */
const timingSafeEqualStr = (a, b) => {
	if (typeof a !== "string" || typeof b !== "string" || a.length === 0 || b.length === 0) return false;
	const digestA = crypto.createHash("sha256").update(a).digest();
	const digestB = crypto.createHash("sha256").update(b).digest();
	return crypto.timingSafeEqual(digestA, digestB);
};

const parseCookies = (header) => {
	const cookies = {};
	if (typeof header !== "string") return cookies;
	for (const part of header.split(";")) {
		const eq = part.indexOf("=");
		if (eq <= 0) continue;
		const name = part.slice(0, eq).trim();
		const value = part.slice(eq + 1).trim();
		if (!name) continue;
		try {
			cookies[name] = decodeURIComponent(value);
		} catch {
			cookies[name] = value;
		}
	}
	return cookies;
};

const serializeCookie = (
	name,
	value,
	{ maxAge, path: cookiePath = "/", httpOnly = true, sameSite = "Lax", secure = false } = {},
) => {
	const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${cookiePath}`];
	if (typeof maxAge === "number") parts.push(`Max-Age=${Math.floor(maxAge)}`);
	if (httpOnly) parts.push("HttpOnly");
	if (sameSite) parts.push(`SameSite=${sameSite}`);
	if (secure) parts.push("Secure");
	return parts.join("; ");
};

/**
 * True when the request reached us over HTTPS, either directly or via a reverse
 * proxy that sets X-Forwarded-Proto. Used only to decide the cookie `Secure`
 * flag: a spoofed header can at worst make the caller's own cookie unusable.
 */
const isSecureRequest = ({ forwardedProto, url } = {}) => {
	const proto = typeof forwardedProto === "string" ? forwardedProto.split(",")[0].trim().toLowerCase() : "";
	if (proto) return proto === "https";
	return typeof url === "string" && url.startsWith("https://");
};

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

const splitHostPort = (host) => {
	const value = String(host || "").trim().toLowerCase();
	if (!value) return null;
	if (value.startsWith("[")) {
		const end = value.indexOf("]");
		if (end === -1) return null;
		const hostname = value.slice(0, end + 1);
		const rest = value.slice(end + 1);
		return { hostname, port: rest.startsWith(":") ? rest.slice(1) : "" };
	}
	const colon = value.lastIndexOf(":");
	if (colon > 0 && /^\d+$/.test(value.slice(colon + 1))) {
		return { hostname: value.slice(0, colon), port: value.slice(colon + 1) };
	}
	return { hostname: value, port: "" };
};

const hostsMatch = (a, b) => {
	const left = splitHostPort(a);
	const right = splitHostPort(b);
	if (!left || !right) return false;
	if (left.hostname === right.hostname) return left.port === right.port;
	// localhost / 127.0.0.1 / [::1] on the same port are the same local server.
	return LOOPBACK_HOSTS.has(left.hostname) && LOOPBACK_HOSTS.has(right.hostname) && left.port === right.port;
};

/**
 * CSRF Origin check for state-changing requests.
 * Returns true only when an Origin header is present and its host matches the
 * request Host (or X-Forwarded-Host behind a reverse proxy that rewrites Host,
 * e.g. nginx proxying to 127.0.0.1:2003). A missing Origin returns false here;
 * callers decide whether a non-browser client may omit it.
 *
 * Note: X-Forwarded-Host is only trusted for this comparison. A non-browser
 * attacker can forge both headers, but they still need valid credentials; a
 * victim's browser always sends the true Origin, which is what CSRF defense needs.
 */
const isOriginAllowed = ({ origin, host, forwardedHost } = {}) => {
	if (typeof origin !== "string" || !origin) return false;
	let originHost;
	try {
		originHost = new URL(origin).host;
	} catch {
		return false;
	}
	if (!originHost) return false;
	if (hostsMatch(originHost, host)) return true;
	const forwarded = typeof forwardedHost === "string" ? forwardedHost.split(",")[0].trim() : "";
	return !!forwarded && hostsMatch(originHost, forwarded);
};

/**
 * Delete transcript files older than maxAgeMs from dir. Only regular files named
 * transcript-*.html are touched; anything else in the directory is left alone.
 * Returns the names of the deleted files. Never throws for a missing directory.
 */
const cleanupExpiredTranscripts = async (dir, maxAgeMs = TRANSCRIPT_MAX_AGE_MS, now = Date.now()) => {
	let entries;
	try {
		entries = await fs.promises.readdir(dir, { withFileTypes: true });
	} catch {
		return [];
	}
	const deleted = [];
	await Promise.all(
		entries.map(async (entry) => {
			if (!entry.isFile() || !isTranscriptFileName(entry.name)) return;
			const filePath = path.join(dir, entry.name);
			try {
				const stats = await fs.promises.stat(filePath);
				if (now - stats.mtimeMs > maxAgeMs) {
					await fs.promises.unlink(filePath);
					deleted.push(entry.name);
				}
			} catch {}
		}),
	);
	return deleted;
};

module.exports = {
	TRANSCRIPT_MAX_AGE_MS,
	isTranscriptFileName,
	randomToken,
	hashToken,
	timingSafeEqualStr,
	parseCookies,
	serializeCookie,
	isSecureRequest,
	isOriginAllowed,
	cleanupExpiredTranscripts,
};
