// Cosmicstar v3.0 đợt 4: mục help "Săn thú & xã hội" — liệt kê lệnh game
// v3.0 kèm alias prefix cs. Nội dung tĩnh tự viết, dùng ở S_Help.
const GAME_HELP_LINES = [
	"# 🦁 Săn thú & xã hội",
	"Prefix mặc định là `cs ` (vd `cs hunt`), lệnh nào có slash thì dùng `/tênlệnh` cũng được.",
	"",
	"## 🏹 Săn thú & vườn thú",
	"`cs hunt` — đi săn thú (200 Sao/lần, không cooldown, cấp cao rẻ hơn chút)",
	"`cs zoo` — xem vườn thú, lọc theo bậc hiếm",
	"`cs sell` — bán thú lấy Sao",
	"`cs thongtin <loài>` (alias `loai`) — thẻ thông tin loài, gõ không dấu cũng được",
	"`cs lootbox` — mở hộp quà sao (có cơ hội ra vũ khí/mảnh vũ khí)",
	"`cs pray` (alias `caumay`) — cầu may mắn cho mình hoặc bạn bè",
	"`cs doithu` (alias `doimanh`) — đổi thú thừa thành mảnh Tinh Tú",
	"`cs thucung` (alias `bandonghanh`) — thú cưng đồng hành có tên riêng",
	"",
	"## ⚔️ Battle & đội hình",
	"`cs battle` — đánh máy kiếm Sao/XP, đối thủ ghép xứng tầm đội",
	"`cs doihinh` (alias `team`) — tự chọn đội tối đa 3 loài, đeo vũ khí, đổi mảnh lấy vũ khí",
	"",
	"## ✨ Sao & cửa hàng",
	"`cs sao` (alias `bal`) — xem số dư Sao, cấp, điểm Tinh Tú",
	"`cs daily` — điểm danh nhận Sao, chuỗi ngày càng dài thưởng càng to",
	"`cs homnay` (alias `today`) — danh sách việc hôm nay và tiến trình",
	"`cs shop` (alias `cuahang`) — mua danh hiệu, màu tên, khung hồ sơ, nhẫn",
	"`cs tui` (alias `balo`) — túi đồ và đeo/tháo đồ trang trí",
	"`cs xoso` (alias `lottery`) — xổ số hằng ngày, quỹ chung",
	"`cs quests` — nhiệm vụ ngày/tuần nhận thưởng",
	"`cs leaderboard` — bảng xếp hạng Sao, điểm Tinh Tú, đua tuần, chuỗi săn",
	"",
	"## 💞 Xã hội",
	"`cs tuongtac` — ôm, xoa đầu, bắt tay, ghép đôi, bói vui (alias thẳng: `cs om`, `cs xoa`, `cs batay`, `cs ghepdoi`, `cs boi`)",
	"`cs ketduyen` (alias `ketdoi`) — cầu hôn, kết duyên, ly hôn",
	"`cs trade @bạn` (alias `traodoi`) — trao đổi thú/Sao hai chiều, cả hai xác nhận mới trao",
	"`cs giveanimal` — tặng thú hoặc Sao cho bạn bè",
	"",
	"🎉 Dịp lễ (Tết, Trung Thu, Giáng Sinh) săn thú có cơ hội gặp thú mùa lễ và nhận lì xì Sao.",
	"🧮 Dùng lệnh game nhanh bất thường sẽ bị hỏi một phép tính nhỏ để chống farm — người chơi bình thường không gặp đâu.",
];

function gameHelpText() {
	return GAME_HELP_LINES.join("\n");
}

module.exports = { GAME_HELP_LINES, gameHelpText };
