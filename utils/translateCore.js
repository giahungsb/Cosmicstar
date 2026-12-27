// Cosmicstar v3.1 (nhóm B): lõi dịch thuật.
// Nguồn chính: MyMemory (https://api.mymemory.translated.net) — miễn phí,
// không cần key (giới hạn ẩn danh theo IP, mỗi truy vấn tối đa ~500 ký tự
// nên văn bản dài được cắt thành từng khúc). Dự phòng:
// @iamtraction/google-translate (đã có sẵn trong package.json) khi MyMemory
// lỗi/hết hạn mức. Ý tưởng tính năng dịch học từ discord-js-bot (MIT),
// code và câu chữ tự viết. Thuần logic + fetch tiêm được để test stub.

const MYMEMORY_BASE = "https://api.mymemory.translated.net/get";
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_TEXT_LENGTH = 1500;
// MyMemory ẩn danh giới hạn q khoảng 500 byte; cắt khúc 450 ký tự cho chắc.
const MYMEMORY_CHUNK = 450;

const LANGUAGES = {
	vi: "Tiếng Việt",
	en: "English",
	"zh-cn": "Tiếng Trung (giản thể)",
	ja: "Tiếng Nhật",
	ko: "Tiếng Hàn",
	th: "Tiếng Thái",
	fr: "Tiếng Pháp",
	de: "Tiếng Đức",
	es: "Tiếng Tây Ban Nha",
	it: "Tiếng Ý",
};

// Mã ngôn ngữ MyMemory dùng dạng zh-CN thay vì zh-cn.
const MYMEMORY_CODES = { "zh-cn": "zh-CN" };

function languageName(code) {
	return LANGUAGES[String(code || "").toLowerCase()] || String(code || "?").toUpperCase();
}

function isSupported(code) {
	return Object.prototype.hasOwnProperty.call(LANGUAGES, String(code || "").toLowerCase());
}

/**
 * Nhận diện ngôn ngữ gốc kiểu đơn giản khi from = "auto":
 * có dấu tiếng Việt (ă â đ ê ô ơ ư và dấu thanh) -> "vi", còn lại -> "en".
 * Giới hạn đã biết: tiếng Việt viết không dấu sẽ bị coi là tiếng Anh, và
 * mọi ngôn ngữ khác (Nhật, Hàn, Trung...) cũng rơi vào "en" — người dùng
 * nên chọn rõ ngôn ngữ gốc trong các trường hợp đó.
 */
const VIETNAMESE_CHARS = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
function detectLangHeuristic(text) {
	return VIETNAMESE_CHARS.test(String(text || "")) ? "vi" : "en";
}

/**
 * Đọc response MyMemory một cách an toàn.
 * Trả chuỗi đã dịch, hoặc null khi response lỗi/hết hạn mức/không đúng dạng
 * (MyMemory trả cả thông báo lỗi nằm trong translatedText với status 403/429).
 */
function parseMyMemory(body) {
	if (!body || typeof body !== "object") return null;
	const status = Number(body.responseStatus);
	const translated = body.responseData?.translatedText;
	if (typeof translated !== "string" || !translated.trim()) return null;
	if (status && status !== 200) return null;
	// Các thông báo lỗi MyMemory nhét vào translatedText dù status có thể 200.
	if (/MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID (EMAIL|SOURCE|TARGET)|NO QUERY SPECIFIED|YOU USED ALL AVAILABLE FREE TRANSLATIONS/i.test(translated)) {
		return null;
	}
	return translated.trim();
}

/** Cắt văn bản thành khúc <= maxLen, ưu tiên cắt ở cuối câu/khoảng trắng. */
function splitChunks(text, maxLen = MYMEMORY_CHUNK) {
	const clean = String(text || "").trim();
	if (clean.length <= maxLen) return clean ? [clean] : [];
	const chunks = [];
	let rest = clean;
	while (rest.length > maxLen) {
		let cut = rest.lastIndexOf(". ", maxLen);
		if (cut < maxLen * 0.4) cut = rest.lastIndexOf(" ", maxLen);
		if (cut <= 0) cut = maxLen;
		else cut += 1;
		chunks.push(rest.slice(0, cut).trim());
		rest = rest.slice(cut).trim();
	}
	if (rest) chunks.push(rest);
	return chunks.filter(Boolean);
}

