// Cosmicstar v3.3.0: sửa lỗi logic hạ tầng (đợt infra).
// 1) Farm XP bằng nút  2) Dispatcher try toàn thân  3) Lang whitelist
// 4) prismaDB $ne khớp NULL  5) document.save() qua write lock
// 6) Auto-update clamp/tắt  7) voiceStateUpdate hằng + jtc await
// 8) Mcommands chỉ từ commands  9) Owner bypass ban + guard null
// 10) Ephemeral daily/owner  11) Prefix shim string/channel/role/boolean
// Stub discord.js/zihooks/... bằng Module._load như v322 (không cần
// node_modules).
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const ROOT = path.join(__dirname, "..");

// --- Hooks dùng chung, set TRƯỚC khi require các module dispatcher ---
const useHooks = new Map();
const config = {
	OwnerID: ["owner1"],
	DefaultLang: "vi",
	defaultCooldownDuration: 0,
	prefix: "cs ",
	defaultColor: "#FFD166",
	botConfig: {},
	disabledCommands: [],
};
const commands = new Map();
const mcommands = new Map();
const functions = new Map();
const cooldowns = new Map();
useHooks.set("config", config);
useHooks.set("commands", commands);
useHooks.set("Mcommands", mcommands);
useHooks.set("functions", functions);
useHooks.set("extensions", new Map());
useHooks.set("cooldowns", cooldowns);
useHooks.set("guildCommands", new Map());
useHooks.set("logger", { debug() {}, info() {}, warn() {}, error() {} });

class EmbedBuilder {
	constructor() {
		this.data = {};
	}
	setTitle(v) { this.data.title = v; return this; }
	setColor() { return this; }
	setDescription(v) { this.data.description = v; return this; }
	addFields() { return this; }
	setThumbnail() { return this; }
	setFooter() { return this; }
	setTimestamp() { return this; }
	setAuthor() { return this; }
	setImage() { return this; }
}

// Fake Hono: ghi lại route để gọi thẳng handler /user/settings.
const honoRoutes = [];
class FakeHono {
	get(routePath, ...handlers) { honoRoutes.push({ method: "get", path: routePath, handlers }); }
	post(routePath, ...handlers) { honoRoutes.push({ method: "post", path: routePath, handlers }); }
	put() {}
	patch() {}
	delete() {}
	use() {}
	route() {}
}

// Fake Loader cho startup.loadModules: init() các module đã xếp hàng.
class FakeLoader {
	static queue = [];
	constructor(options) { this.options = options; }
	async load() {
		const modules = FakeLoader.queue.splice(0);
		for (const mod of modules) {
			if (this.options.check(mod)) this.options.init(mod, { signal: new AbortController().signal });
		}
		return { loaded: modules, failed: [] };
	}
}

const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "zihooks") return { useHooks, modinteraction: () => {} };
	if (request === "discord.js") {
		return {
			Events: { InteractionCreate: "interactionCreate", MessageCreate: "messageCreate", VoiceStateUpdate: "voiceStateUpdate" },
			PermissionsBitField: { Flags: { SendMessages: 1n, ViewChannel: 2n, Administrator: 4n } },
			MessageFlags: { Ephemeral: 64, IsComponentsV2: 32768, SuppressEmbeds: 4 },
			EmbedBuilder,
			Collection: class extends Map {},
			ApplicationCommandOptionType: { String: 3, Integer: 4, Boolean: 5, User: 6, Channel: 7, Role: 8 },
			GatewayIntentBits: { Guilds: 1, GuildVoiceStates: 2 },
			Client: class {},
		};
	}
	if (request === "ziplayer") return { getPlayer: () => null };
	if (request === "@zibot/db") return { Database: class {}, createModel: () => ({}) };
	if (request === "hono") return { Hono: FakeHono };
	if (request === "@hono/node-server/serve-static") return { serveStatic: () => async (c, next) => next() };
	if (request === "@hono/node-server") return { getRequestListener: () => () => {} };
	if (request === "axios") return {};
	if (request === "jsonwebtoken") return { verify: () => ({ id: "u1" }), sign: () => "token" };
	if (request === "ws") return class { constructor() {} };
	if (request === "winston") {
		const format = () => ({});
		format.combine = () => ({});
		format.timestamp = () => ({});
		format.printf = () => ({});
		format.colorize = () => ({});
		format.errors = () => ({});
		format.splat = () => ({});
		return {
			format,
			transports: { Console: class {}, File: class {} },
			createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }),
		};
	}
	if (request === "@ziji/loader") return { Loader: FakeLoader };
	if (request.endsWith("utils/dot4Ui.js")) return { captchaPayload: () => ({ content: "captcha" }) };
	if (request.endsWith("utils/starterGrant.js")) return { ensureStarterGrant: async () => {} };
	if (request.endsWith("utils/levelRoles.js")) return { applyLevelRolesForMember: async () => {} };
	return originalLoad.call(this, request, ...args);
};

