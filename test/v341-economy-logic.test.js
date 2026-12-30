// Cosmicstar v3.4.1: lỗi logic kinh tế phạm vi A (giveanimal, sell,
// trade, đổi mảnh, hunt, lootbox, shop/bank, daily/pray, give Star).
// DB giả trong bộ nhớ mô phỏng matcher/update của lớp DB thật.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const useHooks = new Map();
class EmbedBuilder {
	constructor() {
		this.data = { fields: [] };
	}
	setTitle(v) { this.data.title = v; return this; }
	setColor() { return this; }
	setDescription(v) { this.data.description = v; return this; }
	addFields(...f) { this.data.fields.push(...f.flat()); return this; }
	setThumbnail() { return this; }
	setImage() { return this; }
	setFooter(v) { this.data.footer = v; return this; }
	setTimestamp() { return this; }
}
class ButtonBuilder {
	setCustomId(v) { this.customId = v; return this; }
	setLabel(v) { this.label = v; return this; }
	setStyle() { return this; }
	setEmoji() { return this; }
	setDisabled() { return this; }
}
class ActionRowBuilder {
	constructor() { this.components = []; }
	addComponents(...c) { this.components.push(...c.flat()); return this; }
}
class StringSelectMenuBuilder {
	constructor() { this.options = []; }
	setCustomId(v) { this.customId = v; return this; }
	setPlaceholder() { return this; }
	setMinValues() { return this; }
	setMaxValues() { return this; }
	addOptions(...o) { this.options.push(...o.flat()); return this; }
}
const discordStub = {
	EmbedBuilder,
	ActionRowBuilder,
	ButtonBuilder,
	StringSelectMenuBuilder,
	ButtonStyle: { Primary: 1, Secondary: 2, Success: 3, Danger: 4 },
};
const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "zihooks") return { useHooks };
	if (request === "discord.js") return discordStub;
	return originalLoad.call(this, request, ...args);
};

const giveAnimal = require("../commands/games/give.js");
const confirmGive = require("../functions/button/confirm_give.js");
const sellCommand = require("../commands/games/sell.js");
const sellSelect = require("../functions/SelectMenu/S_sell_select.js");
const confirmSellAll = require("../functions/button/confirm_sell_all.js");
const confirmSellRarity = require("../functions/button/confirm_sell_rarity.js");
const trade = require("../utils/tradeCore.js");
const shard = require("../utils/shardExchange.js");
const doithu = require("../commands/games/doithu.js");
const huntCommand = require("../commands/games/hunt.js");
const lootboxCommand = require("../commands/games/lootbox.js");
const lootboxUtil = require("../utils/lootboxUtil.js");
const shopCore = require("../utils/shopCore.js");
const bank = require("../utils/bankCore.js");
const { claimDaily } = require("../utils/dailyStreak.js");
const prayCommand = require("../commands/games/pray.js");
const giveStar = require("../commands/utility/give.js");

