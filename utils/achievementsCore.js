// Cosmicstar v3.4.0 (đợt B): thành tựu/huy hiệu suy ra thuần túy từ hồ
// sơ ZiUser sẵn có (không cần cột riêng, không ghi DB): mỗi thành tựu
// là một mốc trên một chỉ số đã theo dõi (tổng thú, chuỗi điểm danh,
// cấp độ, điểm Tinh Tú, chuỗi săn, số dư...) cộng ba chỉ số mới của
// đợt này (số lần rút quẻ, số câu đố đúng, số ca đi làm).
// Đợt tích hợp nối vào profile bằng summarizeAchievements() /
// achievementBadgeLine() — hai hàm thuần, nhận thẳng object hồ sơ.

// Chỉ số đọc từ hồ sơ: luôn ép về số nguyên không âm, hồ sơ thiếu
// trường (người chơi cũ) coi như 0. Chuỗi kỷ lục lấy max với chuỗi
// hiện tại để hồ sơ cũ chưa có cột kỷ lục vẫn tính đúng.
function num(value) {
	const n = Math.floor(Number(value) || 0);
	return n > 0 ? n : 0;
}

const METRICS = {
	totalAnimals: { label: "thú đã săn", unit: "con", get: (u) => num(u?.totalAnimals) },
	bestDailyStreak: {
		label: "chuỗi điểm danh kỷ lục",
		unit: "ngày",
		get: (u) => Math.max(num(u?.bestDailyStreak), num(u?.dailyStreak)),
	},
	level: { label: "cấp độ", unit: "cấp", get: (u) => Math.max(1, num(u?.level) || 1) },
	starPoints: { label: "điểm Tinh Tú", unit: "điểm", get: (u) => num(u?.starPoints) },
	bestHuntStreak: {
		label: "chuỗi săn kỷ lục",
		unit: "lần liên tiếp",
		get: (u) => Math.max(num(u?.bestHuntStreak), num(u?.huntStreak)),
	},
	balance: {
		label: "tổng số dư (ví + ngân hàng)",
		unit: "Star ✨",
		get: (u) => num(u?.coin) + num(u?.bankCoin),
	},
	battleWins: { label: "trận thắng", unit: "trận", get: (u) => num(u?.battleStats?.wins) },
	fortuneCount: { label: "lần rút quẻ", unit: "lần", get: (u) => num(u?.fortuneCount) },
	quizCorrect: { label: "câu đố vui trả lời đúng", unit: "câu", get: (u) => num(u?.quizCorrect) },
	workCount: { label: "ca đi làm", unit: "ca", get: (u) => num(u?.workCount) },
};

