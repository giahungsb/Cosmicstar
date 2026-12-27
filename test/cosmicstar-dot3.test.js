// Cosmicstar v3.0 đợt 3: test thú cưng đồng hành, kết duyên, xổ số,
// trade bằng DB giả trong bộ nhớ (mẫu đợt 2: đường dẫn chấm, điều kiện
// $gte/$lte/$ne/$exists/chứa-trong-mảng, update $set/$inc/$addToSet/
// $setOnInsert, khóa ghi theo model). Không chạy bot thật.
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");

const {
	sanitizeCompanionName,
	companionStatus,
	chooseCompanion,
	renameCompanion,
	releaseCompanion,
	feedCompanion,
	playCompanion,
	FEED_COST,
} = require("../utils/companionCore.js");
const { validateProposal, acceptMarriage, divorce, bestRing } = require("../utils/marriageCore.js");
const { claimDaily, PARTNER_DAILY_BONUS } = require("../utils/dailyStreak.js");
const {
	buyTickets,
	drawLottery,
	drawDueLotteries,
	getLotteryView,
	buyingDateKey,
	drawTimeFor,
	pickWinner,
	prizeForPot,
	TICKET_PRICE,
	MAX_TICKETS_PER_DAY,
} = require("../utils/lotteryCore.js");
const trade = require("../utils/tradeCore.js");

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
					for (const [k, v] of Object.entries(filter))
						if (!k.startsWith("$") && !k.includes(".") && !(v && typeof v === "object")) inserted[k] = v;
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
const NOW = new Date("2026-12-27T03:00:00.000Z"); // 10:00 giờ VN

beforeEach(() => trade._resetForTests());

// ---------- Thú cưng đồng hành ----------

test("thucung: lọc tên (mention/ký tự điều khiển/độ dài)", () => {
	assert.equal(sanitizeCompanionName("  Mít   Nhỏ "), "Mít Nhỏ");
	assert.equal(sanitizeCompanionName("<@123456> @everyone Bông"), "＠everyone Bông");
	assert.equal(sanitizeCompanionName("A\u0000B\u001fC"), "A B C");
	assert.equal([...sanitizeCompanionName("x".repeat(40))].length, 24);
	assert.equal(sanitizeCompanionName("   "), null);
});

test("thucung: chọn loài đang có, loài chưa có bị chặn", async () => {
	const db = makeDB([{ userID: "u1", coin: 1000, huntStats: { common_cat: { count: 2, shinyCount: 1 } }, companion: null }]);
	const notOwned = await chooseCompanion(db, "u1", "lion", "Vua", NOW);
	assert.equal(notOwned.ok, false);
	assert.equal(notOwned.reason, "not_owned");

	const res = await chooseCompanion(db, "u1", "meo", "Mít", NOW);
	assert.equal(res.ok, true);
	assert.equal(res.companion.speciesKey, "common_cat");
	assert.equal(res.companion.name, "Mít");
	assert.equal(res.companion.affection, 0);
	assert.equal(companionStatus(db._users[0]).state, "active");
});

test("thucung: cho ăn tốn Sao + thân thiết + cooldown 1h, bấm đôi chỉ tính một lần", async () => {
	const db = makeDB([{ userID: "u1", coin: 1000, huntStats: { common_cat: { count: 1 } }, companion: null }]);
	await chooseCompanion(db, "u1", "meo", "Mít", NOW);

	const [a, b] = await Promise.all([feedCompanion(db, "u1", NOW), feedCompanion(db, "u1", NOW)]);
	assert.equal([a, b].filter((r) => r.ok).length, 1);
	assert.equal(db._users[0].coin, 1000 - FEED_COST);
	assert.equal(db._users[0].companion.affection, 3);

	const tooSoon = await feedCompanion(db, "u1", new Date(NOW.getTime() + 30 * 60 * 1000));
	assert.equal(tooSoon.ok, false);
	assert.equal(tooSoon.reason, "cooldown");
	assert.ok(tooSoon.waitMs > 0);

	const later = await feedCompanion(db, "u1", new Date(NOW.getTime() + HOUR));
	assert.equal(later.ok, true);
	assert.equal(db._users[0].companion.affection, 6);
	assert.equal(db._users[0].coin, 1000 - FEED_COST * 2);
});