// ---------- DB giả ----------
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const tick = () => new Promise((r) => setImmediate(r));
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
function comparable(v) {
	if (v instanceof Date) return v.getTime();
	if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).getTime();
	return v;
}
function matchValue(actual, expected) {
	if (expected && typeof expected === "object" && !(expected instanceof Date) && !Array.isArray(expected)) {
		return Object.entries(expected).every(([op, val]) => {
			const left = comparable(actual);
			const right = comparable(val);
			switch (op) {
				case "$lt": return left !== undefined && left < right;
				case "$lte": return left !== undefined && left <= right;
				case "$gt": return left !== undefined && left > right;
				case "$gte": return left !== undefined && left >= right;
				case "$exists": return val ? actual !== undefined : actual === undefined;
				case "$ne": return Array.isArray(actual) ? !actual.includes(val) : comparable(actual) !== comparable(val);
				default: return false;
			}
		});
	}
	if (expected === null) return actual === null || actual === undefined;
	if (Array.isArray(actual)) return actual.includes(expected);
	return comparable(actual) === comparable(expected);
}
function matches(doc, filter) {
	return Object.entries(filter || {}).every(([key, expected]) => {
		if (key === "$or") return expected.some((f) => matches(doc, f));
		if (key === "$and") return expected.every((f) => matches(doc, f));
		return matchValue(getPath(doc, key), expected);
	});
}
function applyUpdate(doc, update, isInsert) {
	for (const [op, fields] of Object.entries(update || {})) {
		if (op === "$setOnInsert" && !isInsert) continue;
		for (const [field, value] of Object.entries(fields)) {
			if (op === "$set" || op === "$setOnInsert") setPath(doc, field, clone(value instanceof Date ? value.toISOString() : value));
			else if (op === "$inc") setPath(doc, field, (getPath(doc, field) || 0) + value);
			else if (op === "$addToSet") {
				const cur = getPath(doc, field);
				const arr = Array.isArray(cur) ? cur : [];
				if (!arr.includes(value)) arr.push(clone(value));
				setPath(doc, field, arr);
			}
		}
	}
}
function makeDB(users = []) {
	const docs = users.map(clone);
	const model = {
		async findOne(filter) {
			await tick();
			const doc = docs.find((d) => matches(d, filter));
			return doc ? clone(doc) : null;
		},
		async find(filter = {}) {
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
			let doc = docs.find((d) => matches(d, filter));
			if (!doc && options.upsert) {
				doc = {};
				applyUpdate(doc, update, true);
				if (filter.userID) doc.userID = filter.userID;
				docs.push(doc);
				return { matchedCount: 0, modifiedCount: 1, upsertedCount: 1 };
			}
			if (!doc) return { matchedCount: 0, modifiedCount: 0 };
			applyUpdate(doc, update, false);
			return { matchedCount: 1, modifiedCount: 1 };
		},
		async findOneAndUpdate(filter, update, options = {}) {
			await tick();
			let doc = docs.find((d) => matches(d, filter));
			if (!doc) {
				if (!options.upsert) return null;
				doc = {};
				if (filter.userID) doc.userID = filter.userID;
				applyUpdate(doc, update, true);
				docs.push(doc);
				return clone(doc);
			}
			applyUpdate(doc, update, false);
			return clone(doc);
		},
	};
	return { ZiUser: model, _users: docs };
}
const userOf = (db, id) => db._users.find((u) => u.userID === id);

// ---------- Interaction giả ----------
function makeUser(id) {
	return {
		id,
		username: `user-${id}`,
		globalName: `User ${id}`,
		bot: false,
		displayAvatarURL: () => "https://example.invalid/a.png",
		client: { user: { displayAvatarURL: () => "https://example.invalid/bot.png" } },
		send: async () => {},
	};
}
function makeInteraction({ userId = "u1", customId = "", values = [], options = {}, message = { embeds: [] } } = {}) {
	const replies = [];
	const interaction = {
		user: makeUser(userId),
		customId,
		values,
		message,
		member: { displayName: `User ${userId}` },
		guild: { id: "g1" },
		replied: false,
		deferred: false,
		replies,
		client: {
			user: { displayAvatarURL: () => "https://example.invalid/bot.png" },
			users: { fetch: async (id) => makeUser(id) },
		},
		options: {
			getUser: (name) => options[name] ?? null,
			getString: (name) => options[name] ?? null,
			getInteger: (name) => options[name] ?? null,
		},
		async reply(payload) { replies.push(payload); interaction.replied = true; return payload; },
		async update(payload) { replies.push(payload); interaction.replied = true; return payload; },
		async editReply(payload) { replies.push(payload); return payload; },
		async deferReply() { interaction.deferred = true; },
		async followUp(payload) { replies.push(payload); return payload; },
	};
	return interaction;
}
function embedText(payload) {
	if (!payload) return "";
	if (typeof payload === "string") return payload;
	const parts = [payload.content || ""];
	for (const embed of payload.embeds || []) {
		parts.push(embed.data?.title || "", embed.data?.description || "");
		for (const f of embed.data?.fields || []) parts.push(f.name || "", f.value || "");
	}
	return parts.join("\n");
}
const lastText = (interaction) => embedText(interaction.replies.at(-1));

let ziRankCalls = [];
let ziRankImpl = null;
function setupHooks(db) {
	ziRankCalls = [];
	useHooks.set("db", db);
	useHooks.set("functions", new Map([["ZiRank", {
		execute: async (args) => {
			ziRankCalls.push(args);
			if (ziRankImpl) return ziRankImpl(args);
			return null;
		},
	}]]));
	useHooks.set("logger", null);
}

