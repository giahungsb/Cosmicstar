const { useHooks } = require("zihooks");
const config = useHooks.get("config");
const path = require("path");
const { ensureStarterGrant } = require("../../utils/starterGrant.js");

function getLang(lang) {
	const defaultLang = config?.DefaultLang || "en";
	const selectedLang = lang || defaultLang;

	try {
		return require(path.join(__dirname, "..", "..", "lang", selectedLang));
	} catch {
		return require(path.join(__dirname, "..", "..", "lang", defaultLang));
	}
}

module.exports.data = {
	name: "ZiRank",
	type: "ranksys",
};

// Serialize ZiRank per user inside this process: XP/level are computed from a
// read, so two concurrent calls (e.g. mini-game payout + level-up) must not
// both compute from the same stale row. Coin itself is applied as a $inc
// delta (never a $set of a stale balance), clamped so it cannot go negative:
// a negative CoinADD larger than the balance only deducts what is there.
const userQueues = new Map();

function enqueueForUser(userId, task) {
	const previous = userQueues.get(userId) || Promise.resolve();
	const run = previous.then(task, task);
	const tail = run.then(
		() => {},
		() => {},
	);
	userQueues.set(userId, tail);
	tail.then(() => {
		if (userQueues.get(userId) === tail) userQueues.delete(userId);
	});
	return run;
}

async function applyRank({ user, XpADD, CoinADD }) {
	const DataBase = useHooks.get("db");
	if (!DataBase || !user) return null;

	// Cosmicstar v3.0.1: quà khởi đầu 1000 Sao xử lý tại đây vì mọi lệnh
	// đều qua ZiRank. Trước đây ZiRank upsert hồ sơ coin 0 trước khi hunt
	// kịp tạo hồ sơ 1000 Sao, khiến người mới hunt bị báo không đủ Sao.
	// ensureStarterGrant tặng/bù đúng một lần (cờ starterGranted), tài
	// khoản cũ đã chơi thật chỉ bị đánh dấu, không được tặng.
	try {
		await ensureStarterGrant(DataBase, user.id);
	} catch (error) {
		console.error("ZiRank starter grant error:", error);
	}

	for (let attempt = 0; attempt < 5; attempt++) {
		const existing = await DataBase.ZiUser.findOne({ userID: user.id });
		const userData = existing || {};
		const xp = userData.xp ?? 1;
		const level = userData.level ?? 1;
		const coin = userData.coin ?? 0;

		let newXp = xp + XpADD;
		let newLevel = level;
		let levelUpBonus = 0;

		let xpThreshold = newLevel * 50 + 1;
		while (newXp >= xpThreshold) {
			newXp -= xpThreshold;
			newLevel += 1;
			levelUpBonus += newLevel * 100; // level-up bonus, credited below
			xpThreshold = newLevel * 50 + 1;
		}

		// Clamp the deduction to the current balance (no negative coin).
		const coinDelta = Math.max(CoinADD + levelUpBonus, -coin);
		const filter = coinDelta < 0 ? { userID: user.id, coin: { $gte: -coinDelta } } : { userID: user.id };
		const updated = await DataBase.ZiUser.findOneAndUpdate(
			filter,
			{ $set: { xp: newXp, level: newLevel }, $inc: { coin: coinDelta } },
			// Only upsert for a genuinely new user; upserting when the balance
			// condition failed would create a duplicate row.
			{ new: true, upsert: !existing },
		);
		if (updated) return userData;
		// Balance changed under us (concurrent spend): re-read and recompute.
	}
	console.error(`ZiRank: could not apply update for user ${user.id} after retries`);
	return null;
}

module.exports.execute = async ({ user, XpADD = 1, CoinADD = 0 }) => {
	if (!useHooks) return;
	try {
		if (user) {
			const userData = await enqueueForUser(user.id, () => applyRank({ user, XpADD, CoinADD }));
			if (userData) {
				const langdef = getLang(userData.lang);
				langdef.color = userData.color;
				return langdef;
			}
		}
	} catch (error) {
		console.error("Error in ZiRank:", error);
	}

	return getLang(config?.DefaultLang || "en");
};
