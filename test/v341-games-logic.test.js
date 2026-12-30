// Cosmicstar v3.4.1 phạm vi B: blackjack cọc/mời, battle đội rỗng,
// coinflip/slots một update ròng, lottery/weekly/announcement grant
// pending, quest tự reset giờ VN, cookie/thank, feed/play, dice/wheel,
// weapons/battleTeam. DB giả trong bộ nhớ, không chạy bot/token.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Module = require("node:module");

// Rút ngắn animation setTimeout của coinflip/slots/dice/wheel.
const realSetTimeout = global.setTimeout;
global.setTimeout = (fn, _ms, ...args) => realSetTimeout(fn, 0, ...args);

class Builder {
	constructor() {
		this.components = [];
		this.fields = [];
	}
	setTitle(v) { this.title = v; return this; }
	setDescription(v) { this.description = v; return this; }
	setColor(v) { this.color = v; return this; }
	setFooter(v) { this.footer = v; return this; }
	setThumbnail(v) { this.thumbnail = v; return this; }
	setTimestamp() { return this; }
	setImage(v) { this.image = v; return this; }
	addFields(...f) { this.fields.push(...f.flat()); return this; }
	addComponents(...c) { this.components.push(...c.flat()); return this; }
	setCustomId(v) { this.customId = v; return this; }
	setLabel(v) { this.label = v; return this; }
	setStyle(v) { this.style = v; return this; }
	setEmoji(v) { this.emoji = v; return this; }
	setDisabled(v) { this.disabled = v; return this; }
	static from(other) {
		const b = new Builder();
		Object.assign(b, other);
		b.fields = [...(other?.fields || [])];
		b.components = [...(other?.components || [])];
		return b;
	}
}
const useHooks = new Map();
const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "discord.js") {
		return {
			EmbedBuilder: Builder,
			ButtonBuilder: Builder,
			ActionRowBuilder: Builder,
			ButtonStyle: { Success: 3, Danger: 4, Primary: 1, Secondary: 2 },
			ComponentType: { Button: 2 },
		};
	}
	if (request === "zihooks") return { useHooks };
	return originalLoad.call(this, request, ...args);
};

// ---------- DB giả ----------
function clone(v) {
	return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}
