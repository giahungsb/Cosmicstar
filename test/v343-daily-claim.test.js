// Cosmicstar v3.4.3: daily chưa claim mà báo đã claim.
// Chặn các đường làm lastDaily xuất hiện/khớp nhầm: nút homnay không
// owner, customId nội bộ gắn vào layout guild command, cùng một
// interaction execute hai lần, hồ sơ người khác/row trùng, trạng thái
// lastDaily không nhất quán và level rác làm thưởng NaN.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const useHooks = new Map();
class Builder {
	constructor() { this.data = {}; }
	setStyle(v) { this.data.style = v; return this; }
	setLabel(v) { this.data.label = v; return this; }
	setURL(v) { this.data.url = v; return this; }
	setCustomId(v) { this.data.customId = v; return this; }
	setAccentColor(v) { this.data.accentColor = v; return this; }
	addTextDisplayComponents(fn) { const b = { setContent(v) { this.content = v; return this; } }; fn(b); return this; }
	addSeparatorComponents(fn) { fn({ setDivider() { return this; }, setSpacing() { return this; } }); return this; }
	addSectionComponents(fn) {
		const section = {
			addTextDisplayComponents(f) { const b = { setContent(v) { this.content = v; return this; } }; f(b); return this; },
			setButtonAccessory(f) { const b = new Builder(); f(b); this.button = b; return this; },
		};
		fn(section);
		this.data.section = section;
		return this;
	}
	addActionRowComponents(fn) {
		const row = { addComponents(...items) { this.items = items; return this; } };
		fn(row);
		this.data.row = row;
		return this;
	}
	addMediaGalleryComponents(fn) { fn({ addItems() { return this; } }); return this; }
}
const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "zihooks") return { useHooks };
	if (request === "discord.js") {
		return {
			MessageFlags: { IsComponentsV2: 32768 },
			ContainerBuilder: Builder,
			ButtonBuilder: Builder,
			ButtonStyle: { Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5 },
		};
	}
	return originalLoad.call(this, request, ...args);
};

const { claimDaily } = require("../utils/dailyStreak.js");
const { makeTodayButton } = require("../utils/todayButtons.js");
const { validateComponentsLayout, buildContainerFromLayout } = require("../functions/guildCommand/guildCommandComponents.js");
const { Database, createModel } = require("../packages/zibot-db/index.js");
const pkg = require("../package.json");

const NOW = new Date("2026-12-30T17:09:00+07:00");

function makeLocalDb() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cosmicstar-v343-"));
	const raw = new Database(path.join(dir, "ziDB.json"));
	const ZiUser = createModel(raw, "ZiUser", {
		defaults: { level: 1, coin: 0, dailyStreak: 0, bestDailyStreak: 0, dailyMilestones: [], inventory: {} },
		jsonFields: ["dailyMilestones", "inventory"],
		dateFields: ["lastDaily", "lastHunt", "updatedAt"],
		identityFields: ["userID"],
	});
	return { ZiUser };
}

test("version 3.4.5 để auto update nhận bản vá daily", () => {
	assert.equal(pkg.version, "3.4.5");
	assert.equal(pkg.dependencies["@ziplayer/extension"], "1.0.1");
	assert.equal(pkg.dependencies.cloudflared, "^0.9.0");
});

test("daily: chưa claim nhận lần đầu, bấm mới lần hai mới báo chờ", async () => {
	const db = makeLocalDb();
	const first = await claimDaily(db, "u1", NOW, { claimId: "interaction-1", source: "daily" });
	assert.equal(first.ok, true);
	assert.equal(first.totalReward, 560);
	assert.equal(first.user.coin, 1560);
	assert.equal(first.user.lastDailyClaimId, "interaction-1");
	assert.equal(first.user.lastDailyReward, 560);

	const second = await claimDaily(db, "u1", new Date(NOW.getTime() + 60 * 1000), { claimId: "interaction-2" });
	assert.equal(second.ok, false);
	assert.equal(second.reason, "cooldown");
	assert.equal((await db.ZiUser.findOne({ userID: "u1" })).coin, 1560);
});

