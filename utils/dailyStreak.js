const { ensureStarterGrant } = require("./starterGrant.js");

// Cosmicstar v3.0: chuỗi điểm danh (daily streak) + mốc thưởng trọn đời.
// Ý tưởng học từ cơ chế giữ chân của các bot săn thú, số liệu tự cân bằng:
// thưởng gốc giữ nguyên 500 + level*50, chuỗi cộng tối đa +200 Star/ngày
// để không lạm phát (daily là tiền cho không).
const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24h giữa hai lần nhận
const STREAK_WINDOW_MS = 48 * 60 * 60 * 1000; // nhận lại trong 48h thì chuỗi nối tiếp
const BASE_DAILY_REWARD = 500;
const LEVEL_BONUS_PER_LEVEL = 50;
const STREAK_BONUS_PER_DAY = 10;
const STREAK_BONUS_CAP = 200;
const DAILY_XP = 10;
// Đợt 3: bonus điểm danh khi đã kết duyên. Cố ý rất nhỏ (+25 Star, chưa
// bằng 5% thưởng gốc) để hai tài khoản phụ kết duyên farm lẫn nhau cũng
// không đáng công — đây là quà xã hội, không phải nguồn thu.
const PARTNER_DAILY_BONUS = 25;

const MILESTONES = [
	{ days: 7, lootboxes: 1, label: "7 ngày liên tục" },
	{ days: 30, title: "Ngôi Sao Bền Bỉ", label: "30 ngày liên tục" },
];

// Tính chuỗi mới từ hồ sơ hiện tại. Giả định đã qua cooldown 24h.
// - Chưa từng điểm danh: chuỗi = 1.
// - Lần trước cách < 48h: chuỗi + 1 (người dùng cũ chưa có dailyStreak
//   sẽ bắt đầu từ 1 vì không biết lịch sử thật).
// - Cách >= 48h: đứt chuỗi, về 1.
function computeStreak(userDB, now) {
	const lastDaily = userDB?.lastDaily ? new Date(userDB.lastDaily).getTime() : 0;
	if (!lastDaily) return 1;
	if (now.getTime() - lastDaily < STREAK_WINDOW_MS) return (userDB.dailyStreak || 0) + 1;
	return 1;
}

function streakBonus(streak) {
	return Math.min(STREAK_BONUS_CAP, Math.max(0, streak) * STREAK_BONUS_PER_DAY);
}

// Mốc đạt được lần này: chuỗi chạm/vượt mốc và mốc chưa từng nhận
// (dailyMilestones lưu mảng số ngày, vd [7, 30]).
function milestonesHit(userDB, streak) {
	const claimed = new Set((Array.isArray(userDB?.dailyMilestones) ? userDB.dailyMilestones : []).map(Number));
	return MILESTONES.filter((m) => streak >= m.days && !claimed.has(m.days));
}

function nextMilestone(streak) {
	return MILESTONES.find((m) => streak < m.days) || null;
}