// ---------- 1. giveanimal ----------
test("giveanimal: amount âm/0/>10 qua prefix bị chặn, thú mùa lễ tặng được", async () => {
	const db = makeDB([{ userID: "u1", coin: 0, totalAnimals: 25, huntStats: { common_cat: { count: 20, shinyCount: 0 }, seasonal_lan_nho: { count: 5, shinyCount: 0 } } }]);
	setupHooks(db);
	ziRankImpl = null;
	for (const amount of [-1, 0, 11]) {
		const interaction = makeInteraction({ options: { user: makeUser("u2"), animal: "cat", amount } });
		await giveAnimal.execute({ interaction });
		assert.match(lastText(interaction), /1 đến 10/, `amount=${amount}`);
		assert.equal(interaction.replies.at(-1).components, undefined);
	}
	const seasonal = makeInteraction({ options: { user: makeUser("u2"), animal: "lan_nho", amount: 2 } });
	await giveAnimal.execute({ interaction: seasonal });
	assert.match(lastText(seasonal), /Lân Nhỏ/);
	assert.ok(seasonal.replies.at(-1).components?.[0]?.components?.[0]?.customId.startsWith("confirm_give:u1:u2:lan_nho:2:"));
});

test("confirm_give: amount trong customId ngoài 1-10 bị chặn", async () => {
	const db = makeDB([{ userID: "giver", totalAnimals: 20, huntStats: { common_cat: { count: 20, shinyCount: 0 } } }, { userID: "receiver", totalAnimals: 0, huntStats: {} }]);
	setupHooks(db);
	for (const amount of ["0", "-1", "11", "abc"]) {
		const interaction = makeInteraction({ userId: "giver", customId: `confirm_give:giver:receiver:cat:${amount}:1` });
		await confirmGive.execute({ interaction });
		assert.match(lastText(interaction), /1 đến 10/);
	}
	assert.equal(userOf(db, "giver").huntStats.common_cat.count, 20);
	assert.equal(userOf(db, "receiver").huntStats.common_cat, undefined);
});

test("confirm_give: cộng người nhận throw thì hoàn thú + dailyGives/lastGive", async () => {
	const lastGive = new Date(Date.now() - 60 * 1000).toISOString();
	const db = makeDB([
		{ userID: "giver", totalAnimals: 5, dailyGives: 2, lastGive, huntStats: { common_cat: { count: 5, shinyCount: 0 } } },
		{ userID: "receiver", totalAnimals: 0, huntStats: {} },
	]);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (filter.userID === "receiver" && update.$inc?.["huntStats.common_cat.count"]) throw new Error("db down");
		return original(filter, update, options);
	};
	setupHooks(db);
	const interaction = makeInteraction({ userId: "giver", customId: "confirm_give:giver:receiver:cat:2:1" });
	await confirmGive.execute({ interaction });
	assert.match(lastText(interaction), /đã hoàn lại/);
	const giver = userOf(db, "giver");
	assert.equal(giver.huntStats.common_cat.count, 5);
	assert.equal(giver.totalAnimals, 5);
	assert.equal(giver.dailyGives, 2);
	assert.equal(giver.lastGive, lastGive);
});

test("confirm_give: nhiều confirm cùng lúc chỉ một qua cooldown/daily", async () => {
	const db = makeDB([
		{ userID: "giver", totalAnimals: 10, dailyGives: 0, huntStats: { common_cat: { count: 10, shinyCount: 0 } } },
		{ userID: "receiver", totalAnimals: 0, huntStats: {} },
	]);
	setupHooks(db);
	const a = makeInteraction({ userId: "giver", customId: "confirm_give:giver:receiver:cat:1:1" });
	const b = makeInteraction({ userId: "giver", customId: "confirm_give:giver:receiver:cat:1:2" });
	await Promise.all([confirmGive.execute({ interaction: a }), confirmGive.execute({ interaction: b })]);
	assert.equal(userOf(db, "receiver").huntStats.common_cat.count, 1, "chỉ một lần tặng thành công");
	assert.equal(userOf(db, "giver").dailyGives, 1);
});

