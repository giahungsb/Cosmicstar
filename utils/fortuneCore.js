// Cosmicstar v3.4.0 (đợt B): rút quẻ hằng ngày — nội dung viết nguyên bản.
// Mỗi người 1 quẻ/ngày theo giờ Việt Nam. Cột lastFortuneDay lưu chuỗi
// ngày "YYYY-MM-DD" (không lưu Date) để matcher so sánh chuỗi chạy đúng
// trên mọi backend (Prisma/SQLite/LocalDB JSON) — tránh bệnh ép kiểu
// ngày của v3.2.2. Chống nhận lặp ba lớp: mutex theo người dùng trong
// tiến trình + findOneAndUpdate có điều kiện lastFortuneDay != hôm nay
// + nhánh race đọc lại hồ sơ trước khi kết luận.
const { ensureStarterGrant } = require("./starterGrant.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");
const { vnDateKey, startOfVnDay } = require("./vnTime.js");

// Bậc quẻ + khoảng thưởng Star ✨. Kỳ vọng mỗi ngày khoảng
// 0,75*100 + 0,245*300 + 0,005*2000 ≈ 159 Star — khiêm tốn so với
// điểm danh (500 + cấp độ*50) và săn thú (tốn 200/lần).
const FORTUNE_TIERS = {
	thuong: { label: "Quẻ Thường", icon: "🌙", color: "#95A5A6", min: 50, max: 150, chance: 0.75 },
	tot: { label: "Quẻ Tốt", icon: "🌟", color: "#2ECC71", min: 200, max: 400, chance: 0.245 },
	thanthoai: { label: "Quẻ Thần thoại", icon: "🌌", color: "#9B59B6", min: 2000, max: 2000, chance: 0.005 },
};

// 18 quẻ viết sẵn: 9 Thường, 7 Tốt, 2 Thần thoại.
const FORTUNES = [
	// --- Quẻ Thường ---
	{ id: "thuong-1", tier: "thuong", title: "Gió nhẹ qua hiên", text: "Hôm nay mọi việc trôi chậm mà chắc. Cứ thong thả, đừng vội vàng tranh phần hơn." },
	{ id: "thuong-2", tier: "thuong", title: "Chén trà còn ấm", text: "Một cuộc trò chuyện nhỏ sẽ làm ngày của bạn dễ chịu hơn hẳn. Nhắn cho người bạn lâu chưa hỏi thăm đi." },
	{ id: "thuong-3", tier: "thuong", title: "Mây mỏng che trăng", text: "Có chuyện chưa rõ ràng, nhưng chưa cần quyết ngay. Ngủ một giấc, mai nhìn lại sẽ sáng hơn." },
	{ id: "thuong-4", tier: "thuong", title: "Bước chân đều nhịp", text: "Không có biến cố lớn, chỉ có việc nhỏ làm đều tay. Hoàn thành một việc dang dở là đủ vui rồi." },
	{ id: "thuong-5", tier: "thuong", title: "Hạt mầm trong đất", text: "Điều bạn gieo hôm nay chưa thấy kết quả ngay đâu, nhưng đất đang giữ hộ bạn đấy." },
	{ id: "thuong-6", tier: "thuong", title: "Đèn đường đầu ngõ", text: "Đi đâu cũng nhớ mang theo sự bình tĩnh. Đường quen thuộc hôm nay có một niềm vui nhỏ chờ sẵn." },
	{ id: "thuong-7", tier: "thuong", title: "Sóng lăn tăn mặt hồ", text: "Tâm trạng hơi gợn một chút rồi sẽ phẳng lại. Uống đủ nước, hít thở sâu, mọi thứ ổn thôi." },
	{ id: "thuong-8", tier: "thuong", title: "Cuốn sổ còn trang trống", text: "Hợp để bắt đầu ghi chép một kế hoạch mới. Viết ra được là đã đi nửa đường rồi." },
	{ id: "thuong-9", tier: "thuong", title: "Chim sẻ ghé sân", text: "Tin vui đến từ chuyện rất nhỏ: một món ngon, một lời khen, hay một giấc ngủ ngon." },
	// --- Quẻ Tốt ---
	{ id: "tot-1", tier: "tot", title: "Nắng sớm đầy sân", text: "Vận may đang đứng về phía bạn. Việc khó cứ mạnh dạn bắt tay, hôm nay tay bạn mát lắm." },
	{ id: "tot-2", tier: "tot", title: "Dòng suối gặp mưa", text: "Tài lộc có dấu hiệu khởi sắc. Một khoản nhỏ bất ngờ có thể ghé thăm ví của bạn." },
	{ id: "tot-3", tier: "tot", title: "Cánh diều gặp gió", text: "Ý tưởng của bạn được người khác ủng hộ. Đừng ngại trình bày, gió đang thổi đúng chiều." },
	{ id: "tot-4", tier: "tot", title: "Hoa nở đúng mùa", text: "Chuyện tình cảm và bạn bè đều ấm áp. Hôm nay nói lời cảm ơn sẽ nhận lại gấp đôi." },
	{ id: "tot-5", tier: "tot", title: "Đường mòn hóa đại lộ", text: "Khó khăn tưởng lớn hóa ra có lối tắt. Cứ đi tiếp, đoạn đường phía trước bằng phẳng hơn bạn nghĩ." },
	{ id: "tot-6", tier: "tot", title: "Trăng tròn soi bến", text: "Đầu óc sáng suốt lạ thường, hợp học điều mới hoặc giải quyết việc tồn đọng bấy lâu." },
	{ id: "tot-7", tier: "tot", title: "Bếp lửa hồng than", text: "Nhà cửa, bạn bè quây quần là lộc lớn nhất hôm nay. Rủ ai đó ăn chung một bữa đi." },
	// --- Quẻ Thần thoại ---
	{ id: "thanthoai-1", tier: "thanthoai", title: "Ngân hà mở cổng", text: "Cả bầu trời đêm như cúi xuống chúc phúc cho bạn. Đây là quẻ hiếm bậc nhất — hãy kể cho cả server nghe!" },
	{ id: "thanthoai-2", tier: "thanthoai", title: "Vệt sáng chạm tay", text: "Điều kỳ diệu tưởng chỉ có trong truyện vừa ghé qua đời bạn. Hôm nay là ngày của bạn, không lẫn vào đâu được!" },
];