// 16 thành tựu. description viết nguyên bản, hiện kèm tiến trình.
const ACHIEVEMENTS = [
	{ id: "hunt-10", icon: "🐾", name: "Bước chân đầu tiên", metric: "totalAnimals", target: 10, description: "Săn được 10 con thú đầu tiên dưới bầu trời đêm." },
	{ id: "hunt-100", icon: "🦁", name: "Thợ săn dày dạn", metric: "totalAnimals", target: 100, description: "Săn tổng cộng 100 con thú." },
	{ id: "hunt-1000", icon: "👑", name: "Huyền thoại săn thú", metric: "totalAnimals", target: 1000, description: "Săn tổng cộng 1.000 con thú — cả server phải ngả mũ." },
	{ id: "daily-7", icon: "🔥", name: "Một tuần không nghỉ", metric: "bestDailyStreak", target: 7, description: "Điểm danh 7 ngày liên tục." },
	{ id: "daily-30", icon: "🏆", name: "Bền bỉ cả tháng", metric: "bestDailyStreak", target: 30, description: "Điểm danh 30 ngày liên tục." },
	{ id: "level-5", icon: "📈", name: "Đang lên tay", metric: "level", target: 5, description: "Đạt cấp độ 5." },
	{ id: "level-20", icon: "🚀", name: "Ngôi vị kỳ cựu", metric: "level", target: 20, description: "Đạt cấp độ 20." },
	{ id: "starpoints-1000", icon: "🌟", name: "Sưu tập ánh sáng", metric: "starPoints", target: 1000, description: "Tích lũy 1.000 điểm Tinh Tú." },
	{ id: "starpoints-10000", icon: "🌌", name: "Chủ nhân ngân hà", metric: "starPoints", target: 10000, description: "Tích lũy 10.000 điểm Tinh Tú." },
	{ id: "huntstreak-10", icon: "🏹", name: "Chuỗi săn rực lửa", metric: "bestHuntStreak", target: 10, description: "Giữ chuỗi săn 10 lần liên tiếp." },
	{ id: "balance-10000", icon: "💰", name: "Ví bắt đầu nặng", metric: "balance", target: 10000, description: "Tổng số dư ví và ngân hàng đạt 10.000 Star ✨." },
	{ id: "balance-100000", icon: "🏦", name: "Đại gia bầu trời đêm", metric: "balance", target: 100000, description: "Tổng số dư ví và ngân hàng đạt 100.000 Star ✨." },
	{ id: "battle-25", icon: "⚔️", name: "Chiến binh bất bại", metric: "battleWins", target: 25, description: "Thắng 25 trận đấu thú." },
	{ id: "fortune-30", icon: "🧧", name: "Người bạn của vận may", metric: "fortuneCount", target: 30, description: "Rút quẻ tổng cộng 30 lần." },
	{ id: "quiz-10", icon: "🧠", name: "Bộ óc nhanh nhạy", metric: "quizCorrect", target: 10, description: "Trả lời đúng 10 câu đố vui hằng ngày." },
	{ id: "work-50", icon: "💼", name: "Lao động vinh quang", metric: "workCount", target: 50, description: "Hoàn thành 50 ca đi làm." },
];

// Tính trạng thái mọi thành tựu từ hồ sơ: mỗi mục kèm current/target,
// unlocked và progress (0..1) để tầng hiển thị vẽ thanh tiến trình.
function computeAchievements(userDB) {
	return ACHIEVEMENTS.map((def) => {
		const metric = METRICS[def.metric];
		const current = metric ? metric.get(userDB) : 0;
		return {
			...def,
			metricLabel: metric?.label || def.metric,
			unit: metric?.unit || "",
			current,
			unlocked: current >= def.target,
			progress: def.target > 0 ? Math.min(1, current / def.target) : 1,
		};
	});
}

// Tóm tắt cho profile/lệnh thanhtuu: số đã đạt, danh sách đã đạt/chưa
// đạt và thành tựu chưa đạt gần nhất (tiến trình cao nhất) để gợi ý mục
// tiêu tiếp theo.
function summarizeAchievements(userDB) {
	const all = computeAchievements(userDB);
	const unlocked = all.filter((a) => a.unlocked);
	const locked = all.filter((a) => !a.unlocked);
	const next = locked.length ? [...locked].sort((a, b) => b.progress - a.progress)[0] : null;
	return {
		total: all.length,
		unlockedCount: unlocked.length,
		all,
		unlocked,
		locked,
		next,
	};
}

// Dòng huy hiệu gọn cho profile: icon các thành tựu đã đạt (tối đa
// maxIcons, thừa thì ghi "+N"), chưa có thành tựu nào trả chuỗi rỗng
// để profile tự quyết định ẩn/hiện.
function achievementBadgeLine(userDB, maxIcons = 8) {
	const { unlocked } = summarizeAchievements(userDB);
	if (!unlocked.length) return "";
	const icons = unlocked.slice(0, maxIcons).map((a) => a.icon);
	const extra = unlocked.length - icons.length;
	return icons.join(" ") + (extra > 0 ? ` +${extra}` : "");
}

module.exports = {
	METRICS,
	ACHIEVEMENTS,
	computeAchievements,
	summarizeAchievements,
	achievementBadgeLine,
};
