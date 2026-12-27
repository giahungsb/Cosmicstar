// Cosmicstar v3.1 (nhóm A): nhắc việc — học ý tưởng từ Testify (MIT),
// code viết mới nguyên bản.
//
// Lưu ở ZiData type="reminder", key="<userId>:<mốc>:<ngẫu nhiên>",
// value JSON { id, userId, guildId, channelId, content, dueAt,
// createdAt, retries }. Extension reminderDispatch quét mỗi phút,
// XÓA bản ghi trước khi gửi (chống gửi đôi giữa hai lượt quét/tiến
// trình); gửi thất bại thì tạo lại hẹn +5 phút, tối đa 3 lần thử lại.

const REMINDER_TYPE = "reminder";
const MIN_MINUTES = 1;
const MAX_MINUTES = 7 * 24 * 60; // tối đa 7 ngày
const MAX_PER_USER = 10;
const MAX_CONTENT_LENGTH = 500;
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5 * 60 * 1000;

// Nhận "10", "10p", "10m", "1h", "2d" (phút/giờ/ngày). Trả số phút hoặc null.
function parseDurationMinutes(input) {
	if (typeof input === "number") {
		return Number.isInteger(input) && input >= MIN_MINUTES && input <= MAX_MINUTES ? input : null;
	}
	const match = String(input ?? "")
		.trim()
		.toLowerCase()
		.match(/^(\d{1,6})(p|m|h|d)?$/);
	if (!match) return null;
	const value = Number(match[1]);
	const unit = match[2] || "p";
	const minutes = unit === "h" ? value * 60 : unit === "d" ? value * 24 * 60 : value;
	if (!Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) return null;
	return minutes;
}

function parseReminderRow(row) {
	if (!row?.value) return null;
	try {
		const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
		if (!parsed || typeof parsed !== "object" || !parsed.userId || !parsed.dueAt) return null;
		return { ...parsed, key: row.key, id: parsed.id || row.key };
	} catch {
		return null;
	}
}

async function listAllReminders(DataBase) {
	if (!DataBase?.ZiData) return [];
	const rows = await DataBase.ZiData.find({ type: REMINDER_TYPE });
	return (rows || []).map(parseReminderRow).filter(Boolean);
}

async function listReminders(DataBase, userId) {
	const all = await listAllReminders(DataBase);
	return all
		.filter((r) => String(r.userId) === String(userId))
		.sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
}

// reason: invalid_minutes | invalid_content | limit_reached | no_db
async function createReminder(DataBase, { userId, guildId, channelId, content, minutes, now = new Date() }) {
	if (!DataBase?.ZiData || !userId) return { ok: false, reason: "no_db" };
	const mins = parseDurationMinutes(minutes);
	if (mins === null) return { ok: false, reason: "invalid_minutes", min: MIN_MINUTES, max: MAX_MINUTES };
	const text = String(content ?? "").trim();
	if (!text || text.length > MAX_CONTENT_LENGTH) {
		return { ok: false, reason: "invalid_content", maxLength: MAX_CONTENT_LENGTH };
	}
	const existing = await listReminders(DataBase, userId);
	if (existing.length >= MAX_PER_USER) return { ok: false, reason: "limit_reached", max: MAX_PER_USER };

	const createdAt = now instanceof Date ? now : new Date(now);
	const dueAt = new Date(createdAt.getTime() + mins * 60 * 1000);
	const key = `${userId}:${createdAt.getTime()}:${Math.random().toString(36).slice(2, 8)}`;
	const reminder = {
		id: key,
		key,
		userId: String(userId),
		guildId: guildId ? String(guildId) : null,
		channelId: channelId ? String(channelId) : null,
		content: text,
		dueAt: dueAt.toISOString(),
		createdAt: createdAt.toISOString(),
		retries: 0,
	};
	await DataBase.ZiData.create({ type: REMINDER_TYPE, key, value: JSON.stringify(reminder) });
	return { ok: true, reminder, minutes: mins };
}

// Hủy theo key đầy đủ, chỉ chủ nhắc việc mới hủy được.
// reason: not_found | not_owner | no_db
async function cancelReminder(DataBase, userId, key) {
	if (!DataBase?.ZiData || !userId || !key) return { ok: false, reason: "no_db" };
	const row = await DataBase.ZiData.findOne({ type: REMINDER_TYPE, key: String(key) });
	const reminder = parseReminderRow(row);
	if (!reminder) return { ok: false, reason: "not_found" };
	if (String(reminder.userId) !== String(userId)) return { ok: false, reason: "not_owner" };
	const deleted = await DataBase.ZiData.deleteOne({ type: REMINDER_TYPE, key: String(key) });
	if (!deleted?.deletedCount) return { ok: false, reason: "not_found" };
	return { ok: true, reminder };
}

async function dueReminders(DataBase, now = new Date()) {
	const at = (now instanceof Date ? now : new Date(now)).getTime();
	const all = await listAllReminders(DataBase);
	return all
		.filter((r) => new Date(r.dueAt).getTime() <= at)
		.sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
}

// Nhận một nhắc việc để gửi: xóa trước, ai xóa được mới được gửi.
// Trả true nếu lượt này giành được quyền gửi.
async function claimReminder(DataBase, key) {
	if (!DataBase?.ZiData || !key) return false;
	const deleted = await DataBase.ZiData.deleteOne({ type: REMINDER_TYPE, key: String(key) });
	return Boolean(deleted?.deletedCount);
}

// Gửi thất bại: hẹn lại +5 phút nếu chưa quá số lần thử.
async function requeueReminder(DataBase, reminder, now = new Date()) {
	if (!DataBase?.ZiData || !reminder?.key) return false;
	const retries = Math.floor(Number(reminder.retries) || 0) + 1;
	if (retries > MAX_RETRIES) return false;
	const at = now instanceof Date ? now : new Date(now);
	const next = {
		...reminder,
		retries,
		dueAt: new Date(at.getTime() + RETRY_DELAY_MS).toISOString(),
	};
	delete next.key;
	await DataBase.ZiData.create({ type: REMINDER_TYPE, key: reminder.key, value: JSON.stringify(next) });
	return true;
}

module.exports = {
	REMINDER_TYPE,
	MIN_MINUTES,
	MAX_MINUTES,
	MAX_PER_USER,
	MAX_CONTENT_LENGTH,
	MAX_RETRIES,
	parseDurationMinutes,
	parseReminderRow,
	listReminders,
	createReminder,
	cancelReminder,
	dueReminders,
	claimReminder,
	requeueReminder,
};
