// Cosmicstar v3.3.0: sửa lỗi logic game/kinh tế (cookie trùng hồ sơ,
// double starter, quest ghi đè mảng, shiny bị bán/tặng, blackjack bỏ
// ván, feed/play nhận thưởng đôi, title mốc daily ghi đè inventory,
// streak homnay, antiFarm thiếu tên, zoo vượt mẫu số loài).
// DB giả mô phỏng lớp DB thật: upsert khi filter có điều kiện không
// khớp sẽ TẠO document mới (đúng cơ chế gây trùng hồ sơ), matcher ép
// ngày ISO/Date về timestamp, mỗi thao tác nhường một tick để các
// luồng song song thật sự chen nhau.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const Module = require("node:module");
const useHooks = new Map();

class EmbedBuilder {
	constructor() {
		this.data = { fields: [] };
	}
	static from(embed) {
		const copy = new EmbedBuilder();
		copy.data = JSON.parse(JSON.stringify(embed?.data || { fields: [] }));
		return copy;
	}
	setTitle(v) { this.data.title = v; return this; }
	setColor() { return this; }
	setDescription(v) { this.data.description = v; return this; }
	addFields(...fields) { this.data.fields.push(...fields.flat()); return this; }
	setThumbnail() { return this; }
	setImage() { return this; }
	setFooter(v) { this.data.footer = v; return this; }
	setTimestamp() { return this; }
}
class ButtonBuilder {
	setCustomId(v) { this.customId = v; return this; }
	setLabel() { return this; }
	setStyle() { return this; }
	setEmoji() { return this; }
	setDisabled(v) { this.disabled = v; return this; }
}
class ActionRowBuilder {
	constructor() { this.components = []; }
	addComponents(...components) { this.components.push(...components.flat()); return this; }
}
class StringSelectMenuBuilder {
	setCustomId() { return this; }
	setPlaceholder() { return this; }
	setMinValues() { return this; }
	setMaxValues() { return this; }
	addOptions() { return this; }
}
const discordStub = {
	EmbedBuilder,
	ActionRowBuilder,
	ButtonBuilder,
	StringSelectMenuBuilder,
	ButtonStyle: { Primary: 1, Secondary: 2, Success: 3, Danger: 4 },
	ComponentType: { Button: 2 },
};
const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "zihooks") return { useHooks };
	if (request === "discord.js") return discordStub;
	return originalLoad.call(this, request, ...args);
};

const cookieCommand = require("../commands/games/cookie.js");
const sellCommand = require("../commands/games/sell.js");
const blackjackCommand = require("../commands/games/blackjack.js");
const feedCommand = require("../commands/games/feed.js");
const playCommand = require("../commands/games/play.js");
const zooCommand = require("../commands/games/zoo.js");
const questsCommand = require("../commands/games/quests.js");
const confirmSellAll = require("../functions/button/confirm_sell_all.js");
const confirmSellRarity = require("../functions/button/confirm_sell_rarity.js");
const confirmGive = require("../functions/button/confirm_give.js");
const claimQuestButton = require("../functions/button/claim_quest.js");
const { ensureUser } = require("../utils/shopCore.js");
const { claimAnnouncementGift } = require("../utils/announcements.js");
const { rerollDailyQuest } = require("../utils/questsCore.js");
const { claimDaily } = require("../utils/dailyStreak.js");
const { buildChecklist } = require("../utils/todayChecklist.js");
const { isGameAction } = require("../utils/antiFarm.js");
const animals = require("../data/animals.json");