function getPath(doc, path) {
	return path.split(".").reduce((cur, part) => (cur == null ? undefined : cur[part]), doc);
}
function setPath(doc, path, value) {
	const parts = path.split(".");
	let cur = doc;
	for (const part of parts.slice(0, -1)) {
		if (!cur[part] || typeof cur[part] !== "object") cur[part] = {};
		cur = cur[part];
	}
	cur[parts[parts.length - 1]] = value;
}
function matchValue(actual, expected) {
	if (expected && typeof expected === "object" && !(expected instanceof Date) && !Array.isArray(expected)) {
		return Object.entries(expected).every(([op, val]) => {
			switch (op) {
				case "$gte": return actual != null && actual >= val;
				case "$gt": return actual != null && actual > val;
				case "$lte": return actual != null && new Date(actual) <= new Date(val);
				case "$lt": return actual != null && new Date(actual) < new Date(val);
				case "$exists": return val ? actual !== undefined : actual === undefined;
				case "$ne": return Array.isArray(actual) ? !actual.some((x) => String(x) === String(val)) : String(actual) !== String(val);
				case "$regex": return typeof actual === "string" && new RegExp(val).test(actual);
				case "$elemMatch":
					return Array.isArray(actual) && actual.some((item) =>
						Object.entries(val).every(([k, v]) => String(item?.[k]) === String(v)),
					);
				default: return false;
			}
		});
	}
	if (expected === null) return actual === null || actual === undefined;
	if (expected instanceof Date) return actual != null && new Date(actual).getTime() === expected.getTime();
	if (Array.isArray(actual)) return actual.some((x) => String(x) === String(expected));
	return String(actual) === String(expected);
}
function matches(doc, filter) {
	return Object.entries(filter || {}).every(([key, expected]) => {
		if (key === "$or") return expected.some((f) => matches(doc, f));
		if (key === "$and") return expected.every((f) => matches(doc, f));
		return matchValue(getPath(doc, key), expected);
	});
}
function applyUpdate(doc, update, isInsert, filter) {
	for (const [op, fields] of Object.entries(update || {})) {
		if (op === "$setOnInsert" && !isInsert) continue;
		for (const [field, value] of Object.entries(fields)) {
			const val = value instanceof Date ? value.toISOString() : clone(value);
			if (op === "$set" || op === "$setOnInsert") {
				if (field.includes(".$.")) {
					const [arrayField, sub] = field.split(".$.");
					const elemMatch = filter?.[arrayField]?.$elemMatch || {};
					const item = (getPath(doc, arrayField) || []).find((it) =>
						Object.entries(elemMatch).every(([k, v]) => String(it?.[k]) === String(v)),
					);
					if (item) item[sub] = val;
				} else setPath(doc, field, val);
			} else if (op === "$inc") setPath(doc, field, (Number(getPath(doc, field)) || 0) + value);
			else if (op === "$addToSet") {
				const cur = getPath(doc, field);
				const arr = Array.isArray(cur) ? cur : [];
				if (!arr.some((x) => String(x) === String(value))) arr.push(clone(value));
				setPath(doc, field, arr);
			} else if (op === "$pull") {
				const cur = getPath(doc, field);
				setPath(doc, field, (Array.isArray(cur) ? cur : []).filter((x) => String(x) !== String(value)));
			}
		}
	}
	return doc;
}
function makeModel(store) {
	return {
		async findOne(filter) {
			const doc = store.find((d) => matches(d, filter));
			return doc ? clone(doc) : null;
		},
		async find(filter = {}) {
			return store.filter((d) => matches(d, filter)).map(clone);
		},
		async findOneAndUpdate(filter, update, options = {}) {
			let doc = store.find((d) => matches(d, filter));
			if (!doc) {
				if (!options.upsert) return null;
				doc = {};
				for (const [k, v] of Object.entries(filter)) {
					if (!k.startsWith("$") && !k.includes(".") && !(v && typeof v === "object")) doc[k] = v;
				}
				applyUpdate(doc, update, true, filter);
				store.push(doc);
				return clone(doc);
			}
			applyUpdate(doc, update, false, filter);
			return clone(doc);
		},
		async updateOne(filter, update) {
			const doc = store.find((d) => matches(d, filter));
			if (!doc) return { modifiedCount: 0, matchedCount: 0 };
			applyUpdate(doc, update, false, filter);
			return { modifiedCount: 1, matchedCount: 1 };
		},
	};
}
function makeDb(users = [], data = []) {
	return { ZiUser: makeModel(users), ZiData: makeModel(data), _users: users, _data: data };
}
function userRow(db, id) {
	return db._users.find((u) => u.userID === id);
}
function questSeed(type = "gamble") {
	const now = new Date();
	return {
		lastQuestReset: now.toISOString(),
		lastWeeklyReset: now.toISOString(),
		dailyQuests: [{ id: "dq1", type, target: 3, progress: 0, completed: false, claimed: false, reward: { zigold: 1, xp: 1 }, description: "x" }],
		weeklyQuests: [{ id: "wq1", type, questType: "weekly", name: "W", target: 15, progress: 0, completed: false, claimed: false, reward: { zigold: 1, xp: 1 }, description: "x", emoji: "x" }],
	};
}
function discordUser(id, username = id) {
	return {
		id,
		username,
		bot: false,
		displayAvatarURL: () => "https://example.invalid/a.png",
		toString() { return `<@${id}>`; },
		send: async () => {},
	};
}
function baseInteraction(user, options = {}) {
	const interaction = {
		user,
		member: { displayName: user.username },
		client: { user: discordUser("bot", "bot") },
		options: {
			getUser: (name) => options[name] ?? null,
			getString: (name) => options[name] ?? null,
			getInteger: (name) => options[name] ?? null,
		},
		replies: [],
		edits: [],
		updates: [],
		followUps: [],
		replied: false,
		deferred: false,
		async reply(payload) {
			this.replies.push(payload);
			this.replied = true;
			this._message = {
				id: "m1",
				edit: async (p) => { this.edits.push(p); return p; },
				createMessageComponentCollector: () => this._collector,
			};
			return this._message;
		},
		async fetchReply() { return this._message; },
		async editReply(payload) { this.edits.push(payload); return payload; },
		async update(payload) { this.updates.push(payload); return payload; },
		async followUp(payload) { this.followUps.push(payload); return payload; },
		async deferReply() { this.deferred = true; },
	};
	return interaction;
}
function makeCollector() {
	const handlers = {};
	return {
		handlers,
		on(event, fn) { handlers[event] = fn; },
		stop(reason) { this.stopped = reason; queueMicrotask(() => handlers.end?.([], reason)); },
		resetTimer() { this.reset = true; },
	};
}
function buttonInteraction(user, customId, extra = {}) {
	return {
		user,
		customId,
		replies: [],
		followUps: [],
		async reply(p) { this.replies.push(p); },
		async followUp(p) { this.followUps.push(p); },
		async deferUpdate() {},
		...extra,
	};
}
const tick = () => new Promise((r) => realSetTimeout(r, 30));