const interactionCreate = require("../events/client/interactionCreate.js");
const messageCommands = require("../events/client/messageCommands.js");
const voiceStateUpdate = require("../events/client/voiceStateUpdate.js");
const ZiRank = require("../functions/ranksys/ZiRank.js");
const prismaDB = require("../startup/prismaDB.js");
const autoUpdateCore = require("../utils/autoUpdateCore.js");
const dailyCommand = require("../commands/utility/daily.js");

// File ban: owner1 + banned1 đều nằm trong danh sách cấm để test mục 9.
const banPath = path.join(ROOT, "jsons", "developer.json");
let banBackup = null;
let banDirExisted = false;
before(() => {
	banDirExisted = fs.existsSync(path.dirname(banPath));
	if (fs.existsSync(banPath)) banBackup = fs.readFileSync(banPath, "utf8");
	fs.mkdirSync(path.dirname(banPath), { recursive: true });
	fs.writeFileSync(banPath, JSON.stringify({ bannedUsers: ["banned1", "owner1"] }, null, 4));
});
after(() => {
	if (banBackup !== null) fs.writeFileSync(banPath, banBackup);
	else {
		fs.rmSync(banPath, { force: true });
		if (!banDirExisted) fs.rmSync(path.dirname(banPath), { recursive: true, force: true });
	}
});

const langStub = {
	until: { NOPermission: "no-perm", banned: "banned", cooldown: "cd {command} {time}", noPermission: "np", noGuild: "ng" },
	music: { NoPlaying: "np", NOvoiceMe: "nv" },
};

let xpCalls = [];
function installFakeZiRank(impl) {
	xpCalls = [];
	functions.set("ZiRank", {
		data: { name: "ZiRank" },
		execute: impl || (async ({ XpADD }) => { xpCalls.push(XpADD); return langStub; }),
	});
}

function makeInteraction({ kind = "slash", commandName = "ping", customId, userId = "u1", channel } = {}) {
	const interaction = {
		client: { isReady: () => true, user: { id: "bot1" }, errorLog: () => {} },
		user: { id: userId, username: "tester" },
		guild: { id: "g1", name: "Guild" },
		guildId: "g1",
		channel: channel === undefined ? { permissionsFor: () => ({ has: () => true }) } : channel,
		member: { voice: { channel: null } },
		commandName,
		customId,
		deferred: false,
		replied: false,
		replies: [],
		options: { getSubcommand: () => null },
		isChatInputCommand: () => kind === "slash",
		isAutocomplete: () => kind === "autocomplete",
		isMessageContextMenuCommand: () => kind === "messageContext",
		isUserContextMenuCommand: () => kind === "userContext",
		isMessageComponent: () => kind === "component",
		isModalSubmit: () => kind === "modal",
		isButton: () => kind === "component",
		async deferReply(opts) {
			interaction.deferred = true;
			interaction.deferOpts = opts;
			return { resource: { message: { edit: async () => ({}), flags: 0 } } };
		},
		async fetchReply() { return { edit: async () => ({}), flags: 0 }; },
		async editReply(payload) { interaction.replies.push(payload); return payload; },
		async reply(payload) { interaction.replied = true; interaction.replies.push(payload); return payload; },
	};
	return interaction;
}

function resetDispatchers() {
	commands.clear();
	mcommands.clear();
	cooldowns.clear();
	functions.clear();
	installFakeZiRank();
}