// ---------- 2. sell ----------
test("sell menu: preview trừ shiny, confirm chỉ bán snapshot, kiểm chủ, bấm đúp không bán thêm", async () => {
	const db = makeDB([{
		userID: "u1", coin: 0, totalAnimals: 6,
		huntStats: { common_cat: { count: 5, shinyCount: 2 }, common_dog: { count: 1, shinyCount: 1 } },
	}]);
	setupHooks(db);
	const select = makeInteraction({ customId: "S_sell_select:u1", values: ["all"] });
	await sellSelect.execute({ interaction: select });
	assert.match(lastText(select), /Animals:\*\* 3/);
	assert.match(lastText(select), /Star nhận được:\*\* 90/);
	const confirmId = select.replies.at(-1).components[0].components[1].customId;
	assert.match(confirmId, /^confirm_sell_all:u1:/);

	// Người khác bấm: bị chặn, token của chủ không bị đốt.
	const stranger = makeInteraction({ userId: "u2", customId: confirmId });
	await confirmSellAll.execute({ interaction: stranger });
	assert.match(lastText(stranger), /người khác/);
	assert.equal(userOf(db, "u1").coin, 0);

	// Hunt thêm 10 mèo sau preview: confirm chỉ bán 3 con đã chốt.
	userOf(db, "u1").huntStats.common_cat.count = 15;
	userOf(db, "u1").totalAnimals = 16;
	const confirm = makeInteraction({ customId: confirmId });
	await confirmSellAll.execute({ interaction: confirm });
	assert.equal(userOf(db, "u1").coin, 90);
	assert.equal(userOf(db, "u1").huntStats.common_cat.count, 12);
	assert.equal(userOf(db, "u1").huntStats.common_cat.shinyCount, 2);
	assert.equal(userOf(db, "u1").huntStats.common_dog.count, 1);

	const again = makeInteraction({ customId: confirmId });
	await confirmSellAll.execute({ interaction: again });
	assert.match(lastText(again), /hết hạn hoặc đã dùng/);
	assert.equal(userOf(db, "u1").coin, 90);
});

test("sell menu: mythical/seasonal bán được qua preview + confirm", async () => {
	for (const [rarity, key, value] of [["mythical", "mythical_orion_tho_san", 12000], ["seasonal", "seasonal_lan_nho", 14]]) {
		const db = makeDB([{ userID: "u1", coin: 0, totalAnimals: 2, huntStats: { [key]: { count: 2, shinyCount: 1 } } }]);
		setupHooks(db);
		const select = makeInteraction({ customId: "S_sell_select:u1", values: [rarity] });
		await sellSelect.execute({ interaction: select });
		assert.match(lastText(select), new RegExp(`Animals:\\*\\* 1`), rarity);
		const confirmId = select.replies.at(-1).components[0].components[1].customId;
		assert.match(confirmId, new RegExp(`^confirm_sell_rarity:u1:${rarity}:`));
		const confirm = makeInteraction({ customId: confirmId });
		await confirmSellRarity.execute({ interaction: confirm });
		assert.equal(userOf(db, "u1").coin, value, rarity);
		assert.equal(userOf(db, "u1").huntStats[key].count, 1, "shiny ở lại");
	}
});

test("sell trực tiếp: common 0 không bán hết; ZiRank lỗi sau commit vẫn báo bán thành công", async () => {
	const db = makeDB([{ userID: "u1", coin: 0, totalAnimals: 5, huntStats: { common_cat: { count: 5, shinyCount: 0 } } }]);
	setupHooks(db);
	const zero = makeInteraction({ options: { rarity: "common", amount: 0 } });
	await sellCommand.execute({ interaction: zero });
	assert.match(lastText(zero), /1 đến 1000/);
	assert.equal(userOf(db, "u1").huntStats.common_cat.count, 5);

	ziRankImpl = async () => { throw new Error("rank down"); };
	const ok = makeInteraction({ options: { rarity: "common", amount: 2 } });
	await sellCommand.execute({ interaction: ok });
	ziRankImpl = null;
	assert.match(lastText(ok), /Sale Successful/);
	assert.equal(userOf(db, "u1").coin, 60);
	assert.equal(userOf(db, "u1").huntStats.common_cat.count, 3);
});