// Nhận daily nguyên tử: một findOneAndUpdate có điều kiện trên lastDaily.
// Hai lần bấm cùng lúc: lần đầu ghi lastDaily = now, lần sau không còn
// khớp điều kiện (lastDaily <= now - 24h) nên bị chặn, không nhận đôi.
async function claimDaily(DataBase, userId, now = new Date()) {
	// Cosmicstar v3.0.1: người mới điểm danh trước vẫn phải có quà khởi
	// đầu 1000 Star. Trước đây nhánh này tạo hồ sơ coin 0 nên hunt sau đó
	// không còn cơ hội tặng quà nữa. ensureStarterGrant tạo hồ sơ kèm quà
	// (hoặc bù cho tài khoản kẹt), rồi daily cộng tiếp vào cùng trường
	// coin mà hunt đọc.
	const starter = await ensureStarterGrant(DataBase, userId);
	let userDB = starter.userDB;
	if (!userDB) {
		// Phòng hờ khi ensureStarterGrant không tạo được hồ sơ: tạo trước
		// (upsert theo userID, có khóa ghi) rồi mới nhận có điều kiện ở
		// dưới. Không upsert thẳng ở bước nhận: nếu điều kiện không khớp
		// vì vừa có người nhận xong, upsert sẽ tạo document trùng.
		userDB = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId },
			{
				$setOnInsert: {
					userID: userId,
					level: 1,
					xp: 0,
					coin: 1000,
					starterGranted: true,
					dailyStreak: 0,
					bestDailyStreak: 0,
				},
			},
			{ new: true, upsert: true },
		);
	}
	const lastDaily = userDB?.lastDaily ? new Date(userDB.lastDaily).getTime() : 0;
	if (lastDaily && now.getTime() - lastDaily < DAILY_COOLDOWN_MS) {
		return { ok: false, reason: "cooldown", waitMs: DAILY_COOLDOWN_MS - (now.getTime() - lastDaily), userDB };
	}

	const level = userDB?.level || 1;
	const levelBonus = level * LEVEL_BONUS_PER_LEVEL;
	const streak = computeStreak(userDB, now);
	const bonus = streakBonus(streak);
	const partnerBonus = userDB?.partnerID ? PARTNER_DAILY_BONUS : 0;
	const totalReward = BASE_DAILY_REWARD + levelBonus + bonus + partnerBonus;
	const bestDailyStreak = Math.max(userDB?.bestDailyStreak || 0, streak);
	const hit = milestonesHit(userDB, streak);

	const set = {
		lastDaily: now,
		dailyStreak: streak,
		bestDailyStreak,
	};
	const inc = { coin: totalReward, xp: DAILY_XP };
	const addToSet = {};

	if (hit.length) {
		const claimed = new Set((Array.isArray(userDB?.dailyMilestones) ? userDB.dailyMilestones : []).map(Number));
		for (const m of hit) claimed.add(m.days);
		set.dailyMilestones = [...claimed].sort((a, b) => a - b);
		for (const m of hit) {
			if (m.lootboxes) inc.lootboxes = (inc.lootboxes || 0) + m.lootboxes;
			if (m.title) {
				// $addToSet trên inventory.titles (lớp DB hỗ trợ dotted
				// path, như shopCore) thay vì $set toàn bộ inventory từ
				// bản đọc cũ — tránh ghi đè món vừa mua/nhận song song.
				addToSet["inventory.titles"] = m.title;
				if (!userDB?.equippedTitle) set.equippedTitle = m.title;
			}
		}
	}
	const dailyUpdate = { $set: set, $inc: inc };
	if (Object.keys(addToSet).length) dailyUpdate.$addToSet = addToSet;

	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{
			userID: userId,
			$or: [
				{ lastDaily: { $exists: false } },
				{ lastDaily: null },
				{ lastDaily: { $lte: new Date(now.getTime() - DAILY_COOLDOWN_MS) } },
			],
		},
		dailyUpdate,
		{ new: true },
	);
	if (!updated) {
		// Cosmicstar v3.2.2: update có điều kiện trượt có thể do backend
		// lưu ngày dạng chuỗi (LocalDB JSON) khiến matcher so sánh sai,
		// không phải do vừa có người nhận xong. Đọc lại hồ sơ: nếu thật
		// sự chưa tới hạn thì báo thời gian chờ thật; nếu vẫn đủ điều
		// kiện nhận thì ghi thẳng theo userID (một tiến trình bot, khóa
		// ghi của lớp DB vẫn xếp hàng) để không chặn oan người chơi.
		const fresh = await DataBase.ZiUser.findOne({ userID: userId });
		const freshLast = fresh?.lastDaily ? new Date(fresh.lastDaily).getTime() : 0;
		if (freshLast && now.getTime() - freshLast < DAILY_COOLDOWN_MS) {
			return { ok: false, reason: "cooldown", waitMs: DAILY_COOLDOWN_MS - (now.getTime() - freshLast), userDB: fresh };
		}
		if (!fresh) return { ok: false, reason: "race", waitMs: DAILY_COOLDOWN_MS, userDB };
		await DataBase.ZiUser.updateOne({ userID: userId }, dailyUpdate);
		const retried = await DataBase.ZiUser.findOne({ userID: userId });
		if (!retried) return { ok: false, reason: "race", waitMs: DAILY_COOLDOWN_MS, userDB: fresh };
		return {
			ok: true,
			user: retried,
			level,
			levelBonus,
			baseReward: BASE_DAILY_REWARD,
			streak,
			streakBonus: bonus,
			partnerBonus,
			partnerID: userDB?.partnerID || null,
			totalReward,
			xp: DAILY_XP,
			bestDailyStreak,
			milestonesHit: hit,
			nextMilestone: nextMilestone(streak),
		};
	}

	return {
		ok: true,
		user: updated,
		level,
		levelBonus,
		baseReward: BASE_DAILY_REWARD,
		streak,
		streakBonus: bonus,
		partnerBonus,
		partnerID: userDB?.partnerID || null,
		totalReward,
		xp: DAILY_XP,
		bestDailyStreak,
		milestonesHit: hit,
		nextMilestone: nextMilestone(streak),
	};
}

module.exports = {
	DAILY_COOLDOWN_MS,
	STREAK_WINDOW_MS,
	BASE_DAILY_REWARD,
	STREAK_BONUS_PER_DAY,
	STREAK_BONUS_CAP,
	PARTNER_DAILY_BONUS,
	MILESTONES,
	computeStreak,
	streakBonus,
	milestonesHit,
	nextMilestone,
	claimDaily,
};