// ---------- Mục 1: farm XP bằng nút ----------
test("XP: slash/context +1, component/modal/autocomplete +0", async () => {
	resetDispatchers();
	let executed = 0;
	commands.set("ping", { data: { name: "ping", cooldown: 0 }, execute: async () => { executed++; }, autocomplete: async () => { executed++; } });
	functions.set("B_help_next", { data: { name: "B_help_next" }, execute: async () => { executed++; } });
	functions.set("M_modal", { data: { name: "M_modal" }, execute: async () => { executed++; } });

	await interactionCreate.execute(makeInteraction({ kind: "slash" }));
	await interactionCreate.execute(makeInteraction({ kind: "messageContext" }));
	await interactionCreate.execute(makeInteraction({ kind: "userContext" }));
	await interactionCreate.execute(makeInteraction({ kind: "component", commandName: undefined, customId: "B_help_next:u1:1" }));
	await interactionCreate.execute(makeInteraction({ kind: "modal", commandName: undefined, customId: "M_modal" }));
	await interactionCreate.execute(makeInteraction({ kind: "autocomplete" }));

	assert.deepEqual(xpCalls, [1, 1, 1, 0, 0, 0]);
	assert.equal(executed, 6);
});

test("ZiRank: XpADD NaN/Infinity -> 0, CoinADD âm trừ có clamp, lang lạ -> mặc định", async () => {
	const updates = [];
	useHooks.set("db", {
		ZiUser: {
			findOne: async () => ({ userID: "u9", xp: 10, level: 1, coin: 500, lang: "../../package" }),
			findOneAndUpdate: async (filter, update) => { updates.push(update); return { userID: "u9" }; },
		},
	});
	const lang = await ZiRank.execute({ user: { id: "u9" }, XpADD: NaN, CoinADD: -100 });
	assert.equal(lang.name, "vi"); // whitelist: không require ../../package
	assert.equal(updates[0].$set.xp, 10); // NaN -> +0, xp không hỏng
	assert.equal(updates[0].$inc.coin, -100); // mini-game thua trừ 100, clamp theo số dư

	await ZiRank.execute({ user: { id: "u9" }, XpADD: Infinity, CoinADD: "abc" });
	assert.equal(updates[1].$set.xp, 10);
	assert.equal(updates[1].$inc.coin, 0);

	await ZiRank.execute({ user: { id: "u9" }, XpADD: 5, CoinADD: 50 });
	assert.equal(updates[2].$set.xp, 15);
	assert.equal(updates[2].$inc.coin, 50);
});

// ---------- Mục 2 + 9: dispatcher try toàn thân, owner bypass ban ----------
test("dispatcher: bindMessenger/ZiRank lỗi không treo interaction", async () => {
	resetDispatchers();
	commands.set("ping", { data: { name: "ping", cooldown: 0 }, execute: async () => {} });

	// deferReply ném lỗi
	const bad1 = makeInteraction({});
	bad1.deferReply = async () => { throw new Error("defer fail"); };
	await interactionCreate.execute(bad1); // không throw ra ngoài
	assert.match(bad1.replies[0].content, /error/i);

	// ZiRank ném lỗi sau khi đã defer
	installFakeZiRank(async () => { throw new Error("db down"); });
	const bad2 = makeInteraction({});
	await interactionCreate.execute(bad2);
	assert.match(bad2.replies[0].content, /error/i);
});

test("checkStatus: owner bypass ban, user bị ban bị chặn, channel null không crash", async () => {
	resetDispatchers();
	let executed = 0;
	commands.set("ping", { data: { name: "ping", cooldown: 0 }, execute: async () => { executed++; } });

	// owner1 nằm trong bannedUsers nhưng vẫn chạy được
	await interactionCreate.execute(makeInteraction({ userId: "owner1" }));
	assert.equal(executed, 1);

	// banned1 bị chặn
	const banned = makeInteraction({ userId: "banned1" });
	await interactionCreate.execute(banned);
	assert.equal(executed, 1);
	assert.equal(banned.replies[0].content, "banned");

	// channel null / permissionsFor null: không crash, lệnh vẫn chạy
	await interactionCreate.execute(makeInteraction({ channel: null }));
	await interactionCreate.execute(makeInteraction({ channel: { permissionsFor: () => null } }));
	assert.equal(executed, 3);
});