function clone(v) {
	return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

function getPath(doc, path) {
	return path.split(".").reduce((cur, part) => (cur == null ? undefined : cur[part]), doc);
}
function setPath(doc, path, value) {
	const parts = path.split(".");
	let cur = doc;
	for (let i = 0; i < parts.length - 1; i++) {
		if (!cur[parts[i]] || typeof cur[parts[i]] !== "object") cur[parts[i]] = {};
		cur = cur[parts[i]];
	}
	cur[parts[parts.length - 1]] = value;
}
function toComparable(value) {
	if (value instanceof Date) return value.getTime();
	if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
		const time = new Date(value).getTime();
		if (!Number.isNaN(time)) return time;
	}
	return value;
}
function matchValue(actual, expected) {
	if (expected && typeof expected === "object" && !(expected instanceof Date) && !Array.isArray(expected)) {
		if (expected.$elemMatch) {
			return Array.isArray(actual) && actual.some((item) => matches(item, expected.$elemMatch));
		}
		return Object.entries(expected).every(([op, val]) => {
			const left = toComparable(actual);
			const right = toComparable(val);
			switch (op) {
				case "$lt": return left < right;
				case "$lte": return left <= right;
				case "$gt": return left > right;
				case "$gte": return left >= right;
				case "$exists": return val ? actual !== undefined : actual === undefined;
				case "$ne": return Array.isArray(actual) ? !actual.includes(val) : actual !== val;
				default: return false;
			}
		});
	}
	if (Array.isArray(actual)) return actual.includes(expected);
	return actual === expected;
}
function matches(doc, filter) {
	return Object.entries(filter || {}).every(([key, expected]) => {
		if (key === "$or") return expected.some((f) => matches(doc, f));
		if (key === "$and") return expected.every((f) => matches(doc, f));
		return matchValue(getPath(doc, key), expected);
	});
}
function applyUpdate(doc, update, filter, isInsert) {
	for (const [op, fields] of Object.entries(update || {})) {
		if (op === "$setOnInsert" && !isInsert) continue;
		for (const [rawField, value] of Object.entries(fields)) {
			let field = rawField;
			if (field.includes(".$.")) {
				const [arrayField, rest] = field.split(".$.");
				const elemMatch = filter?.[arrayField]?.$elemMatch;
				const index = elemMatch ? (doc[arrayField] || []).findIndex((item) => matches(item, elemMatch)) : -1;
				if (index === -1) continue;
				field = `${arrayField}.${index}.${rest}`;
			}
			if (op === "$set" || op === "$setOnInsert") setPath(doc, field, clone(value));
			else if (op === "$inc") setPath(doc, field, (getPath(doc, field) || 0) + value);
			else if (op === "$addToSet") {
				const current = getPath(doc, field);
				const array = Array.isArray(current) ? current : [];
				if (!array.includes(value)) array.push(clone(value));
				setPath(doc, field, array);
			}
		}
	}
}

function makeCollection(docs, updates) {
	return {
		async findOne(filter) {
			await tick();
			const doc = docs.find((d) => matches(d, filter));
			return doc ? clone(doc) : null;
		},
		async find(filter) {
			await tick();
			return docs.filter((d) => matches(d, filter)).map(clone);
		},
		async create(data) {
			await tick();
			const doc = clone(data);
			docs.push(doc);
			return clone(doc);
		},
		async updateOne(filter, update, options = {}) {
			await tick();
			updates.push({ filter: clone(filter), update: clone(update) });
			let doc = docs.find((d) => matches(d, filter));
			if (!doc && options.upsert) {
				doc = {};
				for (const [k, v] of Object.entries(filter)) if (!k.startsWith("$") && !k.includes(".")) doc[k] = v;
				applyUpdate(doc, update, filter, true);
				docs.push(doc);
				return { modifiedCount: 0, upsertedCount: 1 };
			}
			if (!doc) return { modifiedCount: 0 };
			applyUpdate(doc, update, filter, false);
			return { modifiedCount: 1 };
		},
		async findOneAndUpdate(filter, update, options = {}) {
			await tick();
			updates.push({ filter: clone(filter), update: clone(update) });
			let doc = docs.find((d) => matches(d, filter));
			if (!doc) {
				if (!options.upsert) return null;
				// Giống prismaDB: không khớp + upsert = tạo document mới
				// từ equality fields + update (nguồn gốc lỗi trùng hồ sơ).
				doc = {};
				for (const [k, v] of Object.entries(filter)) {
					if (!k.startsWith("$") && !k.includes(".") && (v === null || typeof v !== "object")) doc[k] = v;
				}
				applyUpdate(doc, update, filter, true);
				docs.push(doc);
				return clone(doc);
			}
			applyUpdate(doc, update, filter, false);
			return clone(doc);
		},
	};
}

function makeDB(users = [], ziData = []) {
	const docs = users.map(clone);
	const dataDocs = ziData.map(clone);
	const updates = [];
	return {
		_users: docs,
		_updates: updates,
		ZiUser: makeCollection(docs, updates),
		ZiData: makeCollection(dataDocs, []),
	};
}