const blackjack = require("../commands/games/blackjack.js");
const battle = require("../commands/games/battle.js");
const coinflip = require("../commands/games/coinflip.js");
const slots = require("../commands/games/slots.js");
const dice = require("../commands/games/dice.js");
const wheel = require("../commands/games/wheel.js");
const cookie = require("../commands/games/cookie.js");
const feed = require("../commands/games/feed.js");
const play = require("../commands/games/play.js");
const questsCmd = require("../commands/games/quests.js");
const claimQuest = require("../functions/button/claim_quest.js");
const thankCookie = require("../functions/button/B_thankCookie.js");
const { resolveTeam, saveTeam } = require("../utils/battleTeam.js");
const { rerollDailyQuest } = require("../utils/questsCore.js");
const { grantWeaponDrops } = require("../utils/weapons.js");
const { buyTickets, drawLottery } = require("../utils/lotteryCore.js");
const { settleWeekly, recordHuntProgress } = require("../utils/weekly.js");
const { claimAnnouncementGift } = require("../utils/announcements.js");

function setHooks(db, ziRank) {
	useHooks.set("db", db);
	useHooks.set("functions", new Map([["ZiRank", ziRank || { execute: async () => {} }]]));
}

// ---------- Blackjack ----------
test("blackjack: không đủ cọc 100 thì không mở ván, không trừ tiền", async () => {
	const db = makeDb([{ userID: "u1", coin: 50, starterGranted: true }]);
	setHooks(db);
	const interaction = baseInteraction(discordUser("u1"));
	await blackjack.execute({ interaction });
	assert.equal(userRow(db, "u1").coin, 50);
	assert.match(interaction.replies[0].content, /chỉ có 50/);
	assert.equal(blackjack._openBlackjackUsers.has("u1"), false);
});

test("blackjack: solo timeout mất cọc, không clamp theo số dư", async () => {
	const db = makeDb([{ userID: "u1", coin: 1000, starterGranted: true, ...questSeed() }]);
	setHooks(db);
	const interaction = baseInteraction(discordUser("u1"));
	interaction._collector = makeCollector();
	await blackjack.execute({ interaction });
	assert.equal(userRow(db, "u1").coin, 900, "cọc trừ trước khi chia bài");
	await interaction._collector.handlers.end([], "time");
	assert.equal(userRow(db, "u1").coin, 900, "timeout thua mất cọc, không trừ thêm");
	assert.equal(blackjack._openBlackjackUsers.has("u1"), false);
});

test("blackjack: hòa hoàn cọc (bài cố định 20 vs 20)", async () => {
	const db = makeDb([{ userID: "u1", coin: 1000, starterGranted: true, ...questSeed() }]);
	setHooks(db);
	const interaction = baseInteraction(discordUser("u1"));
	interaction._collector = makeCollector();
	const originalRandom = Math.random;
	Math.random = () => 0.999999; // shuffle giữ nguyên thứ tự bộ bài
	try {
		await blackjack.execute({ interaction });
		await interaction._collector.handlers.collect(buttonInteraction(discordUser("u1"), "stand"));
	} finally {
		Math.random = originalRandom;
	}
	assert.equal(userRow(db, "u1").coin, 1000, "hòa nhận về đúng cọc 100");
	assert.equal(blackjack._PAYOUT_BY_RESULT.win, 200);
	assert.equal(blackjack._PAYOUT_BY_RESULT.blackjack, 250);
});

