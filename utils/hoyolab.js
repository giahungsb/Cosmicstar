const axios = require("axios");
const crypto = require("crypto");

// HoYoLAB cookies are session credentials, so they are stored encrypted
// (AES-256-GCM) when a secret is configured: HOYO_COOKIE_SECRET, falling
// back to JWT_SECRET. The key is derived with HKDF so the JWT signing key
// is never used directly. Without any secret we cannot encrypt honestly,
// so storing/using cookies is refused (fail-closed): callers must not bind
// new cookies, and legacy plaintext cookies are neither used for claims nor
// deleted until an admin sets a secret so they can be re-encrypted.
// Stored format: enc:v1:<iv>.<authTag>.<ciphertext> (base64url parts).
// Legacy plaintext values (no prefix) still work and are re-encrypted on
// the next bind/claim. @zibot/ziencryptor is not used here: its algorithm
// is unverified in this repo and its existing call sites use a public
// default key, which would be obfuscation, not encryption.
const ENCRYPTED_PREFIX = "enc:v1:";

const HOYO_SECRET_REQUIRED_MESSAGE =
	"Bot chưa cấu hình HOYO_COOKIE_SECRET (hoặc JWT_SECRET) trong .env nên không thể mã hóa cookie HoYoLAB. Chủ bot cần đặt một chuỗi bí mật ngẫu nhiên dài vào .env rồi khởi động lại bot trước khi liên kết/nhận daily HoYoLAB. Cookie chưa được lưu/sử dụng.";

function hasHoyoCookieSecret() {
	return Boolean((process.env.HOYO_COOKIE_SECRET || process.env.JWT_SECRET || "").trim());
}

function getCookieKey() {
	const secret = (process.env.HOYO_COOKIE_SECRET || process.env.JWT_SECRET || "").trim();
	if (!secret) return null;
	return Buffer.from(crypto.hkdfSync("sha256", secret, "cosmicstar-hoyolab", "hoyo-cookie-v1", 32));
}

function isEncryptedHoyoCookie(stored) {
	return typeof stored === "string" && stored.startsWith(ENCRYPTED_PREFIX);
}