let ziRankCalls = [];
function setupHooks(db) {
	ziRankCalls = [];
	useHooks.set("db", db);
	useHooks.set(
		"functions",
		new Map([
			[
				"ZiRank",
				{
					async execute(args) {
						ziRankCalls.push(args);
						return {};
					},
				},
			],
		]),
	);
}

function makeUser(id, username = id) {
	return {
		id,
		username,
		globalName: username,
		bot: false,
		displayAvatarURL: () => "https://example.com/avatar.png",
		send: async () => {},
		toString() { return `<@${id}>`; },
	};
}

function makeInteraction({ userId = "u1", options = {}, customId, message } = {}) {
	const replies = [];
	const interaction = {
		user: makeUser(userId),
		member: { displayName: userId },
		client: {
			user: { displayAvatarURL: () => "https://example.com/bot.png" },
			users: { fetch: async (id) => makeUser(id) },
		},
		customId,
		message,
		replies,
		options: {
			getUser: (name) => options[name] ?? null,
			getString: (name) => options[name] ?? null,
			getInteger: (name) => options[name] ?? null,
		},
		async reply(payload) { replies.push(payload); return payload; },
		async editReply(payload) { replies.push(payload); return payload; },
		async update(payload) { replies.push(payload); return payload; },
	};
	return interaction;
}

function embedText(payload) {
	const embed = payload?.embeds?.[0];
	if (!embed) return payload?.content || "";
	const data = embed.data || embed;
	return [data.title, data.description, ...(data.fields || []).map((f) => `${f.name} ${f.value}`)]
		.filter(Boolean)
		.join("\n");
}

// ---- 1. Cookie: tặng lần 2 trong 5 phút không trùng hồ sơ/không cộng thêm
test("cookie: lần tặng thứ hai trong cooldown không tạo hồ sơ trùng, không cộng Sao/XP/quest", async () => {
	const db = makeDB([
		{
			userID: "u1",
			coin: 100,
			cookiesGiven: 0,
			cookiesReceived: 0,
			dailyQuests: [
				{ id: "q1", type: "cookie", target: 10, progress: 0, completed: false, claimed: false },
			],
			lastQuestReset: new Date().toISOString(),
		},
		{ userID: "u2", coin: 0, cookiesReceived: 0 },
	]);
	setupHooks(db);
	const target = makeUser("u2");

	await cookieCommand.execute({ interaction: makeInteraction({ options: { user: target } }) });
	const coinAfterFirst = db._users.find((u) => u.userID === "u1").coin;
	assert.ok(coinAfterFirst > 100);
	assert.equal(ziRankCalls.length, 1);

	const second = makeInteraction({ options: { user: target } });
	await cookieCommand.execute({ interaction: second });
	assert.match(embedText(second.replies[0]), /Cooldown/);
	assert.equal(db._users.filter((u) => u.userID === "u1").length, 1, "không tạo hồ sơ trùng");
	const giver = db._users.find((u) => u.userID === "u1");
	assert.equal(giver.coin, coinAfterFirst, "không cộng Sao lần hai");
	assert.equal(giver.cookiesGiven, 1);
	assert.equal(giver.dailyQuests[0].progress, 1, "quest chỉ cộng một lần");
	assert.equal(ziRankCalls.length, 1, "không cộng XP lần hai");
	assert.equal(db._users.find((u) => u.userID === "u2").cookiesReceived, 1);
});

// ---- 2. Double starter
test("starter: shopCore.ensureUser tạo hồ sơ coin 1000 kèm starterGranted", async () => {
	const db = makeDB([]);
	const user = await ensureUser(db, "new1");
	assert.equal(user.coin, 1000);
	assert.equal(user.starterGranted, true);
});

test("starter: nhận quà sự kiện khi chưa có hồ sơ không bị tặng starter lần hai", async () => {
	const db = makeDB(
		[],
		[{ type: "announcement", key: "ev1", value: JSON.stringify({ title: "Quà", giftCoin: 50, active: true }) }],
	);
	const result = await claimAnnouncementGift(db, "new2", "ev1");
	assert.equal(result.ok, true);
	assert.equal(db._users[0].coin, 1050);
	assert.equal(db._users[0].starterGranted, true);
});

