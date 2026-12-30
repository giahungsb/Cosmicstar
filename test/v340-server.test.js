// Cosmicstar v3.4.0 (đợt C): test tính năng server — cửa hàng role mua
// bằng Star ✨ (KHÔNG menu role miễn phí), xác minh captcha (ngoại lệ
// vận hành cấp role vào server), antinuke, poll, góp ý.
// Stub discord.js/zihooks bằng Module._load như các test v33x (repo
// không có node_modules khi chạy test). Fake DB hỗ trợ đúng các toán tử
// mà code đợt C dùng: $set/$inc/$addToSet/$setOnInsert + filter
// equality/$gte/$ne trên đường dẫn chấm.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

// ---------- stub discord.js / zihooks ----------
function makeBuilder() {
	const target = { data: {}, components: [], fields: [] };
	const proxy = new Proxy(target, {
		get(t, prop) {
			if (prop in t) return t[prop];
			return (...args) => {
				if (prop === "setTitle") t.data.title = args[0];
				if (prop === "setDescription") t.data.description = args[0];
				if (prop === "setCustomId") t.data.customId = args[0];
				if (prop === "setLabel") t.data.label = args[0];
				if (prop === "setColor") t.data.color = args[0];
				if (prop === "setDisabled") t.data.disabled = args[0];
				if (prop === "addFields") t.fields.push(...args.flat());
				if (prop === "addComponents") t.components.push(...args.flat());
				return proxy;
			};
		},
	});
	return proxy;
}
class Builder {
	constructor() {
		return makeBuilder();
	}
}
const discordStub = {
	EmbedBuilder: Builder,
	ButtonBuilder: Builder,
	ActionRowBuilder: Builder,
	ButtonStyle: { Success: 3, Danger: 4, Primary: 1, Secondary: 2 },
	PermissionsBitField: {
		Flags: {
			Administrator: 8,
			ManageGuild: 32,
			ManageMessages: 8192,
			ManageRoles: 268435456,
		},
	},
	Events: {
		ChannelDelete: "channelDelete",
		GuildRoleDelete: "guildRoleDelete",
		GuildBanAdd: "guildBanAdd",
		GuildMemberRemove: "guildMemberRemove",
	},
};
const useHooks = new Map();
useHooks.get = Map.prototype.get.bind(useHooks);
useHooks.set = Map.prototype.set.bind(useHooks);

const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "discord.js") return discordStub;
	if (request === "zihooks") return { useHooks };
	return originalLoad.call(this, request, ...args);
};

const { validateAssignableRole, dangerousPermissionsOf } = require("../utils/roleSafetyCore.js");
const roleShop = require("../utils/roleShopCore.js");
const verify = require("../utils/verifyCore.js");
const antinuke = require("../utils/antinukeCore.js");
const pollCore = require("../utils/pollCore.js");
const suggestionCore = require("../utils/suggestionCore.js");

// ---------- fake DB ----------
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function getPath(obj, pathStr) {
	return pathStr.split(".").reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}
function setPath(obj, pathStr, value) {
	const parts = pathStr.split(".");
	let cur = obj;
	for (const part of parts.slice(0, -1)) {
		if (!cur[part] || typeof cur[part] !== "object") cur[part] = {};
		cur = cur[part];
	}
	cur[parts[parts.length - 1]] = value;
}
function matches(doc, filter) {
	for (const [field, expected] of Object.entries(filter || {})) {
		const actual = getPath(doc, field);
		if (expected && typeof expected === "object" && !Array.isArray(expected)) {
			if ("$gte" in expected && !(Number(actual) >= expected.$gte)) return false;
			if ("$ne" in expected) {
				if (Array.isArray(actual) ? actual.includes(expected.$ne) : actual === expected.$ne) return false;
			}
			if ("$in" in expected && !expected.$in.includes(actual)) return false;
		} else if (actual !== expected) return false;
	}
	return true;
}
function makeModel(store) {
	return {
		async findOne(filter) {
			const doc = store.find((d) => matches(d, filter));
			return doc ? clone(doc) : null;
		},
		async find(filter) {
			return store.filter((d) => matches(d, filter)).map(clone);
		},
		async create(data) {
			store.push(clone(data));
			return clone(data);
		},
		async deleteOne(filter) {
			const idx = store.findIndex((d) => matches(d, filter));
			if (idx >= 0) store.splice(idx, 1);
			return { deletedCount: idx >= 0 ? 1 : 0 };
		},
		// Không await giữa kiểm tra và ghi → nguyên tử như khóa ghi model thật.
		async findOneAndUpdate(filter, update, options = {}) {
			let doc = store.find((d) => matches(d, filter));
			const isInsert = !doc;
			if (!doc) {
				if (!options.upsert) return null;
				doc = {};
				for (const [field, value] of Object.entries(filter)) {
					if (!field.includes(".") && (value === null || typeof value !== "object")) doc[field] = value;
				}
				store.push(doc);
			}
			for (const [op, values] of Object.entries(update)) {
				if (op === "$setOnInsert" && !isInsert) continue;
				for (const [field, value] of Object.entries(values)) {
					if (op === "$set" || op === "$setOnInsert") setPath(doc, field, clone(value));
					else if (op === "$inc") setPath(doc, field, (Number(getPath(doc, field)) || 0) + value);
					else if (op === "$addToSet") {
						const arr = Array.isArray(getPath(doc, field)) ? getPath(doc, field) : [];
						if (!arr.includes(value)) arr.push(value);
						setPath(doc, field, arr);
					} else if (op === "$pull") {
						const arr = Array.isArray(getPath(doc, field)) ? getPath(doc, field) : [];
						setPath(doc, field, arr.filter((entry) => entry !== value));
					}
				}
			}
			return clone(doc);
		},
	};
}
function makeDb() {
	const ziData = [];
	const ziUser = [];
	return { ZiData: makeModel(ziData), ZiUser: makeModel(ziUser), _ziData: ziData, _ziUser: ziUser };
}