// ---------- 3. trade ----------
test("trade: ensure throw không kẹt executing, phiên mở lại", async () => {
	trade._resetForTests();
	const db = makeDB([{ userID: "a", coin: 100, huntStats: {} }, { userID: "b", coin: 0, huntStats: {} }]);
	const created = trade.createSession("a", "b");
	assert.equal(created.ok, true);
	trade.setCoin(created.session.id, "a", 50);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async () => { throw new Error("db down"); };
	await trade.confirmTrade(db, created.session.id, "a");
	const result = await trade.confirmTrade(db, created.session.id, "b");
	assert.equal(result.ok, false);
	assert.equal(result.reason, "db_error");
	assert.equal(trade.getSession(created.session.id).status, "open", "không kẹt executing");
	db.ZiUser.findOneAndUpdate = original;
});

test("trade: thú mùa lễ trao đổi được", async () => {
	trade._resetForTests();
	const db = makeDB([
		{ userID: "a", coin: 0, totalAnimals: 2, huntStats: { seasonal_lan_nho: { count: 2, shinyCount: 0 } } },
		{ userID: "b", coin: 100, totalAnimals: 0, huntStats: {} },
	]);
	const created = trade.createSession("a", "b");
	const added = trade.addAnimal(created.session.id, "a", "seasonal_lan_nho", 1, userOf(db, "a"));
	assert.equal(added.ok, true);
	trade.setCoin(created.session.id, "b", 50);
	await trade.confirmTrade(db, created.session.id, "a");
	const result = await trade.confirmTrade(db, created.session.id, "b");
	assert.equal(result.ok, true);
	assert.equal(userOf(db, "b").huntStats.seasonal_lan_nho.count, 1);
	assert.equal(userOf(db, "a").coin, 50);
});

test("trade: reverse có điều kiện, không âm coin, báo refund_failed", async () => {
	trade._resetForTests();
	const db = makeDB([
		{ userID: "a", coin: 100, totalAnimals: 0, huntStats: {} },
		{ userID: "b", coin: 0, totalAnimals: 1, huntStats: { common_cat: { count: 1, shinyCount: 0 } } },
	]);
	const created = trade.createSession("a", "b");
	trade.setCoin(created.session.id, "a", 100);
	trade.addAnimal(created.session.id, "b", "common_cat", 1, userOf(db, "b"));
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		// Cộng mèo cho a lỗi; đồng thời b đã tiêu hết Star vừa nhận.
		if (filter.userID === "a" && update.$inc?.["huntStats.common_cat.count"]) {
			userOf(db, "b").coin = 0;
			throw new Error("credit down");
		}
		return original(filter, update, options);
	};
	await trade.confirmTrade(db, created.session.id, "a");
	const result = await trade.confirmTrade(db, created.session.id, "b");
	assert.equal(result.ok, false);
	assert.equal(result.reason, "refund_failed");
	assert.equal(result.rolledBack, false);
	assert.equal(userOf(db, "b").coin, 0, "không bị trừ âm");
	assert.equal(userOf(db, "a").coin, 0, "không nhân đôi coin hoàn");
});

// ---------- 4. shard / doithu ----------
test("doithu: amount 0 không đổi hết, xin quá số báo not_enough, seasonal có tỉ lệ", async () => {
	const db = makeDB([{ userID: "u1", starShards: 0, totalAnimals: 30, huntStats: { common_cat: { count: 30, shinyCount: 0 } } }]);
	setupHooks(db);
	const zero = makeInteraction({ options: { loai: "common", soluong: 0 } });
	await doithu.execute({ interaction: zero });
	assert.match(lastText(zero), /số nguyên dương/);
	assert.equal(userOf(db, "u1").huntStats.common_cat.count, 30);

	assert.equal(shard.planExchange(userOf(db, "u1"), { rarity: "common", amount: 31 }).reason, "not_enough");
	assert.equal(shard.planExchange(userOf(db, "u1"), { rarity: "common", amount: 0 }).reason, "invalid_amount");

	const seasonalDb = makeDB([{ userID: "u1", starShards: 0, totalAnimals: 20, huntStats: { seasonal_lan_nho: { count: 20, shinyCount: 0 } } }]);
	const res = await shard.exchangeAnimals(seasonalDb, "u1", { speciesQuery: "lan_nho", amount: 20 });
	assert.equal(res.ok, true);
	assert.equal(res.plan.shards, 2);
	assert.equal(userOf(seasonalDb, "u1").huntStats.seasonal_lan_nho.count, 0);
});

