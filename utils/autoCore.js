// Cosmicstar v3.4.17: autohunt 30 giây/lượt, mỗi lượt bằng 3 hunt tay, phí 120 Star/lượt.
//
// Cân bằng/chống farm:
// - Autohunt: 1 lượt / 30 giây, mỗi lượt chạy 3 hunt tay liên tiếp, phí
//   120 Star cho cả lượt 3 hunt, shiny chỉ tỉ lệ
//   gốc 2% — KHÔNG cộng bonus chuỗi liên hoàn và không tăng huntStreak,
//   treo máy không "nóng tay" như săn tay. Điểm Tinh Tú/lootbox/thú mùa
//   lễ tính như hunt tay (EV hunt vốn đã dưới giá, xem huntEconomy.js).
// - Autobattle: 1 trận / 60 giây (battle tay cooldown 25 giây), phí 150
//   Star/trận, đội đã chọn cs doihinh (chưa chọn thì đội mạnh nhất),
//   đối thủ ghép xứng tầm như battle thường (battleTeam.simulateBattle)
//   nên không farm người yếu; EV thưởng vẫn dưới phí.
// - Một phiên tự động/người (autohunt HOẶC autobattle), tối đa 2 giờ và
//   trần số lượt; hết Star tự dừng + báo tóm tắt; tắt tay bất cứ lúc nào.
// - Mỗi lượt là MỘT update DB có điều kiện số dư (coin >= phí) nên hunt/
//   battle tay song song không trừ đôi/âm tiền: ai trừ trước thắng, lượt
//   tự động trượt điều kiện thì dừng phiên và báo rõ.
// Học cơ chế từ autohunt của OwO (chỉ ý tưởng, số liệu/câu chữ nguyên
// bản): người chơi chọn trước ngân sách Star hoặc thời lượng gửi đi,
// kiểm tra giữa chừng thấy % tiến trình + thú đã bắt, kết thúc nhận báo
// cáo tổng kết theo bậc hiếm. Khác OwO: không nâng cấp huntbot/essence,
// không trả trước một cục — trừ Star nguyên tử từng lượt, ngân sách chỉ
// là trần số lượt của phiên.
// - Trạng thái phiên lưu ZiData (type="autosession", key=userID) sau mỗi
//   lượt: bot restart thì ready.js gọi restoreAutoSessions khôi phục phiên
//   còn hạn (kênh cũ), phiên hết hạn bị xóa an toàn. Không chạy bù các
//   lượt đã lỡ trong lúc bot tắt.
const animals = require("../data/animals.json");
const { adjustedProbabilities } = require("./huntEconomy.js");
const { activeEvent, rollSeasonal } = require("./seasonal.js");
const { simulateBattle, resolveTeam, BATTLE_ENTRY_COST } = require("./battleTeam.js");
const { starPointsFor } = require("./gameEmbed.js");
const { getJson, setJson, deleteJson, listJson } = require("./serverStoreCore.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");

const AUTOHUNT_INTERVAL_MS = 30 * 1000;
const AUTOHUNT_HUNTS_PER_TICK = 3;
const AUTOHUNT_COST = 120; // Star cho cả lượt 3 hunt, chị Quỳnh và Ánh đã chốt
const AUTOBATTLE_INTERVAL_MS = 60 * 1000;
const AUTO_SESSION_MAX_MS = 2 * 60 * 60 * 1000;
const AUTOHUNT_MAX_ROUNDS = 720; // 240 lượt x 3 hunt = 2 giờ
const AUTOBATTLE_MAX_ROUNDS = 100; // trần lượt trước cả trần 2 giờ
const BATTLE_COOLDOWN_MS = 25 * 1000;
const SHINY_BASE_CHANCE = 0.02;
const RARITY_ORDER = ["common", "uncommon", "rare", "epic", "legendary", "mythical"];
const RARITY_RANK = { seasonal: 0, common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5, mythical: 6 };

