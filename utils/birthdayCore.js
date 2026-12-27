// Cosmicstar v3.1 (nhóm A): sinh nhật thành viên — học ý tưởng từ
// Testify (MIT) / TitanBot (MIT), code viết mới nguyên bản.
//
// ZiUser.birthday lưu "MM-DD" (không lưu năm sinh — riêng tư, bot chỉ
// cần ngày/tháng để chúc). Mọi mốc ngày tính theo giờ Việt Nam qua
// utils/vnTime.js. Sinh nhật 29/02: năm không nhuận chúc vào 28/02.
const { vnDateKey } = require("./vnTime.js");

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; // tháng 2 cho phép 29

function isValidMonthDay(month, day) {
	return (
		Number.isInteger(month) &&
		Number.isInteger(day) &&
		month >= 1 &&
		month <= 12 &&
		day >= 1 &&
		day <= DAYS_IN_MONTH[month - 1]
	);
}

function toStored(month, day) {
	return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// Nhận "DD/MM", "DD-MM", "DD/MM/YYYY" (năm bị bỏ qua, không lưu) từ
// người dùng. Trả { ok, stored: "MM-DD", month, day } hoặc { ok: false }.
function parseBirthdayInput(input) {
	const text = String(input ?? "").trim();
	const match = text.match(/^(\d{1,2})[/\-.](\d{1,2})(?:[/\-.]\d{2,4})?$/);
	if (!match) return { ok: false, reason: "invalid_format" };
	const day = Number(match[1]);
	const month = Number(match[2]);
	if (!isValidMonthDay(month, day)) return { ok: false, reason: "invalid_date" };
	return { ok: true, stored: toStored(month, day), month, day };
}

// Parse giá trị đã lưu "MM-DD". Trả { month, day } hoặc null.
function parseStoredBirthday(stored) {
	const match = String(stored ?? "").match(/^(\d{2})-(\d{2})$/);
	if (!match) return null;
	const month = Number(match[1]);
	const day = Number(match[2]);
	if (!isValidMonthDay(month, day)) return null;
	return { month, day };
}

function formatBirthday(stored) {
	const parsed = parseStoredBirthday(stored);
	if (!parsed) return null;
	return `${String(parsed.day).padStart(2, "0")}/${String(parsed.month).padStart(2, "0")}`;
}

function isLeapYear(year) {
	return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

// Ngày chúc trong một năm cụ thể (29/02 -> 28/02 khi năm không nhuận).
function celebrationDate(year, month, day) {
	if (month === 2 && day === 29 && !isLeapYear(year)) return { year, month: 2, day: 28 };
	return { year, month, day };
}

function dateKeyOf({ year, month, day }) {
	return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function daysBetweenKeys(fromKey, toKey) {
	const from = Date.parse(`${fromKey}T00:00:00Z`);
	const to = Date.parse(`${toKey}T00:00:00Z`);
	return Math.round((to - from) / 86400000);
}

// Sinh nhật sắp tới (theo giờ VN) kể từ `now`.
// Trả { dateKey: "YYYY-MM-DD", daysUntil, isToday } hoặc null.
function nextBirthday(stored, now = new Date()) {
	const parsed = parseStoredBirthday(stored);
	if (!parsed) return null;
	const todayKey = vnDateKey(now);
	if (!todayKey) return null;
	const thisYear = Number(todayKey.slice(0, 4));
	let candidate = celebrationDate(thisYear, parsed.month, parsed.day);
	let candidateKey = dateKeyOf(candidate);
	if (candidateKey < todayKey) {
		candidate = celebrationDate(thisYear + 1, parsed.month, parsed.day);
		candidateKey = dateKeyOf(candidate);
	}
	const daysUntil = daysBetweenKeys(todayKey, candidateKey);
	return { dateKey: candidateKey, daysUntil, isToday: daysUntil === 0 };
}

function isBirthdayToday(stored, now = new Date()) {
	return nextBirthday(stored, now)?.isToday === true;
}

// Cấu hình kênh chúc lưu ở ZiGuild.birthdayChannel (JSON):
// { channelId, roleId } — roleId là role sinh nhật tặng trong ngày (tùy chọn).
function parseBirthdayConfig(raw) {
	let value = raw;
	if (typeof value === "string") {
		if (!value.trim()) return { channelId: null, roleId: null };
		try {
			value = JSON.parse(value);
		} catch {
			// Chuỗi không phải JSON: coi như channelId thuần (tương thích ngược).
			return { channelId: /^\d{5,25}$/.test(value.trim()) ? value.trim() : null, roleId: null };
		}
	}
	if (!value || typeof value !== "object" || Array.isArray(value)) return { channelId: null, roleId: null };
	const channelId = /^\d{5,25}$/.test(String(value.channelId ?? "")) ? String(value.channelId) : null;
	const roleId = /^\d{5,25}$/.test(String(value.roleId ?? "")) ? String(value.roleId) : null;
	return { channelId, roleId };
}

module.exports = {
	parseBirthdayInput,
	parseStoredBirthday,
	formatBirthday,
	nextBirthday,
	isBirthdayToday,
	parseBirthdayConfig,
	isValidMonthDay,
};