// ---------- stub guild/member/role ----------
const GUILD_ID = "100000000000000001";
const BOT_ID = "100000000000000002";
const OWNER_ID = "100000000000000003";
let idCounter = 100;
const nextId = () => String(100000000000000000n + BigInt(++idCounter));

function makeRole(guild, { name = "Role", position = 1, permissions = 0n, managed = false } = {}) {
	const role = { id: nextId(), name, position, permissions, managed, guild };
	guild.roles.cache.set(role.id, role);
	return role;
}
function makeGuild() {
	const guild = {
		id: GUILD_ID,
		ownerId: OWNER_ID,
		roles: { cache: new Map() },
		members: { cache: new Map(), me: null },
		channels: { cache: new Map() },
		client: { user: { id: BOT_ID } },
		systemChannel: null,
	};
	guild.members.me = { id: BOT_ID, roles: { highest: { position: 50 } } };
	return guild;
}
function makeMember(guild, { id = nextId(), roleIds = [], permFlags = [], grantFails = false } = {}) {
	const cache = new Map();
	for (const roleId of roleIds) cache.set(roleId, guild.roles.cache.get(roleId) || { id: roleId });
	const member = {
		id,
		guild,
		user: { id, username: `user${id.slice(-4)}` },
		permissions: { has: (flag) => permFlags.includes(flag) },
		moderatable: true,
		timeoutCalls: [],
		removedRoles: [],
		roles: {
			cache,
			highest: { position: 1 },
			async add(roleId) {
				if (member._grantFails) throw new Error("Missing Permissions");
				cache.set(String(roleId), guild.roles.cache.get(String(roleId)) || { id: String(roleId) });
				return member;
			},
			async remove(roleIds) {
				for (const roleId of [].concat(roleIds)) {
					cache.delete(String(roleId));
					member.removedRoles.push(String(roleId));
				}
				return member;
			},
		},
		async timeout(ms) {
			member.timeoutCalls.push(ms);
		},
		_grantFails: grantFails,
	};
	guild.members.cache.set(id, member);
	return member;
}
async function seedUser(db, userId, coin) {
	await db.ZiUser.create({ userID: userId, coin, inventory: { serverRoles: [] } });
}
async function balanceOf(db, userId) {
	return (await db.ZiUser.findOne({ userID: userId }))?.coin;
}

// ================= Cửa hàng role Star ✨ =================

test("roleSafety: chặn role quản trị, @everyone, managed, cao hơn bot", () => {
	const guild = makeGuild();
	const normal = makeRole(guild, { permissions: 1n << 10n }); // ViewChannel
	assert.equal(validateAssignableRole(normal, { guildId: GUILD_ID, botHighestPosition: 50 }).ok, true);

	const admin = makeRole(guild, { permissions: 8n });
	const checkedAdmin = validateAssignableRole(admin, { guildId: GUILD_ID, botHighestPosition: 50 });
	assert.equal(checkedAdmin.ok, false);
	assert.equal(checkedAdmin.reason, "dangerous_role");
	assert.deepEqual(checkedAdmin.dangerous, ["Administrator"]);

	const manageGuild = makeRole(guild, { permissions: 32n | (1n << 28n) });
	assert.deepEqual(dangerousPermissionsOf(manageGuild.permissions).sort(), ["ManageGuild", "ManageRoles"]);
	assert.equal(validateAssignableRole(manageGuild, { guildId: GUILD_ID, botHighestPosition: 50 }).ok, false);

	assert.equal(
		validateAssignableRole({ id: GUILD_ID, position: 0, permissions: 0n }, { guildId: GUILD_ID, botHighestPosition: 50 }).reason,
		"everyone_role",
	);
	assert.equal(
		validateAssignableRole(makeRole(guild, { managed: true }), { guildId: GUILD_ID, botHighestPosition: 50 }).reason,
		"managed_role",
	);
	assert.equal(
		validateAssignableRole(makeRole(guild, { position: 50 }), { guildId: GUILD_ID, botHighestPosition: 50 }).reason,
		"role_above_bot",
	);
	assert.equal(validateAssignableRole(null, { guildId: GUILD_ID }).reason, "role_not_found");
});

test("gian hàng: admin thêm/xóa/sửa giá, trùng + giá sai bị chặn, lưu bền", async () => {
	const db = makeDb();
	const guild = makeGuild();
	const roleA = makeRole(guild, { name: "Đỏ" });
	const roleB = makeRole(guild, { name: "Xanh" });

	let result = roleShop.addShopItem({ items: [] }, { roleId: roleA.id, price: 500, emoji: "🔴", addedBy: OWNER_ID });
	assert.equal(result.ok, true);
	assert.equal(result.item.price, 500);
	assert.equal(result.item.emoji, "🔴");

	const dup = roleShop.addShopItem(result.shop, { roleId: roleA.id, price: 1 });
	assert.equal(dup.ok, false);
	assert.equal(dup.reason, "already_listed");
	assert.equal(roleShop.addShopItem(result.shop, { roleId: roleB.id, price: 0 }).reason, "invalid_price");
	assert.equal(roleShop.addShopItem(result.shop, { roleId: roleB.id, price: -5 }).reason, "invalid_price");

	result = roleShop.addShopItem(result.shop, { roleId: roleB.id, price: 300 });
	assert.equal(result.shop.items.length, 2);

	const repriced = roleShop.setShopItemPrice(result.shop, roleA.id, 800);
	assert.equal(repriced.ok, true);
	assert.equal(repriced.item.price, 800);
	assert.equal(roleShop.setShopItemPrice(result.shop, nextId(), 100).reason, "not_listed");

	const removed = roleShop.removeShopItem(repriced.shop, roleB.id);
	assert.equal(removed.ok, true);
	assert.equal(removed.shop.items.length, 1);
	assert.equal(roleShop.removeShopItem(removed.shop, roleB.id).reason, "not_listed");

	await roleShop.saveRoleShop(db, GUILD_ID, removed.shop);
	const loaded = await roleShop.getRoleShop(db, GUILD_ID);
	assert.deepEqual(loaded.items.map((i) => [i.roleId, i.price]), [[roleA.id, 800]]);
});