const sessions = new Map(); // userID -> session (timer + stats + notify)
const startingUsers = new Set(); // chống hai lệnh bật phiên chạy song song

function intervalFor(kind) {
	return kind === "autobattle" ? AUTOBATTLE_INTERVAL_MS : AUTOHUNT_INTERVAL_MS;
}
function maxRoundsFor(kind) {
	return kind === "autobattle" ? AUTOBATTLE_MAX_ROUNDS : AUTOHUNT_MAX_ROUNDS;
}
function emptyStats(kind) {
	return kind === "autobattle" ?
			{ rounds: 0, wins: 0, losses: 0, spent: 0, earned: 0 }
		:	{ rounds: 0, spent: 0, earned: 0, shiny: 0, starPoints: 0, best: null };
}

function rollAutoHunt(userDB, now, rng = Math.random) {
	const probabilities = adjustedProbabilities(userDB?.level || 1);
	let cumulative = 0;
	let rarity = "common";
	const rand = rng();
	for (const key of RARITY_ORDER) {
		cumulative += probabilities[key];
		if (rand <= cumulative) {
			rarity = key;
			break;
		}
	}
	const isShiny = rng() < SHINY_BASE_CHANCE;
	const event = activeEvent(now);
	if (rarity === "common" && event) {
		const seasonal = rollSeasonal(event, rng);
		if (seasonal) {
			return { rarity: "seasonal", animal: seasonal.animal, isShiny, seasonal: { eventId: event.id, lixi: seasonal.lixi } };
		}
	}
	const pool = animals[rarity];
	return { rarity, animal: pool[Math.floor(rng() * pool.length)], isShiny };
}

function rollLootbox(rng = Math.random) {
	if (rng() > animals.lootbox.chance) return { found: false };
	const rewards = animals.lootbox.rewards;
	return {
		found: true,
		starReward: Math.floor(rng() * (rewards.star.max - rewards.star.min + 1)) + rewards.star.min,
		xpReward: Math.floor(rng() * (rewards.bonus_xp.max - rewards.bonus_xp.min + 1)) + rewards.bonus_xp.min,
	};
}

// Một lượt autohunt: trừ Star + cộng thú trong một update có điều kiện.
async function performAutoHunt(DataBase, userId, now = new Date(), rng = Math.random, costOverride = AUTOHUNT_COST) {
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) return { ok: false, reason: "no_user" };
	const cost = Math.max(0, Number(costOverride) || 0);
	if (Number(userDB.coin || 0) < cost) return { ok: false, reason: "insufficient", cost, coin: Number(userDB.coin || 0) };
	const result = rollAutoHunt(userDB, now, rng);
	const lootbox = rollLootbox(rng);
	const points = starPointsFor(result.rarity, result.isShiny);
	const animalKey = `${result.rarity}_${result.animal.name.replace(/[^a-zA-Z0-9]/g, "_")}`;
	const earned = (lootbox.found ? lootbox.starReward : 0) + (result.seasonal?.lixi || 0);
	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, coin: { $gte: cost } },
		{
			$inc: {
				coin: -cost + earned,
				totalAnimals: 1,
				lootboxes: lootbox.found ? 1 : 0,
				starPoints: points,
				[`huntStats.${animalKey}.count`]: 1,
				[`huntStats.${animalKey}.shinyCount`]: result.isShiny ? 1 : 0,
			},
			// lastHunt cập nhật để quest/thống kê đúng, nhưng huntStreak
			// cố ý không tăng: chuỗi liên hoàn là thưởng cho săn tay.
			$set: {
				lastHunt: now,
				[`huntStats.${animalKey}.lastCaught`]: now,
				[`huntStats.${animalKey}.emoji`]: result.animal.emoji,
			},
		},
		{ new: true },
	);
	if (!updated) return { ok: false, reason: "insufficient", cost, coin: Number(userDB.coin || 0) };
	return { ok: true, cost, earned, points, lootbox, ...result, coin: Number(updated.coin || 0) };
}

