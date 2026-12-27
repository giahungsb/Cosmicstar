// Cosmicstar v3.0 đợt 4: test EV hunt theo level, weeklyStats/best streak,
// sự kiện mùa, đội battle + vũ khí, lootbox vũ khí/mảnh, captcha chống
// farm, help game. DB giả trong bộ nhớ theo mẫu đợt 3, không chạy bot thật.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { huntExpectedValue, levelBonus, huntCost, lootboxOpenExpectedValue } = require("../utils/huntEconomy.js");
const { weekKey, recordHuntProgress } = require("../utils/weekly.js");
const { activeEvent, rollSeasonal, animalForKey, expectedSeasonalDelta } = require("../utils/seasonal.js");
const { findSpecies } = require("../utils/speciesInfo.js");
const battleTeam = require("../utils/battleTeam.js");
const weapons = require("../utils/weapons.js");
const antiFarm = require("../utils/antiFarm.js");
const { gameHelpText } = require("../utils/gameHelp.js");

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
				case "$gte":
					return actual !== undefined && actual !== null && actual >= val;
				case "$gt":
					return actual !== undefined && actual !== null && actual > val;
				case "$lte":
					return actual !== undefined && actual !== null && actual <= val;
				case "$lt":
					return actual !== undefined && actual !== null && actual < val;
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
	if (Array.isArray(actual)) return actual.some((x) => String(x) === String(expected));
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
			else if (op === "$addToSet") {
				const current = getPath(doc, field);
				const array = Array.isArray(current) ? current : [];
				if (!array.some((x) => String(x) === String(value))) array.push(value);
				setPath(doc, field, array);
			}
		}
	}
	return doc;
}
function makeDb(users = []) {
	const store = users.map(clone);
	let queue = Promise.resolve();
	const locked = (fn) => {
		const run = queue.then(fn, fn);
		queue = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	};
	const ZiUser = {
		async findOne(filter) {
			const doc = store.find((d) => matches(d, filter));
			return doc ? clone(doc) : null;
		},
		async create(doc) {
			store.push(clone(doc));
			return clone(doc);
		},
		findOneAndUpdate(filter, update, options = {}) {
			return locked(() => {
				let doc = store.find((d) => matches(d, filter));
				if (!doc) {
					if (!options.upsert) return null;
					doc = {};
					for (const [k, v] of Object.entries(filter)) if (!k.includes(".") && !k.startsWith("$")) doc[k] = v;
					applyUpdate(doc, update, true);
					store.push(doc);
					return clone(doc);
				}
				applyUpdate(doc, update, false);
				return clone(doc);
			});
		},
		updateOne(filter, update) {
			return locked(() => {
				const doc = store.find((d) => matches(d, filter));
				if (doc) applyUpdate(doc, update, false);
				return { modifiedCount: doc ? 1 : 0 };
			});
		},
	};
	return { ZiUser, _store: store };
}

test("EV hunt < giá ở mọi level với biên >= 3% (kể cả mùa lễ)", () => {
	for (const level of [1, 10, 25, 50, 100, 200]) {
		const row = huntExpectedValue(level, { seasonal: true });
		assert.ok(row.total < row.cost, `cấp ${level}: EV ${row.total} >= giá ${row.cost}`);
		assert.ok(row.margin >= 0.03, `cấp ${level}: biên ${(row.margin * 100).toFixed(1)}% < 3%`);
	}
	assert.equal(huntCost(1), 200);
	assert.equal(huntCost(10), 199);
	assert.equal(huntCost(100), 196);
	assert.equal(levelBonus(1000), 0.004);
	assert.ok(Math.abs(lootboxOpenExpectedValue() - 85.94) < 0.5);
});

