// Cosmicstar v3.4.1: lỗi logic command ngoài LocalDB gốc — role shop,
// antinuke, poll/góp ý, đi làm, captcha, sinh nhật.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");

// Stub discord.js/zihooks tối thiểu cho command/extension được test.
class Builder {
	constructor() {
		const proxy = new Proxy(this, {
			get(target, prop) {
				if (prop in target) return target[prop];
				return () => proxy;
			},
		});
		return proxy;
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
			PermissionsBitField: { Flags: { Administrator: 8, ManageGuild: 32, ManageRoles: 268435456 } },
		};
	}
	if (request === "zihooks") return { useHooks };
	return originalLoad.call(this, request, ...args);
};

const { Database, createModel } = require("../packages/zibot-db/index.js");
const roleShop = require("../utils/roleShopCore.js");
const antinuke = require("../utils/antinukeCore.js");
const pollCore = require("../utils/pollCore.js");
const suggestionCore = require("../utils/suggestionCore.js");
const { doWork } = require("../utils/workCore.js");
const { createVerifySessions } = require("../utils/verifyCore.js");
const pollCommand = require("../commands/utility/poll.js");
const gopyCommand = require("../commands/utility/gopy.js");
const birthdayAnnounce = require("../extensions/birthdayAnnounce.js");

const GUILD = "111111111111111111";
const ROLE = "222222222222222222";
const USER = "333333333333333333";

function makeDb() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cosmicstar-v341-cmd-"));
	const db = new Database(path.join(dir, "ziDB.json"));
	return {
		ZiUser: createModel(db, "ZiUser", {
			defaults: { coin: 0, inventory: {}, starterGranted: false },
			jsonFields: ["inventory"],
			dateFields: ["lastWork"],
		}),
		ZiData: createModel(db, "ZiData", { defaults: {}, jsonFields: [], dateFields: [] }),
	};
}

function memberStub({ admin = false, grantFails = false, owned = false } = {}) {
	const added = [];
	return {
		id: USER,
		permissions: { has: (flag) => admin && (flag === 8n || flag === "Administrator") },
		roles: {
			cache: new Map(owned ? [[ROLE, { id: ROLE }]] : []),
			add: async (roleId) => {
				if (grantFails) throw new Error("Missing Permissions");
				added.push(roleId);
			},
		},
		guild: {
			id: GUILD,
			ownerId: "999999999999999999",
			roles: { cache: new Map([[ROLE, { id: ROLE, managed: false, position: 1, permissions: 0n }]]) },
			members: { me: { roles: { highest: { position: 10 } } } },
		},
		added,
	};
}

test("muarole: role đã gỡ khỏi gian hàng vẫn cấp lại miễn phí cho người đã mua", async () => {
	const db = makeDb();
	await db.ZiUser.save({
		_id: USER,
		userID: USER,
		coin: 760,
		starterGranted: true,
		inventory: { serverRoles: [`${GUILD}:${ROLE}`] },
	});
	const member = memberStub();
	const result = await roleShop.buyRole(db, member, ROLE);
	assert.equal(result.ok, true);
	assert.equal(result.restored, true);
	assert.equal(result.price, 0);
	assert.deepEqual(member.added, [ROLE]);
	assert.equal((await db.ZiUser.findOne({ userID: USER })).coin, 760);
});

test("muarole: admin cấp role lỗi thì không ghi entitlement", async () => {
	const db = makeDb();
	await roleShop.saveRoleShop(db, GUILD, { items: [{ roleId: ROLE, price: 500 }] });
	await db.ZiUser.save({ _id: USER, userID: USER, coin: 100, starterGranted: true, inventory: {} });
	const result = await roleShop.buyRole(db, memberStub({ admin: true, grantFails: true }), ROLE);
	assert.equal(result.ok, false);
	assert.equal(result.reason, "grant_failed");
	const user = await db.ZiUser.findOne({ userID: USER });
	assert.deepEqual(user.inventory.serverRoles || [], []);
	assert.equal(user.coin, 100);
});

test("muarole: cấp lỗi hoàn Star bằng $pull, giữ sở hữu ở server khác", async () => {
	const db = makeDb();
	await roleShop.saveRoleShop(db, GUILD, { items: [{ roleId: ROLE, price: 500 }] });
	await db.ZiUser.save({
		_id: USER,
		userID: USER,
		coin: 1000,
		starterGranted: true,
		inventory: { serverRoles: ["444444444444444444:555555555555555555"] },
	});
	const result = await roleShop.buyRole(db, memberStub({ grantFails: true }), ROLE);
	assert.equal(result.ok, false);
	assert.equal(result.refunded, 500);
	const user = await db.ZiUser.findOne({ userID: USER });
	assert.equal(user.coin, 1000);
	assert.deepEqual(user.inventory.serverRoles, ["444444444444444444:555555555555555555"]);
});

