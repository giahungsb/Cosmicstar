const { ensureStarterGrant } = require("./starterGrant.js");
const { startOfVnDay } = require("./vnTime.js");

// Cosmicstar v3.0: chuỗi điểm danh (daily streak) + mốc thưởng trọn đời.
// Ý tưởng học từ cơ chế giữ chân của các bot săn thú, số liệu tự cân bằng:
// thưởng gốc giữ nguyên 500 + level*50, chuỗi cộng tối đa +200 Star/ngày
// để không lạm phát (daily là tiền cho không).
const DAY_MS = 24 * 60 * 60 * 1000;
// Tương thích export cũ; daily không còn cooldown lăn 24 giờ mà reset
// lúc 00:00 giờ Việt Nam, chuỗi nối tiếp khi claim hai ngày lịch liên tiếp.
const DAILY_COOLDOWN_MS = DAY_MS;
const STREAK_WINDOW_MS = 2 * DAY_MS;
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

// Tính chuỗi theo ngày lịch Việt Nam:
// - Chưa từng điểm danh: chuỗi = 1.
// - Claim trước vào hôm qua giờ VN: chuỗi + 1.
// - Bỏ lỡ từ một ngày lịch trở lên (cách từ 2 ngày lịch): reset 1.
function parseDailyTime(value) {
	if (!value) return 0;
	const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
	return Number.isFinite(time) && time > 0 ? time : 0;
}

function safeNonNegativeInt(value, fallback = 0) {
	const number = Number(value);
	return Number.isFinite(number) && number >= 0 ? Math.floor(number) : fallback;
}

function vnDayDiff(lastDaily, now) {
	if (!lastDaily) return null;
	return Math.round((startOfVnDay(now).getTime() - startOfVnDay(new Date(lastDaily)).getTime()) / DAY_MS);
}

function dailyResetWaitMs(now) {
	return Math.max(0, startOfVnDay(now).getTime() + DAY_MS - now.getTime());
}

function hasClaimedTodayVn(lastDaily, now) {
	return Boolean(lastDaily) && vnDayDiff(lastDaily, now) === 0;
}

function computeStreak(userDB, now) {
	const lastDaily = parseDailyTime(userDB?.lastDaily);
	if (!lastDaily) return 1;
	const diff = vnDayDiff(lastDaily, now);
	if (diff === 1) return safeNonNegativeInt(userDB.dailyStreak) + 1;
	if (diff === 0) return Math.max(1, safeNonNegativeInt(userDB.dailyStreak, 1));
	return 1;
}

// Hồ sơ đúng người: userID phải khớp chuỗi tuyệt đối. Backend cũ từng
// ép ID số/chuỗi qua Number (Discord ID dài hơn 2^53) nên một bản ghi
// của người khác có thể lọt qua filter; không bao giờ dùng bản ghi đó
// để báo cooldown cho người chưa claim.
function isExactUserRecord(record, userId) {
	return Boolean(record) && String(record.userID ?? "") === String(userId);
}

async function resolveExactUserRecord(DataBase, userId, preferred) {
	if (isExactUserRecord(preferred, userId) && typeof DataBase?.ZiUser?.find !== "function") return preferred;
	try {
		const rows = typeof DataBase?.ZiUser?.find === "function" ? await DataBase.ZiUser.find({ userID: String(userId) }) : [];
		const exact = (Array.isArray(rows) ? rows : []).filter((row) => isExactUserRecord(row, userId));
		if (!exact.length) return isExactUserRecord(preferred, userId) ? preferred : null;
		if (exact.length === 1) return exact[0];
		// Row trùng userID (schema cũ không unique): chọn bản ghi mới nhất
		// theo updatedAt/lastDaily/lastHunt, không để thứ tự DB tùy tiện
		// quyết định người chơi đã claim hay chưa.
		const stamp = (row) => Math.max(parseDailyTime(row.updatedAt), parseDailyTime(row.lastDaily), parseDailyTime(row.lastHunt));
		return [...exact].sort((a, b) => stamp(b) - stamp(a))[0];
	} catch {
		return isExactUserRecord(preferred, userId) ? preferred : null;
	}
}

