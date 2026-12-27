// Cosmicstar v3.1 (nhóm A): starboard ⭐ — học ý tưởng từ Testify
// (MIT), code viết mới nguyên bản.
//
// Cấu hình ở ZiGuild.starboard (JSON): { enabled, channelId, threshold }.
// Bản ghi chống đăng trùng ở ZiData type="starboard",
// key="<guildId>:<messageId>", value JSON { starboardMessageId,
// channelId, count, authorId, updatedAt }. Đủ ngưỡng lần đầu thì đăng
// bài vào kênh starboard; thêm ⭐ sau đó chỉ cập nhật số sao trên bài cũ.

const STAR_EMOJI = "⭐";
const DEFAULT_THRESHOLD = 3;
const MIN_THRESHOLD = 1;
const MAX_THRESHOLD = 50;
const RECORD_TYPE = "starboard";

// Cache cấu hình 60 giây/guild (reaction có thể đến dồn dập).
const CACHE_TTL_MS = 60 * 1000;
const configCache = new Map();

function clearStarboardCache(guildId) {
	if (guildId) configCache.delete(String(guildId));
	else configCache.clear();
}

function clampThreshold(value) {
	const n = Math.floor(Number(value));
	if (!Number.isFinite(n)) return DEFAULT_THRESHOLD;
	return Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, n));
}

function parseStarboardConfig(raw) {
	let value = raw;
	if (typeof value === "string") {
		if (!value.trim()) return { enabled: false, channelId: null, threshold: DEFAULT_THRESHOLD };
		try {
			value = JSON.parse(value);
		} catch {
			return { enabled: false, channelId: null, threshold: DEFAULT_THRESHOLD };
		}
	}
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return { enabled: false, channelId: null, threshold: DEFAULT_THRESHOLD };
	}
	const channelId = /^\d{5,25}$/.test(String(value.channelId ?? "")) ? String(value.channelId) : null;
	return {
		enabled: value.enabled === true && Boolean(channelId),
		channelId,
		threshold: clampThreshold(value.threshold),
	};
}

// Quyết định thuần (dễ test): có đăng bài mới / cập nhật bài cũ / bỏ qua.
// alreadyPosted: đã có bản ghi starboard cho tin nhắn này.
// Trả "post" | "update" | "skip".
function starboardDecision({ count, threshold, alreadyPosted, channelId, starboardChannelId, authorBot }) {
	if (authorBot) return "skip";
	if (!starboardChannelId || channelId === starboardChannelId) return "skip";
	const stars = Math.floor(Number(count) || 0);
	if (alreadyPosted) return "update";
	if (stars >= clampThreshold(threshold)) return "post";
	return "skip";
}

function recordKey(guildId, messageId) {
	return `${guildId}:${messageId}`;
}

async function getStarboardConfig(DataBase, guildId) {
	if (!DataBase?.ZiGuild || !guildId) return parseStarboardConfig(null);
	const id = String(guildId);
	const cached = configCache.get(id);
	if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.config;
	const guildDB = await DataBase.ZiGuild.findOne({ guildId: id });
	const config = parseStarboardConfig(guildDB?.starboard);
	configCache.set(id, { config, at: Date.now() });
	return config;
}

async function getStarboardRecord(DataBase, guildId, messageId) {
	if (!DataBase?.ZiData) return null;
	const row = await DataBase.ZiData.findOne({ type: RECORD_TYPE, key: recordKey(guildId, messageId) });
	if (!row?.value) return null;
	try {
		const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
		return parsed && typeof parsed === "object" ? parsed : null;
	} catch {
		return null;
	}
}

async function saveStarboardRecord(DataBase, guildId, messageId, record) {
	if (!DataBase?.ZiData) return null;
	const key = recordKey(guildId, messageId);
	return DataBase.ZiData.findOneAndUpdate(
		{ type: RECORD_TYPE, key },
		{
			$set: {
				type: RECORD_TYPE,
				key,
				value: JSON.stringify({ ...record, updatedAt: new Date().toISOString() }),
			},
		},
		{ new: true, upsert: true },
	);
}

module.exports = {
	STAR_EMOJI,
	DEFAULT_THRESHOLD,
	MIN_THRESHOLD,
	MAX_THRESHOLD,
	RECORD_TYPE,
	clampThreshold,
	parseStarboardConfig,
	starboardDecision,
	getStarboardConfig,
	getStarboardRecord,
	saveStarboardRecord,
	clearStarboardCache,
};