test("doithu confirm: token một lần chốt snapshot, hunt thêm không đổi kèm, bấm đúp bị chặn", async () => {
	const db = makeDB([{ userID: "u1", starShards: 0, totalAnimals: 60, huntStats: { common_cat: { count: 60, shinyCount: 0 } } }]);
	const planned = shard.planExchange(userOf(db, "u1"), { rarity: "common", amount: 50 });
	assert.equal(planned.ok, true);
	assert.equal(planned.plan.needsConfirm, true);
	const { mode, token, baseSpec } = shard.parseConfirmSpec(planned.plan.spec);
	assert.ok(token);
	// Hunt thêm sau preview.
	userOf(db, "u1").huntStats.common_cat.count = 80;
	userOf(db, "u1").totalAnimals = 80;
	const res = await shard.exchangeAnimals(db, "u1", { ...mode, confirmToken: token, confirmBaseSpec: baseSpec });
	assert.equal(res.ok, true);
	assert.equal(userOf(db, "u1").huntStats.common_cat.count, 30, "chỉ trừ 50 đã chốt");
	assert.equal(userOf(db, "u1").starShards, 5);
	const again = await shard.exchangeAnimals(db, "u1", { ...mode, confirmToken: token, confirmBaseSpec: baseSpec });
	assert.equal(again.ok, false);
	assert.equal(again.reason, "stale_confirm");
	assert.equal(userOf(db, "u1").huntStats.common_cat.count, 30);
});

test("doithu: filter giữ shiny, không clamp xóa shiny mới, totalAnimals không âm", async () => {
	// Preview đổi 50 mèo thường (10 shiny ở lại), sau đó thú thường bị
	// rút nơi khác còn 55 tổng (45 thường + 10 shiny): confirm phải
	// chặn thay vì ăn vào shiny.
	const db = makeDB([{ userID: "u1", starShards: 0, totalAnimals: 60, huntStats: { common_cat: { count: 60, shinyCount: 10 } } }]);
	const planned = shard.planExchange(userOf(db, "u1"), { rarity: "common", amount: 50 });
	const { mode, token, baseSpec } = shard.parseConfirmSpec(planned.plan.spec);
	userOf(db, "u1").huntStats.common_cat.count = 55;
	userOf(db, "u1").totalAnimals = 55;
	const res = await shard.exchangeAnimals(db, "u1", { ...mode, confirmToken: token, confirmBaseSpec: baseSpec });
	assert.equal(res.ok, false);
	assert.equal(res.reason, "race");
	assert.equal(userOf(db, "u1").huntStats.common_cat.count, 55);
	assert.equal(userOf(db, "u1").huntStats.common_cat.shinyCount, 10);

	// totalAnimals lệch thấp hơn số sắp trừ: chặn, không âm.
	const db2 = makeDB([{ userID: "u1", starShards: 0, totalAnimals: 5, huntStats: { common_cat: { count: 30, shinyCount: 0 } } }]);
	const res2 = await shard.exchangeAnimals(db2, "u1", { rarity: "common", amount: 20 });
	assert.equal(res2.ok, false);
	assert.equal(userOf(db2, "u1").totalAnimals, 5);
});

