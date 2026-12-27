// Cosmicstar: mốc ngày theo giờ Việt Nam (UTC+7, không có DST).
// Dùng chung cho checklist hôm nay, đổi quest 1 lần/ngày, ghép đôi theo ngày.
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function vnDateKey(date) {
	const d = date instanceof Date ? date : new Date(date);
	if (Number.isNaN(d.getTime())) return null;
	const shifted = new Date(d.getTime() + VN_OFFSET_MS);
	const y = shifted.getUTCFullYear();
	const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
	const day = String(shifted.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

function isSameVnDay(a, b) {
	if (!a || !b) return false;
	return vnDateKey(a) === vnDateKey(b);
}

// Thời điểm 00:00 giờ VN của ngày chứa `date`, trả về Date (UTC thật).
function startOfVnDay(date) {
	const d = date instanceof Date ? date : new Date(date);
	const shifted = new Date(d.getTime() + VN_OFFSET_MS);
	shifted.setUTCHours(0, 0, 0, 0);
	return new Date(shifted.getTime() - VN_OFFSET_MS);
}

module.exports = { VN_OFFSET_MS, vnDateKey, isSameVnDay, startOfVnDay };