test("thucung: chơi miễn phí +2 thân thiết, hết Sao thì cho ăn bị chặn", async () => {
	const db = makeDB([{ userID: "u1", coin: 10, huntStats: { common_dog: { count: 1 } }, companion: null }]);
	await chooseCompanion(db, "u1", "cho", "Vàng", NOW);
	const played = await playCompanion(db, "u1", NOW);
	assert.equal(played.ok, true);
	assert.equal(played.gain, 2);
	assert.equal(db._users[0].coin, 10);
	const fed = await feedCompanion(db, "u1", NOW);
	assert.equal(fed.ok, false);
	assert.equal(fed.reason, "insufficient_coin");
	assert.equal(db._users[0].companion.affection, 2);
});

test("thucung: đổi tên giữ thân thiết; đổi loài phải xác nhận reset", async () => {
	const db = makeDB([
		{ userID: "u1", coin: 1000, huntStats: { common_cat: { count: 1 }, common_dog: { count: 1 } }, companion: null },
	]);
	await chooseCompanion(db, "u1", "meo", "Mít", NOW);
	await playCompanion(db, "u1", NOW);

	const renamed = await renameCompanion(db, "u1", "Bông");
	assert.equal(renamed.ok, true);
	assert.equal(db._users[0].companion.name, "Bông");
	assert.equal(db._users[0].companion.affection, 2);

	const needConfirm = await chooseCompanion(db, "u1", "cho", "Vàng", NOW);
	assert.equal(needConfirm.ok, false);
	assert.equal(needConfirm.reason, "needs_confirm_reset");
	assert.equal(db._users[0].companion.speciesKey, "common_cat");

	const changed = await chooseCompanion(db, "u1", "cho", "Vàng", NOW, { forceReset: true });
	assert.equal(changed.ok, true);
	assert.equal(db._users[0].companion.speciesKey, "common_dog");
	assert.equal(db._users[0].companion.affection, 0);
});

test("thucung: loài bị bán hết thì báo rời vườn, không crash, chọn lại được; thả được", async () => {
	const db = makeDB([
		{ userID: "u1", coin: 1000, huntStats: { common_cat: { count: 1 }, common_dog: { count: 1 } }, companion: null },
	]);
	await chooseCompanion(db, "u1", "meo", "Mít", NOW);
	db._users[0].huntStats.common_cat.count = 0; // bán/tặng hết mèo
	assert.equal(companionStatus(db._users[0]).state, "left");
	const fed = await feedCompanion(db, "u1", NOW);
	assert.equal(fed.ok, false);
	assert.equal(fed.reason, "left_garden");

	const rechoose = await chooseCompanion(db, "u1", "cho", "Vàng", NOW, { forceReset: true });
	assert.equal(rechoose.ok, true);
	const released = await releaseCompanion(db, "u1");
	assert.equal(released.ok, true);
	assert.equal(db._users[0].companion, null);
	assert.equal(companionStatus(db._users[0]).state, "none");
});

// ---------- Kết duyên ----------

function ringUser(userID, extra = {}) {
	return {
		userID,
		coin: 0,
		inventory: { titles: [], colors: [], frames: [], badges: [], rings: 0, ringTiers: {} },
		partnerID: null,
		partnerSince: null,
		...extra,
	};
}

test("ketduyen: thiếu nhẫn / tự kết / đã có cặp đều bị chặn", async () => {
	const db = makeDB([
		ringUser("a"),
		ringUser("b"),
		ringUser("c", { partnerID: "d", inventory: { rings: 1, ringTiers: { "nhan-bac-anh-sao": 1 } } }),
	]);
	assert.equal((await validateProposal(db, "a", "a")).reason, "self");
	assert.equal((await validateProposal(db, "a", "b")).reason, "no_ring");
	assert.equal((await validateProposal(db, "c", "b")).reason, "proposer_has_partner");
	db._users[0].inventory = { rings: 1, ringTiers: { "nhan-bac-anh-sao": 1 } };
	assert.equal((await validateProposal(db, "a", "c")).reason, "target_has_partner");
	assert.equal((await validateProposal(db, "a", "b")).ok, true);
});

