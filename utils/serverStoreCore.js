// Cosmicstar v3.4.0 (đợt C): lưu trữ dùng chung cho tính năng server
// (cửa hàng role, xác minh, antinuke, poll, góp ý).
//
// Vì sao ZiData chứ không thêm field vào ZiGuild: ZiGuild có whitelist
// field ở startup/prismaDB.js + schema Prisma (sqlite/mongo), thêm field
// mới phải sửa cả ba nơi và migrate. ZiData (type/key/value JSON) là
// pattern bền qua restart đã dùng cho starboard/lottery/reminder/
// announcement nên đợt C lưu mọi cấu hình/trạng thái theo server ở đây:
//   type="roleshop"         key="<guildId>"            gian hàng role
//   type="verifyconfig"     key="<guildId>"            cấu hình xác minh
//   type="antinukeconfig"   key="<guildId>"            cấu hình antinuke
//   type="suggestionconfig" key="<guildId>"            kênh góp ý
//   type="poll"             key="<guildId>:<pollId>"   một bình chọn
//   type="suggestion"       key="<guildId>:<id>"       một góp ý
// Đợt tích hợp muốn chuyển sang field ZiGuild thì chỉ cần đổi lớp này.

const ID_PATTERN = /^\d{5,25}$/;

function isId(value) {
	return ID_PATTERN.test(String(value ?? ""));
}

// ID ngắn cho poll/góp ý (đi trong customId nút bấm, tối đa 100 ký tự).
function makeShortId(rng = Math.random) {
	const part = () => Math.floor(rng() * 36 ** 4).toString(36).padStart(4, "0");
	return `${part()}${part()}`;
}

function parseJsonValue(raw) {
	if (raw == null) return null;
	if (typeof raw === "object") return raw;
	if (typeof raw !== "string" || !raw.trim()) return null;
	try {
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === "object" ? parsed : null;
	} catch {
		return null;
	}
}

async function getJson(DataBase, type, key) {
	if (!DataBase?.ZiData) return null;
	const row = await DataBase.ZiData.findOne({ type, key: String(key) });
	return parseJsonValue(row?.value);
}

async function setJson(DataBase, type, key, value) {
	if (!DataBase?.ZiData) return null;
	return DataBase.ZiData.findOneAndUpdate(
		{ type, key: String(key) },
		{ $set: { type, key: String(key), value: JSON.stringify(value) } },
		{ new: true, upsert: true },
	);
}

async function deleteJson(DataBase, type, key) {
	if (!DataBase?.ZiData) return false;
	const result = await DataBase.ZiData.deleteOne({ type, key: String(key) });
	return Boolean(result?.deletedCount ?? result);
}

// Liệt kê mọi bản ghi của một type (vd danh sách poll/góp ý của server).
// Lọc theo guild ở tầng gọi bằng tiền tố key "<guildId>:".
async function listJson(DataBase, type) {
	if (!DataBase?.ZiData) return [];
	const rows = (await DataBase.ZiData.find({ type })) || [];
	return rows
		.map((row) => ({ key: String(row.key), value: parseJsonValue(row.value) }))
		.filter((entry) => entry.value);
}

// Làm sạch chữ người dùng nhập trước khi đưa vào embed/nút: bỏ mention
// ping hàng loạt, cắt độ dài. Embed không ping nhưng content thì có,
// nên vẫn chặn từ gốc cho chắc.
function sanitizeText(input, maxLength = 200) {
	return String(input ?? "")
		.replace(/@(everyone|here)/gi, "@\u200b$1")
		.replace(/<@[!&]?\d+>/g, "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, maxLength);
}

// Emoji cho nút bấm: nhận emoji tùy chỉnh <:ten:id>/<a:ten:id> hoặc một
// emoji unicode. Không chắc chắn thì trả null (nút không emoji vẫn đẹp,
// còn emoji sai định dạng làm Discord từ chối cả tin nhắn).
function parseEmoji(input) {
	const text = String(input ?? "").trim();
	if (!text) return null;
	if (/^<a?:[A-Za-z0-9_]{2,32}:\d{5,25}>$/.test(text)) return text;
	const match = text.match(/^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?)*$/u);
	return match ? text : null;
}

function fmtNum(value) {
	return Math.floor(Number(value) || 0).toLocaleString("vi-VN");
}

module.exports = {
	ID_PATTERN,
	isId,
	makeShortId,
	parseJsonValue,
	getJson,
	setJson,
	deleteJson,
	listJson,
	sanitizeText,
	parseEmoji,
	fmtNum,
};