// ---------- Mục 2 + 11: prefix dispatcher ----------
function makeMessage(content, { member = { permissions: { has: () => true }, voice: { channel: null } }, mentions } = {}) {
	const message = {
		client: { isReady: () => true, user: { id: "bot1" }, users: { cache: new Map() }, channels: { cache: new Map() } },
		author: { id: "u1", username: "tester", bot: false },
		content,
		guild: { id: "g1", name: "Guild", members: { cache: new Map() }, channels: { cache: new Map() }, roles: { cache: new Map() } },
		guildId: "g1",
		channel: { permissionsFor: () => ({ has: () => true }) },
		member,
		mentions: mentions || { users: new Map(), channels: new Map(), roles: new Map() },
		attachments: { first: () => null },
		replies: [],
		async reply(payload) { message.replies.push(payload); return payload; },
	};
	return message;
}

test("prefix: DM member null không crash, ZiRank lỗi được bắt", async () => {
	resetDispatchers();
	let seen = null;
	mcommands.set("ping", { data: { name: "ping", cooldown: 0, options: [] }, execute: async ({ interaction }) => { seen = interaction; } });

	const dm = makeMessage("cs ping", { member: null });
	dm.guild = null;
	dm.guildId = null;
	await messageCommands.execute(dm);
	assert.equal(seen, dm);

	// Lệnh admin-only ở DM: chặn bằng thông báo, không crash .permissions
	mcommands.set("adminonly", {
		data: { name: "adminonly", cooldown: 0, default_member_permissions: "0", options: [] },
		execute: async () => { seen = "ran"; },
	});
	const dm2 = makeMessage("cs adminonly", { member: null });
	dm2.guild = null;
	await messageCommands.execute(dm2);
	assert.notEqual(seen, "ran");
	assert.equal(dm2.replies[0].content, "np");

	installFakeZiRank(async () => { throw new Error("db down"); });
	const bad = makeMessage("cs ping");
	await messageCommands.execute(bad); // không throw
	assert.match(bad.replies[0].content, /error/i);
});

test("prefix shim: string giữa không nuốt option sau, channel/role mention, getBoolean thiếu -> null", async () => {
	resetDispatchers();
	let opts = null;
	mcommands.set("demo", {
		data: {
			name: "demo",
			cooldown: 0,
			options: [
				{ type: 3, name: "word" },
				{ type: 4, name: "amount" },
				{ type: 7, name: "kenh" },
				{ type: 8, name: "role" },
				{ type: 5, name: "flag" },
				{ type: 3, name: "note" },
			],
		},
		execute: async ({ interaction }) => { opts = interaction.options; },
	});
	const channel = { id: "111", name: "kenh-chung" };
	const role = { id: "222", name: "VIP" };
	const msg = makeMessage("cs demo hello 42 <#111> <@&222> true ghi chu dai ne", {
		mentions: {
			users: new Map(),
			channels: new Map([["111", channel]]),
			roles: new Map([["222", role]]),
		},
	});
	await messageCommands.execute(msg);
	assert.equal(opts.getString("word"), "hello"); // không nuốt phần còn lại
	assert.equal(opts.getInteger("amount"), 42);
	assert.equal(opts.getChannel("kenh"), channel);
	assert.equal(opts.getRole("role"), role);
	assert.equal(opts.getBoolean("flag"), true);
	assert.equal(opts.getString("note"), "ghi chu dai ne"); // string cuối nuốt phần còn lại

	// Thiếu boolean -> null (pattern ?? true), thiếu string -> null
	const msg2 = makeMessage("cs demo hello");
	await messageCommands.execute(msg2);
	assert.equal(opts.getBoolean("flag"), null);
	assert.equal(opts.getBoolean("flag") ?? true, true);
	assert.equal(opts.getString("note"), null);
	assert.equal(opts.getChannel("kenh"), null);
});