test("ketduyen: chấp nhận trừ nhẫn mức cao nhất, ghi partner cả hai; ly hôn xóa cả hai, không hoàn nhẫn", async () => {
	const db = makeDB([
		ringUser("a", { inventory: { rings: 2, ringTiers: { "nhan-bac-anh-sao": 1, "nhan-vang-thien-ha": 1 } } }),
		ringUser("b"),
	]);
	assert.equal(bestRing(db._users[0]).code, "nhan-vang-thien-ha");

	const res = await acceptMarriage(db, "a", "b", NOW, { ringCode: "nhan-vang-thien-ha" });
	assert.equal(res.ok, true);
	assert.equal(db._users[0].inventory.rings, 1);
	assert.equal(db._users[0].inventory.ringTiers["nhan-vang-thien-ha"], 0);
	assert.equal(db._users[0].inventory.ringTiers["nhan-bac-anh-sao"], 1);
	assert.equal(db._users[0].partnerID, "b");
	assert.equal(db._users[1].partnerID, "a");
	assert.ok(db._users[0].partnerSince && db._users[1].partnerSince);

	// Chấp nhận lại / cầu hôn người khác đều bị chặn, nhẫn còn nguyên.
	assert.equal((await acceptMarriage(db, "a", "b", NOW)).ok, false);
	assert.equal(db._users[0].inventory.rings, 1);

	const divorced = await divorce(db, "b"); // một phía là đủ
	assert.equal(divorced.ok, true);
	assert.equal(db._users[0].partnerID, null);
	assert.equal(db._users[1].partnerID, null);
	assert.equal(db._users[0].inventory.rings, 1); // không hoàn nhẫn
	assert.equal((await divorce(db, "b")).reason, "no_partner");
});

test("ketduyen: bước ghi phía kia thất bại thì hoàn nhẫn + xóa partner (rollback)", async () => {
	const db = makeDB([ringUser("a", { inventory: { rings: 1, ringTiers: { "nhan-bac-anh-sao": 1 } } }), ringUser("b")]);
	const original = db.ZiUser.findOneAndUpdate.bind(db.ZiUser);
	let sabotaged = false;
	db.ZiUser.findOneAndUpdate = async (filter, update, options) => {
		// Giả lập: đúng lúc ghi partner cho b thì b vừa kết duyên với người khác.
		if (!sabotaged && filter.userID === "b" && update.$set?.partnerID === "a") {
			sabotaged = true;
			db._users[1].partnerID = "nguoi-khac";
			return null;
		}
		return original(filter, update, options);
	};
	const res = await acceptMarriage(db, "a", "b", NOW, { ringCode: "nhan-bac-anh-sao" });
	assert.equal(res.ok, false);
	assert.equal(res.reason, "target_has_partner");
	assert.equal(res.rolledBack, true);
	assert.equal(db._users[0].partnerID, null);
	assert.equal(db._users[0].inventory.rings, 1);
	assert.equal(db._users[0].inventory.ringTiers["nhan-bac-anh-sao"], 1);
});

test("daily: có partner được +25 Sao, độc thân thì không (test đợt 1 vẫn nguyên số)", async () => {
	assert.equal(PARTNER_DAILY_BONUS, 25);
	const coupled = makeDB([{ userID: "a", level: 1, coin: 0, partnerID: "b", dailyStreak: 0 }]);
	const res = await claimDaily(coupled, "a", NOW);
	assert.equal(res.ok, true);
	assert.equal(res.partnerBonus, 25);
	assert.equal(res.totalReward, 500 + 50 + 10 + 25);
	assert.equal(coupled._users[0].coin, 585);

	const single = makeDB([{ userID: "a", level: 1, coin: 0, partnerID: null, dailyStreak: 0 }]);
	const res2 = await claimDaily(single, "a", NOW);
	assert.equal(res2.partnerBonus, 0);
	assert.equal(res2.totalReward, 500 + 50 + 10);
});

// ---------- Xổ số ----------

test("xoso: ngày bán vé theo giờ VN, mua sau 20:00 tính ngày mai", async () => {
	assert.equal(buyingDateKey(new Date("2026-12-27T12:59:00.000Z")), "2026-12-27"); // 19:59 VN
	assert.equal(buyingDateKey(new Date("2026-12-27T13:00:00.000Z")), "2026-12-28"); // 20:00 VN
	assert.equal(drawTimeFor("2026-12-27").toISOString(), "2026-12-27T13:00:00.000Z");

	const db = makeDB([{ userID: "a", coin: 10000 }]);
	const before = await buyTickets(db, "a", 2, new Date("2026-12-27T12:59:00.000Z"));
	assert.equal(before.date, "2026-12-27");
	const after = await buyTickets(db, "a", 3, new Date("2026-12-27T13:30:00.000Z"));
	assert.equal(after.date, "2026-12-28");
	assert.equal(db._users[0].coin, 10000 - 5 * TICKET_PRICE);
});