test("mua role: trừ Star đúng giá 1 lần, cấp role, ghi bản ghi sở hữu", async () => {
	const db = makeDb();
	const guild = makeGuild();
	const role = makeRole(guild, { name: "VIP" });
	await roleShop.saveRoleShop(db, GUILD_ID, { items: [{ roleId: role.id, price: 500 }] });
	const member = makeMember(guild);
	await seedUser(db, member.id, 1200);

	const result = await roleShop.buyRole(db, member, role.id);
	assert.equal(result.ok, true);
	assert.equal(result.price, 500);
	assert.equal(result.balance, 700);
	assert.equal(await balanceOf(db, member.id), 700);
	assert.equal(member.roles.cache.has(role.id), true);
	const userDB = await db.ZiUser.findOne({ userID: member.id });
	assert.equal(roleShop.hasPurchased(userDB, GUILD_ID, role.id), true);
});

test("mua role: bấm song song 2 lần chỉ trừ Star 1 lần", async () => {
	const db = makeDb();
	const guild = makeGuild();
	const role = makeRole(guild);
	await roleShop.saveRoleShop(db, GUILD_ID, { items: [{ roleId: role.id, price: 500 }] });
	const member = makeMember(guild);
	await seedUser(db, member.id, 5000);

	const results = await Promise.all([roleShop.buyRole(db, member, role.id), roleShop.buyRole(db, member, role.id)]);
	assert.equal(results.filter((r) => r.ok).length, 1);
	assert.equal(results.filter((r) => r.reason === "already_owned").length, 1);
	assert.equal(await balanceOf(db, member.id), 4500);
});

test("mua role: không đủ Star thì không trừ, không cấp role, không âm tiền", async () => {
	const db = makeDb();
	const guild = makeGuild();
	const role = makeRole(guild);
	await roleShop.saveRoleShop(db, GUILD_ID, { items: [{ roleId: role.id, price: 500 }] });
	const member = makeMember(guild);
	await seedUser(db, member.id, 499);

	const result = await roleShop.buyRole(db, member, role.id);
	assert.equal(result.ok, false);
	assert.equal(result.reason, "insufficient_star");
	assert.equal(result.balance, 499);
	assert.equal(await balanceOf(db, member.id), 499);
	assert.equal(member.roles.cache.has(role.id), false);
});

test("mua role: đã có role sẵn thì báo sở hữu, không trừ Star", async () => {
	const db = makeDb();
	const guild = makeGuild();
	const role = makeRole(guild);
	await roleShop.saveRoleShop(db, GUILD_ID, { items: [{ roleId: role.id, price: 500 }] });
	const member = makeMember(guild, { roleIds: [role.id] });
	await seedUser(db, member.id, 5000);

	const result = await roleShop.buyRole(db, member, role.id);
	assert.equal(result.ok, false);
	assert.equal(result.reason, "already_owned");
	assert.equal(await balanceOf(db, member.id), 5000);
});

test("mua role: cấp role lỗi thì hoàn đủ Star + gỡ bản ghi, mua lại được", async () => {
	const db = makeDb();
	const guild = makeGuild();
	const role = makeRole(guild);
	await roleShop.saveRoleShop(db, GUILD_ID, { items: [{ roleId: role.id, price: 500 }] });
	const member = makeMember(guild, { grantFails: true });
	await seedUser(db, member.id, 1200);

	const failed = await roleShop.buyRole(db, member, role.id);
	assert.equal(failed.ok, false);
	assert.equal(failed.reason, "grant_failed");
	assert.equal(failed.refunded, 500);
	assert.equal(await balanceOf(db, member.id), 1200);
	assert.equal(member.roles.cache.has(role.id), false);
	const userDB = await db.ZiUser.findOne({ userID: member.id });
	assert.equal(roleShop.hasPurchased(userDB, GUILD_ID, role.id), false);

	member._grantFails = false;
	const retry = await roleShop.buyRole(db, member, role.id);
	assert.equal(retry.ok, true);
	assert.equal(await balanceOf(db, member.id), 700);
});

test("mua role: đã mua mà bị gỡ role thì cấp lại miễn phí, không trừ lần hai", async () => {
	const db = makeDb();
	const guild = makeGuild();
	const role = makeRole(guild);
	await roleShop.saveRoleShop(db, GUILD_ID, { items: [{ roleId: role.id, price: 500 }] });
	const member = makeMember(guild);
	await seedUser(db, member.id, 1000);
	assert.equal((await roleShop.buyRole(db, member, role.id)).ok, true);
	await member.roles.remove(role.id);

	const restored = await roleShop.buyRole(db, member, role.id);
	assert.equal(restored.ok, true);
	assert.equal(restored.restored, true);
	assert.equal(restored.price, 0);
	assert.equal(await balanceOf(db, member.id), 500);
	assert.equal(member.roles.cache.has(role.id), true);
});