// Một trận autobattle: phí/thưởng/cooldown chốt trong một update có
// điều kiện, giống battle tay.
async function performAutoBattle(DataBase, userId, now = new Date(), rng = Math.random) {
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) return { ok: false, reason: "no_user" };
	if (resolveTeam(userDB).team.length === 0) return { ok: false, reason: "no_team" };
	if (Number(userDB.coin || 0) < BATTLE_ENTRY_COST) {
		return { ok: false, reason: "insufficient", cost: BATTLE_ENTRY_COST, coin: Number(userDB.coin || 0) };
	}
	const result = simulateBattle(userDB, rng);
	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{
			userID: userId,
			coin: { $gte: BATTLE_ENTRY_COST },
			$or: [
				{ lastBattle: { $lte: new Date(now.getTime() - BATTLE_COOLDOWN_MS) } },
				{ lastBattle: null },
				{ lastBattle: { $exists: false } },
			],
		},
		{
			$set: { lastBattle: now },
			$inc: {
				coin: result.starReward - BATTLE_ENTRY_COST,
				[`battleStats.${result.victory ? "wins" : "losses"}`]: 1,
				"battleStats.total": 1,
			},
		},
		{ new: true },
	);
	if (!updated) {
		const fresh = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
		if (fresh && Number(fresh.coin || 0) < BATTLE_ENTRY_COST) {
			return { ok: false, reason: "insufficient", cost: BATTLE_ENTRY_COST, coin: Number(fresh.coin || 0) };
		}
		return { ok: false, reason: "cooldown" };
	}
	return { ok: true, cost: BATTLE_ENTRY_COST, earned: result.starReward, ...result, coin: Number(updated.coin || 0) };
}

function summaryText(session, reason) {
	const stats = session.stats;
	const reasonText = {
		manual: "bạn đã tắt",
		insufficient: "hết Star",
		expired: "hết giới hạn 2 giờ",
		max_rounds: "đủ kế hoạch",
		no_team: "đội hình không còn thú để đánh",
		no_user: "không tìm thấy hồ sơ",
		error: "gặp lỗi, phiên dừng an toàn",
	}[reason] || reason;
	if (session.kind === "autobattle") {
		const net = stats.earned - stats.spent;
		return (
			`⚔️ **Autobattle đã dừng** (${reasonText}).\n` +
			`Trận: **${stats.rounds}** (thắng ${stats.wins} · thua ${stats.losses}) · ` +
			`phí ${stats.spent.toLocaleString()} Star · nhận ${stats.earned.toLocaleString()} Star · ` +
			`lãi/lỗ **${net >= 0 ? "+" : ""}${net.toLocaleString()} Star** ✨\n` +
			`Bật lại bằng \`cs autobattle\` nha!`
		);
	}
	const rarityText = Object.entries(stats.rarityCounts || {})
		.sort((a, b) => (RARITY_RANK[b[0]] || 0) - (RARITY_RANK[a[0]] || 0))
		.map(([rarity, count]) => `${{ common: "Thường", uncommon: "Khá hiếm", rare: "Hiếm", epic: "Sử thi", legendary: "Huyền thoại", mythical: "Thần thoại", seasonal: "Mùa lễ" }[rarity] || rarity} x${count}`)
		.join(" · ");
	const best = stats.best ?
		`${stats.best.emoji} ${stats.best.name}${stats.best.isShiny ? " ✨SHINY" : ""} (${({ common: "Thường", uncommon: "Khá hiếm", rare: "Hiếm", epic: "Sử thi", legendary: "Huyền thoại", mythical: "Thần thoại", seasonal: "Mùa lễ" }[stats.best.rarity] || stats.best.rarity)})`
	:	"—";
	return (
		`🏹 **Autohunt xong** (${reasonText}) · Bắt được **${stats.rounds} thú**\n` +
		(rarityText ? `${rarityText}\n` : "") +
		`Hiếm nhất: **${best}**${stats.shiny ? ` · ✨ shiny x${stats.shiny}` : ""}\n` +
		`Tiêu ${stats.spent.toLocaleString()} Star · nhặt lại ${stats.earned.toLocaleString()} Star · Điểm Tinh Tú +${stats.starPoints.toLocaleString()}`
	);
}

