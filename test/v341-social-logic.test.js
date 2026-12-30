// Cosmicstar v3.4.1: logic xã hội — nút ly hôn/đổi thú cũ không tác động
// nhầm trạng thái mới, rollback nhẫn báo đúng, rename/choose điều kiện sở
// hữu, prefix lyhon theo token, nút battle kiểm owner. DB giả trong bộ
// nhớ + stub discord.js/zihooks, không chạy bot/token thật.
const assert = require("node:assert/strict");
const Module = require("node:module");
const { test } = require("node:test");

// Builder ghi lại customId/components để test đọc nút được tạo.
class Builder {
	constructor() {
		this.components = [];
	}
	setCustomId(id) {
		this.customId = id;
		return this;
	}
	addComponents(...items) {
		this.components.push(...items.flat());
		return this;
	}
	setTitle(v) {
		this.title = v;
		return this;
	}
	setDescription(v) {
		this.description = v;
		return this;
	}
	setLabel() {
		return this;
	}
	setStyle() {
		return this;
	}
	setEmoji() {
		return this;
	}
	setColor() {
		return this;
	}
	setFooter() {
		return this;
	}
	setTimestamp() {
		return this;
	}
	setPlaceholder() {
		return this;
	}
	setRequired() {
		return this;
	}
	setMaxLength() {
		return this;
	}
	setValue() {
		return this;
	}
	addOptions() {
		return this;
	}
	setDisabled() {
		return this;
	}
	setMinValues() {
		return this;
	}
	setMaxValues() {
		return this;
	}
	setURL() {
		return this;
	}
	setThumbnail() {
		return this;
	}
	setImage() {
		return this;
	}
	addFields() {
		return this;
	}
	setAuthor() {
		return this;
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
			StringSelectMenuBuilder: Builder,
			ModalBuilder: Builder,
			TextInputBuilder: Builder,
			ButtonStyle: { Success: 3, Danger: 4, Primary: 1, Secondary: 2 },
			TextInputStyle: { Short: 1 },
		};
	}
	if (request === "zihooks") return { useHooks };
	return originalLoad.call(this, request, ...args);
};

const { acceptMarriage, divorce } = require("../utils/marriageCore.js");
const { chooseCompanion, renameCompanion, feedCompanion } = require("../utils/companionCore.js");
const { marriageErrorText, companionChangeConfirm } = require("../utils/dot3Ui.js");
const ketduyen = require("../commands/games/ketduyen.js");
const thucung = require("../commands/games/thucung.js");
const B_marry = require("../functions/button/B_marry.js");
const B_companion = require("../functions/button/B_companion.js");
const B_battleAgain = require("../functions/button/B_battleAgain.js");
const B_viewTeam = require("../functions/button/B_viewTeam.js");
const B_huntMore = require("../functions/button/B_huntMore.js");

// ---- DB giả tối thiểu (đường dẫn chấm, $gte/$lte/$ne/$exists/$or,
// $set/$inc/$setOnInsert, upsert) ----
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const getPath = (doc, path) => path.split(".").reduce((cur, p) => (cur == null ? undefined : cur[p]), doc);
function setPath(doc, path, value) {
	const parts = path.split(".");
	let cur = doc;
	for (const p of parts.slice(0, -1)) {
		if (!cur[p] || typeof cur[p] !== "object") cur[p] = {};
		cur = cur[p];
	}
	cur[parts[parts.length - 1]] = value;
}
function matchValue(actual, expected) {
	if (expected && typeof expected === "object" && !Array.isArray(expected)) {
		return Object.entries(expected).every(([op, val]) => {
			if (op === "$gte") return actual != null && actual >= val;
			if (op === "$lte") return actual != null && actual <= val;
			if (op === "$ne") return actual !== val;
			if (op === "$exists") return val ? actual !== undefined : actual === undefined;
			return false;
		});
	}
	if (expected === null) return actual === null || actual === undefined;
	return String(actual) === String(expected);
}
function matches(doc, filter) {
	return Object.entries(filter).every(([key, expected]) => {
		if (key === "$or") return expected.some((f) => matches(doc, f));
		if (key === "$and") return expected.every((f) => matches(doc, f));
		return matchValue(getPath(doc, key), expected);
	});
}
function applyUpdate(doc, update, isInsert) {
	for (const [op, fields] of Object.entries(update)) {
		if (op === "$setOnInsert" && !isInsert) continue;
		for (const [field, value] of Object.entries(fields)) {
			if (op === "$set" || op === "$setOnInsert") setPath(doc, field, clone(value instanceof Date ? value.toISOString() : value));
			else if (op === "$inc") setPath(doc, field, (getPath(doc, field) || 0) + value);
		}
	}
	return doc;
}
function makeDB(users = []) {
	const store = clone(users);
	return {
		_users: store,
		ZiUser: {
			async findOne(filter) {
				const doc = store.find((d) => matches(d, filter));
				return doc ? clone(doc) : null;
			},
			async findOneAndUpdate(filter, update, options = {}) {
				let doc = store.find((d) => matches(d, filter));
				if (!doc && options.upsert) {
					doc = {};
					applyUpdate(doc, update, true);
					store.push(doc);
					return clone(doc);
				}
				if (!doc) return null;
				applyUpdate(doc, update, false);
				return clone(doc);
			},
		},
	};
}