test("xoso: trần 20 vé/ngày, thiếu Sao bị chặn, quỹ cộng đúng", async () => {
	const db = makeDB([
		{ userID: "a", coin: 100000 },
		{ userID: "b", coin: 150 },
	]);
	const first = await buyTickets(db, "a", 15, NOW);
	assert.equal(first.ok, true);
	assert.equal(first.state.pot, 1500);
	const overCap = await buyTickets(db, "a", 6, NOW);
	assert.equal(overCap.ok, false);
	assert.equal(overCap.reason, "cap_reached");
	assert.equal(overCap.remaining, MAX_TICKETS_PER_DAY - 15);
	const toCap = await buyTickets(db, "a", 5, NOW);
	assert.equal(toCap.ok, true);
	assert.equal(toCap.mine, 20);
	assert.equal((await buyTickets(db, "a", 1, NOW)).reason, "cap_reached");

	const poor = await buyTickets(db, "b", 2, NOW);
	assert.equal(poor.ok, false);
	assert.equal(poor.reason, "insufficient_coin");
	assert.equal(db._users[1].coin, 150);

	const view = await getLotteryView(db, "a", NOW);
	assert.equal(view.myTickets, 20);
	assert.equal(view.state.pot, 2000);
	assert.equal(view.lastResult, null);
});

test("xoso: ghi quỹ lỗi thì hoàn Sao", async () => {
	const db = makeDB([{ userID: "a", coin: 1000 }]);
	const original = db.ZiData.findOneAndUpdate.bind(db.ZiData);
	let failOnce = true;
	db.ZiData.findOneAndUpdate = async (...args) => {
		if (failOnce) {
			failOnce = false;
			throw new Error("ZiData down");
		}
		return original(...args);
	};
	const res = await buyTickets(db, "a", 5, NOW);
	assert.equal(res.ok, false);
	assert.equal(res.reason, "db_error");
	assert.equal(res.refunded, true);
	assert.equal(db._users[0].coin, 1000);
});

test("xoso: xổ theo trọng số vé, trúng 95% quỹ, xổ lại không cộng đôi", async () => {
	assert.equal(prizeForPot(2000), 1900);
	assert.equal(pickWinner({ a: 1, b: 3 }, () => 0), "a");
	assert.equal(pickWinner({ a: 1, b: 3 }, () => 0.99), "b");
	assert.equal(pickWinner({}, () => 0), null);

	const db = makeDB([
		{ userID: "a", coin: 10000, claimedEvents: [] },
		{ userID: "b", coin: 10000, claimedEvents: [] },
	]);
	await buyTickets(db, "a", 5, NOW); // 500
	await buyTickets(db, "b", 15, NOW); // 1500, quỹ 2000
	const drawAt = new Date("2026-12-27T13:00:00.000Z");
	// rng 0.5 -> vé thứ 10/20 thuộc b (a giữ 5 vé đầu theo thứ tự userID)
	const res = await drawLottery(db, "2026-12-27", drawAt, () => 0.5);
	assert.equal(res.ok, true);
	assert.equal(res.winnerID, "b");
	assert.equal(res.prize, 1900);
	assert.equal(db._users[1].coin, 10000 - 1500 + 1900);
	assert.deepEqual(db._users[1].claimedEvents, ["lottery_reward:2026-12-27"]);
	const state = JSON.parse(db._data[0].value);
	assert.equal(state.drawn, true);
	assert.equal(state.paid, true);

	const again = await drawLottery(db, "2026-12-27", drawAt, () => 0);
	assert.equal(again.alreadyDrawn, true);
	assert.equal(again.winnerID, "b");
	assert.equal(db._users[1].coin, 10000 - 1500 + 1900); // không cộng đôi
	assert.equal(db._users[0].coin, 10000 - 500);
});