test("weeklyStats cộng đúng trong tuần, reset khi sang tuần, best streak giữ kỷ lục", async () => {
	const db = makeDb([{ userID: "u1", weeklyStats: {}, bestHuntStreak: 0 }]);
	const monday = new Date("2026-12-21T03:00:00Z"); // thứ Hai giờ VN
	await recordHuntProgress(db, "u1", { starPoints: 25, streak: 3, now: monday });
	await recordHuntProgress(db, "u1", { starPoints: 5, streak: 7, now: monday });
	let user = await db.ZiUser.findOne({ userID: "u1" });
	assert.deepEqual(user.weeklyStats, { weekKey: weekKey(monday), hunts: 2, starPoints: 30 });
	assert.equal(user.bestHuntStreak, 7);

	const nextWeek = new Date(monday.getTime() + 7 * 24 * 3600 * 1000);
	await recordHuntProgress(db, "u1", { starPoints: 1, streak: 2, now: nextWeek });
	user = await db.ZiUser.findOne({ userID: "u1" });
	assert.deepEqual(user.weeklyStats, { weekKey: weekKey(nextWeek), hunts: 1, starPoints: 1 });
	assert.equal(user.bestHuntStreak, 7); // chuỗi hiện tại thấp hơn không hạ kỷ lục
});

test("weeklyStats hai hunt song song không mất lượt", async () => {
	const db = makeDb([{ userID: "u1", weeklyStats: {} }]);
	const now = new Date("2026-12-21T03:00:00Z");
	await Promise.all([
		recordHuntProgress(db, "u1", { starPoints: 10, streak: 1, now }),
		recordHuntProgress(db, "u1", { starPoints: 10, streak: 2, now }),
		recordHuntProgress(db, "u1", { starPoints: 10, streak: 3, now }),
	]);
	const user = await db.ZiUser.findOne({ userID: "u1" });
	assert.equal(user.weeklyStats.hunts, 3);
	assert.equal(user.weeklyStats.starPoints, 30);
});

test("sự kiện mùa bật/tắt đúng cửa sổ theo giờ VN", () => {
	assert.equal(activeEvent(new Date("2027-02-05T18:00:00Z"))?.id, "tet"); // 06/02/2027 giờ VN
	assert.equal(activeEvent(new Date("2027-02-20T03:00:00Z")), null);
	assert.equal(activeEvent(new Date("2026-09-25T03:00:00Z"))?.id, "trungthu");
	assert.equal(activeEvent(new Date("2026-12-20T03:00:00Z"))?.id, "giangsinh");
	assert.equal(activeEvent(new Date("2026-03-15T03:00:00Z")), null);

	const tet = activeEvent(new Date("2027-02-05T18:00:00Z"));
	const hit = rollSeasonal(tet, () => 0); // rng 0: trúng, thú đầu, lì xì min
	assert.equal(hit.animal.name, "lan_nho");
	assert.equal(hit.lixi, 5);
	assert.equal(rollSeasonal(tet, () => 0.99), null);
	// EV mùa lễ gần 0, không phá biên hunt
	assert.ok(Math.abs(expectedSeasonalDelta(tet, 0.499, 22.41)) < 0.1);
});

test("thú mùa tra được qua animalForKey và thongtin, khóa lạ trả null", () => {
	const found = animalForKey("seasonal_tho_ngoc_nho");
	assert.equal(found.animal.displayName, "Thỏ Ngọc Nhỏ");
	assert.equal(animalForKey("seasonal_khong_co"), null);
	assert.equal(animalForKey("common_cat").animal.name, "cat");
	assert.equal(findSpecies("tho ngoc").found.rarity, "seasonal");
	assert.equal(findSpecies("tuần lộc sao").found.animal.name, "tuan_loc_sao");
});

const teamUser = {
	userID: "u1",
	level: 10,
	huntStats: {
		common_cat: { count: 5 },
		rare_lion: { count: 2 },
		epic_dragon: { count: 1 },
		seasonal_lan_nho: { count: 3 },
	},
	battleTeam: ["common_cat", "rare_lion"],
	inventory: { weapons: ["kiem_orion"] },
	equippedWeapon: "kiem_orion",
	weaponShards: 0,
};