// ---------- Mục 3: botApi validate ----------
test("botApi /user/settings: lang whitelist, volume/color validate kiểu", async () => {
	const writes = [];
	useHooks.set("db", { ZiUser: { findOneAndUpdate: async (filter, update) => { writes.push(update.$set); } } });
	useHooks.set("server", { route() {} });
	honoRoutes.length = 0;
	require("../extensions/routes/botApi.js").execute({ user: { id: "bot1" } });
	const route = honoRoutes.find((r) => r.method === "post" && r.path === "/user/settings");
	assert.ok(route, "route /user/settings phải tồn tại");
	const handler = route.handlers[route.handlers.length - 1];
	const call = (body) =>
		handler({
			get: (key) => (key === "body" ? body : { id: "u1" }),
			json: (obj, status = 200) => ({ obj, status }),
		});

	assert.equal((await call({ lang: "../../package" })).status, 400);
	assert.equal((await call({ lang: "fr" })).status, 400);
	assert.equal((await call({ volume: "loud" })).status, 400);
	assert.equal((await call({ volume: 9999 })).status, 400);
	assert.equal((await call({ color: { r: 1 } })).status, 400);
	assert.equal((await call({ color: "red;drop" })).status, 400);
	assert.equal(writes.length, 0); // không ghi gì khi invalid

	assert.equal((await call({ lang: "ja", volume: 80, color: "#FFD166" })).status, 200);
	assert.deepEqual(writes[0], { lang: "ja", volume: 80, color: "#FFD166" });
	assert.equal((await call({ color: "Random" })).status, 200);
});

// ---------- Mục 4 + 5: prismaDB ----------
test("prismaDB prefilter $ne: thêm nhánh OR null để khớp hồ sơ NULL", () => {
	const { getPrismaWhere, matchesFilter } = prismaDB._internals;
	const config = { fields: ["userID", "starterGranted", "coin"], jsonFields: [] };

	const where = getPrismaWhere({ userID: "u1", starterGranted: { $ne: true } }, config);
	assert.deepEqual(where, {
		AND: [{ userID: "u1" }, { OR: [{ starterGranted: { not: true } }, { starterGranted: null }] }],
	});
	// Matcher phía sau vốn đã coi NULL là khớp $ne:true
	assert.equal(matchesFilter({ userID: "u1", starterGranted: null }, { starterGranted: { $ne: true } }), true);
	assert.equal(matchesFilter({ userID: "u1", starterGranted: true }, { starterGranted: { $ne: true } }), false);

	// $ne:null -> chỉ NOT NULL; $exists không ghi đè $ne
	assert.deepEqual(getPrismaWhere({ starterGranted: { $ne: null } }, config), { starterGranted: { not: null } });
	assert.deepEqual(getPrismaWhere({ coin: { $ne: 5, $exists: true } }, config), {
		AND: [{ OR: [{ coin: { not: 5 } }, { coin: null }] }, { coin: { not: null } }],
	});
});

test("prismaDB document.save() xếp hàng sau updateOne (write lock), không deadlock", async () => {
	const { createPrismaModel } = prismaDB._internals;
	const order = [];
	const rows = [{ id: "doc1", userID: "u1", coin: 100 }];
	const delegate = {
		findMany: async () => rows.map((r) => ({ ...r })),
		update: async ({ data }) => {
			order.push(`update-start:${data.coin}`);
			await new Promise((resolve) => setTimeout(resolve, 30));
			order.push(`update-end:${data.coin}`);
			return { id: "doc1", userID: "u1", coin: data.coin };
		},
		create: async ({ data }) => ({ id: "doc2", ...data }),
	};
	const Model = createPrismaModel({ ziUser: delegate }, "sqlite", {
		delegate: "ziUser",
		fields: ["id", "userID", "coin"],
		jsonFields: [],
		defaults: {},
	}, "ZiUser");

	const doc = await Model.findOne({ userID: "u1" });
	doc.coin = 999;
	// updateOne giữ khóa ~30ms; save() gọi ngay sau phải chờ, không chen ngang
	const p1 = Model.updateOne({ userID: "u1" }, { $set: { coin: 200 } });
	const p2 = doc.save();
	const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("deadlock")), 2000));
	await Promise.race([Promise.all([p1, p2]), timeout]);
	assert.deepEqual(order, ["update-start:200", "update-end:200", "update-start:999", "update-end:999"]);
});

// ---------- Mục 6: auto-update ----------
test("autoUpdate parseConfig: clamp [5,1440], 0/no/off là tắt", () => {
	assert.equal(autoUpdateCore.parseConfig({ AUTO_UPDATE_INTERVAL_MINUTES: "1" }).intervalMinutes, 5);
	assert.equal(autoUpdateCore.parseConfig({ AUTO_UPDATE_INTERVAL_MINUTES: "99999" }).intervalMinutes, 1440);
	assert.equal(autoUpdateCore.parseConfig({ AUTO_UPDATE_INTERVAL_MINUTES: "abc" }).intervalMinutes, 45);
	assert.equal(autoUpdateCore.parseConfig({ AUTO_UPDATE_INTERVAL_MINUTES: "30" }).intervalMinutes, 30);
	for (const off of ["false", "0", "no", "off", " OFF ", "False"]) {
		assert.equal(autoUpdateCore.parseConfig({ AUTO_UPDATE: off }).enabled, false, `AUTO_UPDATE=${off}`);
	}
	assert.equal(autoUpdateCore.parseConfig({ AUTO_UPDATE: "true" }).enabled, true);
	assert.equal(autoUpdateCore.parseConfig({}).enabled, true);
});

