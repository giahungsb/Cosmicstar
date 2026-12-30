// Cosmicstar v3.0 đợt 2: lõi bảng xếp hạng nhiều hạng mục.
// Thuần tính toán trên danh sách hồ sơ đã lấy từ DB (projection chỉ gồm
// trường cần cho hạng mục đó) để test được bằng DB giả.
const { fmt } = require("./gameEmbed.js");
const { weekKey, weekLabel, weeklyScore } = require("./weekly.js");

const CATEGORIES = {
	capdo: {
		label: "Cấp độ",
		icon: "📈",
		projection: { userID: 1, level: 1, xp: 1 },
		score: (u) => ({ primary: u.level || 1, secondary: u.xp || 0 }),
		display: (u) => `Cấp **${fmt(u.level || 1)}** · ${fmt(u.xp || 0)} XP`,
		includeZero: true,
	},
	tinhtu: {
		label: "Điểm Tinh Tú",
		icon: "🌟",
		projection: { userID: 1, starPoints: 1 },
		score: (u) => ({ primary: u.starPoints || 0, secondary: 0 }),
		display: (u) => `**${fmt(u.starPoints || 0)}** điểm Tinh Tú`,
	},
	mayman: {
		label: "May mắn",
		icon: "🍀",
		projection: { userID: 1, luckPoints: 1 },
		score: (u) => ({ primary: u.luckPoints || 0, secondary: 0 }),
		display: (u) => `**${fmt(u.luckPoints || 0)}** điểm may mắn`,
	},
	chuoi: {
		label: "Chuỗi săn dài nhất",
		icon: "🔥",
		projection: { userID: 1, bestHuntStreak: 1, huntStreak: 1 },
		// bestHuntStreak do đợt 4 hunt.js cập nhật; hồ sơ cũ chỉ có
		// huntStreak hiện tại nên lấy max của hai.
		score: (u) => ({ primary: Math.max(u.bestHuntStreak || 0, u.huntStreak || 0), secondary: u.huntStreak || 0 }),
		display: (u) => `kỷ lục **x${fmt(Math.max(u.bestHuntStreak || 0, u.huntStreak || 0))}** (đang x${fmt(u.huntStreak || 0)})`,
	},
	giau: {
		label: "Giàu Star",
		icon: "✨",
		projection: { userID: 1, coin: 1 },
		score: (u) => ({ primary: u.coin || 0, secondary: 0 }),
		display: (u) => `**${fmt(u.coin || 0)} Star** ✨`,
	},
	suutap: {
		label: "Sưu tập đủ loài",
		icon: "🦁",
		projection: { userID: 1, huntStats: 1, totalAnimals: 1 },
		score: (u) => ({ primary: speciesCount(u), secondary: u.totalAnimals || 0 }),
		display: (u) => `**${fmt(speciesCount(u))} loài** · ${fmt(u.totalAnimals || 0)} con`,
	},
	tuan: {
		label: "Đua tuần này",
		icon: "🏁",
		projection: { userID: 1, weeklyStats: 1 },
		score: (u, ctx) => {
			const s = weeklyScore(u, ctx.weekKey);
			return { primary: s.hunts, secondary: s.starPoints };
		},
		display: (u, ctx) => {
			const s = weeklyScore(u, ctx.weekKey);
			return `**${fmt(s.hunts)} lần săn** · ${fmt(s.starPoints)} điểm Tinh Tú tuần`;
		},
	},
};

const CATEGORY_KEYS = Object.keys(CATEGORIES);

function speciesCount(userDB) {
	const stats = userDB?.huntStats;
	if (!stats || typeof stats !== "object") return 0;
	return Object.values(stats).filter((entry) => (entry?.count || 0) > 0).length;
}

function normalizeCategory(text) {
	const key = String(text || "")
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/đ/g, "d")
		.replace(/[^a-z]/g, "");
	const aliases = {
		capdo: "capdo",
		level: "capdo",
		tinhtu: "tinhtu",
		mayman: "mayman",
		luck: "mayman",
		chuoi: "chuoi",
		streak: "chuoi",
		giau: "giau",
		coin: "giau",
		sao: "giau",
		suutap: "suutap",
		loai: "suutap",
		tuan: "tuan",
		weekly: "tuan",
	};
	return aliases[key] || "capdo";
}

// Xếp hạng một danh sách hồ sơ. Trả top N + hạng của `selfId`
// (rank null nếu chưa có điểm ở hạng mục này).
function rankUsers(users, categoryKey, { selfId = null, limit = 10, now = new Date() } = {}) {
	const category = CATEGORIES[categoryKey] || CATEGORIES.capdo;
	const ctx = { weekKey: weekKey(now) };
	const rows = (users || [])
		.filter((u) => u?.userID)
		.map((u) => ({ user: u, userID: u.userID, ...category.score(u, ctx) }))
		.filter((row) => category.includeZero || row.primary > 0)
		.sort((a, b) => b.primary - a.primary || b.secondary - a.secondary || String(a.userID).localeCompare(String(b.userID)))
		.map((row, index) => ({ ...row, rank: index + 1, display: category.display(row.user, ctx) }));

	const self = selfId ? rows.find((row) => String(row.userID) === String(selfId)) || null : null;
	return {
		category: categoryKey in CATEGORIES ? categoryKey : "capdo",
		label: category.label,
		icon: category.icon,
		weekKey: ctx.weekKey,
		weekLabel: weekLabel(ctx.weekKey),
		total: rows.length,
		top: rows.slice(0, limit),
		self,
	};
}

// Hạng trong server: chỉ xét hồ sơ thuộc tập thành viên guild.
function rankInGuild(users, categoryKey, memberIds, options = {}) {
	const members = new Set([...(memberIds || [])].map(String));
	if (!members.size) return null;
	return rankUsers(
		(users || []).filter((u) => members.has(String(u.userID))),
		categoryKey,
		options,
	);
}

module.exports = { CATEGORIES, CATEGORY_KEYS, speciesCount, normalizeCategory, rankUsers, rankInGuild };