const NOW = new Date("2026-12-30T03:00:00.000Z");
const ringUser = (userID, extra = {}) => ({
	userID,
	coin: 0,
	inventory: { rings: 0, ringTiers: {} },
	partnerID: null,
	partnerSince: null,
	...extra,
});

function interactionStub({ userId = "u1", customId = "", message = {}, fields = null } = {}) {
	const calls = { reply: [], update: [], showModal: [] };
	return {
		user: { id: userId, username: userId },
		member: { displayName: userId },
		client: { user: { displayAvatarURL: () => null } },
		customId,
		message,
		fields,
		calls,
		async reply(payload) {
			calls.reply.push(payload);
			return payload;
		},
		async update(payload) {
			calls.update.push(payload);
			return payload;
		},
		async showModal(modal) {
			calls.showModal.push(modal);
			return modal;
		},
	};
}

// ---------- 1. Ly hôn: snapshot partner + expiry ----------

test("divorce: snapshot lệch bạn đời hiện tại thì từ chối, không ly hôn nhầm", async () => {
	const db = makeDB([
		ringUser("a", { partnerID: "c" }),
		ringUser("b", { partnerID: null }),
		ringUser("c", { partnerID: "a" }),
	]);
	const stale = await divorce(db, "a", "b"); // nút cũ ghi partner b
	assert.equal(stale.ok, false);
	assert.equal(stale.reason, "partner_changed");
	assert.equal(db._users[0].partnerID, "c");
	assert.equal(db._users[2].partnerID, "a");

	const ok = await divorce(db, "a", "c");
	assert.equal(ok.ok, true);
	assert.equal(db._users[0].partnerID, null);
	assert.equal(db._users[2].partnerID, null);
});

test("B_marry divorce: nút cũ thiếu expiry vẫn đối chiếu partner; nút mới hết hạn bị chặn", async () => {
	const db = makeDB([ringUser("a", { partnerID: "c" }), ringUser("c", { partnerID: "a" })]);
	useHooks.set("db", db);

	const staleOld = interactionStub({ userId: "a", customId: "B_marry:divorce:a:b" });
	await B_marry.execute({ interaction: staleOld });
	assert.equal(db._users[0].partnerID, "c"); // không ly hôn nhầm c
	assert.match(staleOld.calls.update[0].embeds[0].description, /xác nhận lại/);

	const expired = interactionStub({ userId: "a", customId: `B_marry:divorce:a:c:${Date.now() - 1000}` });
	await B_marry.execute({ interaction: expired });
	assert.equal(db._users[0].partnerID, "c");
	assert.match(expired.calls.update[0].embeds[0].title, /hết hạn/);

	const fresh = interactionStub({ userId: "a", customId: `B_marry:divorce:a:c:${Date.now() + 60000}` });
	await B_marry.execute({ interaction: fresh });
	assert.equal(db._users[0].partnerID, null);
	assert.equal(db._users[1].partnerID, null);
});