test("mua role: role bị sửa thành quyền quản trị / kéo lên trên bot sau khi bày bán vẫn bị chặn", async () => {
	const db = makeDb();
	const guild = makeGuild();
	const role = makeRole(guild);
	await roleShop.saveRoleShop(db, GUILD_ID, { items: [{ roleId: role.id, price: 100 }] });
	const member = makeMember(guild);
	await seedUser(db, member.id, 1000);

	role.permissions = 8n; // admin lỡ cấp Administrator cho role đang bán
	let result = await roleShop.buyRole(db, member, role.id);
	assert.equal(result.ok, false);
	assert.equal(result.reason, "dangerous_role");
	assert.equal(await balanceOf(db, member.id), 1000);

	role.permissions = 0n;
	role.position = 99;
	result = await roleShop.buyRole(db, member, role.id);
	assert.equal(result.reason, "role_above_bot");
	assert.equal(await balanceOf(db, member.id), 1000);
	assert.equal(member.roles.cache.has(role.id), false);
});

test("lệnh /muarole: admin them/suagia/xoa qua execute, người thường bị chặn quản trị", async () => {
	const db = makeDb();
	useHooks.set("db", db);
	const guild = makeGuild();
	const role = makeRole(guild, { name: "Vàng" });
	const admin = makeMember(guild, { permFlags: [268435456] }); // ManageRoles
	const user = makeMember(guild);
	const muarole = require("../commands/moderation/muarole.js");

	const call = async (member, action, { price = null } = {}) => {
		const replies = [];
		await muarole.execute({
			interaction: {
				guild,
				member,
				user: member.user,
				_muaroleAction: action,
				options: {
					getSubcommand: () => action,
					getRole: () => role,
					getInteger: () => price,
					getString: () => null,
				},
				reply: async (payload) => replies.push(payload),
			},
		});
		return replies[0];
	};

	let reply = await call(user, "them", { price: 500 });
	assert.match(reply.content, /Quản lý role/);
	assert.equal((await roleShop.getRoleShop(db, GUILD_ID)).items.length, 0);

	reply = await call(admin, "them", { price: 500 });
	assert.match(reply.content, /500 Star/);
	assert.equal((await roleShop.getRoleShop(db, GUILD_ID)).items[0].price, 500);

	reply = await call(admin, "suagia", { price: 900 });
	assert.match(reply.content, /900 Star/);
	assert.equal((await roleShop.getRoleShop(db, GUILD_ID)).items[0].price, 900);

	reply = await call(admin, "xoa");
	assert.match(reply.content, /Đã gỡ/);
	assert.equal((await roleShop.getRoleShop(db, GUILD_ID)).items.length, 0);

	// Role quản trị không bày bán được.
	role.permissions = 32n;
	reply = await call(admin, "them", { price: 1 });
	assert.match(reply.content, /quyền quản trị/);
	assert.equal((await roleShop.getRoleShop(db, GUILD_ID)).items.length, 0);
});

// ================= Xác minh =================

test("captcha: đáp án đúng nằm ở answerIndex (toán + emoji)", () => {
	for (let i = 0; i < 200; i += 1) {
		const captcha = verify.makeCaptcha(Math.random);
		assert.equal(captcha.options.length, 4);
		assert.equal(new Set(captcha.options).size, 4);
		if (captcha.kind === "math") {
			const m = captcha.question.match(/\*\*(\d+) ([+−]) (\d+) = \?\*\*/);
			assert.ok(m, captcha.question);
			const expected = m[2] === "+" ? Number(m[1]) + Number(m[3]) : Number(m[1]) - Number(m[3]);
			assert.equal(Number(captcha.options[captcha.answerIndex]), expected);
		} else {
			assert.ok(captcha.question.includes(captcha.options[captcha.answerIndex]));
		}
	}
});

test("phiên xác minh: đúng qua, sai đếm lượt + câu mới, hết hạn, khóa sau 3 sai", () => {
	const sessions = verify.createVerifySessions({ rng: () => 0.42 });
	const t0 = 1_000_000;

	// Đúng ngay.
	let started = sessions.start(GUILD_ID, "user1", t0);
	assert.equal(started.ok, true);
	// Bấm lại khi phiên đang chờ: trả lại cùng phiên, không spam phiên mới.
	const again = sessions.start(GUILD_ID, "user1", t0 + 1000);
	assert.equal(again.reused, true);
	assert.equal(again.session.token, started.session.token);
	// Token sai không trả lời được.
	assert.equal(sessions.answer(GUILD_ID, "user1", "sai-token", 0, t0).reason, "no_session");
	const ok = sessions.answer(GUILD_ID, "user1", started.session.token, started.session.captcha.answerIndex, t0 + 2000);
	assert.equal(ok.ok, true);

	// Sai 2 lần còn lượt, lần 3 khóa.
	started = sessions.start(GUILD_ID, "user2", t0);
	const wrongIndex = (started.session.captcha.answerIndex + 1) % 4;
	let result = sessions.answer(GUILD_ID, "user2", started.session.token, wrongIndex, t0);
	assert.equal(result.reason, "wrong");
	assert.equal(result.attemptsLeft, 2);
	result = sessions.answer(GUILD_ID, "user2", started.session.token, (result.session.captcha.answerIndex + 1) % 4, t0);
	assert.equal(result.attemptsLeft, 1);
	result = sessions.answer(GUILD_ID, "user2", started.session.token, (result.session.captcha.answerIndex + 1) % 4, t0);
	assert.equal(result.reason, "locked");
	assert.equal(sessions.start(GUILD_ID, "user2", t0 + 1000).reason, "locked");
	assert.equal(sessions.start(GUILD_ID, "user2", t0 + verify.LOCKOUT_MS + 1).ok, true);

	// Hết hạn phiên.
	started = sessions.start(GUILD_ID, "user3", t0);
	result = sessions.answer(GUILD_ID, "user3", started.session.token, started.session.captcha.answerIndex, t0 + verify.SESSION_TTL_MS + 1);
	assert.equal(result.reason, "expired");
});