test("battle dùng đội tự chọn khi còn sở hữu đủ, thiếu loài thì tự xếp", () => {
	const chosen = battleTeam.resolveTeam(teamUser);
	assert.equal(chosen.source, "chosen");
	assert.deepEqual(chosen.team.map((e) => e.key), ["common_cat", "rare_lion"]);

	const sold = { ...teamUser, huntStats: { common_cat: { count: 5 }, epic_dragon: { count: 1 } } };
	const auto = battleTeam.resolveTeam(sold);
	assert.equal(auto.source, "auto");
	assert.ok(auto.team.length >= 1);
	// thú mùa không vào đội tự xếp
	assert.ok(!battleTeam.buildAutoTeam(teamUser).some((e) => e.rarity === "seasonal"));
});

test("vũ khí trần +6%, EV battle < phí 150 ở mọi bậc vũ khí", () => {
	assert.equal(weapons.equippedBonus(teamUser), 0.06);
	assert.equal(weapons.equippedBonus({ ...teamUser, inventory: { weapons: [] } }), 0); // đeo nhưng không sở hữu
	for (const bonus of [0, 0.02, 0.04, 0.06]) {
		assert.ok(battleTeam.battleExpectedValue(bonus) < 150, `bonus ${bonus}`);
	}
	const result = battleTeam.simulateBattle(teamUser, () => 0.5);
	assert.equal(result.teamSource, "chosen");
	assert.equal(result.weapon.code, "kiem_orion");
	assert.ok(result.zigoldReward <= 225);
});

test("lootbox vũ khí/mảnh: trùng quy mảnh, không nhân đôi trong inventory", async () => {
	const db = makeDb([{ userID: "u1", inventory: { weapons: ["kiem_sao_bang"] }, weaponShards: 0 }]);
	// rng: 0 = trúng vũ khí, bậc thường, món đầu (kiem_sao_bang đã có)
	const drop = await weapons.grantWeaponDrops(db, "u1", 1, () => 0);
	assert.equal(drop.weapons.length, 0);
	assert.equal(drop.duplicates.length, 1);
	assert.equal(drop.shards, 3);
	let user = await db.ZiUser.findOne({ userID: "u1" });
	assert.deepEqual(user.inventory.weapons, ["kiem_sao_bang"]);
	assert.equal(user.weaponShards, 3);

	// rng chuỗi: trúng vũ khí bậc thường món thứ hai (khien_trang)
	const seq = [0, 0, 0.5];
	const drop2 = await weapons.grantWeaponDrops(db, "u1", 1, () => seq.shift() ?? 0);
	assert.equal(drop2.weapons[0].code, "khien_trang");
	user = await db.ZiUser.findOne({ userID: "u1" });
	assert.deepEqual(user.inventory.weapons.sort(), ["khien_trang", "kiem_sao_bang"]);

	// không trúng vũ khí, trúng mảnh
	const seq2 = [0.99, 0];
	const drop3 = await weapons.grantWeaponDrops(db, "u1", 1, () => seq2.shift() ?? 0.99);
	assert.equal(drop3.shards, 1);
});

test("đổi mảnh nguyên tử: thiếu mảnh không đổi, đủ mảnh trừ đúng 10, trùng hoàn 3", async () => {
	const db = makeDb([{ userID: "u1", inventory: { weapons: [] }, weaponShards: 9 }]);
	const fail = await weapons.exchangeShards(db, "u1", () => 0);
	assert.equal(fail.ok, false);

	await db.ZiUser.findOneAndUpdate({ userID: "u1" }, { $inc: { weaponShards: 11 } }, { new: true }); // 20 mảnh
	const [a, b] = await Promise.all([weapons.exchangeShards(db, "u1", () => 0), weapons.exchangeShards(db, "u1", () => 0)]);
	// Hai lần đổi song song: lần đầu nhận kiem_sao_bang, lần hai trùng hoàn 3
	assert.ok(a.ok && b.ok);
	const user = await db.ZiUser.findOne({ userID: "u1" });
	assert.deepEqual(user.inventory.weapons, ["kiem_sao_bang"]);
	assert.equal(user.weaponShards, 3);

	const equipFail = await weapons.equipWeapon(db, "u1", "kiem_orion");
	assert.equal(equipFail.ok, false);
	const equipOk = await weapons.equipWeapon(db, "u1", "kiem_sao_bang");
	assert.equal(equipOk.ok, true);
});