// ---------- 2. Rollback nhẫn báo đúng kết quả thật ----------

test("acceptMarriage: rollback update null thì rolledBack/refund = false, text không khẳng định đã hoàn", async () => {
	const db = makeDB([
		ringUser("a", { inventory: { rings: 1, ringTiers: { "nhan-bac-anh-sao": 1 } } }),
		ringUser("b"),
	]);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (filter.userID === "b" && update.$set?.partnerID === "a") {
			db._users[1].partnerID = "nguoi-khac";
			return null;
		}
		// Rollback không khớp hồ sơ nào (partnerID đã bị đường khác đổi).
		if (filter.userID === "a" && update.$set?.partnerID === null) return null;
		return original(filter, update, options);
	};
	const res = await acceptMarriage(db, "a", "b", NOW, { ringCode: "nhan-bac-anh-sao" });
	assert.equal(res.ok, false);
	assert.equal(res.rolledBack, false);
	assert.equal(res.refund, false);
	assert.match(marriageErrorText(res), /chưa xác nhận được nhẫn đã hoàn/);
	assert.doesNotMatch(marriageErrorText({ reason: "db_error", rolledBack: false }), /nhẫn đã được hoàn lại/);
	assert.match(marriageErrorText({ reason: "db_error", rolledBack: true }), /nhẫn đã được hoàn lại/);
});

// ---------- 3. Companion change: snapshot + expiry ----------

test("companionChangeConfirm: customId kèm loài cũ/thân thiết cũ/expiry", () => {
	const payload = companionChangeConfirm(interactionStub({}), {
		existing: { speciesKey: "common_cat", name: "Mít", affection: 42 },
		species: { rarity: "common", animal: { name: "dog", displayName: "Chó", emoji: "🐶" } },
		speciesKey: "common_dog",
		name: "Vàng",
	}, "u1");
	const changeBtn = payload.components[0].components[0];
	const parts = changeBtn.customId.split(":");
	assert.deepEqual(parts.slice(0, 6), ["B_companion", "change", "u1", "common_dog", Buffer.from("Vàng").toString("base64url"), "common_cat"]);
	assert.equal(parts[6], "42");
	assert.ok(Number(parts[7]) > Date.now());
});

test("B_companion change: snapshot lệch/hết hạn/nút cũ đều xác nhận lại, không forceReset", async () => {
	const db = makeDB([
		{
			userID: "u1",
			coin: 1000,
			huntStats: { common_cat: { count: 1 }, common_dog: { count: 1 } },
			companion: { speciesKey: "common_cat", name: "Mít", affection: 50, adoptedAt: NOW.toISOString(), lastFedAt: null, lastPlayedAt: null },
		},
	]);
	useHooks.set("db", db);
	const encoded = Buffer.from("Vàng").toString("base64url");

	// Thân thiết đã tăng từ 42 -> 50 sau khi nút được tạo: lệch snapshot.
	const stale = interactionStub({ customId: `B_companion:change:u1:common_dog:${encoded}:common_cat:42:${Date.now() + 60000}` });
	await B_companion.execute({ interaction: stale });
	assert.equal(db._users[0].companion.speciesKey, "common_cat");
	assert.equal(db._users[0].companion.affection, 50);
	assert.equal(stale.calls.reply.length, 1); // nút xác nhận tươi
	assert.match(stale.calls.reply[0].components[0].components[0].customId, /:common_cat:50:/);

	// Hết hạn: xác nhận lại, không reset.
	const expired = interactionStub({ customId: `B_companion:change:u1:common_dog:${encoded}:common_cat:50:${Date.now() - 1000}` });
	await B_companion.execute({ interaction: expired });
	assert.equal(db._users[0].companion.speciesKey, "common_cat");
	assert.equal(expired.calls.reply.length, 1);

	// Nút cũ thiếu snapshot: xác nhận lại, không reset thẳng.
	const legacy = interactionStub({ customId: `B_companion:change:u1:common_dog:${encoded}` });
	await B_companion.execute({ interaction: legacy });
	assert.equal(db._users[0].companion.speciesKey, "common_cat");
	assert.equal(legacy.calls.reply.length, 1);

	// Snapshot khớp + còn hạn: đổi thật, thân thiết về 0.
	const fresh = interactionStub({ customId: `B_companion:change:u1:common_dog:${encoded}:common_cat:50:${Date.now() + 60000}` });
	await B_companion.execute({ interaction: fresh });
	assert.equal(db._users[0].companion.speciesKey, "common_dog");
	assert.equal(db._users[0].companion.affection, 0);
	assert.equal(fresh.calls.update.length, 1);
});

