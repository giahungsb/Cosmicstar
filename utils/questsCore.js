// Cosmicstar: định nghĩa quest + logic đổi quest (reroll), tách khỏi
// lệnh quests để test được bằng DB giả và dùng chung với nút bấm.
// Quest xã hội (pray/cookie) kéo người chơi tương tác với nhau; tiến trình
// được cộng ở pray.js / cookie.js qua updateQuestProgress của quests.js.
const { isSameVnDay, startOfVnDay } = require("./vnTime.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");

const questTypes = {
	hunt: {
		name: "Hunt Animals",
		description: "Hunt {target} animals",
		emoji: "🏹",
		baseTarget: 10,
		baseReward: { zigold: 500, xp: 25 },
		difficulty: {
			easy: { multiplier: 1, label: "Easy" },
			medium: { multiplier: 2, label: "Medium" },
			hard: { multiplier: 3, label: "Hard" },
		},
	},
	feed: {
		name: "Feed Pets",
		description: "Feed your pets {target} times",
		emoji: "🍖",
		baseTarget: 1,
		baseReward: { zigold: 300, xp: 15 },
		difficulty: {
			easy: { multiplier: 1, label: "Easy" },
			medium: { multiplier: 2, label: "Medium" },
			hard: { multiplier: 3, label: "Hard" },
		},
	},
	play: {
		name: "Pet Playtime",
		description: "Play with pets {target} times",
		emoji: "🎾",
		baseTarget: 1,
		baseReward: { zigold: 300, xp: 15 },
		difficulty: {
			easy: { multiplier: 1, label: "Easy" },
			medium: { multiplier: 2, label: "Medium" },
			hard: { multiplier: 3, label: "Hard" },
		},
	},
	gamble: {
		name: "Lucky Player",
		description: "Win {target} gambling games",
		emoji: "🎰",
		baseTarget: 3,
		baseReward: { zigold: 800, xp: 35 },
		difficulty: {
			easy: { multiplier: 1, label: "Easy" },
			medium: { multiplier: 2, label: "Medium" },
			hard: { multiplier: 3, label: "Hard" },
		},
	},
	battle: {
		name: "Battle Warrior",
		description: "Win {target} battles",
		emoji: "⚔️",
		baseTarget: 2,
		baseReward: { zigold: 600, xp: 30 },
		difficulty: {
			easy: { multiplier: 1, label: "Easy" },
			medium: { multiplier: 2, label: "Medium" },
			hard: { multiplier: 4, label: "Hard" },
		},
	},
	// Quest xã hội Cosmicstar tự viết. Cầu may/tặng cookie hồi 5 phút nên
	// mục tiêu giữ nhỏ: dễ 2 lần, vừa 4, khó 6.
	pray: {
		name: "Cầu May Cho Bạn",
		description: "Cầu may cho bạn bè {target} lần",
		emoji: "🍀",
		baseTarget: 2,
		baseReward: { zigold: 300, xp: 15 },
		difficulty: {
			easy: { multiplier: 1, label: "Easy" },
			medium: { multiplier: 2, label: "Medium" },
			hard: { multiplier: 3, label: "Hard" },
		},
	},
	cookie: {
		name: "Tặng Cookie",
		description: "Tặng cookie cho bạn bè {target} lần",
		emoji: "🍪",
		baseTarget: 2,
		baseReward: { zigold: 250, xp: 12 },
		difficulty: {
			easy: { multiplier: 1, label: "Easy" },
			medium: { multiplier: 2, label: "Medium" },
			hard: { multiplier: 3, label: "Hard" },
		},
	},
};

function makeDailyQuest(type, difficulty, now = new Date()) {
	const questConfig = questTypes[type];
	const difficultyConfig = questConfig.difficulty[difficulty] || questConfig.difficulty.easy;
	const target = Math.ceil(questConfig.baseTarget * difficultyConfig.multiplier);
	return {
		id: `${type}_${difficulty}_${now.getTime()}_${Math.floor(Math.random() * 1e6)}`,
		type,
		difficulty,
		target,
		progress: 0,
		reward: {
			zigold: Math.ceil(questConfig.baseReward.zigold * difficultyConfig.multiplier),
			xp: Math.ceil(questConfig.baseReward.xp * difficultyConfig.multiplier),
		},
		completed: false,
		claimed: false,
		description: questConfig.description.replace("{target}", target),
	};
}

function canRerollToday(userDB, now = new Date()) {
	return !userDB?.lastQuestReroll || !isSameVnDay(userDB.lastQuestReroll, now);
}

// Đổi 1 quest ngày chưa hoàn thành, 1 lần/ngày (giờ VN).
// Quest mới khác loại quest cũ và không trùng loại với quest còn lại
// (nếu còn lựa chọn), giữ nguyên độ khó để thưởng tương đương.
// Ghi có điều kiện trên lastQuestReroll: bấm hai lần cùng lúc, lần sau
// không khớp điều kiện nên không đổi được lần hai.
// Mutex theo user dùng chung với updateQuestProgress/reset/claim
// (commands/games/quests.js, functions/button/claim_quest.js): mọi thao
// tác đọc-sửa-ghi mảng dailyQuests/weeklyQuests xếp hàng, không ghi đè
// mảng cũ làm mất tiến trình hoặc hồi sinh quest đã claim.
async function rerollDailyQuest(DataBase, userId, questId, now = new Date(), rng = Math.random) {
	return withLocks([userLockKey(userId)], () => rerollDailyQuestLocked(DataBase, userId, questId, now, rng));
}

async function rerollDailyQuestLocked(DataBase, userId, questId, now = new Date(), rng = Math.random) {
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	// Nút của ngày cũ: quest trong DB đã qua ngày VN thì từ chối ngay,
	// không tốn lượt đổi của hôm nay.
	if (!userDB) return { ok: false, reason: "not_found" };
	if (userDB.lastQuestReset && !isSameVnDay(userDB.lastQuestReset, now)) return { ok: false, reason: "stale_quest" };
	const quests = Array.isArray(userDB.dailyQuests) ? userDB.dailyQuests : [];
	const index = quests.findIndex((q) => q.id === questId);
	if (index === -1) return { ok: false, reason: "not_found" };
	const oldQuest = quests[index];
	if (oldQuest.completed || oldQuest.claimed) return { ok: false, reason: "already_completed", quest: oldQuest };
	if (!canRerollToday(userDB, now)) return { ok: false, reason: "already_rerolled_today" };

	const otherTypes = new Set(quests.filter((_, i) => i !== index).map((q) => q.type));
	let pool = Object.keys(questTypes).filter((t) => t !== oldQuest.type && !otherTypes.has(t));
	if (!pool.length) pool = Object.keys(questTypes).filter((t) => t !== oldQuest.type);
	const newType = pool[Math.floor(rng() * pool.length)];
	const newQuest = makeDailyQuest(newType, oldQuest.difficulty || "easy", now);
	const newQuests = quests.map((q, i) => (i === index ? newQuest : q));

	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{
			userID: userId,
			$or: [
				{ lastQuestReroll: { $exists: false } },
				{ lastQuestReroll: null },
				{ lastQuestReroll: { $lt: startOfVnDay(now) } },
			],
		},
		{ $set: { dailyQuests: newQuests, lastQuestReroll: now } },
		{ new: true },
	);
	if (!updated) {
		const fresh = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
		return { ok: false, reason: fresh && !canRerollToday(fresh, now) ? "already_rerolled_today" : "update_failed" };
	}
	return { ok: true, oldQuest, newQuest, user: updated };
}

module.exports = { questTypes, makeDailyQuest, canRerollToday, rerollDailyQuest };
