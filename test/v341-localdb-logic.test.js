// Cosmicstar v3.4.1: LocalDB fallback phải hiểu filter/update có điều kiện
// như Prisma. Ảnh lỗi 30/12/2026: /hunt báo "cần 200 Star, số dư 760"
// vì _match cũ chỉ so === nên { coin: { $gte: 200 } } không bao giờ khớp.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { Database, createModel } = require("../packages/zibot-db/index.js");

async function makeUserModel() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cosmicstar-v341-"));
	const db = new Database(path.join(dir, "ziDB.json"));
	const ZiUser = createModel(db, "ZiUser", {
		defaults: { coin: 0, inventory: {}, huntStats: {}, dailyQuests: [] },
		jsonFields: ["inventory", "huntStats", "dailyQuests"],
		dateFields: ["lastDaily", "lastHunt"],
	});
	return { dir, db, ZiUser };
}

test("hunt LocalDB: 760 Star trừ 200 thành công, không báo không đủ", async () => {
	const { ZiUser } = await makeUserModel();
	await ZiUser.save({ _id: "u1", userID: "u1", coin: 760, lootboxes: 0 });
	const updated = await ZiUser.findOneAndUpdate(
		{ userID: "u1", coin: { $gte: 200 } },
		{ $inc: { coin: -200, totalAnimals: 1 }, $set: { lastHunt: new Date() } },
		{ new: true },
	);
	assert.ok(updated, "update có điều kiện phải khớp khi 760 >= 200");
	assert.equal(updated.coin, 560);
	assert.equal(updated.totalAnimals, 1);
});

test("LocalDB: $ne trên mảng lồng nhau + $addToSet chống mua role trùng", async () => {
	const { ZiUser } = await makeUserModel();
	await ZiUser.save({ _id: "u1", userID: "u1", coin: 500, inventory: { serverRoles: [] } });
	const bought = await ZiUser.findOneAndUpdate(
		{ userID: "u1", coin: { $gte: 100 }, "inventory.serverRoles": { $ne: "g:r" } },
		{ $inc: { coin: -100 }, $addToSet: { "inventory.serverRoles": "g:r" } },
		{ new: true },
	);
	assert.equal(bought.coin, 400);
	assert.deepEqual(bought.inventory.serverRoles, ["g:r"]);
	const duplicate = await ZiUser.findOneAndUpdate(
		{ userID: "u1", coin: { $gte: 100 }, "inventory.serverRoles": { $ne: "g:r" } },
		{ $inc: { coin: -100 } },
		{ new: true },
	);
	assert.equal(duplicate, null, "đã sở hữu role thì không trừ tiền lần hai");
	assert.equal((await ZiUser.findOne({ userID: "u1" })).coin, 400);
});

test("LocalDB: $or ngày/null/thiếu field và $elemMatch quest", async () => {
	const { ZiUser } = await makeUserModel();
	await ZiUser.save({
		_id: "u1",
		userID: "u1",
		coin: 100,
		lastDaily: null,
		dailyQuests: [
			{ id: "a", completed: true, claimed: true },
			{ id: "b", completed: true, claimed: false },
		],
	});
	const daily = await ZiUser.findOneAndUpdate(
		{
			userID: "u1",
			$or: [{ lastDaily: { $lte: new Date() } }, { lastDaily: null }, { lastDaily: { $exists: false } }],
		},
		{ $inc: { coin: 100 }, $set: { lastDaily: new Date() } },
		{ new: true },
	);
	assert.equal(daily.coin, 200);
	const quest = await ZiUser.findOne({
		userID: "u1",
		dailyQuests: { $elemMatch: { id: "b", completed: true, claimed: false } },
	});
	assert.ok(quest);
	const wrongQuest = await ZiUser.findOne({
		userID: "u1",
		dailyQuests: { $elemMatch: { id: "a", completed: true, claimed: false } },
	});
	assert.equal(wrongQuest, null, "điều kiện quest phải khớp cùng một phần tử");
});

test("LocalDB: $inc/$set đường dẫn lồng nhau, defaults, lean và save()", async () => {
	const { ZiUser } = await makeUserModel();
	await ZiUser.save({ _id: "u1", userID: "u1", coin: "760" });
	await ZiUser.updateOne(
		{ userID: "u1", coin: { $gte: 200 } },
		{ $inc: { "huntStats.common_Cat.count": 1 }, $set: { "huntStats.common_Cat.emoji": "🐱" } },
	);
	const user = await ZiUser.findOne({ userID: "u1" });
	assert.equal(user.huntStats.common_Cat.count, 1);
	assert.deepEqual(user.inventory, {});
	user.coin = 700;
	await user.save();
	assert.equal((await ZiUser.findOne({ userID: "u1" })).coin, 700);
	const lean = await ZiUser.find({ coin: { $gte: 200 } }, { userID: 1, coin: 1 }).lean();
	assert.deepEqual(lean, [{ userID: "u1", coin: 700, _id: "u1", id: "u1" }]);
});

test("LocalDB: hai update trừ tiền song song chỉ một lượt qua khi không đủ cho cả hai", async () => {
	const { ZiUser } = await makeUserModel();
	await ZiUser.save({ _id: "u1", userID: "u1", coin: 300 });
	const spend = () =>
		ZiUser.findOneAndUpdate({ userID: "u1", coin: { $gte: 200 } }, { $inc: { coin: -200 } }, { new: true });
	const results = await Promise.all([spend(), spend()]);
	assert.equal(results.filter(Boolean).length, 1);
	assert.equal((await ZiUser.findOne({ userID: "u1" })).coin, 100);
});

test("version 3.4.5 để auto update nhận bản vá", () => {
	const pkg = require("../package.json");
	assert.equal(pkg.version, "3.4.5");
	assert.equal(pkg.dependencies["@ziplayer/extension"], "1.0.1");
	assert.equal(pkg.dependencies.cloudflared, "^0.9.0");
});