test("blackjack: opponent từ chối thì hoàn cọc người mời, opponent không bị trừ/khóa", async () => {
	const db = makeDb([
		{ userID: "u1", coin: 1000, starterGranted: true },
		{ userID: "u2", coin: 500, starterGranted: true },
	]);
	setHooks(db);
	const opponent = discordUser("u2");
	const interaction = baseInteraction(discordUser("u1"), { opponent });
	interaction._collector = makeCollector();
	await blackjack.execute({ interaction });
	assert.equal(userRow(db, "u1").coin, 900);
	assert.equal(userRow(db, "u2").coin, 500, "chưa chấp nhận thì không trừ cọc opponent");
	assert.equal(blackjack._openBlackjackUsers.has("u2"), false);
	await interaction._collector.handlers.collect(buttonInteraction(opponent, "bj_decline"));
	await tick();
	assert.equal(userRow(db, "u1").coin, 1000, "hoàn cọc người mời");
	assert.equal(userRow(db, "u2").coin, 500);
});

test("blackjack: opponent chấp nhận nhưng không đủ cọc thì hủy + hoàn cọc người mời", async () => {
	const db = makeDb([
		{ userID: "u1", coin: 1000, starterGranted: true },
		{ userID: "u2", coin: 30, starterGranted: true },
	]);
	setHooks(db);
	const opponent = discordUser("u2");
	const interaction = baseInteraction(discordUser("u1"), { opponent });
	interaction._collector = makeCollector();
	await blackjack.execute({ interaction });
	await interaction._collector.handlers.collect(buttonInteraction(opponent, "bj_accept"));
	await tick();
	assert.equal(userRow(db, "u1").coin, 1000);
	assert.equal(userRow(db, "u2").coin, 30);
});

// ---------- Battle / battleTeam ----------
test("battle: chỉ có thú seasonal thì đội rỗng, không vào trận/trừ phí", async () => {
	const seasonalOnly = { userID: "u1", coin: 1000, huntStats: { seasonal_banh_chung: { count: 5 } } };
	assert.equal(resolveTeam(seasonalOnly).team.length, 0);
	const db = makeDb([seasonalOnly]);
	setHooks(db);
	const interaction = baseInteraction(discordUser("u1"));
	await battle.execute({ interaction });
	assert.equal(userRow(db, "u1").coin, 1000);
	assert.match(interaction.replies[0].embeds[0].title, /Không có animals/);
});

test("saveTeam: >3 loài từ chối, chưa có hồ sơ không upsert trống", async () => {
	const db = makeDb([{ userID: "u1", huntStats: { common_cat: { count: 1 } } }]);
	assert.equal((await saveTeam(db, "u1", ["a", "b", "c", "d"])).reason, "too_many");
	assert.equal((await saveTeam(db, "ghost", ["common_cat"])).reason, "no_user");
	assert.equal(db._users.length, 1, "không tạo hồ sơ trống");
	assert.equal((await saveTeam(db, "u1", ["common_cat"])).ok, true);
});

// ---------- Coinflip / slots ----------
test("coinflip: side lạ báo lỗi, không trừ tiền", async () => {
	const db = makeDb([{ userID: "u1", coin: 1000 }]);
	setHooks(db);
	const interaction = baseInteraction(discordUser("u1"), { side: "edge", bet: 100 });
	await coinflip.execute({ interaction, lang: {} });
	assert.equal(userRow(db, "u1").coin, 1000);
	assert.match(interaction.replies[0].embeds[0].description, /Ngửa/);
});

test("coinflip thắng: một update ròng + quest gamble", async () => {
	const db = makeDb([{ userID: "u1", coin: 1000, xp: 1, ...questSeed("gamble") }]);
	setHooks(db);
	let coinUpdates = 0;
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (update.$inc?.coin !== undefined) coinUpdates += 1;
		return original(filter, update, options);
	};
	const interaction = baseInteraction(discordUser("u1"), { side: "heads", bet: 100 });
	const originalRandom = Math.random;
	Math.random = () => 0.1; // heads
	try {
		await coinflip.execute({ interaction, lang: {} });
		await tick();
	} finally {
		Math.random = originalRandom;
	}
	assert.equal(coinUpdates, 1, "chỉ một update tiền ròng");
	assert.equal(userRow(db, "u1").coin, 1095);
	assert.equal(userRow(db, "u1").dailyQuests[0].progress, 1);
});