// ---------- 4. Ensure starter + rename/renamedOnly sở hữu ----------

test("thucung chon lần đầu chưa có hồ sơ: ensure starter, báo not_owned thay vì no_user", async () => {
	const db = makeDB([]);
	useHooks.set("db", db);
	const interaction = interactionStub({});
	interaction._dot3Action = "chon";
	interaction.options = { getString: (name) => (name === "loai" ? "meo" : "Mít"), getSubcommand: () => "chon" };
	await thucung.execute({ interaction });
	assert.equal(db._users.length, 1);
	assert.equal(db._users[0].coin, 1000);
	assert.equal(db._users[0].starterGranted, true);
	assert.match(interaction.calls.reply[0].embeds[0].description, /chưa có/);
});

test("rename/renamedOnly: loài đã rời vườn (count 0) không đổi tên được", async () => {
	const db = makeDB([
		{
			userID: "u1",
			coin: 1000,
			huntStats: { common_cat: { count: 1 } },
			companion: { speciesKey: "common_cat", name: "Mít", affection: 10, adoptedAt: NOW.toISOString(), lastFedAt: null, lastPlayedAt: null },
		},
	]);
	assert.equal((await renameCompanion(db, "u1", "Bông")).ok, true);
	db._users[0].huntStats.common_cat.count = 0; // bán hết mèo
	const renamed = await renameCompanion(db, "u1", "Sao");
	assert.equal(renamed.ok, false);
	assert.equal(renamed.reason, "left_garden");
	assert.equal(db._users[0].companion.name, "Bông");

	const rechoose = await chooseCompanion(db, "u1", "meo", "Sao", NOW);
	assert.equal(rechoose.ok, false);
	assert.equal(rechoose.reason, "not_owned");
	assert.equal(db._users[0].companion.name, "Bông");
});

// ---------- 5. Prefix lyhon theo token ----------

test("ketduyen prefix: lyhon giữa câu không kích hoạt ly hôn, token lệnh/đầu args thì có", async () => {
	const db = makeDB([ringUser("u1", { partnerID: "b" }), ringUser("b", { partnerID: "u1" })]);
	useHooks.set("db", db);

	async function runPrefix(content, args) {
		const message = interactionStub({});
		message.content = content;
		message.author = { id: "u1" };
		message.mentions = { users: [] };
		await ketduyen.run({ message, args });
		return message;
	}

	// "lyhon" nằm giữa câu: xem trạng thái, không hiện nút ly hôn.
	const mid = await runPrefix("cs ketduyen xem lyhon la gi", ["xem", "lyhon", "la", "gi"]);
	assert.equal(mid.calls.reply[0].components, undefined);
	assert.match(mid.calls.reply[0].embeds[0].title, /Kết duyên/);

	// Alias token lệnh: hiện xác nhận kèm snapshot partner + expiry.
	const alias = await runPrefix("cs lyhon", []);
	const divorceBtn = alias.calls.reply[0].components[0].components[0];
	const parts = divorceBtn.customId.split(":");
	assert.deepEqual(parts.slice(0, 4), ["B_marry", "divorce", "u1", "b"]);
	assert.ok(Number(parts[4]) > Date.now());

	// Đầu args sau lệnh ketduyen: cũng là ly hôn.
	const head = await runPrefix("cs ketduyen lyhon", ["lyhon"]);
	assert.ok(head.calls.reply[0].components[0].components[0].customId.startsWith("B_marry:divorce:u1:b:"));
});

