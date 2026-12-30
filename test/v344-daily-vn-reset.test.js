// Cosmicstar v3.4.4: daily reset 00:00 giờ Việt Nam, không cooldown lăn 24h.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { claimDaily, computeStreak, dailyResetWaitMs, hasClaimedTodayVn } = require("../utils/dailyStreak.js");
const { buildChecklist } = require("../utils/todayChecklist.js");
const { Database, createModel } = require("../packages/zibot-db/index.js");
const pkg = require("../package.json");

function makeDb() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cosmicstar-v344-"));
	const raw = new Database(path.join(dir, "ziDB.json"));
	const ZiUser = createModel(raw, "ZiUser", {
		defaults: { level: 1, coin: 0, dailyStreak: 0, bestDailyStreak: 0, dailyMilestones: [], inventory: {} },
		jsonFields: ["dailyMilestones", "inventory"],
		dateFields: ["lastDaily", "lastHunt", "updatedAt"],
		identityFields: ["userID"],
	});
	return { ZiUser };
}

async function seed(db, user) {
	await db.ZiUser.save({ _id: user.userID, level: 1, coin: 60, starterGranted: true, ...user });
}

test("version 3.4.4 để auto update nhận bản vá daily", () => {
	assert.equal(pkg.version, "3.4.4");
	assert.equal(pkg.dependencies["@ziplayer/extension"], "1.0.1");
	assert.equal(pkg.dependencies.cloudflared, "^0.9.0");
});

test("claim tối 29/12, claim tiếp 30/12 17:09 VN được nhận và streak tăng", async () => {
	const db = makeDb();
	await seed(db, { userID: "u1", dailyStreak: 1, bestDailyStreak: 1, lastDaily: "2026-12-29T23:30:00+07:00" });
	const result = await claimDaily(db, "u1", new Date("2026-12-30T17:09:00+07:00"), { claimId: "dec30" });
	assert.equal(result.ok, true);
	assert.equal(result.streak, 2);
	assert.equal(result.totalReward, 570);
	assert.equal(result.user.coin, 630);
});

test("claim lần hai cùng 30/12 báo chờ tới 00:00 31/12 VN", async () => {
	const db = makeDb();
	await seed(db, { userID: "u1", dailyStreak: 2, bestDailyStreak: 2, lastDaily: "2026-12-30T17:09:00+07:00" });
	const now = new Date("2026-12-30T17:10:00+07:00");
	const result = await claimDaily(db, "u1", now, { claimId: "again" });
	assert.equal(result.ok, false);
	assert.equal(result.waitMs, 6 * 60 * 60 * 1000 + 50 * 60 * 1000);
	assert.equal(dailyResetWaitMs(now), result.waitMs);
});

test("bỏ lỡ một ngày lịch VN thì streak reset 1", async () => {
	const db = makeDb();
	await seed(db, { userID: "u1", dailyStreak: 9, bestDailyStreak: 9, lastDaily: "2026-12-28T23:59:00+07:00" });
	const result = await claimDaily(db, "u1", new Date("2026-12-30T00:01:00+07:00"));
	assert.equal(result.ok, true);
	assert.equal(result.streak, 1);
	assert.equal(result.bestDailyStreak, 9);
});

test("biên nửa đêm UTC/VN: 16:59 UTC là 23:59 VN, 17:00 UTC sang ngày VN mới", async () => {
	const before = new Date("2026-12-30T16:59:00.000Z");
	const after = new Date("2026-12-30T17:00:00.000Z");
	assert.equal(hasClaimedTodayVn(new Date("2026-12-30T10:00:00.000Z"), before), true);
	assert.equal(hasClaimedTodayVn(new Date("2026-12-30T10:00:00.000Z"), after), false);
	assert.equal(computeStreak({ dailyStreak: 4, lastDaily: "2026-12-30T10:00:00.000Z" }, after), 5);

	const db = makeDb();
	await seed(db, { userID: "u1", dailyStreak: 4, bestDailyStreak: 4, lastDaily: "2026-12-30T10:00:00.000Z" });
	const result = await claimDaily(db, "u1", after);
	assert.equal(result.ok, true);
	assert.equal(result.streak, 5);
});

test("checklist homnay: claim hôm qua thì hôm nay sẵn sàng, claim hôm nay mới done", () => {
	const now = new Date("2026-12-30T17:09:00+07:00");
	const yesterday = buildChecklist({ dailyStreak: 1, bestDailyStreak: 1, lastDaily: "2026-12-29T23:30:00+07:00" }, [], now);
	assert.equal(yesterday.items.find((i) => i.key === "daily").done, false);
	assert.equal(yesterday.streak, 1);
	const today = buildChecklist({ dailyStreak: 2, bestDailyStreak: 2, lastDaily: "2026-12-30T17:09:00+07:00" }, [], now);
	const item = today.items.find((i) => i.key === "daily");
	assert.equal(item.done, true);
	assert.match(item.detail, /reset 00:00 ngày mai/);
});