test("cấu hình xác minh lưu bền + lệnh dat đăng nút, chặn role quản trị", async () => {
	const db = makeDb();
	useHooks.set("db", db);
	const guild = makeGuild();
	const role = makeRole(guild, { name: "Thành viên" });
	const sent = [];
	const channel = { id: nextId(), send: async (payload) => (sent.push(payload), { id: nextId() }) };
	guild.channels.cache.set(channel.id, channel);
	const admin = makeMember(guild, { permFlags: [32] }); // ManageGuild
	const xacminh = require("../commands/moderation/xacminh.js");

	const call = async (action) => {
		const replies = [];
		await xacminh.execute({
			interaction: {
				guild,
				member: admin,
				user: admin.user,
				_xacminhAction: action,
				options: { getSubcommand: () => action, getChannel: () => channel, getRole: () => role },
				reply: async (p) => replies.push(p),
			},
		});
		return replies[0];
	};

	role.permissions = 8n;
	let reply = await call("dat");
	assert.match(reply.content, /quyền quản trị/);
	assert.equal(sent.length, 0);

	role.permissions = 0n;
	reply = await call("dat");
	assert.match(reply.content, /Đã bật xác minh/);
	assert.equal(sent.length, 1);
	const config = await verify.getVerifyConfig(db, GUILD_ID);
	assert.equal(config.enabled, true);
	assert.equal(config.channelId, channel.id);
	assert.equal(config.roleId, role.id);
	assert.ok(config.messageId);
});

test("nút xác minh: bấm → captcha → trả lời đúng được cấp role (ngoại lệ vận hành)", async () => {
	const db = makeDb();
	useHooks.set("db", db);
	const guild = makeGuild();
	const role = makeRole(guild, { name: "Thành viên" });
	await verify.saveVerifyConfig(db, GUILD_ID, { enabled: true, channelId: nextId(), roleId: role.id, messageId: nextId() });
	const member = makeMember(guild);
	const B_xacminh = require("../functions/button/B_xacminh.js");

	const replies = [];
	await B_xacminh.execute({
		interaction: {
			guild,
			member,
			user: member.user,
			customId: "B_xacminh",
			reply: async (p) => replies.push(p),
			update: async (p) => replies.push(p),
		},
	});
	assert.equal(replies[0].ephemeral, true);
	const session = verify.sessions._active.get(`${GUILD_ID}:${member.id}`);
	assert.ok(session);

	// Trả lời sai: còn lượt, chưa cấp role.
	const wrong = (session.captcha.answerIndex + 1) % 4;
	await B_xacminh.execute({
		interaction: {
			guild,
			member,
			user: member.user,
			customId: `B_xacminh:${session.token}:${wrong}`,
			reply: async (p) => replies.push(p),
			update: async (p) => replies.push(p),
		},
	});
	assert.match(replies.at(-1).content, /Chưa đúng/);
	assert.equal(member.roles.cache.has(role.id), false);

	// Trả lời đúng câu mới: cấp role.
	const current = verify.sessions._active.get(`${GUILD_ID}:${member.id}`);
	await B_xacminh.execute({
		interaction: {
			guild,
			member,
			user: member.user,
			customId: `B_xacminh:${current.token}:${current.captcha.answerIndex}`,
			reply: async (p) => replies.push(p),
			update: async (p) => replies.push(p),
		},
	});
	assert.match(replies.at(-1).content, /Xác minh thành công/);
	assert.equal(member.roles.cache.has(role.id), true);
});

// ================= Antinuke =================

test("antinuke thuần: ngưỡng >3/10s, cửa sổ trượt, miễn trừ chủ/bot/whitelist", () => {
	const t0 = 5_000_000;
	assert.equal(antinuke.evaluateWindow([t0, t0 + 1000, t0 + 2000], t0 + 2000).triggered, false);
	assert.equal(antinuke.evaluateWindow([t0, t0 + 1000, t0 + 2000, t0 + 3000], t0 + 3000).triggered, true);
	// Hành động cũ ngoài cửa sổ không tính.
	assert.equal(antinuke.evaluateWindow([t0, t0 + 1000, t0 + 2000, t0 + 30000], t0 + 30000).count, 1);

	const tracker = antinuke.createAntinukeTracker();
	assert.equal(tracker.record("g", "u", t0).count, 1);
	tracker.record("g", "u", t0 + 1000);
	tracker.record("g", "u", t0 + 2000);
	assert.equal(tracker.record("g", "u", t0 + 3000).triggered, true);
	// Sau khi kích hoạt bộ đếm reset.
	assert.equal(tracker.record("g", "u", t0 + 4000).count, 1);

	assert.equal(antinuke.isExempt(OWNER_ID, { ownerId: OWNER_ID, botId: BOT_ID, whitelist: [] }), true);
	assert.equal(antinuke.isExempt(BOT_ID, { ownerId: OWNER_ID, botId: BOT_ID, whitelist: [] }), true);
	assert.equal(antinuke.isExempt("wl1", { ownerId: OWNER_ID, botId: BOT_ID, whitelist: ["wl1"] }), true);
	assert.equal(antinuke.isExempt("nuker", { ownerId: OWNER_ID, botId: BOT_ID, whitelist: ["wl1"] }), false);

	const config = antinuke.parseAntinukeConfig({ enabled: true, whitelist: ["11111", "11111", "abc"], threshold: 999, windowMs: 1 });
	assert.deepEqual(config.whitelist, ["11111"]);
	assert.equal(config.threshold, 20);
	assert.equal(config.windowMs, 3000);
});