test("xoso: chưa tới giờ không xổ; kỳ trống bỏ qua; xổ bù kỳ hôm qua khi khởi động", async () => {
	const db = makeDB([{ userID: "a", coin: 10000, claimedEvents: [] }]);
	await buyTickets(db, "a", 10, NOW); // kỳ 2026-12-27
	const early = await drawLottery(db, "2026-12-27", NOW, () => 0);
	assert.equal(early.ok, false);
	assert.equal(early.reason, "not_due");

	// Bot tắt qua giờ xổ, sáng hôm sau mới chạy: xổ bù kỳ 27/12.
	const nextMorning = new Date("2026-12-28T02:00:00.000Z"); // 09:00 VN 28/12
	const due = await drawDueLotteries(db, nextMorning, () => 0);
	assert.equal(due.ok, true);
	assert.equal(due.results.length, 1);
	assert.equal(due.results[0].winnerID, "a");
	assert.equal(db._users[0].coin, 10000 - 1000 + 950);

	// Chạy lại không xổ nữa; kỳ không ai mua thì bỏ qua êm.
	const dueAgain = await drawDueLotteries(db, nextMorning, () => 0);
	assert.equal(dueAgain.results.length, 0);
	const empty = await drawLottery(db, "2026-12-26", nextMorning, () => 0);
	assert.equal(empty.ok, true);
	assert.equal(empty.skipped, true);
});

// ---------- Trade ----------

function tradeDB() {
	return makeDB([
		{ userID: "a", coin: 1000, totalAnimals: 5, huntStats: { common_cat: { count: 5, shinyCount: 1 } } },
		{ userID: "b", coin: 500, totalAnimals: 3, huntStats: { common_dog: { count: 3, shinyCount: 0 } } },
	]);
}

test("trade: chốt thành công chuyển đúng thú thường + Sao, shiny ở lại", async () => {
	const db = tradeDB();
	const { session } = trade.createSession("a", "b");
	assert.equal(trade.createSession("a", "c").reason, "already_in_trade");

	assert.equal(trade.addAnimal(session.id, "a", "meo", 2, db._users[0]).ok, true);
	assert.equal(trade.setCoin(session.id, "a", 100, db._users[0]).ok, true);
	assert.equal(trade.addAnimal(session.id, "b", "cho", 1, db._users[1]).ok, true);
	assert.equal(trade.setCoin(session.id, "b", 50, db._users[1]).ok, true);

	const waiting = await trade.confirmTrade(db, session.id, "a");
	assert.equal(waiting.waiting, true);
	const done = await trade.confirmTrade(db, session.id, "b");
	assert.equal(done.ok, true);
	assert.equal(done.executed, true);

	const [a, b] = db._users;
	assert.equal(a.coin, 1000 - 100 + 50);
	assert.equal(b.coin, 500 - 50 + 100);
	assert.equal(a.huntStats.common_cat.count, 3);
	assert.equal(a.huntStats.common_cat.shinyCount, 1); // shiny không chuyển
	assert.equal(b.huntStats.common_cat.count, 2);
	assert.equal(b.huntStats.common_cat.shinyCount || 0, 0);
	assert.equal(a.huntStats.common_dog.count, 1);
	assert.equal(b.huntStats.common_dog.count, 2);
	assert.equal(a.totalAnimals, 5 - 2 + 1);
	assert.equal(b.totalAnimals, 3 - 1 + 2);
	// Phiên xong thì mở phiên mới được.
	assert.equal(trade.createSession("a", "b").ok, true);
});

test("trade: đổi bàn reset xác nhận của cả hai", async () => {
	const db = tradeDB();
	const { session } = trade.createSession("a", "b");
	trade.addAnimal(session.id, "a", "meo", 1, db._users[0]);
	await trade.confirmTrade(db, session.id, "a");
	assert.equal(session.confirmed.a, true);
	trade.setCoin(session.id, "b", 10, db._users[1]);
	assert.equal(session.confirmed.a, false);
	assert.equal(session.confirmed.b, false);
	// b xác nhận trước, a chưa xác nhận lại thì chưa chốt.
	const waiting = await trade.confirmTrade(db, session.id, "b");
	assert.equal(waiting.waiting, true);
	assert.equal(db._users[0].huntStats.common_cat.count, 5);
});