test("slots triple: một update ròng, payout đúng", async () => {
	const db = makeDb([{ userID: "u1", coin: 1000, xp: 1, ...questSeed("gamble") }]);
	setHooks(db);
	const interaction = baseInteraction(discordUser("u1"), { bet: 100 });
	const originalRandom = Math.random;
	Math.random = () => 0; // ba biểu tượng đầu tiên giống nhau
	try {
		await slots.execute({ interaction });
		await tick();
	} finally {
		Math.random = originalRandom;
	}
	assert.equal(userRow(db, "u1").coin, 1000 - 100 + 2000);
	assert.equal(userRow(db, "u1").dailyQuests[0].progress, 1);
});

// ---------- Dice / wheel ----------
test("dice: không đủ Star sau deferReply dùng editReply", async () => {
	const db = makeDb([{ userID: "u1", coin: 10 }]);
	setHooks(db);
	const interaction = baseInteraction(discordUser("u1"), { prediction: 7, bet: 100 });
	await dice.execute({ interaction });
	assert.equal(interaction.replies.length, 0, "không reply lần hai sau defer");
	assert.match(interaction.edits.at(-1).embeds[0].title, /Không đủ Star/);
	assert.equal(userRow(db, "u1").coin, 10);
});

test("wheel: footer XP đúng xpReward thật (small win +5)", async () => {
	const db = makeDb([{ userID: "u1", coin: 1000, ...questSeed("gamble") }]);
	let xpGiven = null;
	setHooks(db, { execute: async ({ XpADD }) => { xpGiven = XpADD; } });
	const interaction = baseInteraction(discordUser("u1"), { bet: 100 });
	const originalRandom = Math.random;
	Math.random = () => 0.5; // Small Win x1.2
	try {
		await wheel.execute({ interaction });
	} finally {
		Math.random = originalRandom;
	}
	assert.equal(xpGiven, 5);
	assert.match(interaction.edits.at(-1).embeds[0].footer.text, /\+5 XP/);
	assert.equal(userRow(db, "u1").coin, 1020);
});

// ---------- Lottery / weekly / announcements ----------
test("lottery: grant trượt chưa có cờ thì pending, không chốt paid; thử lại trao được", async () => {
	const date = "2026-12-27";
	const db = makeDb(
		[{ userID: "w", coin: 0, claimedEvents: [], starterGranted: true }],
		[{ type: "lottery", key: date, value: JSON.stringify({ date, pot: 1000, entries: { w: 10 }, drawn: true, winnerID: "w", prize: 950, totalTickets: 10, paid: false }) }],
	);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	let failGrant = true;
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (failGrant && update.$addToSet?.claimedEvents) return null;
		return original(filter, update, options);
	};
	const drawAt = new Date("2026-12-27T13:00:00.000Z");
	const first = await drawLottery(db, date, drawAt, () => 0);
	assert.equal(first.ok, false);
	assert.equal(first.reason, "grant_pending");
	assert.equal(JSON.parse(db._data[0].value).paid, false);
	assert.equal(userRow(db, "w").coin, 0);
	failGrant = false;
	const second = await drawLottery(db, date, drawAt, () => 0);
	assert.equal(second.ok, true);
	assert.equal(userRow(db, "w").coin, 950);
	assert.equal(JSON.parse(db._data[0].value).paid, true);
});

test("lottery: ghi quỹ lỗi + hoàn trượt thì refunded=false", async () => {
	const db = makeDb([{ userID: "u1", coin: 1000, starterGranted: true }]);
	db.ZiData.findOneAndUpdate = async () => null; // ghi quỹ trượt
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (update.$inc?.coin > 0) return null; // hoàn tiền trượt
		return original(filter, update, options);
	};
	const res = await buyTickets(db, "u1", 1, new Date("2026-12-27T02:00:00.000Z"));
	assert.equal(res.ok, false);
	assert.equal(res.reason, "db_error");
	assert.equal(res.refunded, false);
});

