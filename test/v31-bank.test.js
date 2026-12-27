// Cosmicstar v3.1 (nhóm A): test Ngân hàng Sao bằng DB giả mô phỏng
// ngữ nghĩa findOne/findOneAndUpdate của startup/prismaDB.js
// (equality, $gte/$ne, $inc/$set/$setOnInsert, upsert, deleteOne).
const test = require("node:test");
const assert = require("node:assert/strict");
const bank = require("../utils/bankCore.js");

function matches(doc, filter) {
	for (const [field, expected] of Object.entries(filter)) {
		const actual = doc[field];
		if (expected && typeof expected === "object" && !(expected instanceof Date)) {
			for (const [op, value] of Object.entries(expected)) {
				if (op === "$gte" && !(actual >= value)) return false;
				if (op === "$ne" && actual === value) return false;
			}
			continue;
		}
		if (actual !== expected) return false;
	}
	return true;
}

function makeModel(rows) {
	return {
		async find(filter = {}) {
			return rows.filter((r) => matches(r, filter)).map((r) => ({ ...r }));
		},
		async findOne(filter = {}) {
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
		async updateOne(filter, update) {
			const row = rows.find((r) => matches(r, filter));
			if (!row) return { matchedCount: 0, modifiedCount: 0 };
			for (const [op, values] of Object.entries(update)) {
				for (const [field, value] of Object.entries(values)) {
					if (op === "$inc") row[field] = (row[field] || 0) + value;
					else row[field] = value;
				}
			}
			return { matchedCount: 1, modifiedCount: 1 };
		},
		async create(data) {
			const row = { ...data };
			rows.push(row);
			return { ...row };
		},
		async deleteOne(filter) {
			const index = rows.findIndex((r) => matches(r, filter));
			if (index === -1) return { deletedCount: 0 };
			rows.splice(index, 1);
			return { deletedCount: 1 };
		},
	};
}

function makeDB(users = []) {
	const rows = users.map((u) => ({ starterGranted: true, bankCoin: 0, ...u }));
	return { ZiUser: makeModel(rows), _users: rows };
}

test("gửi vào ngân hàng: ví giảm, ngân hàng tăng, tổng không đổi (không lãi)", async () => {
	const db = makeDB([{ userID: "a", coin: 1000 }]);
	const result = await bank.deposit(db, "a", 400);
	assert.equal(result.ok, true);
	assert.deepEqual([result.wallet, result.bank, result.total], [600, 400, 1000]);
});

test("gửi quá số dư ví bị chặn, tiền không đổi", async () => {
	const db = makeDB([{ userID: "a", coin: 100 }]);
	const result = await bank.deposit(db, "a", 101);
	assert.equal(result.ok, false);
	assert.equal(result.reason, "insufficient_wallet");
	assert.deepEqual(await bank.getBalance(db, "a"), { ok: true, exists: true, wallet: 100, bank: 0, total: 100 });
});

test("rút về ví và rút quá số dư ngân hàng bị chặn", async () => {
	const db = makeDB([{ userID: "a", coin: 0, bankCoin: 500 }]);
	const ok = await bank.withdraw(db, "a", 200);
	assert.deepEqual([ok.wallet, ok.bank], [200, 300]);
	const fail = await bank.withdraw(db, "a", 301);
	assert.equal(fail.reason, "insufficient_bank");
	assert.equal((await bank.getBalance(db, "a")).bank, 300);
});

test("số tiền không hợp lệ / quá trần giao dịch", async () => {
	const db = makeDB([{ userID: "a", coin: 99999999 }]);
	for (const bad of [0, -5, 1.5, "abc", NaN]) {
		assert.equal((await bank.deposit(db, "a", bad)).reason, "invalid_amount");
	}
	assert.equal((await bank.deposit(db, "a", bank.MAX_TRANSACTION + 1)).reason, "amount_too_large");
});

test("chuyển khoản ngân hàng -> ngân hàng, tổng hai người bảo toàn", async () => {
	const db = makeDB([
		{ userID: "a", coin: 0, bankCoin: 1000 },
		{ userID: "b", coin: 50, bankCoin: 100 },
	]);
	const result = await bank.transfer(db, "a", "b", 300);
	assert.equal(result.ok, true);
	assert.equal(result.from.bank, 700);
	assert.equal(result.to.bank, 400);
	assert.equal(result.from.total + result.to.total, 1150);
});

test("chặn tự chuyển và chuyển quá số dư", async () => {
	const db = makeDB([{ userID: "a", coin: 0, bankCoin: 100 }]);
	assert.equal((await bank.transfer(db, "a", "a", 10)).reason, "self_transfer");
	assert.equal((await bank.transfer(db, "a", "b", 101)).reason, "insufficient_bank");
	assert.equal((await bank.getBalance(db, "a")).bank, 100);
});

test("cộng người nhận lỗi thì hoàn ngược người gửi", async () => {
	const db = makeDB([
		{ userID: "a", coin: 0, bankCoin: 1000 },
		{ userID: "b", coin: 0, bankCoin: 0 },
	]);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	let creditAttempts = 0;
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		// Chỉ làm hỏng đúng bước cộng ngân hàng cho người nhận "b".
		if (filter.userID === "b" && update.$inc?.bankCoin > 0) {
			creditAttempts += 1;
			throw new Error("db boom");
		}
		return original(filter, update, options);
	};
	const result = await bank.transfer(db, "a", "b", 300);
	assert.equal(creditAttempts, 1);
	assert.equal(result.ok, false);
	assert.equal(result.reason, "refunded");
	assert.equal((await bank.getBalance(db, "a")).bank, 1000);
	assert.equal((await bank.getBalance(db, "b")).bank, 0);
});

test("hai lần gửi song song không nhân đôi / không âm ví", async () => {
	const db = makeDB([{ userID: "a", coin: 500 }]);
	const results = await Promise.all([bank.deposit(db, "a", 500), bank.deposit(db, "a", 500)]);
	assert.equal(results.filter((r) => r.ok).length, 1);
	const balance = await bank.getBalance(db, "a");
	assert.deepEqual([balance.wallet, balance.bank, balance.total], [0, 500, 500]);
});

test("ngân hàng chạm trần thì không gửi thêm được", async () => {
	const db = makeDB([{ userID: "a", coin: 1000, bankCoin: bank.MAX_BANK_BALANCE }]);
	const result = await bank.deposit(db, "a", 1);
	assert.equal(result.reason, "bank_full");
});