test("starter: người nhận thú qua confirm_give có starterGranted kèm 1000 Sao", async () => {
	const db = makeDB([
		{ userID: "giver", coin: 0, totalAnimals: 3, dailyGives: 0, huntStats: { common_cat: { count: 3, shinyCount: 0 } } },
	]);
	setupHooks(db);
	const interaction = makeInteraction({ userId: "giver", customId: "confirm_give:giver:receiver:cat:1:123" });
	await confirmGive.execute({ interaction });
	const receiver = db._users.find((u) => u.userID === "receiver");
	assert.ok(receiver, "hồ sơ người nhận được tạo");
	assert.equal(receiver.coin, 1000);
	assert.equal(receiver.starterGranted, true);
	assert.equal(receiver.huntStats.common_cat.count, 1);
	assert.equal(db._users.find((u) => u.userID === "giver").huntStats.common_cat.count, 2);
});

// ---- 3. Quest mutex
test("quest: hai updateQuestProgress song song không mất tiến trình", async () => {
	const db = makeDB([
		{
			userID: "u1",
			dailyQuests: [{ id: "q1", type: "hunt", target: 10, progress: 0, completed: false, claimed: false }],
			lastQuestReset: new Date().toISOString(),
		},
	]);
	await Promise.all([
		questsCommand.updateQuestProgress(db, "u1", "hunt", 1),
		questsCommand.updateQuestProgress(db, "u1", "hunt", 1),
	]);
	assert.equal(db._users[0].dailyQuests[0].progress, 2);
});

test("quest: claim chen với update không hồi sinh claimed, không nhận thưởng lặp", async () => {
	const db = makeDB([
		{
			userID: "u1",
			coin: 0,
			dailyQuests: [
				{ id: "q1", type: "hunt", target: 1, progress: 1, completed: true, claimed: false, reward: { zigold: 100, xp: 5 } },
				{ id: "q2", type: "feed", target: 10, progress: 0, completed: false, claimed: false, reward: { zigold: 10, xp: 1 } },
			],
			lastQuestReset: new Date().toISOString(),
		},
	]);
	setupHooks(db);
	const [claim] = await Promise.all([
		claimQuestButton.claimQuestReward(db, "u1", "q1", { zigold: 100, xp: 5 }, false, null, null),
		questsCommand.updateQuestProgress(db, "u1", "feed", 1),
	]);
	assert.equal(claim.success, true);
	assert.equal(db._users[0].coin, 100);
	assert.equal(db._users[0].dailyQuests[0].claimed, true);
	assert.equal(db._users[0].dailyQuests[1].progress, 1, "tiến trình quest khác không bị ghi đè mất");

	const again = await claimQuestButton.claimQuestReward(db, "u1", "q1", { zigold: 100, xp: 5 }, false, null, null);
	assert.equal(again.success, false);
	assert.equal(db._users[0].coin, 100, "không cộng thưởng lần hai");
});

test("quest: reset song song chỉ tạo một bộ quest, reroll song song chỉ đổi một lần", async () => {
	const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
	const db = makeDB([
		{
			userID: "u1",
			dailyQuests: [{ id: "old", type: "hunt", target: 1, progress: 0, completed: false, claimed: false }],
			lastQuestReset: yesterday.toISOString(),
		},
	]);
	const today = new Date().toDateString();
	const [first, second] = await Promise.all([
		questsCommand.resetDailyQuests(db, "u1", today),
		questsCommand.resetDailyQuests(db, "u1", today),
	]);
	assert.deepEqual(
		first.dailyQuests.map((q) => q.id),
		second.dailyQuests.map((q) => q.id),
		"cả hai luồng thấy cùng một bộ quest",
	);
	assert.deepEqual(
		db._users[0].dailyQuests.map((q) => q.id),
		first.dailyQuests.map((q) => q.id),
	);

	const questId = db._users[0].dailyQuests[0].id;
	const results = await Promise.all([
		rerollDailyQuest(db, "u1", questId, new Date(), () => 0),
		rerollDailyQuest(db, "u1", questId, new Date(), () => 0),
	]);
	assert.equal(results.filter((r) => r.ok).length, 1, "chỉ một lần reroll thành công");
});

// ---- 4. Shiny không bị bán/tặng (chỉ lấy non-shiny)
function shinyUser() {
	return {
		userID: "u1",
		coin: 0,
		totalAnimals: 6,
		huntStats: {
			common_cat: { count: 5, shinyCount: 2 },
			common_dog: { count: 1, shinyCount: 1 },
		},
	};
}