test("lottery: mua vé lấy now trong khóa, qua 20:00 vào kỳ ngày mai", async () => {
	const db = makeDb([{ userID: "u1", coin: 1000, starterGranted: true }]);
	// Đồng hồ giả: lúc gọi lệnh 19:59 VN, ensureUser xong đã 20:01 VN.
	let clock = new Date("2026-12-30T12:59:00.000Z").getTime();
	const RealDate = Date;
	class FakeDate extends RealDate {
		constructor(...args) {
			super(...(args.length ? args : [clock]));
		}
		static now() { return clock; }
	}
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	let advanced = false;
	db.ZiUser.findOneAndUpdate = async (...args) => {
		const out = await original(...args);
		if (!advanced) {
			advanced = true;
			clock = new RealDate("2026-12-30T13:01:00.000Z").getTime();
		}
		return out;
	};
	global.Date = FakeDate;
	try {
		const res = await buyTickets(db, "u1", 1);
		assert.equal(res.ok, true);
		assert.equal(res.date, "2026-12-31");
	} finally {
		global.Date = RealDate;
	}
});

test("weekly: chốt mọi tuần cũ còn dữ liệu, grant pending không chốt settled", async () => {
	const db = makeDb([
		{ userID: "a", lootboxes: 0, claimedEvents: [], inventory: {}, weeklyStats: { weekKey: "2026-12-07", hunts: 10, starPoints: 1 } },
		{ userID: "b", lootboxes: 0, claimedEvents: [], inventory: {}, weeklyStats: { weekKey: "2026-12-14", hunts: 9, starPoints: 1 } },
	]);
	const now = new Date("2026-12-21T03:00:00.000Z"); // thứ Hai VN, tuần trước 14/12
	const res = await settleWeekly(db, now);
	assert.equal(res.ok, true);
	assert.deepEqual(res.results.map((r) => r.weekKey), ["2026-12-07", "2026-12-14"]);
	assert.equal(userRow(db, "a").lootboxes, 2);
	assert.equal(userRow(db, "b").lootboxes, 2);

	// Grant trượt chưa có cờ -> pending
	const db2 = makeDb([
		{ userID: "a", lootboxes: 0, claimedEvents: [], inventory: {}, weeklyStats: { weekKey: "2026-12-14", hunts: 10, starPoints: 1 } },
	]);
	const original = db2.ZiUser.findOneAndUpdate.bind(db2.ZiUser);
	let fail = true;
	db2.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (fail && update.$addToSet?.claimedEvents) return null;
		return original(filter, update, options);
	};
	const pending = await settleWeekly(db2, now);
	assert.equal(pending.ok, false);
	assert.equal(JSON.parse(db2._data.find((d) => d.key === "2026-12-14").value).status, "pending");
	fail = false;
	const retried = await settleWeekly(db2, now);
	assert.equal(retried.ok, true);
	assert.equal(userRow(db2, "a").lootboxes, 2);
});

test("recordHuntProgress: update trượt trả ok:false", async () => {
	const db = makeDb([]);
	const res = await recordHuntProgress(db, "ghost", { starPoints: 1, streak: 1 });
	assert.equal(res.ok, false);
});

test("announcement: grant trượt chưa có cờ là grant_pending, có cờ mới already_claimed", async () => {
	const ann = { type: "announcement", key: "ev1", value: JSON.stringify({ title: "T", message: "m", giftCoin: 100, active: true }) };
	const db = makeDb([{ userID: "u1", coin: 0, claimedEvents: [], starterGranted: true }], [ann]);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (update.$addToSet?.claimedEvents) return null;
		return original(filter, update, options);
	};
	assert.equal((await claimAnnouncementGift(db, "u1", "ev1")).reason, "grant_pending");
	userRow(db, "u1").claimedEvents = ["ev1"];
	assert.equal((await claimAnnouncementGift(db, "u1", "ev1")).reason, "already_claimed");
});

