// Cosmicstar v3.0 đợt 2: đua tuần, chốt sau Chủ nhật (giờ Việt Nam).
// Tuần bắt đầu thứ Hai 00:00 giờ VN; weekKey = ngày thứ Hai đó (YYYY-MM-DD).
//
// weeklyStats trên ZiUser có dạng { weekKey, hunts, starPoints } — đợt 4
// hunt.js sẽ cộng vào (tuần mới thì weekKey khác nên tự tính lại từ 0,
// không cần reset hàng loạt). Đợt này chỉ đọc để xếp hạng + chốt thưởng.
//
// Chống trao thưởng lặp (3 lớp):
// 1. Mutex trong tiến trình: settleWeekly chạy tuần tự, hai lần gọi cùng
//    lúc (extension + mở leaderboard) không chen nhau.
// 2. Ảnh chụp người thắng ghi vào ZiData (type="weekly_settlement",
//    key=weekKey tuần trước, status="pending") TRƯỚC khi trao; nếu bot
//    sập giữa chừng, lần chạy sau trao tiếp đúng danh sách đó thay vì
//    xếp hạng lại (weeklyStats có thể đã bị tuần mới ghi đè).
// 3. Mỗi người thắng nhận qua update có điều kiện claimedEvents chưa chứa
//    "weekly_reward:<weekKey>" + $addToSet cờ đó trong cùng update, nên
//    dù trao lại bao nhiêu lần cũng chỉ cộng hộp/danh hiệu một lần.
// Trao xong mới ghi ZiData status="settled". Giới hạn còn lại: chạy nhiều
// tiến trình bot cùng một DB thì lớp 1 không còn, nhưng lớp 3 vẫn chặn
// trao đôi cho cùng một người.
const { VN_OFFSET_MS } = require("./vnTime.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");

const SETTLEMENT_TYPE = "weekly_settlement";
const WEEKLY_REWARDS = [
	{ rank: 1, lootboxes: 2, title: true },
	{ rank: 2, lootboxes: 1, title: false },
	{ rank: 3, lootboxes: 1, title: false },
];

function pad(n) {
	return String(n).padStart(2, "0");
}

// Ngày thứ Hai (giờ VN) của tuần chứa `date`, dạng YYYY-MM-DD.
function weekKey(date = new Date()) {
	const d = date instanceof Date ? date : new Date(date);
	if (Number.isNaN(d.getTime())) return null;
	const shifted = new Date(d.getTime() + VN_OFFSET_MS);
	shifted.setUTCHours(0, 0, 0, 0);
	const dow = shifted.getUTCDay(); // 0 = Chủ nhật
	const daysSinceMonday = (dow + 6) % 7;
	shifted.setUTCDate(shifted.getUTCDate() - daysSinceMonday);
	return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

function shiftWeekKey(key, weeks) {
	const [y, m, d] = String(key).split("-").map(Number);
	const date = new Date(Date.UTC(y, m - 1, d + weeks * 7));
	return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function previousWeekKey(date = new Date()) {
	return shiftWeekKey(weekKey(date), -1);
}

// "2026-12-21" -> "21/12/2026" cho danh hiệu/nhãn hiển thị.
function weekLabel(key) {
	const [y, m, d] = String(key || "").split("-");
	return d ? `${d}/${m}/${y}` : String(key || "");
}

function championTitle(key) {
	return `Quán Quân Tuần ${weekLabel(key)}`;
}

// Điểm tuần của một hồ sơ nếu weeklyStats đúng tuần đang xét.
function weeklyScore(userDB, key) {
	const stats = userDB?.weeklyStats;
	if (!stats || stats.weekKey !== key) return { hunts: 0, starPoints: 0 };
	return {
		hunts: Math.max(0, Math.floor(stats.hunts || 0)),
		starPoints: Math.max(0, Math.floor(stats.starPoints || 0)),
	};
}

// Xếp hạng tuần: săn nhiều nhất trước, điểm Tinh Tú tuần phá hòa.
function rankWeekly(users, key) {
	return (users || [])
		.filter((u) => u?.userID)
		.map((u) => ({ userID: u.userID, ...weeklyScore(u, key) }))
		.filter((row) => row.hunts > 0)
		.sort((a, b) => b.hunts - a.hunts || b.starPoints - a.starPoints || String(a.userID).localeCompare(String(b.userID)));
}

function parseSettlement(row) {
	if (!row) return null;
	let value = row.value;
	if (typeof value === "string") {
		try {
			value = JSON.parse(value);
		} catch {
			value = {};
		}
	}
	return value && typeof value === "object" ? value : {};
}

async function writeSettlement(DataBase, key, value) {
	await DataBase.ZiData.findOneAndUpdate(
		{ type: SETTLEMENT_TYPE, key },
		{ $set: { type: SETTLEMENT_TYPE, key, value: JSON.stringify(value) } },
		{ new: true, upsert: true },
	);
}

async function grantWeeklyReward(DataBase, key, winner) {
	const reward = WEEKLY_REWARDS[winner.rank - 1];
	if (!reward) return { userID: winner.userID, rank: winner.rank, granted: false };
	const flag = `weekly_reward:${key}`;
	const addToSet = { claimedEvents: flag };
	if (reward.title) addToSet["inventory.titles"] = championTitle(key);
	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: winner.userID, claimedEvents: { $ne: flag } },
		{ $inc: { lootboxes: reward.lootboxes }, $addToSet: addToSet },
		{ new: true },
	);
	return {
		userID: winner.userID,
		rank: winner.rank,
		lootboxes: reward.lootboxes,
		title: reward.title ? championTitle(key) : null,
		granted: !!updated,
		alreadyClaimed: !updated,
	};
}

