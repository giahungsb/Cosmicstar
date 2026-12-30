// Cosmicstar: hệ giao diện dùng chung cho các lệnh game (hunt/zoo/battle/sao).
// Một nguồn sự thật cho màu/nhãn/icon bậc hiếm, lấy từ data/animals.json.
const animals = require("../data/animals.json");

const RARITY_ORDER = ["common", "uncommon", "rare", "epic", "legendary", "mythical"];

// Icon + số sao hiển thị + điểm Tinh Tú trọn đời cho mỗi lần bắt được.
// Điểm Tinh Tú chỉ để sưu tập/khoe, không quy đổi ra Star nên không đụng kinh tế.
const RARITY_META = {
	common: { icon: "⚪", stars: 1, points: 1 },
	uncommon: { icon: "🟢", stars: 2, points: 5 },
	rare: { icon: "🔵", stars: 3, points: 25 },
	epic: { icon: "🟣", stars: 4, points: 150 },
	legendary: { icon: "🟡", stars: 5, points: 1000 },
	mythical: { icon: "🌌", stars: 6, points: 5000 },
	// Thú mùa lễ (đợt 4): điểm sưu tập ngang Hiếm, giá bán vẫn thấp.
	seasonal: { icon: "🎉", stars: 3, points: 25, label: "Thú mùa lễ", color: "#E67E22" },
};

function rarityMeta(rarity) {
	const base = animals.rarities[rarity] || {};
	const meta = RARITY_META[rarity] || RARITY_META.common;
	return {
		label: base.label || meta.label || rarity,
		color: base.color || meta.color || "#95A5A6",
		icon: meta.icon,
		stars: "★".repeat(meta.stars) + "☆".repeat(6 - meta.stars),
		points: meta.points,
	};
}

function starPointsFor(rarity, isShiny) {
	const points = rarityMeta(rarity).points;
	return isShiny ? points * 5 : points;
}

// Thanh tiến trình dạng khối, vd ▰▰▰▱▱▱▱▱▱▱
function progressBar(current, max, size = 10) {
	if (!max || max <= 0) return "▱".repeat(size);
	const filled = Math.max(0, Math.min(size, Math.round((current / max) * size)));
	return "▰".repeat(filled) + "▱".repeat(size - filled);
}

// XP trong cấp hiện tại: ZiRank dùng ngưỡng level*50+1 cho mỗi cấp.
function xpProgress(level, xp) {
	const threshold = (level || 1) * 50 + 1;
	const current = Math.max(0, Math.min(xp || 0, threshold));
	return { current, threshold, bar: progressBar(current, threshold) };
}

function fmt(n) {
	return (n || 0).toLocaleString("vi-VN");
}

// Câu chữ Cosmicstar tự viết theo bậc hiếm, hiện dưới kết quả hunt.
const HUNT_FLAVOR = {
	common: [
		"Một người bạn nhỏ ghé thăm vườn sao.",
		"Nhỏ nhắn thôi, nhưng là của mình.",
		"Bầu trời đêm nay hiền hòa lạ.",
		"Thêm một mảnh ghép cho bộ sưu tập.",
	],
	uncommon: [
		"Khá hiếm đấy, tay săn đang lên!",
		"Vệt sao vừa chạm ngõ nhà mình.",
		"Không phải ngày nào cũng gặp đâu.",
	],
	rare: [
		"Vệt sao mờ hóa thành điều kỳ diệu!",
		"Cả bầu trời như nín thở một nhịp.",
		"Đây là khoảnh khắc đáng khoe nè!",
	],
	epic: [
		"Vệt sao sáng rực — sử thi là đây!",
		"Ngân hà vừa gửi tặng một huyền thoại nhỏ.",
		"Tim đập nhanh hơn cả sao băng!",
	],
	legendary: [
		"HUYỀN THOẠI XUẤT HIỆN! Cả server phải biết chuyện này!",
		"Một nghìn lần săn mới có một lần như thế này!",
		"Vương miện của bầu trời đêm đã tìm thấy chủ nhân!",
	],
	mythical: [
		"THẦN THOẠI!!! Orion cũng phải ngoái nhìn!",
		"Điều không tưởng vừa xảy ra ngay trước mắt!",
		"Câu chuyện này sẽ được kể lại rất lâu sau này!",
	],
};

function huntFlavor(rarity) {
	const lines = HUNT_FLAVOR[rarity] || HUNT_FLAVOR.common;
	return lines[Math.floor(Math.random() * lines.length)];
}

const BRAND_FOOTER = "Cosmicstar ✨ Săn thú dưới bầu trời sao";

module.exports = {
	RARITY_ORDER,
	rarityMeta,
	starPointsFor,
	progressBar,
	xpProgress,
	fmt,
	huntFlavor,
	BRAND_FOOTER,
};