// ---------- Quests ----------
test("quest: updateQuestProgress tự reset daily/weekly giờ VN rồi mới cộng", async () => {
	const db = makeDb([{ userID: "u1", coin: 0 }]);
	// RNG tuần hoàn để vòng chọn loại quest không lặp vô hạn khi cạn mảng
	// (makeDailyQuest cũng tiêu thụ Math.random cho id).
	let rollIndex = 0;
	const originalRandom = Math.random;
	Math.random = () => ((rollIndex++ * 0.37) % 1);
	try {
		await questsCmd.updateQuestProgress(db, "u1", "hunt", 1);
	} finally {
		Math.random = originalRandom;
	}
	const row = userRow(db, "u1");
	assert.equal(row.dailyQuests.length, 3);
	assert.equal(row.weeklyQuests.length, 2);
	assert.equal(row.dailyQuests.find((q) => q.type === "hunt").progress, 1);
});

test("quest: reroll nút ngày cũ bị từ chối, không tốn lượt", async () => {
	const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
	const db = makeDb([{
		userID: "u1",
		lastQuestReset: yesterday.toISOString(),
		dailyQuests: [{ id: "old1", type: "hunt", difficulty: "easy", target: 10, progress: 0, completed: false, claimed: false }],
	}]);
	const res = await rerollDailyQuest(db, "u1", "old1");
	assert.equal(res.ok, false);
	assert.equal(res.reason, "stale_quest");
	assert.equal(userRow(db, "u1").lastQuestReroll, undefined);
});

test("claim quest: người lạ nhận ephemeral, menu chủ không bị phá", async () => {
	const db = makeDb([{ userID: "owner", coin: 0, dailyQuests: [] }]);
	setHooks(db);
	const interaction = baseInteraction(discordUser("stranger"));
	interaction.customId = "claim_quest:owner:q1";
	await claimQuest.execute({ interaction });
	assert.equal(interaction.updates.length, 0);
	assert.equal(interaction.replies[0].ephemeral, true);
});

// ---------- Cookie / thank ----------
test("cookie: giao receiver lỗi thì hoàn cooldown, không thưởng giver", async () => {
	const db = makeDb([
		{ userID: "giver", coin: 100, cookiesGiven: 0, cookiesReceived: 0 },
		{ userID: "recv", coin: 0, cookiesGiven: 0, cookiesReceived: 0 },
	]);
	setHooks(db);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (filter.userID === "recv" && update.$inc?.cookiesReceived) return null;
		return original(filter, update, options);
	};
	const interaction = baseInteraction(discordUser("giver"), { user: discordUser("recv") });
	await cookie.execute({ interaction });
	const giver = userRow(db, "giver");
	assert.equal(giver.coin, 100, "không thưởng trước khi giao thành công");
	assert.equal(giver.cookiesGiven, 0);
	assert.equal(giver.lastCookie, null);
	assert.equal(userRow(db, "recv").cookiesReceived, 0);
});

test("thank cookie: fallback find+slice (không .limit), thưởng cả hai, bấm lại không nhân đôi", async () => {
	const giverId = "111111111111111111";
	const recvId = "222222222222222222";
	const db = makeDb([
		{ userID: giverId, coin: 0 },
		{ userID: recvId, coin: 0, thankedCookies: [] },
	]);
	setHooks(db);
	const cookieId = `1234567890_${giverId.slice(-10)}_${recvId.slice(-10)}`;
	const makeInteraction = () => ({
		user: discordUser(recvId),
		customId: "thank_cookie",
		guild: null,
		client: { user: discordUser("bot"), users: { fetch: async (id) => discordUser(id) } },
		message: {
			embeds: [{ footer: { text: `x • ID:${cookieId} • Cosmicstar` } }],
			components: [],
		},
		followUps: [],
		async deferUpdate() {},
		async followUp(p) { this.followUps.push(p); },
		async editReply(p) { this.edited = p; },
	});
	const first = makeInteraction();
	await thankCookie.execute({ interaction: first });
	assert.equal(userRow(db, giverId).coin, 2);
	assert.equal(userRow(db, recvId).coin, 2);
	const second = makeInteraction();
	await thankCookie.execute({ interaction: second });
	assert.equal(userRow(db, giverId).coin, 2);
	assert.match(second.followUps[0].content, /đã cảm ơn/);
});

