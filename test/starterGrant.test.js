// Cosmicstar v3.0.1: test quà khởi đầu 1000 Sao (lỗi runtime đầu tiên:
// người mới /hunt bị báo số dư 0 vì ZiRank tạo hồ sơ coin 0 trước).
const test = require("node:test");
const assert = require("node:assert/strict");
const { ensureStarterGrant, STARTER_COINS } = require("../utils/starterGrant.js");
const { claimDaily } = require("../utils/dailyStreak.js");

// DB giả tối thiểu mô phỏng ngữ nghĩa findOne/findOneAndUpdate của
// startup/prismaDB.js: equality, $ne, $or, $exists, $lte, $set/$inc/
// $setOnInsert, upsert.
function matches(doc, filter) {
	for (const [field, expected] of Object.entries(filter)) {
		if (field === "$or") {
			if (!expected.some((entry) => matches(doc, entry))) return false;
			continue;
		}
		const actual = doc[field];
		if (expected && typeof expected === "object" && !(expected instanceof Date)) {
			for (const [op, value] of Object.entries(expected)) {
				if (op === "$ne" && actual === value) return false;
				if (op === "$exists" && (actual !== undefined) !== value) return false;
				if (op === "$lte" && !(actual <= value)) return false;
				if (op === "$gte" && !(actual >= value)) return false;
			}
			continue;
		}
		if (actual !== expected) return false;
	}
	return true;
}

function makeDB(seedRows = []) {
	const rows = seedRows.map((r) => ({ ...r }));
	const ZiUser = {
		async findOne(filter) {
			const row = rows.find((r) => matches(r, filter));
			return row ? { ...row } : null;
		},
		async findOneAndUpdate(filter, update, options = {}) {
			let row = rows.find((r) => matches(r, filter));
			const isInsert = !row;
			if (!row) {
				if (!options.upsert) return null;
				row = {};
				for (const [k, v] of Object.entries(filter)) {
					if (!k.startsWith("$") && (v === null || typeof v !== "object")) row[k] = v;
				}
				rows.push(row);
			}
			for (const [op, values] of Object.entries(update)) {
				if (op === "$setOnInsert" && !isInsert) continue;
				for (const [field, value] of Object.entries(values)) {
					if (op === "$inc") row[field] = (row[field] || 0) + value;
					else row[field] = value;
				}
			}
			return { ...row };
		},
	};
	return { ZiUser, _rows: rows };
}

test("người mới hunt ngay: ZiRank tạo hồ sơ coin 0 trước, ensure bù đủ 1000", async () => {
	// Mô phỏng ZiRank upsert hồ sơ coin 0 trước khi hunt chạy.
	const db = makeDB([{ userID: "new1", level: 1, xp: 1, coin: 0 }]);
	const { userDB, granted } = await ensureStarterGrant(db, "new1");
	assert.equal(granted, true);
	assert.equal(userDB.coin, STARTER_COINS);
	assert.equal(userDB.starterGranted, true);
});

test("người mới chưa có hồ sơ: tạo kèm 1000 Sao", async () => {
	const db = makeDB();
	const { userDB, granted } = await ensureStarterGrant(db, "new2");
	assert.equal(granted, true);
	assert.equal(userDB.coin, 1000);
	assert.equal(db._rows.length, 1);
});

test("người mới daily trước rồi hunt: nhận quà + daily, hunt đủ tiền", async () => {
	const db = makeDB();
	const result = await claimDaily(db, "new3", new Date());
	assert.equal(result.ok, true);
	// 1000 quà khởi đầu + daily gốc 500 + cấp 50 + chuỗi 10.
	assert.equal(result.user.coin, 1000 + 500 + 50 + 10);
	const { userDB, granted } = await ensureStarterGrant(db, "new3");
	assert.equal(granted, false); // không tặng lặp
	assert.equal(userDB.coin, 1560);
	assert.ok(userDB.coin >= 200); // đủ hunt
});

test("tài khoản kẹt kiểu v3.0 (đã điểm danh, số dư 0, chưa hunt): được bù 1000", async () => {
	const db = makeDB([
		{ userID: "stuck", level: 1, xp: 11, coin: 0, lastDaily: new Date(), dailyStreak: 1, totalAnimals: 0 },
	]);
	const { userDB, granted } = await ensureStarterGrant(db, "stuck");
	assert.equal(granted, true);
	assert.equal(userDB.coin, 1000);
});

test("người cũ đã chơi thật: không tặng, chỉ đánh dấu cờ", async () => {
	const db = makeDB([{ userID: "old", level: 12, coin: 350, totalAnimals: 40, starPoints: 900, lastHunt: new Date() }]);
	const { userDB, granted } = await ensureStarterGrant(db, "old");
	assert.equal(granted, false);
	assert.equal(userDB.coin, 350);
	assert.equal(userDB.starterGranted, true);
});

test("gọi ensure nhiều lần không tặng lặp", async () => {
	const db = makeDB();
	await ensureStarterGrant(db, "new4");
	await ensureStarterGrant(db, "new4");
	const { userDB, granted } = await ensureStarterGrant(db, "new4");
	assert.equal(granted, false);
	assert.equal(userDB.coin, 1000);
	assert.equal(db._rows.length, 1);
});

test("daily cộng đúng trường coin hunt đọc, số dư khớp hiển thị", async () => {
	const db = makeDB([{ userID: "d1", level: 1, coin: 1000, starterGranted: true }]);
	const result = await claimDaily(db, "d1", new Date());
	assert.equal(result.ok, true);
	assert.equal(result.user.coin, 1000 + result.totalReward);
	const again = await claimDaily(db, "d1", new Date());
	assert.equal(again.ok, false); // cooldown, không cộng đôi
	assert.equal(db._rows[0].coin, result.user.coin);
});
