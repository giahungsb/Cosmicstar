const { useHooks } = require("zihooks");
const config = useHooks.get("config");
const path = require("path");
const { ensureStarterGrant } = require("../../utils/starterGrant.js");
const { applyLevelRolesForMember } = require("../../utils/levelRoles.js");

// Cosmicstar v3.3.0: whitelist ngôn ngữ — lang trong DB/API không được
// dùng thẳng làm đường dẫn require (vd "../../package" hay lang lạ làm
// sập/đọc file ngoài thư mục lang/). Ngoài danh sách thì về mặc định.
const SUPPORTED_LANGS = ["vi", "en", "ja"];

function getLang(lang) {
	const defaultLang = SUPPORTED_LANGS.includes(config?.DefaultLang) ? config.DefaultLang : "en";
	const selectedLang = SUPPORTED_LANGS.includes(lang) ? lang : defaultLang;

	try {
		return require(path.join(__dirname, "..", "..", "lang", selectedLang));
	} catch {
		return require(path.join(__dirname, "..", "..", "lang", defaultLang));
	}
}

// XpADD chỉ nhận số hữu hạn không âm; CoinADD nhận cả âm (mini-game
// thua trừ 100 Sao — applyRank đã clamp không âm số dư). NaN/Infinity/
// chuỗi lạ thành 0 để một caller lỗi không làm hỏng xp/coin.
function sanitizeAdd(value) {
	const amount = Number(value);
	return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function sanitizeCoinAdd(value) {
	const amount = Number(value);
	return Number.isFinite(amount) ? amount : 0;
}

module.exports.data = {
	name: "ZiRank",
	type: "ranksys",
};

// Serialize ZiRank per user inside this process: XP/level are computed from a
// read, so two concurrent calls (e.g. mini-game payout + level-up) must not
// both compute from the same stale row. Coin itself is applied as a $inc
// delta (never a $set of a stale balance). XpADD/CoinADD are sanitized to
// finite non-negative amounts in execute() before reaching applyRank.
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

async function applyRank({ user, XpADD, CoinADD, member }) {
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
		if (updated) {
			// Cosmicstar v3.1: role thưởng cấp độ. Áp theo cấp hiện tại
			// (không chỉ khi vừa lên cấp trong lượt này) để mốc đạt được
			// từ lệnh game không truyền member vẫn được bù ở tương tác
			// kế tiếp; applyLevelRoles chỉ thêm role còn thiếu.
			if (member?.guild) {
				await applyLevelRolesForMember(DataBase, member, newLevel).catch(() => {});
			}
			return {
				userData,
				rank: {
					level: newLevel,
					previousLevel: level,
					leveledUp: newLevel > level,
					xp: newXp,
				},
			};
		}
		// Balance changed under us (concurrent spend): re-read and recompute.
	}
	console.error(`ZiRank: could not apply update for user ${user.id} after retries`);
	return null;
}

// Trả về lang như cũ, kèm langdef._rank = { level, previousLevel,
// leveledUp, xp } (v3.1) để caller biết vừa lên cấp. Truyền thêm
// `member` (GuildMember) để bot tự cấp role thưởng cấp độ nếu server
// đã cấu hình bằng /levelrole.
module.exports.execute = async ({ user, XpADD = 1, CoinADD = 0, member }) => {
	if (!useHooks) return;
	const safeXpADD = sanitizeAdd(XpADD);
	const safeCoinADD = sanitizeCoinAdd(CoinADD);
	try {
		if (user) {
			const result = await enqueueForUser(user.id, () =>
				applyRank({ user, XpADD: safeXpADD, CoinADD: safeCoinADD, member }),
			);
			if (result?.userData) {
				// Clone nông để _rank/color của người này không ghi đè
				// lên object lang dùng chung trong require cache.
				const langdef = { ...getLang(result.userData.lang) };
				langdef.color = result.userData.color;
				langdef._rank = result.rank;
				return langdef;
			}
		}
	} catch (error) {
		console.error("Error in ZiRank:", error);
	}

	return getLang(config?.DefaultLang || "en");
};