test("antinuke: audit log chậm vẫn tìm được thủ phạm nhờ thử lại", async () => {
	let calls = 0;
	const now = Date.now();
	const guild = {
		fetchAuditLogs: async () => {
			calls += 1;
			if (calls < 3) return { entries: new Map() };
			return {
				entries: new Map([
					["e1", { id: "e1", createdTimestamp: now, target: { id: "chan1" }, executor: { id: USER } }],
				]),
			};
		},
	};
	const found = await antinuke.findExecutor(guild, "channel_delete", "chan1", now, { retryDelaysMs: [0, 0] });
	assert.equal(found.executorId, USER);
	assert.equal(calls, 3);
});

test("antinuke: phạt hụt không tính đã phạt, hành động tiếp theo xét lại ngay", async () => {
	const db = makeDb();
	const guildId = "666666666666666666";
	const nuker = "777777777777777777";
	await antinuke.saveAntinukeConfig(db, guildId, { enabled: true, whitelist: [] });
	const dangerousRole = { id: ROLE, managed: false, position: 1, permissions: 8n };
	const member = {
		id: nuker,
		moderatable: false,
		roles: {
			cache: new Map([[ROLE, dangerousRole]]),
			remove: async () => {
				throw new Error("Missing Permissions");
			},
		},
		timeout: async () => {
			throw new Error("Missing Permissions");
		},
	};
	let entrySeq = 0;
	const guild = {
		id: guildId,
		ownerId: "999999999999999999",
		members: {
			me: { id: "888888888888888888", roles: { highest: { position: 10 } } },
			cache: new Map([[nuker, member]]),
			fetch: async () => member,
		},
		fetchAuditLogs: async () => {
			entrySeq += 1;
			const targetId = `chan${entrySeq}`;
			return {
				entries: new Map([
					[
						`entry-${guildId}-${entrySeq}`,
						{
							id: `entry-${guildId}-${entrySeq}`,
							createdTimestamp: Date.now(),
							target: { id: targetId },
							executor: { id: nuker },
						},
					],
				]),
			};
		},
	};
	let report;
	for (let i = 1; i <= 4; i += 1) {
		report = await antinuke.handleDestructiveEvent({
			guild,
			action: "channel_delete",
			targetId: `chan${i}`,
			now: Date.now(),
			DataBase: db,
			auditRetryDelaysMs: [],
		});
	}
	assert.equal(report.triggered, true);
	assert.equal(report.punished, false, "không gỡ được role/timeout thì không được báo đã phạt");
	const fifth = await antinuke.handleDestructiveEvent({
		guild,
		action: "channel_delete",
		targetId: "chan5",
		now: Date.now(),
		DataBase: db,
		auditRetryDelaysMs: [],
	});
	assert.equal(fifth.triggered, true, "phạt hụt phải giữ bucket để xét lại ngay");
	assert.equal(fifth.punished, false);
});

test("poll: phiếu bỏ ngay khi tin hiện không bị ghi messageId xóa mất", async () => {
	const db = makeDb();
	useHooks.set("db", db);
	const interaction = {
		guild: { id: GUILD },
		user: { id: USER },
		channelId: "121212121212121212",
		options: { getString: (name) => (name === "cauhoi" ? "Chơi gì?" : "Săn thú | Karaoke") },
		reply: async () => {
			// Mô phỏng người dùng bấm vote trước khi lệnh gắn messageId.
			const rows = await db.ZiData.find({ type: "poll" });
			const poll = JSON.parse(rows[0].value);
			const voted = pollCore.castVote(poll, USER, 1);
			await pollCore.savePoll(db, voted.poll);
			return { id: "131313131313131313" };
		},
	};
	await pollCommand.execute({ interaction });
	const rows = await db.ZiData.find({ type: "poll" });
	const poll = JSON.parse(rows[0].value);
	assert.equal(poll.messageId, "131313131313131313");
	assert.deepEqual(poll.votes, { [USER]: 1 });
});