async function settleWeeklyLocked(DataBase, now) {
	if (!DataBase?.ZiUser || !DataBase?.ZiData) return { ok: false, reason: "no_db" };
	const key = previousWeekKey(now);

	const existing = parseSettlement(await DataBase.ZiData.findOne({ type: SETTLEMENT_TYPE, key }));
	if (existing?.status === "settled") {
		return { ok: true, alreadySettled: true, weekKey: key, winners: existing.winners || [] };
	}

	let winners;
	if (existing?.status === "pending" && Array.isArray(existing.winners)) {
		// Bot sập giữa chừng lần trước: trao tiếp đúng ảnh chụp cũ.
		winners = existing.winners;
	} else {
		const users = await DataBase.ZiUser.find({}, { userID: 1, weeklyStats: 1 });
		winners = rankWeekly(users, key)
			.slice(0, 3)
			.map((row, index) => ({ ...row, rank: index + 1 }));
		// Ghi ảnh chụp trước khi trao (kể cả khi không có ai đua).
		await writeSettlement(DataBase, key, { status: "pending", weekKey: key, winners, startedAt: now.toISOString() });
	}

	const grants = [];
	for (const winner of winners) {
		grants.push(await grantWeeklyReward(DataBase, key, winner));
	}
	await writeSettlement(DataBase, key, {
		status: "settled",
		weekKey: key,
		winners,
		grants,
		settledAt: now.toISOString(),
	});
	return { ok: true, alreadySettled: false, weekKey: key, winners, grants };
}

// Mutex nối đuôi: mọi lần gọi settleWeekly xếp hàng chạy lần lượt.
let settleQueue = Promise.resolve();
function settleWeekly(DataBase, now = new Date()) {
	const run = settleQueue.then(
		() => settleWeeklyLocked(DataBase, now),
		() => settleWeeklyLocked(DataBase, now),
	);
	settleQueue = run.then(
		() => undefined,
		() => undefined,
	);
	return run;
}

// Đợt 4: hunt cộng weeklyStats + bestHuntStreak sau khi hunt đã ghi thành
// công. Cùng tuần thì $inc có điều kiện weekKey khớp; tuần mới (hoặc hồ sơ
// cũ chưa có) thì $set lại từ đầu với điều kiện weekKey khác tuần này.
// Khóa theo user trong tiến trình để hai hunt song song không ghi đè nhau;
// điều kiện DB vẫn là chốt chặn khi chạy nhiều tiến trình.
async function recordHuntProgress(DataBase, userId, { starPoints = 0, streak = 1, now = new Date() } = {}) {
	if (!DataBase?.ZiUser) return { ok: false, reason: "no_db" };
	const key = weekKey(now);
	const points = Math.max(0, Math.floor(starPoints || 0));
	return withLocks([userLockKey(userId)], async () => {
		const incremented = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId, "weeklyStats.weekKey": key },
			{ $inc: { "weeklyStats.hunts": 1, "weeklyStats.starPoints": points } },
			{ new: true },
		);
		if (!incremented) {
			await DataBase.ZiUser.findOneAndUpdate(
				{ userID: userId, "weeklyStats.weekKey": { $ne: key } },
				{ $set: { weeklyStats: { weekKey: key, hunts: 1, starPoints: points } } },
				{ new: true },
			);
		}
		const best = Math.max(0, Math.floor(streak || 0));
		if (best > 0) {
			await DataBase.ZiUser.findOneAndUpdate(
				{
					userID: userId,
					$or: [{ bestHuntStreak: { $lt: best } }, { bestHuntStreak: { $exists: false } }, { bestHuntStreak: null }],
				},
				{ $set: { bestHuntStreak: best } },
				{ new: true },
			);
		}
		return { ok: true, weekKey: key };
	});
}

module.exports = {
	SETTLEMENT_TYPE,
	WEEKLY_REWARDS,
	weekKey,
	shiftWeekKey,
	previousWeekKey,
	weekLabel,
	championTitle,
	weeklyScore,
	rankWeekly,
	settleWeekly,
	recordHuntProgress,
};