// ---------- Mục 7: voiceStateUpdate ----------
test("voiceStateUpdate: hằng WELCOME/LEAVE_MESSAGES đúng tên, jtc lỗi được catch", async () => {
	const sent = [];
	const logChannel = { id: "vc1", name: "Phong Voice", send: async (text) => { sent.push(text); } };
	useHooks.set("guildSettings", new Map([["g1", { voice: { logMode: true } }]]));
	useHooks.set("joinToCreateCache", new Map([["vc1", true]]));
	useHooks.set("voiceStates", new Map());
	functions.set("joinToCreate", { execute: async () => { throw new Error("jtc fail"); } });

	const base = {
		client: { isReady: () => true },
		guild: { id: "g1" },
		member: { id: "u1", user: { tag: "tester#1", bot: false } },
	};
	// Vào kênh: trước đây ReferenceError welcomeMessages
	await voiceStateUpdate.execute(
		{ ...base, channelId: null, channel: null },
		{ ...base, channelId: "vc1", channel: logChannel },
	);
	assert.equal(sent.length, 1);
	assert.match(sent[0], /tester#1/);

	// Rời kênh
	await voiceStateUpdate.execute(
		{ ...base, channelId: "vc1", channel: logChannel },
		{ ...base, channelId: null, channel: null },
	);
	assert.equal(sent.length, 2);
	assert.match(sent[1], /tester#1/);
});

// ---------- Mục 8: Mcommands chỉ từ commands ----------
test("loadModules: functions/extensions không vào Mcommands, commands thì có + alias", async () => {
	const { StartupManager } = require("../startup/index.js");
	const manager = Object.create(StartupManager.prototype);
	manager.config = { DevConfig: {}, disabledCommands: [] };
	manager.logger = { debug() {}, error() {} };
	manager.loaders = [];

	mcommands.clear();
	const fnCollection = new Map();
	FakeLoader.queue = [{ data: { name: "ZiRank", alias: ["zr"] }, execute: async () => {} }];
	await manager.loadModules(path.join(ROOT, "functions"), fnCollection);
	assert.equal(fnCollection.has("ZiRank"), true);
	assert.equal(mcommands.has("ZiRank"), false);
	assert.equal(mcommands.has("zr"), false);

	const extCollection = new Map();
	FakeLoader.queue = [{ data: { name: "autoUpdate" }, execute: async () => {} }];
	await manager.loadModules(path.join(ROOT, "extensions"), extCollection);
	assert.equal(mcommands.has("autoUpdate"), false);

	FakeLoader.queue = [{ data: { name: "ping", alias: ["p"] }, execute: async () => {} }];
	await manager.loadModules(path.join(ROOT, "commands"), commands);
	assert.equal(mcommands.has("ping"), true);
	assert.equal(mcommands.has("p"), true);
});

// ---------- Mục 10: ephemeral ----------
test("ephemeral: daily + mọi lệnh owner khai data.ephemeral, dispatcher defer ephemeral", async () => {
	assert.equal(dailyCommand.data.ephemeral, true);
	for (const file of fs.readdirSync(path.join(ROOT, "commands", "owner")).filter((f) => f.endsWith(".js"))) {
		const source = fs.readFileSync(path.join(ROOT, "commands", "owner", file), "utf8");
		const dataBlock = source.split("\n};")[0];
		assert.match(dataBlock, /^\tephemeral: true,/m, `${file} thiếu data.ephemeral`);
	}

	resetDispatchers();
	commands.set("daily", { ...dailyCommand, execute: async () => {} });
	const interaction = makeInteraction({ commandName: "daily" });
	await interactionCreate.execute(interaction);
	assert.equal(interaction.deferOpts.flags, 64); // MessageFlags.Ephemeral
});