test("shiny: /sell theo rarity chỉ bán thú thường, shiny ở lại", async () => {
	const db = makeDB([shinyUser()]);
	setupHooks(db);
	const interaction = makeInteraction({ options: { rarity: "common", amount: null } });
	await sellCommand.execute({ interaction });
	const user = db._users[0];
	assert.equal(user.coin, 3 * 30, "chỉ bán 3 mèo thường");
	assert.equal(user.huntStats.common_cat.count, 2);
	assert.equal(user.huntStats.common_cat.shinyCount, 2);
	assert.equal(user.huntStats.common_dog.count, 1, "chó shiny không bị bán");
});

test("shiny: confirm_sell_all và confirm_sell_rarity chỉ bán thú thường", async () => {
	const dbAll = makeDB([shinyUser()]);
	setupHooks(dbAll);
	await confirmSellAll.execute({ interaction: makeInteraction({}) });
	assert.equal(dbAll._users[0].coin, 90);
	assert.equal(dbAll._users[0].huntStats.common_cat.count, 2);
	assert.equal(dbAll._users[0].huntStats.common_dog.count, 1);

	const dbRarity = makeDB([shinyUser()]);
	setupHooks(dbRarity);
	const interaction = makeInteraction({ message: { embeds: [{ title: "Sell common animals" }] } });
	await confirmSellRarity.execute({ interaction });
	assert.equal(dbRarity._users[0].coin, 90);
	assert.equal(dbRarity._users[0].huntStats.common_cat.count, 2);
	assert.equal(dbRarity._users[0].huntStats.common_dog.count, 1);
});

test("shiny: confirm_give chặn khi chỉ đủ nếu tính cả shiny, tặng được phần thường", async () => {
	const db = makeDB([
		{ userID: "giver", coin: 0, totalAnimals: 3, dailyGives: 0, huntStats: { common_cat: { count: 3, shinyCount: 2 } } },
		{ userID: "receiver", coin: 0, totalAnimals: 0, huntStats: {} },
	]);
	setupHooks(db);
	const tooMany = makeInteraction({ userId: "giver", customId: "confirm_give:giver:receiver:cat:2:1" });
	await confirmGive.execute({ interaction: tooMany });
	assert.match(embedText(tooMany.replies.at(-1)), /shiny/);
	assert.equal(db._users[0].huntStats.common_cat.count, 3, "không trừ thú khi bị chặn");
	assert.equal(db._users[1].huntStats.common_cat, undefined);

	const ok = makeInteraction({ userId: "giver", customId: "confirm_give:giver:receiver:cat:1:2" });
	await confirmGive.execute({ interaction: ok });
	assert.equal(db._users[0].huntStats.common_cat.count, 2, "còn đúng 2 con shiny");
	assert.equal(db._users[0].huntStats.common_cat.shinyCount, 2);
	assert.equal(db._users[1].huntStats.common_cat.count, 1);
});

test("shiny: shinyCount lệch lớn hơn count được kẹp khi đọc, không bán âm", async () => {
	const db = makeDB([
		{ userID: "u1", coin: 7, totalAnimals: 2, huntStats: { common_cat: { count: 2, shinyCount: 5 } } },
	]);
	setupHooks(db);
	const interaction = makeInteraction({ options: { rarity: "common", amount: null } });
	await sellCommand.execute({ interaction });
	assert.equal(db._users[0].coin, 7, "không bán con nào");
	assert.equal(db._users[0].huntStats.common_cat.count, 2);
});