test("trade: thiếu thú lúc chốt (đã bán bớt) thì chặn, không ai mất gì, phiên mở lại", async () => {
	const db = tradeDB();
	const { session } = trade.createSession("a", "b");
	trade.addAnimal(session.id, "a", "meo", 4, db._users[0]); // 4 thường + 1 shiny
	trade.setCoin(session.id, "b", 100, db._users[1]);
	// a bán bớt 1 con mèo thường ở nơi khác trước khi chốt:
	// còn 3 thường + 1 shiny, bàn cần 4 thường.
	db._users[0].huntStats.common_cat.count = 4;
	db._users[0].totalAnimals = 4;

	await trade.confirmTrade(db, session.id, "a");
	const res = await trade.confirmTrade(db, session.id, "b");
	assert.equal(res.ok, false);
	assert.equal(res.reason, "shiny_not_tradable"); // cần 4 thường, còn 3 thường + 1 shiny
	assert.equal(res.who, "a");
	assert.equal(session.status, "open");
	assert.equal(session.confirmed.a, false);
	assert.equal(db._users[0].coin, 1000);
	assert.equal(db._users[1].coin, 500);
	assert.equal(db._users[0].huntStats.common_cat.count, 4);
	assert.equal(db._users[1].huntStats.common_cat, undefined);
});

test("trade: đặt bàn dính shiny bị báo rõ ngay từ đầu", () => {
	const db = tradeDB();
	const { session } = trade.createSession("a", "b");
	const res = trade.addAnimal(session.id, "a", "meo", 5, db._users[0]); // 4 thường + 1 shiny
	assert.equal(res.ok, false);
	assert.equal(res.reason, "shiny_not_tradable");
	assert.equal(res.haveNormal, 4);
	assert.equal(res.shinyCount, 1);
	const tooMany = trade.addAnimal(session.id, "a", "meo", 99, db._users[0]);
	assert.equal(tooMany.reason, "not_enough_animals");
});

test("trade: hủy và hết hạn không mất gì; bàn trống không chốt được", async () => {
	const db = tradeDB();
	const first = trade.createSession("a", "b").session;
	trade.addAnimal(first.id, "a", "meo", 2, db._users[0]);
	trade.setCoin(first.id, "b", 100, db._users[1]);
	assert.equal(trade.cancelSession(first.id, "b").ok, true);
	assert.equal(db._users[0].huntStats.common_cat.count, 5);
	assert.equal(db._users[1].coin, 500);

	const t0 = Date.now();
	const second = trade.createSession("a", "b", t0).session;
	trade.addAnimal(second.id, "a", "meo", 1, db._users[0]);
	const expired = await trade.confirmTrade(db, second.id, "a", t0 + trade.TRADE_TTL_MS + 1);
	assert.equal(expired.ok, false);
	assert.equal(expired.reason, "expired");
	assert.equal(db._users[0].huntStats.common_cat.count, 5);
	assert.equal(trade.createSession("a", "b").ok, true); // hết hạn thì mở mới được
	trade._resetForTests();

	const third = trade.createSession("a", "b").session;
	await trade.confirmTrade(db, third.id, "a");
	const empty = await trade.confirmTrade(db, third.id, "b");
	assert.equal(empty.ok, false);
	assert.equal(empty.reason, "empty_trade");
	assert.equal(third.status, "open");
});

test("trade: bấm xác nhận đôi/lặp không nhân đôi", async () => {
	const db = tradeDB();
	const { session } = trade.createSession("a", "b");
	trade.addAnimal(session.id, "a", "meo", 2, db._users[0]);
	trade.setCoin(session.id, "b", 200, db._users[1]);
	await trade.confirmTrade(db, session.id, "a");

	const results = await Promise.all([
		trade.confirmTrade(db, session.id, "b"),
		trade.confirmTrade(db, session.id, "b"),
		trade.confirmTrade(db, session.id, "a"),
	]);
	assert.equal(results.filter((r) => r.executed).length, 1);
	assert.equal(db._users[0].coin, 1200);
	assert.equal(db._users[1].coin, 300);
	assert.equal(db._users[0].huntStats.common_cat.count, 3);
	assert.equal(db._users[1].huntStats.common_cat.count, 2);

	// Bấm lại sau khi xong cũng không chạy lại.
	const again = await trade.confirmTrade(db, session.id, "b");
	assert.equal(again.ok, false);
	assert.equal(db._users[0].coin, 1200);
});

test("trade: người ngoài phiên không đặt bàn/xác nhận được", async () => {
	const db = tradeDB();
	const { session } = trade.createSession("a", "b");
	assert.equal(trade.addAnimal(session.id, "c", "meo", 1).reason, "not_participant");
	assert.equal(trade.setCoin(session.id, "c", 10).reason, "not_participant");
	assert.equal((await trade.confirmTrade(db, session.id, "c")).reason, "not_participant");
	assert.equal(trade.cancelSession(session.id, "c").reason, "not_participant");
});