// ---------- 6. Battle buttons kiểm owner ----------

test("battle buttons: suffix ownerId, nút trần suy metadata, không metadata thì từ chối", async () => {
	const ran = [];
	useHooks.set(
		"commands",
		new Map([
			["battle", { execute: async () => ran.push("battle") }],
			["zoo", { execute: async () => ran.push("zoo") }],
			["hunt", { execute: async () => ran.push("hunt") }],
		]),
	);

	// Đúng owner trong suffix: chạy.
	await B_battleAgain.execute({ interaction: interactionStub({ userId: "u1", customId: "B_battleAgain:u1" }) });
	await B_viewTeam.execute({ interaction: interactionStub({ userId: "u1", customId: "B_viewTeam:u1" }) });
	await B_huntMore.execute({ interaction: interactionStub({ userId: "u1", customId: "B_huntMore:u1" }) });
	assert.deepEqual(ran, ["battle", "zoo", "hunt"]);

	// Người khác bấm nút có owner: từ chối, không chạy.
	const other = interactionStub({ userId: "u2", customId: "B_battleAgain:u1" });
	await B_battleAgain.execute({ interaction: other });
	assert.deepEqual(ran, ["battle", "zoo", "hunt"]);
	assert.match(other.calls.reply[0].content, /của người khác/);

	// Nút trần + metadata tương tác gốc của chủ: chạy; người khác: từ chối.
	const metaMsg = { interactionMetadata: { user: { id: "u1" } } };
	await B_huntMore.execute({ interaction: interactionStub({ userId: "u1", customId: "B_huntMore", message: metaMsg }) });
	assert.equal(ran.length, 4);
	const metaOther = interactionStub({ userId: "u2", customId: "B_huntMore", message: metaMsg });
	await B_huntMore.execute({ interaction: metaOther });
	assert.equal(ran.length, 4);

	// Nút trần + tin lệnh gốc (prefix reply): suy owner từ author tin gốc.
	const refMsg = { fetchReference: async () => ({ author: { id: "u1" } }) };
	await B_viewTeam.execute({ interaction: interactionStub({ userId: "u1", customId: "B_viewTeam", message: refMsg }) });
	assert.equal(ran.length, 5);

	// Nút trần không metadata: từ chối an toàn.
	const bare = interactionStub({ userId: "u1", customId: "B_battleAgain", message: {} });
	await B_battleAgain.execute({ interaction: bare });
	assert.equal(ran.length, 5);
	assert.match(bare.calls.reply[0].content, /không xác định được chủ/);
});

// ---------- 7. Care báo đúng nguyên nhân ----------

test("care: bạn đồng hành vừa đổi loài thì báo race, không báo cooldown/số dư của thú mới", async () => {
	const db = makeDB([
		{
			userID: "u1",
			coin: 10, // không đủ cho ăn — nhưng nguyên nhân trượt là đổi loài
			huntStats: { common_cat: { count: 1 }, common_dog: { count: 1 } },
			companion: { speciesKey: "common_cat", name: "Mít", affection: 5, adoptedAt: NOW.toISOString(), lastFedAt: null, lastPlayedAt: null },
		},
	]);
	// Giả lập: giữa lúc đọc và ghi, companion bị đổi sang chó vừa ăn xong.
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	let sabotaged = false;
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (!sabotaged && update.$inc?.["companion.affection"]) {
			sabotaged = true;
			db._users[0].companion = {
				speciesKey: "common_dog",
				name: "Vàng",
				affection: 3,
				adoptedAt: NOW.toISOString(),
				lastFedAt: NOW.toISOString(),
				lastPlayedAt: null,
			};
			db._users[0].coin = 1000;
			return null;
		}
		return original(filter, update, options);
	};
	// coin 10 < 50 nên pre-check insufficient_coin chặn trước khi ghi;
	// nâng coin để đường ghi chạy rồi mới trượt vì đổi loài.
	db._users[0].coin = 1000;
	const res = await feedCompanion(db, "u1", NOW);
	assert.equal(res.ok, false);
	assert.equal(res.reason, "race");
});