// ---- 5. Blackjack: 1 ván mở/user, timeout tính thua
test("blackjack: không mở được ván thứ hai, timeout trừ như thua và mở khóa", async () => {
	const db = makeDB([{ userID: "u1", coin: 1000, starterGranted: true }]);
	setupHooks(db);
	const collectors = [];
	const makeBjInteraction = () => {
		const interaction = makeInteraction({});
		interaction.fetchReply = async () => ({
			createMessageComponentCollector: () => {
				const collector = {
					handlers: {},
					on(event, fn) { this.handlers[event] = fn; },
					stop(reason) { this.handlers.end?.({}, reason); },
				};
				collectors.push(collector);
				return collector;
			},
		});
		return interaction;
	};

	const originalRandom = Math.random;
	Math.random = () => 0.999999; // bộ bài không xáo: người chơi 20 điểm, chưa chốt
	try {
		await blackjackCommand.execute({ interaction: makeBjInteraction() });
		assert.equal(collectors.length, 1);
		assert.equal(blackjackCommand._openBlackjackUsers.has("u1"), true);

		const second = makeBjInteraction();
		await blackjackCommand.execute({ interaction: second });
		assert.equal(collectors.length, 1, "ván thứ hai không được mở");
		assert.match(second.replies[0].content, /chưa xong/);

		await collectors[0].handlers.end({}, "time");
		assert.equal(db._users[0].coin, 900, "cọc 100 trừ trước, timeout mất cọc như thua");
		assert.deepEqual(
			ziRankCalls.map((c) => c.CoinADD).filter((value) => value < 0),
			[],
			"không trừ qua ZiRank clamp nữa",
		);
		assert.equal(blackjackCommand._openBlackjackUsers.has("u1"), false, "hết ván thì mở khóa");

		await blackjackCommand.execute({ interaction: makeBjInteraction() });
		assert.equal(collectors.length, 2, "mở được ván mới sau khi ván cũ kết thúc");
		await collectors[1].handlers.end({}, "time");
		assert.equal(db._users[0].coin, 800, "ván hai timeout mất thêm cọc 100");
	} finally {
		Math.random = originalRandom;
		blackjackCommand._openBlackjackUsers.clear();
	}
});

// ---- 6. feed/play: cooldown nguyên tử + phải còn loài count > 0
test("petplay: hai lệnh song song chỉ nhận thưởng một lần", async () => {
	const db = makeDB([
		{ userID: "u1", coin: 0, huntStats: { common_cat: { count: 1 } }, petCare: { happiness: 50 } },
	]);
	setupHooks(db);
	await Promise.all([
		playCommand.execute({ interaction: makeInteraction({}) }),
		playCommand.execute({ interaction: makeInteraction({}) }),
	]);
	assert.equal(db._users[0].petCare.totalPlays, 1);
	assert.ok(db._users[0].coin > 0, "có thưởng một lần");
	assert.equal(ziRankCalls.length, 1, "XP chỉ cộng một lần");
});

test("feed: lần đầu (lastFeed null) hai lệnh song song chỉ trừ tiền một lần", async () => {
	const db = makeDB([
		{
			userID: "u1",
			coin: 1000,
			huntStats: { common_cat: { count: 1 } },
			petCare: { lastFeed: null, happiness: 50 },
		},
	]);
	setupHooks(db);
	await Promise.all([
		feedCommand.execute({ interaction: makeInteraction({ options: { food_type: null } }) }),
		feedCommand.execute({ interaction: makeInteraction({ options: { food_type: null } }) }),
	]);
	assert.equal(db._users[0].coin, 975, "chỉ trừ 25 Sao một lần");
	assert.equal(db._users[0].petCare.totalFeedings, 1);
});

test("feed/petplay: huntStats còn khóa nhưng mọi loài count = 0 thì không nhận thưởng", async () => {
	const db = makeDB([
		{ userID: "u1", coin: 1000, huntStats: { common_cat: { count: 0 } }, petCare: { happiness: 50 } },
	]);
	setupHooks(db);
	await feedCommand.execute({ interaction: makeInteraction({ options: { food_type: null } }) });
	await playCommand.execute({ interaction: makeInteraction({}) });
	assert.equal(db._users[0].coin, 1000, "không trừ/cộng Sao");
	assert.equal(db._users[0].petCare.totalFeedings, undefined);
	assert.equal(db._users[0].petCare.totalPlays, undefined);
	assert.equal(ziRankCalls.length, 0);
});