let auditCounter = 0;
function antinukeGuild({ executorId, dangerousRole = true }) {
	const guild = makeGuild();
	const modRole = makeRole(guild, { name: "Mod", position: 10, permissions: dangerousRole ? 32n : 0n });
	const executor = makeMember(guild, { id: executorId, roleIds: [modRole.id] });
	guild.fetchAuditLogs = async ({ type }) => {
		auditCounter += 1;
		const entry = {
			id: `audit-${auditCounter}`,
			createdTimestamp: Date.now(),
			target: { id: guild._lastTargetId },
			executor: { id: executorId },
			action: type,
		};
		return { entries: new Map([[entry.id, entry]]) };
	};
	return { guild, executor, modRole };
}

test("antinuke tích hợp: 4 hành động phá → gỡ role nguy hiểm + timeout + báo log", async () => {
	const db = makeDb();
	const nukerId = nextId();
	const { guild, executor, modRole } = antinukeGuild({ executorId: nukerId });
	await antinuke.saveAntinukeConfig(db, GUILD_ID, { enabled: true, logChannelId: nextId(), whitelist: [] });
	const notifications = [];
	const notify = async (g, config, report) => notifications.push(report);

	for (let i = 0; i < 3; i += 1) {
		guild._lastTargetId = nextId();
		const report = await antinuke.handleDestructiveEvent({
			guild,
			action: "channel_delete",
			targetId: guild._lastTargetId,
			DataBase: db,
			notify,
		});
		assert.equal(report.triggered, false);
	}
	assert.equal(notifications.length, 0);
	assert.equal(executor.roles.cache.has(modRole.id), true);

	guild._lastTargetId = nextId();
	const report = await antinuke.handleDestructiveEvent({
		guild,
		action: "ban",
		targetId: guild._lastTargetId,
		DataBase: db,
		notify,
	});
	assert.equal(report.triggered, true);
	assert.equal(report.punished, true);
	assert.deepEqual(report.removedRoleIds, [modRole.id]);
	assert.equal(report.timedOut, true);
	assert.equal(executor.roles.cache.has(modRole.id), false);
	assert.equal(executor.timeoutCalls.length, 1);
	assert.equal(notifications.length, 1);
});

test("antinuke: chủ server + whitelist + bot không bao giờ bị phạt; tắt thì bỏ qua", async () => {
	const db = makeDb();
	await antinuke.saveAntinukeConfig(db, GUILD_ID, { enabled: true, whitelist: [] });

	for (const exemptId of [OWNER_ID, BOT_ID]) {
		const { guild, executor, modRole } = antinukeGuild({ executorId: exemptId });
		// whitelist riêng cho từng vòng để guild id trùng không lẫn bộ đếm:
		// executor khác nhau nên khóa đếm khác nhau.
		for (let i = 0; i < 6; i += 1) {
			guild._lastTargetId = nextId();
			const report = await antinuke.handleDestructiveEvent({
				guild,
				action: "role_delete",
				targetId: guild._lastTargetId,
				DataBase: db,
				notify: async () => assert.fail("không được báo phạt người miễn trừ"),
			});
			assert.equal(report.ignored, "exempt");
		}
		assert.equal(executor.roles.cache.has(modRole.id), true);
		assert.equal(executor.timeoutCalls.length, 0);
	}

	const wlId = nextId();
	await antinuke.saveAntinukeConfig(db, GUILD_ID, { enabled: true, whitelist: [wlId] });
	const wl = antinukeGuild({ executorId: wlId });
	for (let i = 0; i < 6; i += 1) {
		wl.guild._lastTargetId = nextId();
		const report = await antinuke.handleDestructiveEvent({
			guild: wl.guild,
			action: "kick",
			targetId: wl.guild._lastTargetId,
			DataBase: db,
			notify: async () => assert.fail("whitelist không bị phạt"),
		});
		assert.equal(report.ignored, "exempt");
	}
	assert.equal(wl.executor.timeoutCalls.length, 0);

	// Tắt antinuke: bỏ qua hoàn toàn.
	await antinuke.saveAntinukeConfig(db, GUILD_ID, { enabled: false, whitelist: [] });
	const off = antinukeGuild({ executorId: nextId() });
	off.guild._lastTargetId = nextId();
	const report = await antinuke.handleDestructiveEvent({
		guild: off.guild,
		action: "channel_delete",
		targetId: off.guild._lastTargetId,
		DataBase: db,
		notify: async () => assert.fail("đang tắt"),
	});
	assert.equal(report.ignored, "disabled");
});

test("antinuke: không tìm thấy thủ phạm trong audit log thì không phạt ai", async () => {
	const db = makeDb();
	await antinuke.saveAntinukeConfig(db, GUILD_ID, { enabled: true, whitelist: [] });
	const guild = makeGuild();
	guild.fetchAuditLogs = async () => ({ entries: new Map() });
	const report = await antinuke.handleDestructiveEvent({
		guild,
		action: "channel_delete",
		targetId: nextId(),
		DataBase: db,
		notify: async () => assert.fail("không thủ phạm thì không báo phạt"),
	});
	assert.equal(report.ignored, "no_executor");

	// Thiếu quyền View Audit Log (fetch ném lỗi) cũng không đoán mò.
	guild.fetchAuditLogs = async () => {
		throw new Error("Missing Permissions");
	};
	const report2 = await antinuke.handleDestructiveEvent({
		guild,
		action: "ban",
		targetId: nextId(),
		DataBase: db,
		notify: async () => assert.fail("không thủ phạm thì không báo phạt"),
	});
	assert.equal(report2.ignored, "no_executor");
});

// ================= Poll =================