// lastDaily gần đây nhưng không có bằng chứng claim nhất quán thì coi
// là trạng thái hỏng và cho sửa một lần: chuỗi 0, kỷ lục nhỏ hơn chuỗi,
// hoặc mốc ở tương lai xa (lệch đồng hồ/ghi đè cũ). Bản ghi legacy hợp
// lệ (chuỗi>=1, kỷ lục>=chuỗi) vẫn bị chặn như cũ, không phát thưởng đôi.
function hasInconsistentDailyState(userDB, now) {
	const lastDaily = parseDailyTime(userDB?.lastDaily);
	if (!lastDaily) return false;
	if (lastDaily - now.getTime() > 5 * 60 * 1000) return true;
	const streak = safeNonNegativeInt(userDB?.dailyStreak);
	const best = safeNonNegativeInt(userDB?.bestDailyStreak);
	return streak < 1 || best < streak;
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
// Hai lần bấm cùng ngày VN: lần đầu ghi lastDaily = now, lần sau không còn
// khớp điều kiện (lastDaily < 00:00 hôm nay giờ VN) nên bị chặn.
async function claimDaily(DataBase, userId, now = new Date(), options = {}) {
	const claimId = options?.claimId ? String(options.claimId) : null;
	const claimSource = options?.source ? String(options.source) : "daily";
	userId = String(userId);
	// Cosmicstar v3.0.1: người mới điểm danh trước vẫn phải có quà khởi
	// đầu 1000 Star. Trước đây nhánh này tạo hồ sơ coin 0 nên hunt sau đó
	// không còn cơ hội tặng quà nữa. ensureStarterGrant tạo hồ sơ kèm quà
	// (hoặc bù cho tài khoản kẹt), rồi daily cộng tiếp vào cùng trường
	// coin mà hunt đọc.
	const starter = await ensureStarterGrant(DataBase, userId);
	let userDB = await resolveExactUserRecord(DataBase, userId, starter.userDB);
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
		userDB = await resolveExactUserRecord(DataBase, userId, userDB);
	}
	// Thử nhận tối đa 3 vòng. Vòng đầu dùng điều kiện lastDaily trước
	// 00:00 hôm nay giờ VN; nếu update trượt (backend lưu ngày dạng chuỗi
	// khiến so sánh $lte sai, hoặc vừa có luồng khác nhận), đọc lại
	// hồ sơ và retry bằng CAS đúng giá trị lastDaily vừa đọc — không
	// ghi vô điều kiện theo userID nữa (hai luồng cùng fallback trước
	// đây nhận đôi). Kế hoạch thưởng tính lại từ hồ sơ mới mỗi vòng.
	let current = userDB;
	for (let attempt = 0; attempt < 3; attempt++) {
		if (!isExactUserRecord(current, userId)) {
			current = await resolveExactUserRecord(DataBase, userId, null);
			if (!current) return { ok: false, reason: "race", waitMs: dailyResetWaitMs(now), userDB: null };
		}
		const lastDaily = parseDailyTime(current?.lastDaily);
		const repairInconsistent = hasInconsistentDailyState(current, now);
		if (hasClaimedTodayVn(lastDaily, now) && !repairInconsistent) {
			// Cùng một interaction bị execute hai lần (hai tiến trình bot/
			// dispatcher trùng): lần hai trả lại kết quả thành công của
			// chính lần bấm đó, không báo "đã điểm danh" như bấm mới.
			if (claimId && current.lastDailyClaimId && String(current.lastDailyClaimId) === claimId) {
				const streak = Math.max(1, safeNonNegativeInt(current.dailyStreak, 1));
				return {
					ok: true,
					duplicate: true,
					user: current,
					level: Math.max(1, safeNonNegativeInt(current.level, 1)),
					levelBonus: Math.max(1, safeNonNegativeInt(current.level, 1)) * LEVEL_BONUS_PER_LEVEL,
					baseReward: BASE_DAILY_REWARD,
					streak,
					streakBonus: streakBonus(streak),
					partnerBonus: current.partnerID ? PARTNER_DAILY_BONUS : 0,
					partnerID: current.partnerID || null,
					totalReward: safeNonNegativeInt(current.lastDailyReward),
					xp: DAILY_XP,
					bestDailyStreak: Math.max(streak, safeNonNegativeInt(current.bestDailyStreak)),
					milestonesHit: [],
					nextMilestone: nextMilestone(streak),
				};
			}
			return { ok: false, reason: "cooldown", waitMs: dailyResetWaitMs(now), userDB: current };
		}
		const level = Math.max(1, safeNonNegativeInt(current?.level, 1));
		const levelBonus = level * LEVEL_BONUS_PER_LEVEL;
		const streak = repairInconsistent ? 1 : computeStreak(current, now);
		const bonus = streakBonus(streak);
		const partnerBonus = current?.partnerID ? PARTNER_DAILY_BONUS : 0;
		const totalReward = BASE_DAILY_REWARD + levelBonus + bonus + partnerBonus;
		const bestDailyStreak = Math.max(safeNonNegativeInt(current?.bestDailyStreak), streak);
		const hit = milestonesHit(current, streak);
		const set = { lastDaily: now, dailyStreak: streak, bestDailyStreak, lastDailyClaimId: claimId, lastDailyReward: totalReward };
		const inc = { coin: totalReward, xp: DAILY_XP };
		const addToSet = {};
		if (hit.length) {
			const claimed = new Set((Array.isArray(current?.dailyMilestones) ? current.dailyMilestones : []).map(Number));
			for (const m of hit) claimed.add(m.days);
			set.dailyMilestones = [...claimed].sort((a, b) => a - b);
			for (const m of hit) {
				if (m.lootboxes) inc.lootboxes = (inc.lootboxes || 0) + m.lootboxes;
				if (m.title) {
					// $addToSet dotted path thay $set toàn bộ inventory.
					addToSet["inventory.titles"] = m.title;
					if (!current?.equippedTitle) set.equippedTitle = m.title;
				}
			}
		}
		const dailyUpdate = { $set: set, $inc: inc };
		if (Object.keys(addToSet).length) dailyUpdate.$addToSet = addToSet;
		const filter =
			repairInconsistent && current?.lastDaily ?
				{ userID: userId, lastDaily: current.lastDaily }
			: attempt === 0 ?
				{
					userID: userId,
					$or: [
						{ lastDaily: { $exists: false } },
						{ lastDaily: null },
						{ lastDaily: { $lt: startOfVnDay(now) } },
					],
				}
			: current?.lastDaily ?
				{ userID: userId, lastDaily: current.lastDaily }
			:	{ userID: userId, $or: [{ lastDaily: { $exists: false } }, { lastDaily: null }] };
		const updated = await DataBase.ZiUser.findOneAndUpdate(filter, dailyUpdate, { new: true });
		if (updated && isExactUserRecord(updated, userId)) {
			console.info(`[DailyClaim] user=${userId} source=${claimSource} claimId=${claimId || "-"} reward=${totalReward} streak=${streak} balance=${updated.coin}`);
			return {
				ok: true,
				user: updated,
				level,
				levelBonus,
				baseReward: BASE_DAILY_REWARD,
				streak,
				streakBonus: bonus,
				partnerBonus,
				partnerID: current?.partnerID || null,
				totalReward,
				xp: DAILY_XP,
				bestDailyStreak,
				milestonesHit: hit,
				nextMilestone: nextMilestone(streak),
			};
		}
		const fresh = await resolveExactUserRecord(DataBase, userId, await DataBase.ZiUser.findOne({ userID: userId }));
		if (!fresh) return { ok: false, reason: "race", waitMs: dailyResetWaitMs(now), userDB: current };
		current = fresh;
	}
	const finalLast = parseDailyTime(current?.lastDaily);
	if (hasClaimedTodayVn(finalLast, now)) {
		return { ok: false, reason: "cooldown", waitMs: dailyResetWaitMs(now), userDB: current };
	}
	return { ok: false, reason: "race", waitMs: dailyResetWaitMs(now), userDB: current };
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
	vnDayDiff,
	dailyResetWaitMs,
	hasClaimedTodayVn,
	parseDailyTime,
	hasInconsistentDailyState,
	isExactUserRecord,
	streakBonus,
	milestonesHit,
	nextMilestone,
	claimDaily,
};