function progressPercent(session, now = Date.now()) {
	const maxRounds = session.maxRounds || maxRoundsFor(session.kind);
	const ticks = Math.ceil(maxRounds / (session.kind === "autohunt" ? AUTOHUNT_HUNTS_PER_TICK : 1));
	const plannedMs = Math.max(1, Math.min(session.endsAt - session.startedAt, ticks * intervalFor(session.kind)));
	const byTime = ((now - session.startedAt) / plannedMs) * 100;
	const byRounds = (session.stats.rounds / Math.max(1, maxRounds)) * 100;
	return Math.max(0, Math.min(100, Math.floor(Math.max(byTime, byRounds))));
}

function statusText(session, now = Date.now()) {
	const remainMs = Math.max(0, session.endsAt - now);
	const remainMin = Math.ceil(remainMs / 60000);
	const label = session.kind === "autobattle" ? "⚔️ Autobattle" : "🏹 Autohunt";
	const percent = progressPercent(session, now);
	const unit = session.kind === "autobattle" ? "trận" : "thú";
	return `${label} đang chạy · **${session.stats.rounds} ${unit}** · ${percent}% · còn ~${remainMin} phút`;
}

async function persist(DataBase, session) {
	await setJson(DataBase, "autosession", session.userId, {
		kind: session.kind,
		userId: session.userId,
		channelId: session.channelId,
		guildId: session.guildId || null,
		startedAt: session.startedAt,
		endsAt: session.endsAt,
		stats: session.stats,
		maxRounds: session.maxRounds || null,
	}).catch(() => null);
}

async function finishSession(DataBase, session, reason, notify = true) {
	if (session._finishPromise) return session._finishPromise;
	session._finishPromise = (async () => {
		if (session.timer) clearTimeout(session.timer);
		if (session.statusTimer) clearInterval(session.statusTimer);
		if (sessions.get(session.userId) === session) sessions.delete(session.userId);
		await deleteJson(DataBase, "autosession", session.userId).catch(() => null);
		const summary = summaryText(session, reason);
		let shown = false;
		if (session.statusMessage?.edit) {
			shown = await session.statusMessage.edit({ content: summary, embeds: [], components: [] }).then(() => true).catch(() => false);
		}
		if (notify && !shown && session.notify) await session.notify(summary).catch(() => null);
		return { session, reason, summary };
	})();
	return session._finishPromise;
}

