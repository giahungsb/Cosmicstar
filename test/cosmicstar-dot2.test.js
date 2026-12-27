// Cosmicstar v3.0 đợt 2: test shop/túi/đổi mảnh/xếp hạng/chốt tuần bằng
// DB giả trong bộ nhớ, mô phỏng startup/prismaDB.js: đường dẫn chấm
// (inventory.titles, huntStats.<key>.count), điều kiện $gte/$ne (kể cả
// trên mảng)/chứa-trong-mảng, update $set/$inc/$addToSet/$setOnInsert,
// projection và khóa ghi theo model. Không chạy bot thật.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { SHOP_ITEMS, getItem, normalizeInventory } = require("../utils/shopCatalog.js");
const { buyItem, equipItem, unequipItem } = require("../utils/shopCore.js");
const { shardsFor, planExchange, exchangeAnimals, parseSpec } = require("../utils/shardExchange.js");
const { rankUsers, rankInGuild, normalizeCategory } = require("../utils/leaderboardCore.js");
const { weekKey, previousWeekKey, settleWeekly, championTitle } = require("../utils/weekly.js");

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
		async findOne(filter, projection) {
			const doc = store.find((d) => matches(d, filter));
			if (!doc) return null;
			if (!projection) return clone(doc);
			const out = {};
			for (const field of Object.keys(projection)) if (doc[field] !== undefined) out[field] = clone(doc[field]);
			return out;
		},
		async find(filter = {}, projection) {
			return store
				.filter((d) => matches(d, filter))
				.map((doc) => {
					if (!projection) return clone(doc);
					const out = {};
					for (const field of Object.keys(projection)) if (doc[field] !== undefined) out[field] = clone(doc[field]);
					return out;
				});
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
					for (const [k, v] of Object.entries(filter)) if (!k.startsWith("$") && !k.includes(".") && !(v && typeof v === "object")) inserted[k] = v;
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

test("catalog: mã duy nhất, giá danh hiệu 2.000–100.000, có món mảnh + 2 mức nhẫn", () => {
	const codes = SHOP_ITEMS.map((i) => i.code);
	assert.equal(new Set(codes).size, codes.length);
	assert.ok(SHOP_ITEMS.length <= 25, "vừa một menu chọn của Discord");
	for (const item of SHOP_ITEMS.filter((i) => i.category === "title" && i.price)) {
		assert.ok(item.price >= 2000 && item.price <= 100000, item.code);
	}
	assert.ok(SHOP_ITEMS.filter((i) => i.shardPrice).length >= 3);
	assert.equal(SHOP_ITEMS.filter((i) => i.category === "ring").length, 2);
	assert.equal(getItem("khong-co"), null);
});

test("shop: mua danh hiệu trừ đúng Sao, vào túi và tự đeo", async () => {
	const db = makeDB([{ userID: "u1", coin: 5000, starShards: 0, inventory: {} }]);
	const res = await buyItem(db, "u1", "tho-san-sao-bang");
	assert.equal(res.ok, true);
	assert.equal(db._users[0].coin, 3000);
	assert.deepEqual(db._users[0].inventory.titles, ["tho-san-sao-bang"]);
	assert.equal(db._users[0].equippedTitle, "Thợ Săn Sao Băng");
});

test("shop: không đủ Sao/mảnh bị chặn, không trừ gì", async () => {
	const db = makeDB([{ userID: "u1", coin: 100, starShards: 5, inventory: {} }]);
	const poor = await buyItem(db, "u1", "vua-bau-troi-dem");
	assert.equal(poor.ok, false);
	assert.equal(poor.reason, "insufficient_coin");
	const poorShards = await buyItem(db, "u1", "ke-du-hanh-tinh-tu");
	assert.equal(poorShards.ok, false);
	assert.equal(poorShards.reason, "insufficient_shards");
	assert.equal(db._users[0].coin, 100);
	assert.equal(db._users[0].starShards, 5);
});

test("shop: mua bằng mảnh trừ mảnh, tự đeo màu; không mua trùng món độc nhất", async () => {
	const db = makeDB([{ userID: "u1", coin: 0, starShards: 100, inventory: {} }]);
	const res = await buyItem(db, "u1", "mau-cuc-quang");
	assert.equal(res.ok, true);
	assert.equal(db._users[0].starShards, 60);
	assert.equal(db._users[0].equippedColor, "#00FFC6");
	const again = await buyItem(db, "u1", "mau-cuc-quang");
	assert.equal(again.ok, false);
	assert.equal(again.reason, "already_owned");
	assert.equal(db._users[0].starShards, 60);
});

test("shop: bấm đôi cùng lúc chỉ trừ tiền một lần", async () => {
	const db = makeDB([{ userID: "u1", coin: 10000, inventory: {} }]);
	const [a, b] = await Promise.all([buyItem(db, "u1", "khung-trang-khuyet"), buyItem(db, "u1", "khung-trang-khuyet")]);
	assert.equal([a, b].filter((r) => r.ok).length, 1);
	assert.equal(db._users[0].coin, 10000 - 6000);
	assert.deepEqual(db._users[0].inventory.frames, ["khung-trang-khuyet"]);
	assert.equal(db._users[0].equippedFrame, "khung-trang-khuyet");
});

test("shop: nhẫn mua được nhiều chiếc, đếm tổng + theo mức", async () => {
	const db = makeDB([{ userID: "u1", coin: 100000, inventory: {} }]);
	assert.equal((await buyItem(db, "u1", "nhan-bac-anh-sao")).ok, true);
	assert.equal((await buyItem(db, "u1", "nhan-bac-anh-sao")).ok, true);
	assert.equal((await buyItem(db, "u1", "nhan-vang-thien-ha")).ok, true);
	const inv = normalizeInventory(db._users[0]);
	assert.equal(inv.rings, 3);
	assert.equal(inv.ringTiers["nhan-bac-anh-sao"], 2);
	assert.equal(inv.ringTiers["nhan-vang-thien-ha"], 1);
	assert.equal(db._users[0].coin, 100000 - 10000 - 10000 - 50000);
});

test("túi: đeo danh hiệu mốc điểm danh bằng tên không dấu, tháo được, món chưa có bị chặn", async () => {
	const db = makeDB([
		{
			userID: "u1",
			coin: 0,
			inventory: { titles: ["Ngôi Sao Bền Bỉ"], colors: ["mau-hong-sao-bang"], frames: [], badges: [], rings: 0 },
			equippedTitle: null,
		},
	]);
	const res = await equipItem(db, "u1", "ngoi sao ben bi");
	assert.equal(res.ok, true);
	assert.equal(db._users[0].equippedTitle, "Ngôi Sao Bền Bỉ");

	const color = await equipItem(db, "u1", "mau-hong-sao-bang");
	assert.equal(color.ok, true);
	assert.equal(db._users[0].equippedColor, "#FF6B9D");

	const notOwned = await equipItem(db, "u1", "vua-bau-troi-dem");
	assert.equal(notOwned.ok, false);
	assert.equal(notOwned.reason, "not_owned");

	const off = await unequipItem(db, "u1", "danhhieu");
	assert.equal(off.ok, true);
	assert.equal(db._users[0].equippedTitle, null);
});

test("đổi thú: tỉ lệ theo bậc, phần lẻ giữ lại", () => {
	assert.deepEqual(shardsFor("common", 25), { shards: 2, consumed: 20, kept: 5 });
	assert.deepEqual(shardsFor("uncommon", 9), { shards: 2, consumed: 8, kept: 1 });
	assert.deepEqual(shardsFor("rare", 3), { shards: 3, consumed: 3, kept: 0 });
	assert.deepEqual(shardsFor("mythical", 1), { shards: 40, consumed: 1, kept: 0 });
});

test("đổi thú theo loài: trừ đúng, cộng mảnh đúng, shiny giữ lại trước", async () => {
	const db = makeDB([
		{
			userID: "u1",
			starShards: 0,
			totalAnimals: 10,
			huntStats: { common_cat: { count: 10, shinyCount: 3 } },
		},
	]);
	// Đổi 7 con thường: đúng số thú không shiny, shiny còn nguyên.
	const res = await exchangeAnimals(db, "u1", { speciesQuery: "meo", amount: 7 });
	// 7 con Thường chưa đủ 10 con/1 mảnh nên bị chặn, không mất thú.
	assert.equal(res.ok, false);
	assert.equal(res.reason, "too_few");
	assert.equal(db._users[0].huntStats.common_cat.count, 10);

	db._users[0].huntStats.common_cat = { count: 30, shinyCount: 3 };
	db._users[0].totalAnimals = 30;
	const ok = await exchangeAnimals(db, "u1", { speciesQuery: "meo", amount: 25 });
	assert.equal(ok.ok, true);
	assert.equal(ok.plan.shards, 2);
	assert.equal(ok.plan.totalAnimals, 20); // chỉ trừ bội số của 10
	assert.equal(db._users[0].huntStats.common_cat.count, 10);
	assert.equal(db._users[0].huntStats.common_cat.shinyCount, 3); // shiny không bị trừ
	assert.equal(db._users[0].starShards, 2);
	assert.equal(db._users[0].totalAnimals, 10);
});

test("đổi thú: hết thú thường mới trừ shiny; không đủ thú bị chặn", async () => {
	const db = makeDB([
		{
			userID: "u1",
			starShards: 0,
			totalAnimals: 12,
			huntStats: { rare_lion: { count: 12, shinyCount: 5 } },
		},
	]);
	const tooMany = await exchangeAnimals(db, "u1", { speciesQuery: "su tu", amount: 20 });
	assert.equal(tooMany.ok, false);
	assert.equal(tooMany.reason, "not_enough");
	assert.equal(db._users[0].huntStats.rare_lion.count, 12);
	assert.equal(db._users[0].starShards, 0);

	// 7 thú thường + 2 shiny = 9 con Hiếm -> 9 mảnh, shiny còn 3.
	const planned = planExchange(db._users[0], { speciesQuery: "lion", amount: 9 });
	assert.equal(planned.ok, true);
	assert.equal(planned.plan.shinyAnimals, 2);
	assert.equal(planned.plan.needsConfirm, true);
	const res = await exchangeAnimals(db, "u1", { speciesQuery: "lion", amount: 9 });
	assert.equal(res.ok, true);
	assert.equal(db._users[0].huntStats.rare_lion.count, 3);
	assert.equal(db._users[0].huntStats.rare_lion.shinyCount, 3);
	assert.equal(db._users[0].starShards, 9);
});

test("đổi thú theo bậc: gom nhiều loài, trừ thú thường trước", async () => {
	const db = makeDB([
		{
			userID: "u1",
			starShards: 1,
			totalAnimals: 26,
			huntStats: {
				common_cat: { count: 15, shinyCount: 2 },
				common_dog: { count: 11, shinyCount: 0 },
			},
		},
	]);
	const res = await exchangeAnimals(db, "u1", { rarity: "common", amount: null });
	assert.equal(res.ok, true);
	assert.equal(res.plan.shards, 2); // 26 con -> 2 mảnh, trừ 20 con
	assert.equal(res.plan.totalAnimals, 20);
	assert.equal(db._users[0].starShards, 3);
	const remaining = db._users[0].huntStats.common_cat.count + db._users[0].huntStats.common_dog.count;
	assert.equal(remaining, 6);
	assert.equal(db._users[0].huntStats.common_cat.shinyCount, 2);
	assert.deepEqual(parseSpec(res.plan.spec), { rarity: "common", amount: null });
});

test("xếp hạng: đúng thứ tự, hạng bản thân, hạng trong server, tuần cũ không tính", () => {
	const users = [
		{ userID: "a", starPoints: 100, bestHuntStreak: 5, huntStreak: 2, huntStats: { common_cat: { count: 1 } }, totalAnimals: 1 },
		{ userID: "b", starPoints: 300, bestHuntStreak: 3, huntStreak: 9, huntStats: { common_cat: { count: 2 }, rare_lion: { count: 1 } }, totalAnimals: 3 },
		{ userID: "c", starPoints: 200, bestHuntStreak: 0, huntStreak: 0, huntStats: {}, totalAnimals: 0 },
	];
	const tinhtu = rankUsers(users, "tinhtu", { selfId: "c" });
	assert.deepEqual(
		tinhtu.top.map((r) => r.userID),
		["b", "c", "a"],
	);
	assert.equal(tinhtu.self.rank, 2);

	// Chuỗi: b lấy max(best 3, đang 9) = 9 đứng đầu.
	const chuoi = rankUsers(users, "chuoi", { selfId: "a" });
	assert.deepEqual(
		chuoi.top.map((r) => r.userID),
		["b", "a"],
	);
	assert.equal(chuoi.self.rank, 2);

	const suutap = rankUsers(users, "suutap", { selfId: "c" });
	assert.deepEqual(
		suutap.top.map((r) => r.userID),
		["b", "a"],
	);
	assert.equal(suutap.self, null); // chưa có loài nào

	const inGuild = rankInGuild(users, "tinhtu", ["a", "c"], { selfId: "a" });
	assert.deepEqual(
		inGuild.top.map((r) => r.userID),
		["c", "a"],
	);
	assert.equal(inGuild.self.rank, 2);

	// Đua tuần: weeklyStats tuần cũ bị loại, đúng tuần mới tính.
	const now = new Date("2026-12-28T03:00:00.000Z"); // thứ Hai 28/12/2026 10:00 VN
	const thisWeek = weekKey(now);
	const weeklyUsers = [
		{ userID: "a", weeklyStats: { weekKey: thisWeek, hunts: 10, starPoints: 50 } },
		{ userID: "b", weeklyStats: { weekKey: "2026-12-21", hunts: 99, starPoints: 999 } },
		{ userID: "c", weeklyStats: { weekKey: thisWeek, hunts: 10, starPoints: 80 } },
	];
	const tuan = rankUsers(weeklyUsers, "tuan", { selfId: "b", now });
	assert.deepEqual(
		tuan.top.map((r) => r.userID),
		["c", "a"], // hòa số lần săn, Tinh Tú tuần cao hơn đứng trước
	);
	assert.equal(tuan.self, null);

	assert.equal(normalizeCategory("tinh tu"), "tinhtu");
	assert.equal(normalizeCategory("không rõ"), "capdo");
});

test("weekKey: tuần bắt đầu thứ Hai giờ VN", () => {
	// Chủ nhật 27/12/2026 10:00 VN thuộc tuần bắt đầu thứ Hai 21/12.
	assert.equal(weekKey(new Date("2026-12-27T03:00:00.000Z")), "2026-12-21");
	// Thứ Hai 28/12/2026 00:30 VN = 27/12 17:30 UTC đã sang tuần mới.
	assert.equal(weekKey(new Date("2026-12-27T17:30:00.000Z")), "2026-12-28");
	assert.equal(previousWeekKey(new Date("2026-12-28T03:00:00.000Z")), "2026-12-21");
});

test("chốt tuần: top 3 nhận hộp/danh hiệu, gọi 2 lần chỉ trao 1 lần", async () => {
	const prevWeek = "2026-12-21";
	const users = [
		{ userID: "a", lootboxes: 0, claimedEvents: [], inventory: {}, weeklyStats: { weekKey: prevWeek, hunts: 50, starPoints: 100 } },
		{ userID: "b", lootboxes: 1, claimedEvents: [], inventory: {}, weeklyStats: { weekKey: prevWeek, hunts: 40, starPoints: 900 } },
		{ userID: "c", lootboxes: 0, claimedEvents: [], inventory: {}, weeklyStats: { weekKey: prevWeek, hunts: 30, starPoints: 10 } },
		{ userID: "d", lootboxes: 0, claimedEvents: [], inventory: {}, weeklyStats: { weekKey: prevWeek, hunts: 20, starPoints: 10 } },
		{ userID: "e", lootboxes: 0, claimedEvents: [], inventory: {}, weeklyStats: { weekKey: "2026-12-28", hunts: 999, starPoints: 999 } },
	];
	const db = makeDB(users, []);
	const monday = new Date("2026-12-28T03:00:00.000Z");

	const first = await settleWeekly(db, monday);
	assert.equal(first.ok, true);
	assert.equal(first.alreadySettled, false);
	assert.deepEqual(
		first.winners.map((w) => w.userID),
		["a", "b", "c"],
	);
	assert.equal(db._users[0].lootboxes, 2); // top 1: 2 hộp
	assert.deepEqual(db._users[0].inventory.titles, [championTitle(prevWeek)]);
	assert.equal(db._users[1].lootboxes, 1 + 1); // top 2: 1 hộp
	assert.equal(db._users[2].lootboxes, 1); // top 3: 1 hộp
	assert.equal(db._users[3].lootboxes, 0); // hạng 4 không có
	assert.equal(db._users[4].lootboxes, 0); // số liệu tuần mới không tính cho tuần trước
	assert.equal(db._data.length, 1);
	assert.equal(JSON.parse(db._data[0].value).status, "settled");

	const second = await settleWeekly(db, monday);
	assert.equal(second.alreadySettled, true);
	assert.equal(db._users[0].lootboxes, 2);
	assert.equal(db._users[1].lootboxes, 2);

	// Gọi song song cũng không trao đôi.
	const [x, y] = await Promise.all([settleWeekly(db, monday), settleWeekly(db, monday)]);
	assert.ok(x.alreadySettled && y.alreadySettled);
	assert.equal(db._users[0].lootboxes, 2);
});

test("chốt tuần: sập giữa chừng (pending) thì trao tiếp đúng ảnh chụp, không trao đôi người đã nhận", async () => {
	const prevWeek = "2026-12-21";
	const db = makeDB(
		[
			// a đã nhận rồi trước khi sập; weeklyStats của a đã bị tuần mới ghi đè.
			{
				userID: "a",
				lootboxes: 2,
				claimedEvents: [`weekly_reward:${prevWeek}`],
				inventory: { titles: [championTitle(prevWeek)] },
				weeklyStats: { weekKey: "2026-12-28", hunts: 5, starPoints: 5 },
			},
			{ userID: "b", lootboxes: 0, claimedEvents: [], inventory: {}, weeklyStats: { weekKey: prevWeek, hunts: 40, starPoints: 10 } },
		],
		[
			{
				type: "weekly_settlement",
				key: prevWeek,
				value: JSON.stringify({
					status: "pending",
					weekKey: prevWeek,
					winners: [
						{ userID: "a", hunts: 50, starPoints: 100, rank: 1 },
						{ userID: "b", hunts: 40, starPoints: 10, rank: 2 },
					],
				}),
			},
		],
	);
	const res = await settleWeekly(db, new Date("2026-12-28T03:00:00.000Z"));
	assert.equal(res.ok, true);
	assert.equal(db._users[0].lootboxes, 2); // không cộng lại
	assert.equal(db._users[1].lootboxes, 1); // trao nốt cho b
	assert.equal(JSON.parse(db._data[0].value).status, "settled");
});

test("chốt tuần: không có ZiData (LocalDB) thì bỏ qua êm, tuần trống vẫn ghi dấu đã chốt", async () => {
	const noData = { ZiUser: makeModel([]) };
	assert.deepEqual(await settleWeekly(noData, new Date()), { ok: false, reason: "no_db" });

	const db = makeDB([{ userID: "a", lootboxes: 0, claimedEvents: [], weeklyStats: {} }], []);
	const res = await settleWeekly(db, new Date("2026-12-28T03:00:00.000Z"));
	assert.equal(res.ok, true);
	assert.equal(res.winners.length, 0);
	const again = await settleWeekly(db, new Date("2026-12-28T04:00:00.000Z"));
	assert.equal(again.alreadySettled, true);
});
