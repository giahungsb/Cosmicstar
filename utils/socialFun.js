// Cosmicstar v3.0: tương tác xã hội vui — câu chữ tự viết 100%,
// không ảnh/GIF ngoài. Thuần hiển thị, không đụng kinh tế Star.
const { vnDateKey } = require("./vnTime.js");

const SOCIAL_LINES = {
	om: [
		"{from} dang tay ôm {to} một cái thật chặt, ấm như nắng sớm trong vườn sao.",
		"{from} gửi tới {to} một cái ôm mềm như mây, kèm lời chúc ngày lành.",
		"Một cái ôm bất ngờ từ {from} hạ cánh xuống vai {to}.",
		"{from} ôm {to} và thì thầm: có mệt thì nghỉ một chút nha.",
		"Dưới bầu trời sao, {from} ôm {to} như ôm cả một chòm sao nhỏ.",
	],
	xoa: [
		"{from} xoa đầu {to} nhẹ nhàng: ngoan lắm, hôm nay giỏi rồi.",
		"{from} vỗ vỗ đầu {to} hai cái, tóc rối lên một chút nhưng vui.",
		"Một bàn tay ấm của {from} xoa đầu {to}, mọi mệt mỏi tan đi nửa phần.",
		"{from} xoa đầu {to} như xoa một ngôi sao nhỏ đang buồn ngủ.",
	],
	batay: [
		"{from} và {to} bắt tay nhau thật chặt — giao kèo dưới sao đã thành!",
		"{from} chìa tay, {to} nắm lấy: đồng đội vườn sao chính thức kết nạp.",
		"Một cái bắt tay đầy tin tưởng giữa {from} và {to}.",
		"{from} bắt tay {to}, hai ngôi sao cùng sáng một nhịp.",
	],
};

const BOI_ANSWERS = [
	"Các ngôi sao gật đầu: khả năng cao là có đấy.",
	"Bầu trời đêm trong trẻo — dấu hiệu tốt, cứ tiến lên.",
	"Vệt sao vừa lướt qua nói: chờ thêm một chút nữa.",
	"Câu trả lời đang ẩn sau đám mây, mai hỏi lại rõ hơn.",
	"Orion mỉm cười: điều bạn mong đang tới gần hơn bạn nghĩ.",
	"Gió đêm thì thầm: không hẳn đâu, cân nhắc lại nhé.",
	"Chòm sao hộ mệnh bảo: tự tin lên, bạn làm được.",
	"Một ngôi sao nhỏ nháy mắt: thử đi, đừng sợ.",
	"Trăng đêm nay hơi mờ — chuyện này chưa nên quyết vội.",
	"Cả ngân hà đồng thanh: đúng hướng rồi đó!",
	"Sao băng vừa rơi ngược: e là chưa phải lúc.",
	"Lời tiên tri dưới sao: kết quả sẽ làm bạn bất ngờ theo hướng tốt.",
];

function pickLine(lines, rng = Math.random) {
	return lines[Math.floor(rng() * lines.length)];
}

function socialLine(action, fromName, toName, rng = Math.random) {
	const lines = SOCIAL_LINES[action] || SOCIAL_LINES.om;
	return pickLine(lines, rng).replaceAll("{from}", `**${fromName}**`).replaceAll("{to}", `**${toName}**`);
}

function boiAnswer(rng = Math.random) {
	return pickLine(BOI_ANSWERS, rng);
}

// % ghép đôi ổn định theo cặp (không phân biệt thứ tự) + ngày giờ VN:
// cùng một cặp trong cùng một ngày luôn ra cùng một con số.
function shipPercent(idA, idB, now = new Date()) {
	const [first, second] = [String(idA), String(idB)].sort();
	const seed = `${first}|${second}|${vnDateKey(now)}`;
	let hash = 0;
	for (let i = 0; i < seed.length; i++) {
		hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
	}
	return hash % 101;
}

function shipVerdict(percent) {
	if (percent >= 90) return "Định mệnh dưới sao! Hai ngôi sao này sinh ra để sáng cùng nhau.";
	if (percent >= 70) return "Rất hợp! Bầu trời đêm đang tác hợp cho hai bạn.";
	if (percent >= 50) return "Có duyên đấy, chăm chút thêm là sáng rực.";
	if (percent >= 30) return "Hơi lệch nhịp một chút, nhưng sao nào chẳng cần thời gian.";
	return "Hai quỹ đạo còn xa nhau... biết đâu mai lại khác?";
}

module.exports = { SOCIAL_LINES, BOI_ANSWERS, socialLine, boiAnswer, shipPercent, shipVerdict };