test("daily: cùng interaction execute hai lần trả thành công, không cộng đôi", async () => {
	const db = makeLocalDb();
	const [a, b] = await Promise.all([
		claimDaily(db, "u1", NOW, { claimId: "same-interaction" }),
		claimDaily(db, "u1", NOW, { claimId: "same-interaction" }),
	]);
	assert.equal(a.ok, true);
	assert.equal(b.ok, true);
	assert.equal([a, b].filter((r) => r.duplicate).length, 1);
	assert.equal((await db.ZiUser.findOne({ userID: "u1" })).coin, 1560);
});

test("daily: lastDaily không nhất quán được sửa, không kẹt cooldown oan", async () => {
	const db = makeLocalDb();
	await db.ZiUser.save({
		_id: "u1",
		userID: "u1",
		level: 1,
		coin: 60,
		starterGranted: true,
		lastDaily: new Date(NOW.getTime() - 29 * 60 * 1000).toISOString(),
		dailyStreak: 1,
		bestDailyStreak: 0,
	});
	const result = await claimDaily(db, "u1", NOW, { claimId: "repair-1" });
	assert.equal(result.ok, true);
	assert.equal(result.user.coin, 620);
	assert.equal(result.user.bestDailyStreak, 1);
});

test("daily: level rác không làm thưởng NaN và không ghi lastDaily thiếu thưởng", async () => {
	const db = makeLocalDb();
	await db.ZiUser.save({ _id: "u1", userID: "u1", level: "rác", coin: 60, starterGranted: true });
	const result = await claimDaily(db, "u1", NOW, { claimId: "level-1" });
	assert.equal(result.ok, true);
	assert.equal(Number.isFinite(result.totalReward), true);
	assert.equal(result.user.coin, 620);
});

test("daily: không đọc nhầm hồ sơ người khác và row trùng chọn bản mới nhất", async () => {
	const db = makeLocalDb();
	await db.ZiUser.save({
		_id: "other",
		userID: "999999999999999999",
		level: 1,
		coin: 9999,
		starterGranted: true,
		lastDaily: NOW.toISOString(),
		dailyStreak: 1,
		bestDailyStreak: 1,
	});
	const result = await claimDaily(db, "111111111111111111", NOW, { claimId: "exact-1" });
	assert.equal(result.ok, true);
	assert.equal(result.user.userID, "111111111111111111");
	assert.equal((await db.ZiUser.findOne({ userID: "999999999999999999" })).coin, 9999);
});

test("LocalDB: save cùng userID không tạo row trùng, ID dài không va chạm Number", async () => {
	const db = makeLocalDb();
	await db.ZiUser.save({ userID: "123456789012345678", coin: 10, starterGranted: true });
	await db.ZiUser.save({ userID: "123456789012345678", coin: 20, starterGranted: true });
	const rows = await db.ZiUser.find({ userID: "123456789012345678" });
	assert.equal(rows.length, 1);
	assert.equal(rows[0].coin, 20);
	assert.equal(await db.ZiUser.findOne({ userID: 123456789012345680 }), null);
});

test("nút homnay không owner bị chặn, không claim trá hình", async () => {
	let executed = false;
	useHooks.set("commands", new Map([["daily", { execute: async () => { executed = true; } }]]));
	const button = makeTodayButton("B_today_daily", "daily");
	let reply = null;
	await button.execute({
		interaction: {
			customId: "B_today_daily",
			user: { id: "u1" },
			reply: async (payload) => { reply = payload; },
		},
		lang: {},
	});
	assert.equal(executed, false);
	assert.match(reply.content, /danh sách việc/);
});

test("guild components: customId nội bộ bị từ chối và layout cũ bị vô hiệu hóa", () => {
	const bad = validateComponentsLayout({
		blocks: [{ type: "buttons", buttons: [{ label: "Nhận quà", style: "success", customId: "B_today_daily:u1" }] }],
	});
	assert.equal(bad.ok, false);
	const good = validateComponentsLayout({
		blocks: [{ type: "buttons", buttons: [{ label: "Nhận quà", style: "success", customId: "guildcmd:gift" }] }],
	});
	assert.equal(good.ok, true);
	const rendered = buildContainerFromLayout({
		blocks: [{ type: "buttons", buttons: [{ label: "Nhận quà", style: "success", customId: "B_today_daily:u1" }] }],
	});
	assert.equal(rendered.data.row.items[0].data.customId, "guildcmd:disabled");
});
