// Cosmicstar v3.1 (nhóm B): lõi tra anime/manga qua Jikan API
// (https://api.jikan.moe/v4 — dữ liệu MyAnimeList, không cần key).
// Ý tưởng tính năng anime học từ discord-js-bot (MIT), code tự viết.
// Giới hạn Jikan: khoảng 3 request/giây và 60/phút theo IP; khi bị 429
// lõi thử lại một lần sau Retry-After (tối đa 1,5 giây) rồi mới báo lỗi
// có mã RATE_LIMIT để lệnh gọi dịch sang tiếng Việt.
// Thuần logic + fetch tiêm được để test bằng fixture, không cần mạng thật.

const JIKAN_BASE = "https://api.jikan.moe/v4";
const DEFAULT_TIMEOUT_MS = 8000;
const SYNOPSIS_MAX = 700;

class AnimeApiError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "AnimeApiError";
		this.code = code;
	}
}

function truncateText(text, max = SYNOPSIS_MAX) {
	const clean = String(text || "")
		.replace(/\[Written by MAL Rewrite\]/gi, "")
		.replace(/\s+/g, " ")
		.trim();
	if (clean.length <= max) return clean;
	const cut = clean.lastIndexOf(" ", max);
	return `${clean.slice(0, cut > max * 0.5 ? cut : max).trim()}…`;
}

function yearOf(item) {
	if (Number.isFinite(item?.year)) return item.year;
	const from = item?.aired?.from || item?.published?.from || "";
	const match = String(from).match(/^(\d{4})/);
	return match ? Number(match[1]) : null;
}

/** Chuẩn hóa một mục Jikan (anime hoặc manga) về dạng hiển thị thống nhất. */
function normalizeJikan(item, type = "anime") {
	if (!item || typeof item !== "object") return null;
	const isManga = type === "manga";
	return {
		id: item.mal_id ?? null,
		type: isManga ? "manga" : "anime",
		title: item.title_english || item.title || item.title_japanese || "Không rõ tên",
		titleJapanese: item.title_japanese || "",
		score: Number.isFinite(item.score) ? item.score : null,
		episodes: isManga ? null : (item.episodes ?? null),
		chapters: isManga ? (item.chapters ?? null) : null,
		volumes: isManga ? (item.volumes ?? null) : null,
		status: item.status || "",
		synopsis: truncateText(item.synopsis),
		image: item.images?.jpg?.large_image_url || item.images?.jpg?.image_url || null,
		url: item.url || (item.mal_id ? `https://myanimelist.net/${isManga ? "manga" : "anime"}/${item.mal_id}` : null),
		genres: Array.isArray(item.genres) ? item.genres.map((g) => g?.name).filter(Boolean) : [],
		year: yearOf(item),
		rank: item.rank ?? null,
		rating: item.rating || "",
		duration: item.duration || "",
		studios: Array.isArray(item.studios) ? item.studios.map((s) => s?.name).filter(Boolean) : [],
		authors: Array.isArray(item.authors) ? item.authors.map((a) => a?.name).filter(Boolean) : [],
	};
}

const STATUS_VI = {
	"Finished Airing": "Đã chiếu xong",
	"Currently Airing": "Đang chiếu",
	"Not yet aired": "Chưa chiếu",
	Finished: "Đã hoàn thành",
	Publishing: "Đang phát hành",
	"On Hiatus": "Đang tạm ngưng",
	Discontinued: "Đã ngừng",
	"Not yet published": "Chưa phát hành",
};

function statusVi(status) {
	return STATUS_VI[status] || status || "Không rõ";
}

async function fetchJikan(path, { fetchImpl, timeoutMs, sleepImpl }) {
	let lastError = null;
	// Tối đa 2 lượt: lượt đầu + một lượt thử lại khi bị giới hạn tốc độ (429).
	for (let attempt = 0; attempt < 2; attempt++) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		let res;
		try {
			res = await fetchImpl(`${JIKAN_BASE}${path}`, {
				signal: controller.signal,
				headers: { Accept: "application/json" },
			});
		} catch (err) {
			lastError = new AnimeApiError("NETWORK", `Không gọi được Jikan API: ${err?.message || err}`);
			break;
		} finally {
			clearTimeout(timer);
		}
		if (res.status === 429) {
			if (attempt === 0) {
				const retryAfterSec = Number(res.headers?.get?.("retry-after"));
				const delay = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? Math.min(retryAfterSec * 1000, 1500) : 1000;
				await sleepImpl(delay);
				continue;
			}
			throw new AnimeApiError("RATE_LIMIT", "Jikan đang giới hạn tốc độ tra cứu (429).");
		}
		if (res.status === 404) throw new AnimeApiError("NOT_FOUND", "Jikan không tìm thấy mục này (404).");
		if (!res.ok) throw new AnimeApiError("HTTP", `Jikan trả lỗi HTTP ${res.status}.`);
		return res.json().catch(() => {
			throw new AnimeApiError("BAD_JSON", "Jikan trả dữ liệu không đọc được.");
		});
	}
	throw lastError || new AnimeApiError("NETWORK", "Không gọi được Jikan API.");
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Tìm anime/manga theo tên. Trả mảng đã chuẩn hóa (có thể rỗng).
 * Ném AnimeApiError khi API lỗi để lệnh gọi quyết định fallback/báo lỗi.
 */
async function searchMedia({ query, type = "anime", limit = 5, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, sleepImpl = defaultSleep } = {}) {
	const q = String(query || "").trim();
	if (!q) return [];
	const kind = type === "manga" ? "manga" : "anime";
	const params = new URLSearchParams({ q, limit: String(Math.min(Math.max(limit, 1), 25)), sfw: "true" });
	const body = await fetchJikan(`/${kind}?${params}`, { fetchImpl, timeoutMs, sleepImpl });
	const data = Array.isArray(body?.data) ? body.data : [];
	return data.map((item) => normalizeJikan(item, kind)).filter(Boolean);
}

/** Lấy chi tiết theo mal_id (dùng khi người dùng chọn từ autocomplete). */
async function getMediaById({ id, type = "anime", fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, sleepImpl = defaultSleep } = {}) {
	const kind = type === "manga" ? "manga" : "anime";
	const numericId = Number(id);
	if (!Number.isFinite(numericId) || numericId <= 0) return null;
	const body = await fetchJikan(`/${kind}/${numericId}`, { fetchImpl, timeoutMs, sleepImpl });
	return normalizeJikan(body?.data, kind);
}

module.exports = {
	JIKAN_BASE,
	AnimeApiError,
	truncateText,
	normalizeJikan,
	statusVi,
	searchMedia,
	getMediaById,
};