test("poll thuần: 1 phiếu/người, đổi phiếu, rút phiếu, %, đóng quyền", () => {
	assert.equal(pollCore.validatePollInput("Chơi gì?", "A").ok, false);
	assert.equal(pollCore.validatePollInput("", "A | B").ok, false);
	const checked = pollCore.validatePollInput("Tối nay chơi gì?", "Săn thú | Hát karaoke | Xem phim");
	assert.equal(checked.ok, true);
	assert.deepEqual(checked.options, ["Săn thú", "Hát karaoke", "Xem phim"]);

	let poll = pollCore.createPollRecord({
		guildId: GUILD_ID,
		pollId: "poll1",
		question: checked.question,
		options: checked.options,
		creatorId: OWNER_ID,
		channelId: nextId(),
	});
	const u1 = nextId();
	const u2 = nextId();
	const u3 = nextId();

	let result = pollCore.castVote(poll, u1, 0);
	assert.equal(result.action, "voted");
	poll = result.poll;
	result = pollCore.castVote(poll, u1, 1);
	assert.equal(result.action, "changed");
	poll = result.poll;
	poll = pollCore.castVote(poll, u2, 1).poll;
	poll = pollCore.castVote(poll, u3, 1).poll;

	let tally = pollCore.tallyPoll(poll);
	assert.equal(tally.total, 3);
	assert.deepEqual(
		tally.results.map((r) => [r.count, r.percent]),
		[
			[0, 0],
			[3, 100],
			[0, 0],
		],
	);
	assert.deepEqual(tally.winners, [1]);

	// Bấm lại lựa chọn đang chọn = rút phiếu.
	result = pollCore.castVote(poll, u1, 1);
	assert.equal(result.action, "removed");
	poll = result.poll;
	assert.equal(pollCore.tallyPoll(poll).total, 2);

	// Người lạ không đóng được, người tạo đóng được, đóng rồi không vote.
	assert.equal(pollCore.closePoll(poll, u1).reason, "not_allowed");
	assert.equal(pollCore.closePoll(poll, u1, { isAdmin: true }).ok, true);
	const closed = pollCore.closePoll(poll, OWNER_ID);
	assert.equal(closed.ok, true);
	assert.equal(pollCore.castVote(closed.poll, u2, 0).reason, "closed");
	assert.equal(pollCore.closePoll(closed.poll, OWNER_ID).reason, "already_closed");
});

test("poll bền qua restart (ZiData) + nút vote/đóng", async () => {
	const db = makeDb();
	useHooks.set("db", db);
	const guild = makeGuild();
	const creator = makeMember(guild);
	const voter = makeMember(guild);
	const poll = await pollCore.createPoll(db, {
		guildId: GUILD_ID,
		question: "Ăn gì?",
		options: ["Phở", "Cơm"],
		creatorId: creator.id,
		channelId: nextId(),
	});
	assert.ok(poll.pollId);
	assert.equal((await pollCore.getPoll(db, GUILD_ID, poll.pollId)).question, "Ăn gì?");

	const B_poll = require("../functions/button/B_poll.js");
	const calls = [];
	const press = (member, customId) =>
		B_poll.execute({
			interaction: {
				guild,
				member,
				user: member.user,
				customId,
				reply: async (p) => calls.push(["reply", p]),
				update: async (p) => calls.push(["update", p]),
				followUp: async (p) => calls.push(["followUp", p]),
			},
		});

	await press(voter, `B_poll:${poll.pollId}:vote:0`);
	assert.equal((await pollCore.getPoll(db, GUILD_ID, poll.pollId)).votes[voter.id], 0);
	await press(voter, `B_poll:${poll.pollId}:vote:1`); // đổi phiếu
	const after = await pollCore.getPoll(db, GUILD_ID, poll.pollId);
	assert.equal(after.votes[voter.id], 1);
	assert.equal(Object.keys(after.votes).length, 1);

	await press(voter, `B_poll:${poll.pollId}:close`); // không phải người tạo/admin
	assert.equal((await pollCore.getPoll(db, GUILD_ID, poll.pollId)).closed, false);
	await press(creator, `B_poll:${poll.pollId}:close`);
	assert.equal((await pollCore.getPoll(db, GUILD_ID, poll.pollId)).closed, true);
});

// ================= Góp ý =================

test("góp ý thuần: vote đổi/rút, admin duyệt/từ chối, chốt rồi đóng vote", () => {
	let suggestion = suggestionCore.createSuggestionRecord({
		guildId: GUILD_ID,
		suggestionId: "gopy1",
		authorId: nextId(),
		content: "Thêm kênh karaoke",
		channelId: nextId(),
	});
	const u1 = nextId();
	const u2 = nextId();

	let result = suggestionCore.castSuggestionVote(suggestion, u1, "up");
	assert.equal(result.action, "voted");
	suggestion = result.suggestion;
	result = suggestionCore.castSuggestionVote(suggestion, u1, "down");
	assert.equal(result.action, "changed");
	suggestion = result.suggestion;
	suggestion = suggestionCore.castSuggestionVote(suggestion, u2, "up").suggestion;
	assert.deepEqual(suggestionCore.tallySuggestion(suggestion), { up: 1, down: 1, total: 2, score: 0 });

	result = suggestionCore.castSuggestionVote(suggestion, u1, "down");
	assert.equal(result.action, "removed");
	suggestion = result.suggestion;
	assert.deepEqual(suggestionCore.tallySuggestion(suggestion), { up: 1, down: 0, total: 1, score: 1 });

	assert.equal(suggestionCore.decideSuggestion(suggestion, u1, "approved").reason, "not_allowed");
	const approved = suggestionCore.decideSuggestion(suggestion, OWNER_ID, "approved", { isAdmin: true });
	assert.equal(approved.ok, true);
	assert.equal(approved.suggestion.status, "approved");
	assert.equal(suggestionCore.castSuggestionVote(approved.suggestion, u2, "down").reason, "decided");
	// Admin đổi quyết định được.
	const rejected = suggestionCore.decideSuggestion(approved.suggestion, OWNER_ID, "rejected", { isAdmin: true });
	assert.equal(rejected.suggestion.status, "rejected");
});