// ---- 7. Mốc title daily dùng $addToSet inventory.titles
test("daily mốc 30 ngày: thêm title bằng $addToSet, không ghi đè inventory", async () => {
	const now = new Date("2026-12-28T12:00:00+07:00");
	const db = makeDB([
		{
			userID: "u1",
			level: 1,
			coin: 0,
			starterGranted: true,
			dailyStreak: 29,
			bestDailyStreak: 29,
			dailyMilestones: [7],
			lastDaily: new Date(now.getTime() - 25 * 60 * 60 * 1000).toISOString(),
			inventory: { titles: ["Danh Hiệu Cũ"], colors: ["#ff0000"], rings: 2 },
		},
	]);
	const result = await claimDaily(db, "u1", now);
	assert.equal(result.ok, true);
	assert.equal(result.streak, 30);
	const user = db._users[0];
	assert.deepEqual(user.inventory.titles, ["Danh Hiệu Cũ", "Ngôi Sao Bền Bỉ"]);
	assert.deepEqual(user.inventory.colors, ["#ff0000"], "món khác trong inventory còn nguyên");
	assert.equal(user.inventory.rings, 2);
	assert.equal(user.equippedTitle, "Ngôi Sao Bền Bỉ");
	const titleUpdate = db._updates.find((u) => u.update.$addToSet?.["inventory.titles"]);
	assert.ok(titleUpdate, "dùng $addToSet inventory.titles");
	assert.equal(titleUpdate.update.$set.inventory, undefined, "không $set toàn bộ inventory");
});

// ---- 8. Streak homnay theo ngày lịch VN
test("todayChecklist: claim hôm qua/hôm nay giữ streak, bỏ lỡ ngày lịch hiện 0", () => {
	const now = new Date("2026-12-28T12:00:00+07:00");
	const HOUR = 60 * 60 * 1000;
	const base = { dailyStreak: 10, bestDailyStreak: 12 };
	assert.equal(
		buildChecklist({ ...base, lastDaily: new Date(now.getTime() - 47 * HOUR).toISOString() }, [], now).streak,
		0,
	);
	assert.equal(
		buildChecklist({ ...base, lastDaily: "2026-12-27T23:59:00+07:00" }, [], now).streak,
		10,
	);
	assert.equal(
		buildChecklist({ ...base, lastDaily: new Date(now.getTime() - 48 * HOUR).toISOString() }, [], now).streak,
		0,
	);
	assert.equal(
		buildChecklist({ ...base, lastDaily: new Date(now.getTime() - 72 * HOUR).toISOString() }, [], now).streak,
		0,
	);
	assert.equal(buildChecklist({ ...base }, [], now).streak, 0, "chưa từng điểm danh");
	assert.equal(
		buildChecklist({ ...base, lastDaily: new Date(now.getTime() - 72 * HOUR).toISOString() }, [], now).bestStreak,
		12,
		"kỷ lục vẫn hiện",
	);
});

// ---- 9. antiFarm đủ tên lệnh/nút game
test("antiFarm: fast-type đúng tên, bổ sung lệnh/nút game còn thiếu", () => {
	for (const name of [
		"fast-type",
		"daily",
		"shop",
		"nganhang",
		"homnay",
		"ketduyen",
		"thucung",
		"B_huntMore",
		"B_today_daily",
		"B_today_claim",
		"B_trade",
		"S_shop_buy",
		"B_companion",
		"B_marry",
	]) {
		assert.equal(isGameAction(name), true, name);
	}
	assert.equal(isGameAction("fasttype"), false, "tên cũ sai không còn");
});

// ---- 10. Zoo: tử số loài thường / 38, không vượt mẫu số
test("zoo: có đủ 38 loài thường + thú mùa lễ vẫn hiện 38/38", async () => {
	const huntStats = {};
	for (const rarity of ["common", "uncommon", "rare", "epic", "legendary", "mythical"]) {
		for (const animal of animals[rarity]) huntStats[`${rarity}_${animal.name}`] = { count: 1 };
	}
	huntStats.seasonal_lan_nho = { count: 1 };
	const db = makeDB([{ userID: "u1", level: 1, starPoints: 0, luckPoints: 0, huntStats }]);
	setupHooks(db);
	const interaction = makeInteraction({ options: { user: null, rarity: null } });
	await zooCommand.execute({ interaction });
	const text = embedText(interaction.replies[0]);
	assert.match(text, /\*\*38\/38\*\* loài/);
	assert.doesNotMatch(text, /39\/38/);
});

test("zoo: chỉ có thú mùa lễ + 1 loài thường hiện 1/38", async () => {
	const db = makeDB([
		{
			userID: "u1",
			level: 1,
			starPoints: 0,
			luckPoints: 0,
			huntStats: { common_cat: { count: 1 }, seasonal_lan_nho: { count: 2 } },
		},
	]);
	setupHooks(db);
	const interaction = makeInteraction({ options: { user: null, rarity: null } });
	await zooCommand.execute({ interaction });
	assert.match(embedText(interaction.replies[0]), /\*\*1\/38\*\* loài/);
});