function fortunesOfTier(tier) {
	return FORTUNES.filter((f) => f.tier === tier);
}

// Bốc quẻ thuần túy (rng tiêm được để test): chọn bậc theo tỉ lệ, chọn
// quẻ trong bậc, quay thưởng trong khoảng của bậc.
function pickFortune(rng = Math.random) {
	const roll = rng();
	let tier = "thuong";
	if (roll < FORTUNE_TIERS.thanthoai.chance) tier = "thanthoai";
	else if (roll < FORTUNE_TIERS.thanthoai.chance + FORTUNE_TIERS.tot.chance) tier = "tot";
	const pool = fortunesOfTier(tier);
	const fortune = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
	const meta = FORTUNE_TIERS[tier];
	const reward = meta.min + Math.floor(rng() * (meta.max - meta.min + 1));
	return { fortune, tier, reward };
}

// Thời gian còn lại tới 00:00 giờ VN ngày mai.
function msUntilNextVnDay(now = new Date()) {
	const start = startOfVnDay(now).getTime();
	return start + 24 * 60 * 60 * 1000 - now.getTime();
}

// Rút quẻ hôm nay. Trả { ok:true, fortune, tier, reward, user, dateKey }
// hoặc { ok:false, reason: "already"|"no_db"|"race", waitMs, userDB }.
async function drawFortune(DataBase, userId, now = new Date(), rng = Math.random) {
	if (!DataBase?.ZiUser || !userId) return { ok: false, reason: "no_db" };
	const id = String(userId);
	const dateKey = vnDateKey(now);
	return withLocks([userLockKey(id)], async () => {
		const starter = await ensureStarterGrant(DataBase, id);
		const userDB = starter.userDB || (await DataBase.ZiUser.findOne({ userID: id }));
		if (!userDB) return { ok: false, reason: "no_db" };
		if (userDB.lastFortuneDay === dateKey) {
			return { ok: false, reason: "already", waitMs: msUntilNextVnDay(now), userDB, dateKey };
		}

		const { fortune, tier, reward } = pickFortune(rng);
		const update = {
			$set: { lastFortuneDay: dateKey },
			$inc: { coin: reward, fortuneCount: 1 },
		};
		// Điều kiện lastFortuneDay != hôm nay là chốt chặn ở tầng DB:
		// bấm hai lần, hai thiết bị, hai tiến trình cũng chỉ một lần khớp.
		const updated = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: id, lastFortuneDay: { $ne: dateKey } },
			update,
			{ new: true },
		);
		if (updated) return { ok: true, fortune, tier, reward, user: updated, dateKey };

		// Nhánh race: đọc lại hồ sơ để phân biệt "vừa có người nhận xong"
		// với "matcher trượt oan" (bài học v3.2.2).
		const fresh = await DataBase.ZiUser.findOne({ userID: id });
		if (!fresh) return { ok: false, reason: "race", waitMs: msUntilNextVnDay(now), userDB, dateKey };
		if (fresh.lastFortuneDay === dateKey) {
			return { ok: false, reason: "already", waitMs: msUntilNextVnDay(now), userDB: fresh, dateKey };
		}
		// Hồ sơ vẫn đủ điều kiện mà update có điều kiện trượt: đang giữ
		// mutex theo người dùng nên ghi thẳng là an toàn trong tiến trình
		// này, không chặn oan người chơi.
		await DataBase.ZiUser.updateOne({ userID: id }, update);
		const retried = await DataBase.ZiUser.findOne({ userID: id });
		if (!retried || retried.lastFortuneDay !== dateKey) {
			return { ok: false, reason: "race", waitMs: msUntilNextVnDay(now), userDB: fresh, dateKey };
		}
		return { ok: true, fortune, tier, reward, user: retried, dateKey };
	});
}

module.exports = {
	FORTUNE_TIERS,
	FORTUNES,
	fortunesOfTier,
	pickFortune,
	msUntilNextVnDay,
	drawFortune,
};