test("thank cookie: customId đủ ID, người lạ không cảm ơn hộ được", async () => {
	const giverId = "111111111111111111";
	const recvId = "222222222222222222";
	const db = makeDb([{ userID: giverId, coin: 0 }, { userID: recvId, coin: 0, thankedCookies: [] }]);
	setHooks(db);
	const interaction = {
		user: discordUser("333333333333333333"),
		customId: `thank_cookie:${giverId}:${recvId}:999_${giverId}_${recvId}`,
		guild: null,
		client: { user: discordUser("bot"), users: { fetch: async (id) => discordUser(id) } },
		message: { embeds: [], components: [] },
		followUps: [],
		async deferUpdate() {},
		async followUp(p) { this.followUps.push(p); },
		async editReply() {},
	};
	await thankCookie.execute({ interaction });
	assert.match(interaction.followUps[0].content, /không phải người nhận/);
	assert.equal(userRow(db, giverId).coin, 0);
});

// ---------- Feed / play ----------
test("feed: food_type lạ báo lỗi không crash; happiness 0 không thành 100", async () => {
	const db = makeDb([{
		userID: "u1",
		coin: 1000,
		huntStats: { common_cat: { count: 1 } },
		petCare: { happiness: 0, lastFeed: new Date(Date.now() - 24 * 3600 * 1000).toISOString(), totalFeedings: 0 },
		...questSeed("feed"),
	}]);
	setHooks(db);
	const bad = baseInteraction(discordUser("u1"), { food_type: "sushi" });
	await feed.execute({ interaction: bad });
	assert.match(bad.replies[0].content, /không hợp lệ/);
	assert.equal(userRow(db, "u1").coin, 1000);

	const good = baseInteraction(discordUser("u1"), { food_type: "basic" });
	await feed.execute({ interaction: good });
	assert.equal(userRow(db, "u1").petCare.happiness, 20);
	assert.match(good.replies[0].embeds[0].description, /\+20 Happiness\*\* \(0 → 20\)/);
});

test("play: update trượt đọc lại báo đúng giờ cooldown còn lại", async () => {
	const db = makeDb([{
		userID: "u1",
		coin: 0,
		huntStats: { common_cat: { count: 1 } },
		petCare: { happiness: 50, totalPlays: 0 },
		...questSeed("play"),
	}]);
	setHooks(db);
	db.ZiUser.findOneAndUpdate = async () => null; // update trượt
	const originalFindOne = db.ZiUser.findOne.bind(db.ZiUser);
	let reads = 0;
	db.ZiUser.findOne = async (filter) => {
		reads += 1;
		const row = await originalFindOne(filter);
		if (reads > 1 && row) row.petCare = { ...row.petCare, lastPlay: new Date(Date.now() - 5400 * 1000).toISOString() };
		return row;
	};
	const interaction = baseInteraction(discordUser("u1"));
	await play.execute({ interaction });
	assert.match(interaction.replies[0].embeds[0].description, /5 giờ/);
	assert.equal(userRow(db, "u1").coin, 0);
});

// ---------- Weapons ----------
test("weapons: update trượt báo không nhận gì; ensure hồ sơ trước khi trao", async () => {
	const db = makeDb([{ userID: "u1", coin: 0, inventory: { weapons: [] }, weaponShards: 0 }]);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (update.$inc?.weaponShards) return null;
		return original(filter, update, options);
	};
	const rolls = [0.5, 0.1]; // không vũ khí, ra mảnh
	const failed = await grantWeaponDrops(db, "u1", 1, () => rolls.shift());
	assert.equal(failed.failed, true);
	assert.equal(failed.shards, 0);
	assert.equal(userRow(db, "u1").weaponShards, 0);

	const db2 = makeDb([]);
	const rolls2 = [0.5, 0.1];
	const granted = await grantWeaponDrops(db2, "newbie", 1, () => rolls2.shift());
	assert.equal(granted.shards, 1);
	assert.equal(userRow(db2, "newbie").coin, 1000, "hồ sơ ensure kèm quà khởi đầu, không trống");
	assert.equal(userRow(db2, "newbie").weaponShards, 1);
});