// ---------- 5. hunt ----------
test("hunt: một update gộp coin+totalAnimals+huntStats, XP lỗi sau commit vẫn thành công", async () => {
	const db = makeDB([{ userID: "u1", level: 1, xp: 1, coin: 1000, starterGranted: true, totalAnimals: 0, huntStats: {} }]);
	setupHooks(db);
	ziRankImpl = async (args) => {
		if (args.XpADD > 0) throw new Error("rank down");
		return null;
	};
	const updates = [];
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		updates.push({ filter, update });
		return original(filter, update, options);
	};
	const originalRandom = Math.random;
	// Chu kỳ giá trị khác nhau: hằng số sẽ làm vòng chọn 3 loại quest
	// khác nhau trong resetDailyQuests lặp vô hạn.
	let randomIndex = 0;
	const randomValues = [0.5, 0.1, 0.9, 0.3, 0.7, 0.2, 0.8, 0.4];
	Math.random = () => randomValues[randomIndex++ % randomValues.length];
	try {
		const interaction = makeInteraction({});
		await huntCommand.execute({ interaction });
		assert.match(lastText(interaction), /săn được|THƯỜNG|KHÁ HIẾM/i);
	} finally {
		Math.random = originalRandom;
		ziRankImpl = null;
	}
	const user = userOf(db, "u1");
	assert.equal(user.totalAnimals, 1);
	const hunted = Object.values(user.huntStats).reduce((sum, e) => sum + e.count, 0);
	assert.equal(hunted, 1);
	assert.ok(user.coin < 1000, "đã trừ phí hunt đúng một lần");
	const merged = updates.find((u) => u.update.$inc?.totalAnimals === 1);
	assert.ok(merged, "có update cộng totalAnimals");
	assert.ok(Object.keys(merged.update.$inc).some((k) => k.startsWith("huntStats.")), "huntStats nằm trong cùng update");
	assert.ok("coin" in merged.update.$inc, "coin nằm trong cùng update");
});

// ---------- 6. lootbox ----------
test("lootboxUtil: cộng dồn thưởng từng hộp thay vì nhân đơn giá đầu", () => {
	const queue = [
		{ rank: "common", type: "zigold", emoji: "x", displayName: "x", amount: 100, zigoldReward: 100, xpReward: 3 },
		{ rank: "common", type: "zigold", emoji: "x", displayName: "x", amount: 50, zigoldReward: 50, xpReward: 2 },
	];
	const original = lootboxUtil.generateSingleReward;
	lootboxUtil.generateSingleReward = () => queue.shift();
	try {
		const { rewards } = lootboxUtil.generateRandomReward(2);
		assert.equal(rewards.length, 1);
		assert.equal(rewards[0].count, 2);
		assert.equal(rewards[0].zigoldReward, 150);
		assert.equal(rewards[0].xpReward, 5);
	} finally {
		lootboxUtil.generateSingleReward = original;
	}
});

test("lootbox: parse count chặt, sai không mở hộp", async () => {
	const db = makeDB([{ userID: "u1", coin: 0, lootboxes: 5, fabledLootboxes: 1 }]);
	setupHooks(db);
	for (const count of ["3abc", "0", "-1", "3.5", "xyz"]) {
		const interaction = makeInteraction({ options: { count } });
		await lootboxCommand.execute({ interaction });
		assert.match(lastText(interaction), /lootbox/, count);
	}
	assert.equal(userOf(db, "u1").lootboxes, 5);
	assert.equal(userOf(db, "u1").coin, 0);
});

test("lootbox: trừ hộp + cộng Star một update, XP lỗi báo rõ phần chưa nhận", async () => {
	const db = makeDB([{ userID: "u1", coin: 0, lootboxes: 2, inventory: {} }]);
	setupHooks(db);
	// Ép thưởng có XP để nhánh XP chạy và lỗi.
	const originalGen = lootboxUtil.generateRandomReward;
	lootboxUtil.generateRandomReward = () => ({
		rewards: [{ rank: "common", type: "xp", emoji: "✨", displayName: "XP", amount: 5, zigoldReward: 50, xpReward: 5, count: 1 }],
	});
	ziRankImpl = async () => { throw new Error("rank down"); };
	const updates = [];
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		updates.push({ filter, update });
		return original(filter, update, options);
	};
	try {
		const interaction = makeInteraction({ options: { count: "1" } });
		await lootboxCommand.execute({ interaction });
		assert.equal(userOf(db, "u1").lootboxes, 1);
		assert.equal(userOf(db, "u1").coin, 50);
		const commit = updates.find((u) => u.update.$inc?.lootboxes === -1);
		assert.ok(commit && commit.update.$inc.coin === 50, "trừ hộp và cộng Star cùng update");
		await new Promise((r) => setTimeout(r, 3200));
		assert.match(lastText(interaction), /XP chưa cộng được/);
	} finally {
		lootboxUtil.generateRandomReward = originalGen;
		ziRankImpl = null;
	}
});