test("gopy: vote chen vào khi bài hiện không bị ghi messageId xóa mất", async () => {
	const db = makeDb();
	useHooks.set("db", db);
	await suggestionCore.saveSuggestionConfig(db, GUILD, { enabled: true, channelId: "141414141414141414" });
	const channel = {
		id: "141414141414141414",
		send: async () => {
			const rows = await db.ZiData.find({ type: "suggestion" });
			const suggestion = JSON.parse(rows[0].value);
			const voted = suggestionCore.castSuggestionVote(suggestion, USER, "up");
			await suggestionCore.saveSuggestion(db, voted.suggestion);
			return { id: "151515151515151515" };
		},
	};
	const interaction = {
		guild: { id: GUILD, channels: { cache: new Map([[channel.id, channel]]) } },
		user: { id: USER },
		member: { permissions: { has: () => false } },
		options: {
			getSubcommand: () => "gui",
			getString: () => "Thêm kênh karaoke",
			getChannel: () => null,
		},
		reply: async (payload) => payload,
	};
	await gopyCommand.execute({ interaction });
	const rows = await db.ZiData.find({ type: "suggestion" });
	const suggestion = JSON.parse(rows[0].value);
	assert.equal(suggestion.messageId, "151515151515151515");
	assert.deepEqual(suggestion.votes, { [USER]: "up" });
});

test("dilam: phạt sự cố không làm coin âm khi số dư bị trừ chen giữa", async () => {
	const db = makeDb();
	await db.ZiUser.save({ _id: USER, userID: USER, coin: 10, starterGranted: true, lastWork: null, workCount: 0 });
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	let first = true;
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		if (first && filter.userID === USER && update.$inc?.workCount) {
			first = false;
			// Lệnh khác trừ hết 10 Star đúng lúc đi làm sắp ghi phạt -10.
			await db.ZiUser.updateOne({ userID: USER }, { $set: { coin: 0 } });
		}
		return original(filter, update, options);
	};
	const rngValues = [0, 1]; // gặp sự cố, phạt tối đa
	const result = await doWork(db, USER, "nongdan", new Date(), () => rngValues.shift() ?? 0);
	assert.equal(result.ok, true);
	assert.equal(result.amount, 0, "số dư mới 0 thì phạt phải tính lại thành 0");
	assert.equal((await db.ZiUser.findOne({ userID: USER })).coin, 0);
});

test("xacminh: chờ phiên captcha hết hạn không reset số lần sai", () => {
	const sessions = createVerifySessions({ rng: () => 0.1, ttlMs: 1000, maxAttempts: 3, lockoutMs: 5000 });
	const wrongChoice = (session) => (session.captcha.answerIndex + 1) % session.captcha.options.length;
	let started = sessions.start(GUILD, USER, 0);
	let result = sessions.answer(GUILD, USER, started.session.token, wrongChoice(started.session), 10);
	assert.equal(result.attemptsLeft, 2);
	result = sessions.answer(GUILD, USER, result.session.token, wrongChoice(result.session), 20);
	assert.equal(result.attemptsLeft, 1);
	// Chờ phiên hết hạn rồi bấm lại: vẫn chỉ còn 1 lượt, sai nữa là khóa.
	started = sessions.start(GUILD, USER, 5000);
	assert.equal(started.session.attempts, 2);
	result = sessions.answer(GUILD, USER, started.session.token, wrongChoice(started.session), 5010);
	assert.equal(result.reason, "locked");
});

test("sinhnhat: gỡ role cũ lỗi tạm thời thì giữ bản ghi để thử lại", async () => {
	const db = makeDb();
	await db.ZiData.create({
		type: "birthday_role",
		key: `${GUILD}:${USER}`,
		value: JSON.stringify({ guildId: GUILD, userId: USER, roleId: ROLE, dateKey: "2026-12-29" }),
	});
	const member = {
		roles: {
			cache: new Map([[ROLE, { id: ROLE }]]),
			remove: async () => {
				throw new Error("network");
			},
		},
	};
	const client = {
		guilds: {
			cache: new Map([
				[GUILD, { id: GUILD, members: { fetch: async () => member } }],
			]),
		},
	};
	await birthdayAnnounce.removeExpiredBirthdayRoles(client, db, "2026-12-30");
	assert.ok(await db.ZiData.findOne({ type: "birthday_role", key: `${GUILD}:${USER}` }));
	member.roles.remove = async () => {};
	await birthdayAnnounce.removeExpiredBirthdayRoles(client, db, "2026-12-30");
	assert.equal(await db.ZiData.findOne({ type: "birthday_role", key: `${GUILD}:${USER}` }), null);
});
