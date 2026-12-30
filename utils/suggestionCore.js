// Cosmicstar v3.4.0 (đợt C): góp ý (suggestion) cho server.
//
// Admin đặt kênh góp ý bằng /gopy dat kenh:#gop-y. Thành viên gửi
// /gopy gui noidung:"..." → bot đăng embed vào kênh đó kèm nút 👍/👎
// (mỗi người 1 vote, đổi/rút được như poll) và nút Duyệt/Từ chối cho
// admin (Manage Server/Administrator): duyệt → embed xanh ✅, từ chối
// → embed đỏ ❌, vote đóng lại sau khi đã chốt (admin đổi quyết định
// được, vote vẫn đóng).
//
// Lưu bền qua restart: cấu hình ZiData type="suggestionconfig",
// key="<guildId>" { enabled, channelId }; từng góp ý type="suggestion",
// key="<guildId>:<id>" { guildId, suggestionId, authorId, content,
// votes: { "<userId>": "up"|"down" }, status, channelId, messageId,
// createdAt, decidedBy }.

const { getJson, setJson, isId, makeShortId, sanitizeText } = require("./serverStoreCore.js");

const SUGGESTION_TYPE = "suggestion";
const SUGGESTION_CONFIG_TYPE = "suggestionconfig";
const MAX_CONTENT_LENGTH = 1000;
const STATUSES = ["pending", "approved", "rejected"];

function parseSuggestionConfig(raw) {
	const channelId = isId(raw?.channelId) ? String(raw.channelId) : null;
	return { enabled: raw?.enabled === true && Boolean(channelId), channelId };
}

async function getSuggestionConfig(DataBase, guildId) {
	return parseSuggestionConfig(await getJson(DataBase, SUGGESTION_CONFIG_TYPE, guildId));
}

async function saveSuggestionConfig(DataBase, guildId, config) {
	const clean = parseSuggestionConfig(config);
	await setJson(DataBase, SUGGESTION_CONFIG_TYPE, guildId, clean);
	return clean;
}

function validateSuggestionContent(content) {
	const clean = sanitizeText(content, MAX_CONTENT_LENGTH);
	if (clean.length < 3) return { ok: false, reason: "too_short" };
	return { ok: true, content: clean };
}

function createSuggestionRecord({ guildId, suggestionId, authorId, content, channelId, now = new Date() }) {
	return {
		guildId: String(guildId),
		suggestionId: String(suggestionId),
		authorId: String(authorId),
		content,
		votes: {},
		status: "pending",
		channelId: isId(channelId) ? String(channelId) : null,
		messageId: null,
		createdAt: now.toISOString(),
		decidedBy: null,
	};
}

function parseSuggestionRecord(raw) {
	if (!raw || typeof raw !== "object" || !isId(raw.guildId) || !raw.suggestionId) return null;
	const votes = {};
	if (raw.votes && typeof raw.votes === "object") {
		for (const [userId, vote] of Object.entries(raw.votes)) {
			if (isId(userId) && (vote === "up" || vote === "down")) votes[userId] = vote;
		}
	}
	return {
		guildId: String(raw.guildId),
		suggestionId: String(raw.suggestionId),
		authorId: isId(raw.authorId) ? String(raw.authorId) : null,
		content: sanitizeText(raw.content, MAX_CONTENT_LENGTH),
		votes,
		status: STATUSES.includes(raw.status) ? raw.status : "pending",
		channelId: isId(raw.channelId) ? String(raw.channelId) : null,
		messageId: isId(raw.messageId) ? String(raw.messageId) : null,
		createdAt: typeof raw.createdAt === "string" ? raw.createdAt : null,
		decidedBy: isId(raw.decidedBy) ? String(raw.decidedBy) : null,
	};
}

// Vote 👍/👎 (thuần). Bấm lại cùng phía = rút vote, bấm phía kia = đổi.
// Đã duyệt/từ chối thì đóng vote.
function castSuggestionVote(suggestion, userId, vote) {
	const record = parseSuggestionRecord(suggestion);
	if (!record) return { ok: false, reason: "invalid_suggestion" };
	if (vote !== "up" && vote !== "down") return { ok: false, reason: "invalid_vote", suggestion: record };
	if (record.status !== "pending") return { ok: false, reason: "decided", suggestion: record };
	const voter = String(userId);
	const previous = record.votes[voter];
	const votes = { ...record.votes };
	let action;
	if (previous === vote) {
		delete votes[voter];
		action = "removed";
	} else {
		votes[voter] = vote;
		action = previous === undefined ? "voted" : "changed";
	}
	return { ok: true, action, suggestion: { ...record, votes } };
}

function tallySuggestion(suggestion) {
	const record = parseSuggestionRecord(suggestion);
	let up = 0;
	let down = 0;
	for (const vote of Object.values(record?.votes || {})) {
		if (vote === "up") up += 1;
		else down += 1;
	}
	return { up, down, total: up + down, score: up - down };
}

// Admin duyệt/từ chối. isAdmin do tầng gọi kiểm tra quyền Discord.
function decideSuggestion(suggestion, actorId, decision, { isAdmin = false } = {}) {
	const record = parseSuggestionRecord(suggestion);
	if (!record) return { ok: false, reason: "invalid_suggestion" };
	if (decision !== "approved" && decision !== "rejected") {
		return { ok: false, reason: "invalid_decision", suggestion: record };
	}
	if (!isAdmin) return { ok: false, reason: "not_allowed", suggestion: record };
	if (record.status === decision) return { ok: false, reason: "already_decided", suggestion: record };
	return { ok: true, suggestion: { ...record, status: decision, decidedBy: String(actorId) } };
}

function suggestionKey(guildId, suggestionId) {
	return `${guildId}:${suggestionId}`;
}

async function getSuggestion(DataBase, guildId, suggestionId) {
	return parseSuggestionRecord(await getJson(DataBase, SUGGESTION_TYPE, suggestionKey(guildId, suggestionId)));
}

async function saveSuggestion(DataBase, suggestion) {
	const record = parseSuggestionRecord(suggestion);
	if (!record) return null;
	await setJson(DataBase, SUGGESTION_TYPE, suggestionKey(record.guildId, record.suggestionId), record);
	return record;
}

async function createSuggestion(DataBase, input) {
	for (let attempt = 0; attempt < 5; attempt += 1) {
		const suggestionId = makeShortId();
		if (await getSuggestion(DataBase, input.guildId, suggestionId)) continue;
		const record = createSuggestionRecord({ ...input, suggestionId });
		await saveSuggestion(DataBase, record);
		return record;
	}
	return null;
}

module.exports = {
	SUGGESTION_TYPE,
	SUGGESTION_CONFIG_TYPE,
	MAX_CONTENT_LENGTH,
	parseSuggestionConfig,
	getSuggestionConfig,
	saveSuggestionConfig,
	validateSuggestionContent,
	createSuggestionRecord,
	parseSuggestionRecord,
	castSuggestionVote,
	tallySuggestion,
	decideSuggestion,
	suggestionKey,
	getSuggestion,
	saveSuggestion,
	createSuggestion,
};