// Returns { value, encrypted } — value is what should be written to the DB.
function encryptHoyoCookie(cookie) {
	if (!cookie || isEncryptedHoyoCookie(cookie)) return { value: cookie, encrypted: isEncryptedHoyoCookie(cookie) };
	const key = getCookieKey();
	if (!key) return { value: cookie, encrypted: false };
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
	const ciphertext = Buffer.concat([cipher.update(cookie, "utf8"), cipher.final()]);
	const parts = [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url"));
	return { value: ENCRYPTED_PREFIX + parts.join("."), encrypted: true };
}

// Accepts a stored value (encrypted or legacy plaintext) -> raw cookie.
function decryptHoyoCookie(stored) {
	if (!isEncryptedHoyoCookie(stored)) {
		// Legacy plaintext: only usable once a secret exists (so the caller can
		// re-encrypt it). Without a secret, refuse rather than keep serving it.
		if (stored && !hasHoyoCookieSecret()) throw new Error(HOYO_SECRET_REQUIRED_MESSAGE);
		return stored;
	}
	const key = getCookieKey();
	if (!key) {
		throw new Error("Cookie HoYoLAB đã mã hóa nhưng thiếu HOYO_COOKIE_SECRET/JWT_SECRET để giải mã.");
	}
	const [ivPart, tagPart, dataPart] = stored.slice(ENCRYPTED_PREFIX.length).split(".");
	const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64url"));
	decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
	return Buffer.concat([decipher.update(Buffer.from(dataPart, "base64url")), decipher.final()]).toString("utf8");
}


const GENSHIN_ACT_ID = "e202102251931481"; // Act ID for Genshin Impact daily check-in
const BASE = "https://sg-hk4e-api.hoyolab.com";

// Function to validate cookie format
function validateCookieFormat(cookie) {
	if (!cookie || typeof cookie !== "string") {
		return { valid: false, reason: "Cookie không tồn tại hoặc không phải string" };
	}

	const trimmedCookie = cookie.trim();
	if (trimmedCookie.length === 0) {
		return { valid: false, reason: "Cookie trống" };
	}

	const hasLtuid = trimmedCookie.includes("ltuid_v2=");
	const hasLtoken = trimmedCookie.includes("ltoken_v2=");
	const hasLtmid = trimmedCookie.includes("ltmid_v2=");
	const hasAccountMid = trimmedCookie.includes("account_mid_v2=");
	const hasAccountId = trimmedCookie.includes("account_id_v2=");
	const hasCookieToken = trimmedCookie.includes("cookie_token_v2=");

	if (!hasLtuid && !hasLtoken && !hasCookieToken && !hasLtmid && !hasAccountMid && !hasAccountId) {
		return {
			valid: false,
			reason:
				"Cookie thiếu các thành phần cần thiết (ltuid_v2, ltoken_v2, cookie_token_v2, ltmid_v2, account_mid_v2, account_id_v2)",
		};
	}

	return { valid: true, reason: "Cookie format hợp lệ" };
}

function buildHeaders(cookie) {
	const headers = {
		Cookie: cookie,
		Referer: `https://act.hoyolab.com/ys/event/signin-sea-v3/index.html?act_id=${GENSHIN_ACT_ID}`,
		Origin: "https://act.hoyolab.com",
		"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36",
		Accept: "application/json, text/plain, */*",
		"Accept-Language": "en-US,en;q=0.9",
		"Accept-Encoding": "gzip, deflate, br",
		Connection: "keep-alive",
		"Sec-Fetch-Dest": "empty",
		"Sec-Fetch-Mode": "cors",
		"Sec-Fetch-Site": "same-site",
	};
	return headers;
}

async function fetchSignInfo(cookie) {
	const url = `${BASE}/event/sol/info?act_id=${GENSHIN_ACT_ID}`;

	try {
		const res = await axios.get(url, { headers: buildHeaders(cookie), timeout: 20000 });
		return res.data;
	} catch (error) {
		throw error;
	}
}

async function fetchHome(cookie) {
	const url = `${BASE}/event/sol/home?act_id=${GENSHIN_ACT_ID}`;

	try {
		const res = await axios.get(url, { headers: buildHeaders(cookie), timeout: 20000 });
		return res.data;
	} catch (error) {
		throw error;
	}
}

async function postSign(cookie) {
	const url = `${BASE}/event/sol/sign`;
	const payload = { act_id: GENSHIN_ACT_ID };

	try {
		const res = await axios.post(url, payload, {
			headers: {
				...buildHeaders(cookie),
				"Content-Type": "application/json;charset=UTF-8",
			},
			timeout: 20000,
		});
		return res.data;
	} catch (error) {
		throw error;
	}
}

async function claimGenshinDaily(storedCookie) {
	if (storedCookie && !isEncryptedHoyoCookie(storedCookie) && !hasHoyoCookieSecret()) {
		return { status: "error", message: HOYO_SECRET_REQUIRED_MESSAGE };
	}
	let cookie;
	try {
		cookie = decryptHoyoCookie(storedCookie);
	} catch {
		return {
			status: "error",
			message: "Không giải mã được cookie HoYoLAB đã lưu (thiếu hoặc sai HOYO_COOKIE_SECRET/JWT_SECRET). Hãy liên kết lại bằng /genshin bind.",
		};
	}
	// Validate cookie format first
	const cookieValidation = validateCookieFormat(cookie);
	if (!cookieValidation.valid) {
		return { status: "error", message: cookieValidation.reason };
	}

	try {
		const info = await fetchSignInfo(cookie);

		if (info?.retcode !== 0) {
			// Provide more specific error messages based on retcode
			let errorMessage = info?.message || "Không thể lấy trạng thái đăng nhập.";
			if (info?.retcode === -100) {
				errorMessage = "Cookie không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại vào Hoyolab.";
			} else if (info?.retcode === -101) {
				errorMessage = "Tài khoản không tồn tại hoặc bị khóa.";
			} else if (info?.retcode === -1) {
				errorMessage = "Lỗi hệ thống Hoyolab. Vui lòng thử lại sau.";
			} else if (info?.retcode === 10001) {
				errorMessage = "Cookie đã hết hạn. Vui lòng đăng nhập lại.";
			}

			return { status: "error", message: errorMessage };
		}

		const isSigned = info?.data?.is_sign;
		const totalDays = info?.data?.total_sign_day;

		// Fetch home to know today reward
		let rewardName = null;
		try {
			const home = await fetchHome(cookie);
			const awards = home?.data?.awards || [];
			const todayIndex = Math.max(0, (totalDays || 0) - (isSigned ? 1 : 0));

			if (awards[todayIndex]) {
				rewardName = `${awards[todayIndex]?.name} x${awards[todayIndex]?.cnt}`;
			}
		} catch (homeError) {}

		if (isSigned) {
			return { status: "already", message: "Hôm nay bạn đã nhận điểm danh.", totalDays, rewardName };
		}

		const result = await postSign(cookie);

		if (result?.retcode === 0) {
			return { status: "claimed", message: "Nhận điểm danh thành công!", totalDays: (totalDays || 0) + 1, rewardName };
		}

		// retcode != 0
		const msg = result?.message || "Nhận điểm danh thất bại.";
		return { status: "error", message: msg, totalDays, rewardName };
	} catch (err) {
		const msg = err?.response?.data?.message || err?.message || "Lỗi không xác định khi claim.";
		return { status: "error", message: msg };
	}
}

module.exports = { claimGenshinDaily, encryptHoyoCookie, decryptHoyoCookie, isEncryptedHoyoCookie, hasHoyoCookieSecret, HOYO_SECRET_REQUIRED_MESSAGE };