test("góp ý bền qua restart + nút vote/duyệt (người thường không duyệt được)", async () => {
	const db = makeDb();
	useHooks.set("db", db);
	const guild = makeGuild();
	const admin = makeMember(guild, { permFlags: [32] });
	const user = makeMember(guild);
	await suggestionCore.saveSuggestionConfig(db, GUILD_ID, { enabled: true, channelId: nextId() });
	assert.equal((await suggestionCore.getSuggestionConfig(db, GUILD_ID)).enabled, true);

	const suggestion = await suggestionCore.createSuggestion(db, {
		guildId: GUILD_ID,
		authorId: user.id,
		content: "Mở event cuối tuần",
		channelId: nextId(),
	});
	const B_gopy = require("../functions/button/B_gopy.js");
	const press = (member, action) =>
		B_gopy.execute({
			interaction: {
				guild,
				member,
				user: member.user,
				customId: `B_gopy:${suggestion.suggestionId}:${action}`,
				reply: async () => {},
				update: async () => {},
				followUp: async () => {},
			},
		});

	await press(user, "up");
	assert.equal((await suggestionCore.getSuggestion(db, GUILD_ID, suggestion.suggestionId)).votes[user.id], "up");
	await press(user, "approve"); // không phải admin
	assert.equal((await suggestionCore.getSuggestion(db, GUILD_ID, suggestion.suggestionId)).status, "pending");
	await press(admin, "approve");
	const decided = await suggestionCore.getSuggestion(db, GUILD_ID, suggestion.suggestionId);
	assert.equal(decided.status, "approved");
	assert.equal(decided.decidedBy, admin.id);
});

// ================= Đăng ký module =================

test("module đợt C: tên lệnh/nút/event đúng pattern loader, tiền tệ là Star ✨", () => {
	const root = path.join(__dirname, "..");
	const commands = [
		"commands/moderation/muarole.js",
		"commands/moderation/xacminh.js",
		"commands/moderation/antinuke.js",
		"commands/utility/poll.js",
		"commands/utility/gopy.js",
	];
	const names = new Set();
	for (const file of commands) {
		const mod = require(path.join(root, file));
		assert.ok(mod.data?.name, file);
		assert.equal(typeof mod.execute, "function", file);
		assert.equal(typeof mod.run, "function", `${file} cần run() cho prefix`);
		assert.ok(!names.has(mod.data.name), `trùng tên lệnh ${mod.data.name}`);
		names.add(mod.data.name);
	}
	assert.deepEqual([...names].sort(), ["antinuke", "gopy", "muarole", "poll", "xacminh"]);

	for (const name of ["B_muarole", "B_xacminh", "B_poll", "B_gopy"]) {
		const mod = require(path.join(root, "functions/button", `${name}.js`));
		assert.equal(mod.data.name, name);
		assert.equal(typeof mod.execute, "function");
	}
	for (const file of ["antinukeChannelDelete", "antinukeRoleDelete", "antinukeBanAdd", "antinukeMemberRemove"]) {
		const mod = require(path.join(root, "events/client", `${file}.js`));
		assert.equal(typeof mod.name, "string", file);
		assert.equal(mod.type, "events");
		assert.equal(typeof mod.execute, "function");
	}

	// Không còn menu role miễn phí; tiền tệ nhắc tới là Star ✨.
	const newFiles = [
		...commands,
		"utils/roleShopCore.js",
		"utils/verifyCore.js",
		"utils/antinukeCore.js",
		"utils/pollCore.js",
		"utils/suggestionCore.js",
		"utils/serverUi.js",
		"functions/button/B_muarole.js",
		"functions/button/B_xacminh.js",
	];
	for (const file of newFiles) {
		const text = fs.readFileSync(path.join(root, file), "utf8");
		assert.ok(!/Zigold/.test(text), `${file} còn nhắc Zigold`);
		assert.ok(!/\bSao\b/.test(text), `${file} còn nhắc tiền tệ "Sao"`);
	}
	assert.match(fs.readFileSync(path.join(root, "commands/moderation/muarole.js"), "utf8"), /Star ✨/);
});

test("mua role: admin/chủ server nhận miễn phí, không trừ Star", async () => {
	const db = makeDb();
	const guild = makeGuild();
	const role = makeRole(guild, { name: "VIP" });
	await roleShop.saveRoleShop(db, GUILD_ID, { items: [{ roleId: role.id, price: 500 }] });
	// Admin quyền Administrator, số dư 0 vẫn nhận được.
	const admin = makeMember(guild, { permFlags: [8n] });
	await seedUser(db, admin.id, 0);
	const r1 = await roleShop.buyRole(db, admin, role.id);
	assert.equal(r1.ok, true);
	assert.equal(r1.adminFree, true);
	assert.equal(r1.price, 0);
	assert.equal(await balanceOf(db, admin.id), 0);
	assert.equal(admin.roles.cache.has(role.id), true);
	// Chủ server cũng miễn phí.
	const owner = makeMember(guild, { id: OWNER_ID });
	await seedUser(db, owner.id, 100);
	const r2 = await roleShop.buyRole(db, owner, role.id);
	assert.equal(r2.ok, true);
	assert.equal(r2.adminFree, true);
	assert.equal(await balanceOf(db, owner.id), 100);
});