async function tick(DataBase, session, deps) {
	if (sessions.get(session.userId) !== session) return;
	const now = deps.now();
	if (now >= session.endsAt) return finishSession(DataBase, session, "expired");
	if (session.stats.rounds >= (session.maxRounds || maxRoundsFor(session.kind))) return finishSession(DataBase, session, "max_rounds");
	let outcomes = [];
	let failure = null;
	try {
		// Khóa theo người dùng: lượt tự động không chen giữa các thao tác
		// nhiều bước khác của cùng người (trade/kết duyên...). Autohunt
		// chạy 3 hunt tay trong một lượt 30 giây; hết Star giữa chừng thì
		// giữ các hunt đã xong rồi dừng phiên.
		await withLocks([userLockKey(session.userId)], async () => {
			const batch = session.kind === "autobattle" ? 1 : AUTOHUNT_HUNTS_PER_TICK;
			for (let i = 0; i < batch; i += 1) {
				if (session.stats.rounds + outcomes.length >= (session.maxRounds || maxRoundsFor(session.kind))) break;
				const outcome = session.kind === "autobattle" ?
					await performAutoBattle(DataBase, session.userId, new Date(now), deps.rng)
				:	await performAutoHunt(DataBase, session.userId, new Date(now), deps.rng, i === 0 ? AUTOHUNT_COST : 0);
				if (!outcome.ok) {
					failure = outcome;
					break;
				}
				outcomes.push(outcome);
			}
		});
	} catch (error) {
		console.error(`[${session.kind}] tick error:`, error);
		return finishSession(DataBase, session, "error");
	}
	if (failure && outcomes.length === 0) {
		if (failure.reason === "cooldown") {
			// Vừa battle tay xong: chờ lượt sau, không dừng phiên.
			session.timer = deps.setTimeout(() => tick(DataBase, session, deps), intervalFor(session.kind));
			return;
		}
		return finishSession(DataBase, session, failure.reason);
	}
	const stats = session.stats;
	for (const outcome of outcomes) {
	stats.rounds += 1;
	stats.spent += outcome.cost;
	stats.earned += outcome.earned || 0;
	if (session.kind === "autobattle") {
		if (outcome.victory) stats.wins += 1;
		else stats.losses += 1;
	} else {
		stats.starPoints += outcome.points || 0;
		stats.rarityCounts = stats.rarityCounts || {};
		stats.rarityCounts[outcome.rarity] = (stats.rarityCounts[outcome.rarity] || 0) + 1;
		if (outcome.isShiny) stats.shiny += 1;
		const rank = RARITY_RANK[outcome.rarity] || 0;
		if (!stats.best || rank > stats.best.rank || (rank === stats.best.rank && outcome.isShiny && !stats.best.isShiny)) {
			stats.best = {
				rank,
				rarity: outcome.rarity,
				name: outcome.animal.displayName || outcome.animal.name,
				emoji: outcome.animal.emoji,
				isShiny: Boolean(outcome.isShiny),
			};
		}
	}
	if (deps.onRound) await deps.onRound(session, outcome).catch(() => null);
	}
	if (sessions.get(session.userId) !== session) return; // đã tắt tay giữa lượt, không ghi sống lại phiên
	await persist(DataBase, session);
	if (sessions.get(session.userId) !== session) {
		await deleteJson(DataBase, "autosession", session.userId).catch(() => null);
		return;
	}
	if (failure) return finishSession(DataBase, session, failure.reason);
	if (stats.rounds >= (session.maxRounds || maxRoundsFor(session.kind))) return finishSession(DataBase, session, "max_rounds");
	if (deps.now() >= session.endsAt) return finishSession(DataBase, session, "expired");
	session.timer = deps.setTimeout(() => tick(DataBase, session, deps), intervalFor(session.kind));
}

// deps: { now, setTimeout, rng, onRound } — tiêm được để test logic.
async function startSession(DataBase, { kind, userId, channelId, guildId, notify, budget, durationMs }, deps = {}) {
	const fullDeps = {
		now: deps.now || (() => Date.now()),
		setTimeout: deps.setTimeout || setTimeout,
		rng: deps.rng || Math.random,
		onRound: deps.onRound || null,
	};
	if (sessions.has(userId) || startingUsers.has(userId)) {
		return { ok: false, reason: "already_running", session: sessions.get(userId) || null };
	}
	startingUsers.add(userId);
	try {
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) return { ok: false, reason: "no_user" };
	const cost = kind === "autobattle" ? BATTLE_ENTRY_COST : AUTOHUNT_COST;
	if (kind === "autobattle" && resolveTeam(userDB).team.length === 0) return { ok: false, reason: "no_team" };
	if (Number(userDB.coin || 0) < cost) return { ok: false, reason: "insufficient", cost, coin: Number(userDB.coin || 0) };
	const startedAt = fullDeps.now();
	// Ngân sách/thời lượng chọn trước (học cơ chế OwO): quy ra trần số
	// lượt, không vượt trần phiên 2 giờ.
	let plannedRounds = maxRoundsFor(kind);
	if (budget) plannedRounds = Math.min(plannedRounds, Math.floor(budget / cost) * (kind === "autohunt" ? AUTOHUNT_HUNTS_PER_TICK : 1));
	if (durationMs) {
		const ticks = Math.max(1, Math.floor(durationMs / intervalFor(kind)));
		plannedRounds = Math.min(plannedRounds, ticks * (kind === "autohunt" ? AUTOHUNT_HUNTS_PER_TICK : 1));
	}
	if (plannedRounds < 1) return { ok: false, reason: "insufficient", cost, coin: Number(userDB.coin || 0) };
	const session = {
		kind,
		userId,
		channelId,
		guildId: guildId || null,
		notify,
		startedAt,
		endsAt: startedAt + Math.min(AUTO_SESSION_MAX_MS, durationMs || AUTO_SESSION_MAX_MS),
		maxRounds: plannedRounds,
		stats: emptyStats(kind),
		timer: null,
	};
	sessions.set(userId, session);
	await persist(DataBase, session);
	// Lượt đầu chạy ngay, các lượt sau cách nhau đúng chu kỳ.
	session.timer = fullDeps.setTimeout(() => tick(DataBase, session, fullDeps), 0);
	return { ok: true, session, cost, plannedRounds };
	} finally {
		startingUsers.delete(userId);
	}
}