// ---------- 7. shop / bank ----------
test("shop/bank: update trượt nhưng đủ tiền/mảnh báo race, không insufficient", async () => {
	const db = makeDB([{ userID: "u1", coin: 10000, starShards: 100, bankCoin: 5000, starterGranted: true, inventory: { titles: [], colors: [], frames: [], badges: [], rings: 0, ringTiers: {} } }]);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (filter.coin?.$gte || filter.starShards?.$gte || filter.bankCoin?.$gte) return null;
		return original(filter, update, options);
	};
	const buy = await shopCore.buyItem(db, "u1", "tho-san-sao-bang");
	assert.equal(buy.ok, false);
	assert.equal(buy.reason, "race");
	assert.ok(buy.have >= buy.need);
	const buyShard = await shopCore.buyItem(db, "u1", "ke-du-hanh-tinh-tu");
	assert.equal(buyShard.reason, "race");
	const deposit = await bank.deposit(db, "u1", 100);
	assert.equal(deposit.reason, "race");
	const withdraw = await bank.withdraw(db, "u1", 100);
	assert.equal(withdraw.reason, "race");
});

// ---------- 8. daily / pray ----------
test("daily: fallback CAS exact lastDaily, hai luồng song song chỉ nhận một lần", async () => {
	const old = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
	const db = makeDB([{ userID: "u1", level: 1, coin: 0, starterGranted: true, dailyStreak: 1, bestDailyStreak: 1, lastDaily: old }]);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		// Mô phỏng backend so sánh $lte với ngày chuỗi bị trượt.
		if (filter.$or?.some((f) => f.lastDaily?.$lte)) return null;
		return original(filter, update, options);
	};
	const now = new Date();
	const [a, b] = await Promise.all([claimDaily(db, "u1", now), claimDaily(db, "u1", now)]);
	assert.equal([a, b].filter((r) => r.ok).length, 1, "chỉ một lần nhận");
	assert.equal(userOf(db, "u1").coin, 500 + 50 + 20);
});

test("pray: upsert hồ sơ, CAS retry, luck hiển thị từ update mới", async () => {
	const old = new Date(Date.now() - 10 * 60 * 1000).toISOString();
	const db = makeDB([
		{ userID: "u1", coin: 1000, starterGranted: true, lastPray: old, luckPoints: 0 },
		{ userID: "u2", coin: 1000, starterGranted: true, luckPoints: 41 },
	]);
	setupHooks(db);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	let failedOnce = false;
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (!failedOnce && filter.$or?.some((f) => f.lastPray?.$lt)) {
			failedOnce = true;
			return null;
		}
		return original(filter, update, options);
	};
	const interaction = makeInteraction({ options: { user: makeUser("u2") } });
	await prayCommand.execute({ interaction });
	assert.match(lastText(interaction), /42/);
	assert.equal(userOf(db, "u2").luckPoints, 42);

	// Người mới chưa có hồ sơ: upsert tạo và cầu được ngay.
	const fresh = makeInteraction({ userId: "newbie", options: {} });
	await prayCommand.execute({ interaction: fresh });
	assert.ok(userOf(db, "newbie"));
	assert.equal(userOf(db, "newbie").luckPoints, 1);
});

// ---------- 9. give Star ----------
test("give Star: thiếu mention không crash; XP chỉ lần đầu mỗi cặp/ngày, Star vẫn chuyển", async () => {
	const db = makeDB([
		{ userID: "sender-xp", coin: 1000 },
		{ userID: "receiver-xp", coin: 0 },
	]);
	setupHooks(db);
	const missing = makeInteraction({ userId: "sender-xp", options: { user: null, amount: 100 } });
	await giveStar.execute({ interaction: missing });
	assert.match(lastText(missing), /thiếu người nhận/);

	for (let i = 0; i < 2; i++) {
		const interaction = makeInteraction({
			userId: "sender-xp",
			options: { user: makeUser("receiver-xp"), amount: 100, message: null },
		});
		await giveStar.execute({ interaction });
		assert.match(lastText(interaction), /thành công/);
	}
	assert.equal(userOf(db, "sender-xp").coin, 800);
	assert.equal(userOf(db, "receiver-xp").coin, 200);
	const xpCalls = ziRankCalls.filter((c) => c.XpADD > 0);
	assert.equal(xpCalls.length, 2, "chỉ lần đầu có XP cho cả hai phía");
});
