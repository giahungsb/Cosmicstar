// Cosmicstar v3.4.0 (đợt C): bình chọn (poll) bằng nút bấm.
//
// /poll cauhoi:"..." luachon:"A | B | C" (2-5 lựa chọn). Mỗi người 1
// phiếu, bấm lựa chọn khác để đổi phiếu, bấm lại lựa chọn đang chọn để
// rút phiếu. Người tạo hoặc admin (Manage Messages/Administrator) đóng
// poll bằng nút 🔒. Kết quả hiện % ngay trên embed sau mỗi phiếu.
//
// Trạng thái bền qua restart: ZiData type="poll",
// key="<guildId>:<pollId>", value { guildId, pollId, question, options,
// votes: { "<userId>": <chỉ số lựa chọn> }, creatorId, channelId,
// messageId, closed, createdAt, closedBy }.
// Ghi phiếu qua mutex theo poll (utils/keyedMutex.js) ở tầng nút bấm.

const { getJson, setJson, isId, makeShortId, sanitizeText } = require("./serverStoreCore.js");

const POLL_TYPE = "poll";
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 5;
const MAX_QUESTION_LENGTH = 200;
const MAX_OPTION_LENGTH = 80;

// Tách chuỗi lựa chọn "A | B | C" (cũng nhận ; và xuống dòng).
function parsePollOptions(input) {
	const parts = String(input ?? "")
		.split(/[|;\n]/)
		.map((part) => sanitizeText(part, MAX_OPTION_LENGTH))
		.filter(Boolean);
	const unique = [...new Set(parts)];
	return unique.slice(0, MAX_OPTIONS);
}

function validatePollInput(question, optionsInput) {
	const cleanQuestion = sanitizeText(question, MAX_QUESTION_LENGTH);
	const options = Array.isArray(optionsInput)
		? optionsInput.map((o) => sanitizeText(o, MAX_OPTION_LENGTH)).filter(Boolean).slice(0, MAX_OPTIONS)
		: parsePollOptions(optionsInput);
	if (!cleanQuestion) return { ok: false, reason: "empty_question" };
	if (options.length < MIN_OPTIONS) return { ok: false, reason: "too_few_options", options };
	return { ok: true, question: cleanQuestion, options };
}

function createPollRecord({ guildId, pollId, question, options, creatorId, channelId, now = new Date() }) {
	return {
		guildId: String(guildId),
		pollId: String(pollId),
		question,
		options: [...options],
		votes: {},
		creatorId: String(creatorId),
		channelId: isId(channelId) ? String(channelId) : null,
		messageId: null,
		closed: false,
		createdAt: now.toISOString(),
		closedBy: null,
	};
}

function parsePollRecord(raw) {
	if (!raw || typeof raw !== "object") return null;
	const options = Array.isArray(raw.options)
		? raw.options.map((o) => sanitizeText(o, MAX_OPTION_LENGTH)).filter(Boolean).slice(0, MAX_OPTIONS)
		: [];
	if (!isId(raw.guildId) || !raw.pollId || options.length < MIN_OPTIONS) return null;
	const votes = {};
	if (raw.votes && typeof raw.votes === "object") {
		for (const [userId, index] of Object.entries(raw.votes)) {
			const idx = Number(index);
			if (isId(userId) && Number.isInteger(idx) && idx >= 0 && idx < options.length) votes[userId] = idx;
		}
	}
	return {
		guildId: String(raw.guildId),
		pollId: String(raw.pollId),
		question: sanitizeText(raw.question, MAX_QUESTION_LENGTH) || "Bình chọn",
		options,
		votes,
		creatorId: isId(raw.creatorId) ? String(raw.creatorId) : null,
		channelId: isId(raw.channelId) ? String(raw.channelId) : null,
		messageId: isId(raw.messageId) ? String(raw.messageId) : null,
		closed: raw.closed === true,
		createdAt: typeof raw.createdAt === "string" ? raw.createdAt : null,
		closedBy: isId(raw.closedBy) ? String(raw.closedBy) : null,
	};
}

// Bỏ/đổi/rút phiếu (thuần: trả bản ghi mới, không sửa bản gốc).
// Trả { ok, poll, action: "voted"|"changed"|"removed" } hoặc lỗi
// closed | invalid_option.
function castVote(poll, userId, optionIndex) {
	const record = parsePollRecord(poll);
	if (!record) return { ok: false, reason: "invalid_poll" };
	if (record.closed) return { ok: false, reason: "closed", poll: record };
	const idx = Number(optionIndex);
	if (!Number.isInteger(idx) || idx < 0 || idx >= record.options.length) {
		return { ok: false, reason: "invalid_option", poll: record };
	}
	const voter = String(userId);
	const previous = record.votes[voter];
	const votes = { ...record.votes };
	let action;
	if (previous === idx) {
		delete votes[voter];
		action = "removed";
	} else {
		votes[voter] = idx;
		action = previous === undefined ? "voted" : "changed";
	}
	return { ok: true, action, poll: { ...record, votes } };
}

// Đếm phiếu: [{ index, label, count, percent }] + tổng. percent làm
// tròn 1 chữ số thập phân khi cần (vd 33.3), 0 phiếu → 0%.
function tallyPoll(poll) {
	const record = parsePollRecord(poll);
	const options = record?.options || [];
	const counts = options.map(() => 0);
	for (const idx of Object.values(record?.votes || {})) counts[idx] += 1;
	const total = counts.reduce((sum, n) => sum + n, 0);
	const results = options.map((label, index) => ({
		index,
		label,
		count: counts[index],
		percent: total ? Math.round((counts[index] / total) * 1000) / 10 : 0,
	}));
	const max = Math.max(0, ...counts);
	const winners = total && max ? results.filter((r) => r.count === max).map((r) => r.index) : [];
	return { total, results, winners };
}

// Đóng poll: chỉ người tạo hoặc admin. isAdmin do tầng gọi kiểm tra
// quyền Discord rồi truyền vào (core không biết permissions).
function closePoll(poll, actorId, { isAdmin = false } = {}) {
	const record = parsePollRecord(poll);
	if (!record) return { ok: false, reason: "invalid_poll" };
	if (record.closed) return { ok: false, reason: "already_closed", poll: record };
	if (String(actorId) !== record.creatorId && !isAdmin) {
		return { ok: false, reason: "not_allowed", poll: record };
	}
	return { ok: true, poll: { ...record, closed: true, closedBy: String(actorId) } };
}

function pollKey(guildId, pollId) {
	return `${guildId}:${pollId}`;
}

async function getPoll(DataBase, guildId, pollId) {
	return parsePollRecord(await getJson(DataBase, POLL_TYPE, pollKey(guildId, pollId)));
}

async function savePoll(DataBase, poll) {
	const record = parsePollRecord(poll);
	if (!record) return null;
	await setJson(DataBase, POLL_TYPE, pollKey(record.guildId, record.pollId), record);
	return record;
}

// Tạo poll mới với id chưa trùng trong server này.
async function createPoll(DataBase, input) {
	for (let attempt = 0; attempt < 5; attempt += 1) {
		const pollId = makeShortId();
		if (await getPoll(DataBase, input.guildId, pollId)) continue;
		const record = createPollRecord({ ...input, pollId });
		await savePoll(DataBase, record);
		return record;
	}
	return null;
}

module.exports = {
	POLL_TYPE,
	MIN_OPTIONS,
	MAX_OPTIONS,
	parsePollOptions,
	validatePollInput,
	createPollRecord,
	parsePollRecord,
	castVote,
	tallyPoll,
	closePoll,
	pollKey,
	getPoll,
	savePoll,
	createPoll,
};