async function stopSession(DataBase, userId) {
	const session = sessions.get(userId);
	if (!session) return { ok: false, reason: "not_running" };
	const done = await finishSession(DataBase, session, "manual", false);
	return { ok: true, ...done };
}

function getSession(userId) {
	return sessions.get(userId) || null;
}

// Khôi phục sau restart: phiên còn hạn chạy tiếp ở kênh cũ (không chạy
// bù lượt lỡ), phiên hết hạn xóa an toàn. makeNotify(channelId) trả hàm
// gửi tin; kênh không còn thì phiên vẫn chạy nhưng không báo được.
async function restoreAutoSessions(DataBase, makeNotify, deps = {}) {
	const fullDeps = {
		now: deps.now || (() => Date.now()),
		setTimeout: deps.setTimeout || setTimeout,
		rng: deps.rng || Math.random,
		onRound: deps.onRound || null,
	};
	const rows = await listJson(DataBase, "autosession").catch(() => []);
	let restored = 0;
	for (const { key, value } of rows) {
		if (!value?.userId || !["autohunt", "autobattle"].includes(value.kind) || sessions.has(value.userId)) continue;
		if (!value.endsAt || fullDeps.now() >= value.endsAt) {
			await deleteJson(DataBase, "autosession", key).catch(() => null);
			continue;
		}
		const session = {
			kind: value.kind,
			userId: value.userId,
			channelId: value.channelId,
			guildId: value.guildId || null,
			notify: null,
			startedAt: value.startedAt || fullDeps.now(),
			endsAt: value.endsAt,
			stats: { ...emptyStats(value.kind), ...(value.stats || {}) },
			maxRounds: value.maxRounds || null,
			timer: null,
		};
		sessions.set(session.userId, session);
		session.notify = makeNotify ? await makeNotify(value.channelId, value.userId).catch(() => null) : null;
		if (sessions.get(session.userId) !== session) continue;
		session.timer = fullDeps.setTimeout(() => tick(DataBase, session, fullDeps), intervalFor(session.kind));
		restored += 1;
	}
	return restored;
}

module.exports = {
	AUTOHUNT_INTERVAL_MS,
	AUTOHUNT_HUNTS_PER_TICK,
	AUTOHUNT_COST,
	AUTOBATTLE_INTERVAL_MS,
	AUTO_SESSION_MAX_MS,
	AUTOHUNT_MAX_ROUNDS,
	AUTOBATTLE_MAX_ROUNDS,
	performAutoHunt,
	performAutoBattle,
	startSession,
	stopSession,
	getSession,
	restoreAutoSessions,
	summaryText,
	statusText,
	progressPercent,
	// Chỉ cho test: dọn phiên trong bộ nhớ giữa các ca.
	_clearSessionsForTest() {
		for (const session of sessions.values()) if (session.timer) clearTimeout(session.timer);
		sessions.clear();
	},
};