test("antiFarm: nhịp người thật không khóa, vượt ngưỡng khóa + giải đúng mở", () => {
	const farm = antiFarm.createAntiFarm({ rng: () => 0.5 });
	const t0 = 1_000_000;
	for (let i = 0; i < 40; i++) assert.equal(farm.check("u1", t0 + i * 1500).allowed, true); // 40/phút
	assert.equal(farm.currentChallenge("u1", t0 + 60000), null);

	const farm2 = antiFarm.createAntiFarm({ rng: () => 0.5 });
	let blocked = null;
	for (let i = 0; i < 200 && !blocked; i++) {
		const result = farm2.check("u2", t0 + i * 100); // 10 lệnh/giây
		if (!result.allowed) blocked = result;
	}
	assert.equal(blocked.reason, "captcha");
	// lệnh tiếp theo vẫn bị chặn, không đếm thêm
	assert.equal(farm2.check("u2", t0 + 30000).allowed, false);
	const wrong = farm2.solve("u2", blocked.challenge.answer + 1, t0 + 31000);
	assert.equal(wrong.attemptsLeft, 2);
	const right = farm2.solve("u2", blocked.challenge.answer, t0 + 32000);
	assert.equal(right.ok, true);
	assert.equal(farm2.check("u2", t0 + 33000).allowed, true); // bộ đếm đã reset
});

test("antiFarm: sai 3 lần khóa cứng 10 phút rồi tự mở", () => {
	const farm = antiFarm.createAntiFarm({ rng: () => 0.5 });
	const t0 = 5_000_000;
	let blocked = null;
	for (let i = 0; i < 200 && !blocked; i++) {
		const result = farm.check("u3", t0 + i * 100);
		if (!result.allowed) blocked = result;
	}
	for (let i = 0; i < 3; i++) farm.solve("u3", blocked.challenge.answer + 9, t0 + 20000 + i * 1000);
	const locked = farm.check("u3", t0 + 30000);
	assert.equal(locked.reason, "hard_lock");
	assert.ok(locked.retryAfterMs > 9 * 60 * 1000);
	assert.equal(farm.check("u3", t0 + 30000 + 10 * 60 * 1000 + 1).allowed, true);
});

test("antiFarm chỉ đếm lệnh game, không đếm nhạc/lệnh thường/captcha", () => {
	assert.equal(antiFarm.isGameAction("hunt"), true);
	assert.equal(antiFarm.isGameAction("B_huntAgain"), true);
	assert.equal(antiFarm.isGameAction("petplay"), true);
	assert.equal(antiFarm.isGameAction("play"), false); // play là lệnh nhạc
	assert.equal(antiFarm.isGameAction("music_play"), false);
	assert.equal(antiFarm.isGameAction("help"), false);
	assert.equal(antiFarm.isGameAction("M_captcha"), false);
	assert.equal(antiFarm.isGameAction("B_captcha_open"), false);
});

test("help game liệt kê lệnh v3.0 kèm alias cs", () => {
	const text = gameHelpText();
	for (const name of ["homnay", "thongtin", "tuongtac", "shop", "tui", "doithu", "thucung", "ketduyen", "xoso", "trade", "doihinh"]) {
		assert.ok(text.includes(`cs ${name}`), `thiếu cs ${name}`);
	}
});
