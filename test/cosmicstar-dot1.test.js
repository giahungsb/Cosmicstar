// Cosmicstar v3.0 đợt 1: test bằng DB giả trong bộ nhớ, mô phỏng
// findOne/findOneAndUpdate có điều kiện ($or/$lt/$lte/$exists/$ne trên mảng)
// + update $set/$inc/$addToSet/$setOnInsert + khóa ghi theo model như
// startup/prismaDB.js. Không chạy bot thật, không cần Discord/token.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { claimDaily, computeStreak, streakBonus } = require("../utils/dailyStreak.js");
const { buildChecklist } = require("../utils/todayChecklist.js");
const { claimAnnouncementGift, listUnclaimedAnnouncements } = require("../utils/announcements.js");
const { rerollDailyQuest, makeDailyQuest } = require("../utils/questsCore.js");
const { findSpecies, normalizeName } = require("../utils/speciesInfo.js");
const { shipPercent } = require("../utils/socialFun.js");

function clone(v) {
	return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

function matchValue(actual, expected) {
	if (expected && typeof expected === "object" && !(expected instanceof Date) && !Array.isArray(expected)) {
		return Object.entries(expected).every(([op, val]) => {
			const a = actual instanceof Date ? actual.getTime() : actual;
			const b = val instanceof Date ? val.getTime() : val;
			switch (op) {
				case "$lt":
					return a !== undefined && a !== null && new Date(a).getTime() < new Date(b).getTime();
				case "$lte":
					return a !== undefined && a !== null && new Date(a).getTime() <= new Date(b).getTime();
				case "$exists":
					return val ? actual !== undefined : actual === undefined;
				case "$ne":
					return Array.isArray(actual) ? !actual.some((x) => String(x) === String(val)) : actual !== val;
				default:
					return false;
			}
		});
	}
	if (expected === null) return actual === null || actual === undefined;
	return String(actual) === String(expected);
}

function matches(doc, filter) {
	return Object.entries(filter).every(([key, expected]) => {
		if (key === "$or") return expected.some((f) => matches(doc, f));
		return matchValue(doc[key], expected);
	});
}

function applyUpdate(doc, update, isInsert) {
	// Hỗ trợ dotted path (vd "inventory.titles") như startup/prismaDB.js
	// getPath/setPath — mốc title daily dùng $addToSet dotted từ v3.3.0.
	const getPath = (path) => path.split(".").reduce((cur, part) => (cur == null ? undefined : cur[part]), doc);
	const setPath = (path, value) => {
		const parts = path.split(".");
		let cur = doc;
		for (let i = 0; i < parts.length - 1; i++) {
			if (!cur[parts[i]] || typeof cur[parts[i]] !== "object") cur[parts[i]] = {};
			cur = cur[parts[i]];
		}
		cur[parts[parts.length - 1]] = value;
	};
	for (const [op, fields] of Object.entries(update)) {
		if (op === "$setOnInsert" && !isInsert) continue;
		for (const [field, value] of Object.entries(fields)) {
			if (op === "$set" || op === "$setOnInsert") setPath(field, clone(value instanceof Date ? value.toISOString() : value));
			else if (op === "$inc") setPath(field, (getPath(field) || 0) + value);
			else if (op === "$addToSet") {
				const current = getPath(field);
				const array = Array.isArray(current) ? current : [];
				if (!array.some((x) => String(x) === String(value))) array.push(value);
				setPath(field, array);
			}
		}
	}
	return doc;
}

function makeModel(store) {
	let queue = Promise.resolve();
	const locked = (fn) => {
		const run = queue.then(fn, fn);
		queue = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	};
	return {
		async findOne(filter) {
			const doc = store.find((d) => matches(d, filter));
			return doc ? clone(doc) : null;
		},
		async find(filter) {
			return store.filter((d) => matches(d, filter)).map(clone);
		},
		async create(data) {
			return locked(() => {
				const doc = clone(data);
				store.push(doc);
				return clone(doc);
			});
		},
		async findOneAndUpdate(filter, update, options = {}) {
			return locked(() => {
				const doc = store.find((d) => matches(d, filter));
				if (!doc && !options.upsert) return null;
				if (!doc) {
					const inserted = {};
					for (const [k, v] of Object.entries(filter)) if (!k.startsWith("$")) inserted[k] = v;
					applyUpdate(inserted, update, true);
					store.push(inserted);
					return clone(inserted);
				}
				applyUpdate(doc, update, false);
				return clone(doc);
			});
		},
	};
}

function makeDB(users = [], data = []) {
	return { ZiUser: makeModel(users), ZiData: makeModel(data), _users: users, _data: data };
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// 2026-12-27 10:00 giờ VN = 03:00 UTC
const NOW = new Date("2026-12-27T03:00:00.000Z");

test("chuỗi điểm danh: tăng khi nhận lại trong 48h, thưởng +10/ngày trần 200", async () => {
	assert.equal(streakBonus(1), 10);
	assert.equal(streakBonus(20), 200);
	assert.equal(streakBonus(50), 200);
	assert.equal(computeStreak({ dailyStreak: 3, lastDaily: new Date(NOW - 25 * HOUR) }, NOW), 4);
	assert.equal(computeStreak({ dailyStreak: 3, lastDaily: new Date(NOW - 47 * HOUR) }, NOW), 4);

	const db = makeDB([{ userID: "u1", level: 2, coin: 0, starterGranted: true, dailyStreak: 3, bestDailyStreak: 3, lastDaily: new Date(NOW - 25 * HOUR).toISOString() }]);
	const res = await claimDaily(db, "u1", NOW);
	assert.equal(res.ok, true);
	assert.equal(res.streak, 4);
	assert.equal(res.streakBonus, 40);
	assert.equal(res.totalReward, 500 + 100 + 40);
	assert.equal(db._users[0].coin, 640);
	assert.equal(db._users[0].dailyStreak, 4);
});

test("chuỗi điểm danh: đứt khi cách >= 48h, cooldown 24h chặn nhận sớm", async () => {
	const db = makeDB([{ userID: "u1", level: 1, coin: 0, starterGranted: true, dailyStreak: 9, bestDailyStreak: 9, lastDaily: new Date(NOW - 49 * HOUR).toISOString() }]);
	const res = await claimDaily(db, "u1", NOW);
	assert.equal(res.ok, true);
	assert.equal(res.streak, 1);
	assert.equal(res.bestDailyStreak, 9);
	// Nhận lại ngay -> cooldown
	const again = await claimDaily(db, "u1", new Date(NOW.getTime() + HOUR));
	assert.equal(again.ok, false);
	assert.equal(again.reason, "cooldown");
	assert.equal(db._users[0].coin, 500 + 50 + 10);
});

test("mốc 7 ngày: tặng 1 hộp, chỉ nhận 1 lần trọn đời", async () => {
	const db = makeDB([
		{ userID: "u1", level: 1, coin: 0, lootboxes: 0, dailyStreak: 6, bestDailyStreak: 6, dailyMilestones: [], lastDaily: new Date(NOW - 25 * HOUR).toISOString() },
	]);
	const res = await claimDaily(db, "u1", NOW);
	assert.equal(res.streak, 7);
	assert.deepEqual(res.milestonesHit.map((m) => m.days), [7]);
	assert.equal(db._users[0].lootboxes, 1);
	assert.deepEqual(db._users[0].dailyMilestones, [7]);

	// Giả lập đứt chuỗi rồi leo lại tới 7: không tặng hộp lần hai.
	db._users[0].dailyStreak = 6;
	db._users[0].lastDaily = new Date(NOW.getTime() + DAY - 25 * HOUR).toISOString();
	const res2 = await claimDaily(db, "u1", new Date(NOW.getTime() + DAY));
	assert.equal(res2.streak, 7);
	assert.equal(res2.milestonesHit.length, 0);
	assert.equal(db._users[0].lootboxes, 1);
});

test("mốc 30 ngày: danh hiệu vào inventory.titles + đeo nếu chưa có", async () => {
	const db = makeDB([
		{ userID: "u1", level: 1, coin: 0, dailyStreak: 29, bestDailyStreak: 29, dailyMilestones: [7], inventory: {}, lastDaily: new Date(NOW - 25 * HOUR).toISOString() },
	]);
	const res = await claimDaily(db, "u1", NOW);
	assert.equal(res.streak, 30);
	assert.deepEqual(db._users[0].inventory.titles, ["Ngôi Sao Bền Bỉ"]);
	assert.equal(db._users[0].equippedTitle, "Ngôi Sao Bền Bỉ");
	assert.deepEqual(db._users[0].dailyMilestones, [7, 30]);
});

test("người chơi mới điểm danh lần đầu: chuỗi 1, không tạo trùng khi bấm đôi", async () => {
	const db = makeDB([]);
	const [a, b] = await Promise.all([claimDaily(db, "new1", NOW), claimDaily(db, "new1", NOW)]);
	assert.equal(db._users.length, 1);
	assert.equal([a, b].filter((r) => r.ok).length, 1);
	assert.equal(db._users[0].dailyStreak, 1);
	assert.equal(db._users[0].coin, 1000 + 500 + 50 + 10); // gồm quà khởi đầu 1000 Sao (v3.0.1)
});

test("homnay: trạng thái checklist đúng theo hồ sơ", () => {
	const user = {
		dailyStreak: 5,
		bestDailyStreak: 8,
		lastDaily: new Date(NOW - 2 * HOUR).toISOString(), // đã điểm danh
		lastQuestReset: NOW.toISOString(),
		dailyQuests: [
			{ id: "a", completed: true, claimed: true },
			{ id: "b", completed: true, claimed: false },
			{ id: "c", completed: false, claimed: false },
		],
		lastCookie: new Date(NOW - 60 * 1000).toISOString(), // vừa tặng, đang hồi
		lastPray: new Date(NOW - 10 * 60 * 1000).toISOString(), // sẵn sàng
		lootboxes: 2,
		fabledLootboxes: 1,
		lastHunt: new Date(NOW - 3 * HOUR).toISOString(), // 07:00 VN cùng ngày
	};
	const checklist = buildChecklist(user, [{ id: "ann_1", title: "Quà Tết" }], NOW);
	const byKey = Object.fromEntries(checklist.items.map((i) => [i.key, i]));
	assert.equal(byKey.daily.done, true);
	assert.equal(byKey.quests.done, false);
	assert.match(byKey.quests.detail, /chờ nhận thưởng/);
	assert.equal(byKey.cookie.done, true);
	assert.equal(byKey.pray.done, false);
	assert.equal(byKey.lootbox.done, false);
	assert.match(byKey.lootbox.detail, /3 hộp/);
	assert.equal(byKey.hunt.done, true);
	assert.equal(byKey.event.done, false);
	assert.equal(checklist.streak, 5);

	// Săn hôm qua (giờ VN) thì chưa xong; không hộp/không quà thì xong.
	const yesterday = buildChecklist({ lastHunt: new Date(NOW - DAY).toISOString(), lootboxes: 0, fabledLootboxes: 0 }, [], NOW);
	const yByKey = Object.fromEntries(yesterday.items.map((i) => [i.key, i]));
	assert.equal(yByKey.hunt.done, false);
	assert.equal(yByKey.lootbox.done, true);
	assert.equal(yByKey.event.done, true);
	assert.equal(yByKey.daily.done, false);
});

test("quà sự kiện: nhận 1 lần, bấm lại không cộng thêm; tắt thì không nhận được", async () => {
	const db = makeDB(
		[{ userID: "u1", coin: 100, lootboxes: 0, claimedEvents: [] }],
		[
			{ type: "announcement", key: "ann_1", value: JSON.stringify({ title: "Quà Tết", message: "Chúc mừng năm mới", giftCoin: 1000, giftLootbox: 1, active: true, createdAt: NOW.toISOString() }) },
			{ type: "announcement", key: "ann_2", value: JSON.stringify({ title: "Đã tắt", message: "", giftCoin: 500, giftLootbox: 0, active: false, createdAt: NOW.toISOString() }) },
		],
	);
	const unclaimed = await listUnclaimedAnnouncements(db, db._users[0]);
	assert.deepEqual(unclaimed.map((a) => a.id), ["ann_1"]);

	const first = await claimAnnouncementGift(db, "u1", "ann_1");
	assert.equal(first.ok, true);
	assert.equal(db._users[0].coin, 1100);
	assert.equal(db._users[0].lootboxes, 1);

	const second = await claimAnnouncementGift(db, "u1", "ann_1");
	assert.equal(second.ok, false);
	assert.equal(second.reason, "already_claimed");
	assert.equal(db._users[0].coin, 1100);

	const inactive = await claimAnnouncementGift(db, "u1", "ann_2");
	assert.equal(inactive.ok, false);
	assert.equal(inactive.reason, "inactive");
	assert.equal(db._users[0].coin, 1100);
});

test("đổi quest: 1 lần/ngày, quest mới khác loại cũ, quest xong không đổi được", async () => {
	const quests = [makeDailyQuest("hunt", "easy", NOW), makeDailyQuest("feed", "medium", NOW), makeDailyQuest("play", "hard", NOW)];
	const db = makeDB([{ userID: "u1", dailyQuests: quests, lastQuestReroll: null }]);

	const res = await rerollDailyQuest(db, "u1", quests[0].id, NOW, () => 0);
	assert.equal(res.ok, true);
	assert.notEqual(res.newQuest.type, "hunt");
	assert.notEqual(res.newQuest.type, "feed");
	assert.notEqual(res.newQuest.type, "play");
	assert.equal(res.newQuest.difficulty, "easy");
	assert.equal(db._users[0].dailyQuests[0].id, res.newQuest.id);

	// Lần hai cùng ngày bị chặn
	const again = await rerollDailyQuest(db, "u1", res.newQuest.id, new Date(NOW.getTime() + HOUR), () => 0);
	assert.equal(again.ok, false);
	assert.equal(again.reason, "already_rerolled_today");

	// Sang ngày mới (giờ VN) đổi tiếp được
	const tomorrow = await rerollDailyQuest(db, "u1", res.newQuest.id, new Date(NOW.getTime() + DAY), () => 0);
	assert.equal(tomorrow.ok, true);

	// Quest đã hoàn thành không đổi được
	db._users[0].dailyQuests[1].completed = true;
	db._users[0].lastQuestReroll = null;
	const completed = await rerollDailyQuest(db, "u1", quests[1].id, NOW, () => 0);
	assert.equal(completed.ok, false);
	assert.equal(completed.reason, "already_completed");
});

test("thongtin: tìm loài không dấu + ghép đôi ổn định theo cặp/ngày", () => {
	assert.equal(normalizeName("Chuột đồng"), "chuot dong");
	assert.equal(findSpecies("chuot dong").found.animal.displayName, "Chuột đồng");
	assert.equal(findSpecies("meo").found.animal.name, "cat");
	assert.equal(findSpecies("cat").found.animal.displayName, "Mèo");
	assert.equal(findSpecies("khong co loai nay").found, null);

	const a = shipPercent("111", "222", NOW);
	assert.equal(a, shipPercent("222", "111", NOW));
	assert.ok(a >= 0 && a <= 100);
});