async function fetchWithTimeout(fetchImpl, url, timeoutMs) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await fetchImpl(url, { signal: controller.signal, headers: { Accept: "application/json" } });
	} finally {
		clearTimeout(timer);
	}
}

async function translateViaMyMemory(text, from, to, { fetchImpl, timeoutMs }) {
	const pair = `${MYMEMORY_CODES[from] || from}|${MYMEMORY_CODES[to] || to}`;
	const parts = [];
	for (const chunk of splitChunks(text)) {
		const url = `${MYMEMORY_BASE}?q=${encodeURIComponent(chunk)}&langpair=${encodeURIComponent(pair)}`;
		const res = await fetchWithTimeout(fetchImpl, url, timeoutMs);
		if (!res.ok) return null;
		const translated = parseMyMemory(await res.json().catch(() => null));
		if (!translated) return null;
		parts.push(translated);
	}
	return parts.length ? parts.join(" ") : null;
}

function loadGoogleTranslate() {
	try {
		// Nạp lười: môi trường test không có node_modules vẫn require được file này.
		const mod = require("@iamtraction/google-translate");
		return typeof mod === "function" ? mod : mod?.default || null;
	} catch {
		return null;
	}
}

async function translateViaGoogle(text, from, to, { googleTranslateImpl, timeoutMs }) {
	const impl = googleTranslateImpl || loadGoogleTranslate();
	if (typeof impl !== "function") return null;
	let timer;
	let result;
	try {
		result = await Promise.race([
			impl(text, { from, to }),
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error("google-translate timeout")), timeoutMs);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
	const translated = typeof result?.text === "string" ? result.text.trim() : "";
	if (!translated) return null;
	return { text: translated, detectedFrom: result?.from?.language?.iso || null };
}

/**
 * Dịch văn bản. Trả { text, from, to, source, truncated }.
 * Ném Error với message tiếng Việt khi không dịch được bằng cả hai nguồn,
 * để lệnh gọi hiển thị thẳng cho người dùng.
 */
async function translateText({
	text,
	from = "auto",
	to = "vi",
	fetchImpl = fetch,
	googleTranslateImpl = null,
	timeoutMs = DEFAULT_TIMEOUT_MS,
	maxLength = MAX_TEXT_LENGTH,
} = {}) {
	const original = String(text || "").trim();
	if (!original) throw new Error("Chưa có nội dung để dịch.");
	const target = String(to || "vi").toLowerCase();
	if (!isSupported(target)) throw new Error(`Ngôn ngữ đích "${to}" chưa được hỗ trợ.`);
	let source = String(from || "auto").toLowerCase();
	if (source !== "auto" && !isSupported(source)) throw new Error(`Ngôn ngữ gốc "${from}" chưa được hỗ trợ.`);
	if (source === "auto") source = detectLangHeuristic(original);

	const truncated = original.length > maxLength;
	const input = truncated ? original.slice(0, maxLength) : original;
	if (source === target) return { text: input, from: source, to: target, source: "same", truncated };

	try {
		const viaMyMemory = await translateViaMyMemory(input, source, target, { fetchImpl, timeoutMs });
		if (viaMyMemory) return { text: viaMyMemory, from: source, to: target, source: "mymemory", truncated };
	} catch {
		// Rơi xuống nguồn dự phòng bên dưới.
	}
	try {
		const viaGoogle = await translateViaGoogle(input, source, target, { googleTranslateImpl, timeoutMs });
		if (viaGoogle) {
			return {
				text: viaGoogle.text,
				from: viaGoogle.detectedFrom || source,
				to: target,
				source: "google",
				truncated,
			};
		}
	} catch {
		// Báo lỗi chung bên dưới.
	}
	throw new Error("Dịch không thành công: cả hai nguồn dịch đều đang lỗi hoặc hết hạn mức. Bạn thử lại sau ít phút nhé.");
}

module.exports = {
	LANGUAGES,
	MAX_TEXT_LENGTH,
	languageName,
	isSupported,
	detectLangHeuristic,
	parseMyMemory,
	splitChunks,
	translateText,
};
