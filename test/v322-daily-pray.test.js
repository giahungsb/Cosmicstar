// Cosmicstar v3.2.2: nút Điểm danh/Cầu may từ homnay báo "đã điểm danh
// rồi, quay lại sau 24 giờ 0 phút" / "vừa cầu xong" không hiện thời gian.
// DB giả ở đây mô phỏng backend lưu ngày dạng chuỗi ISO với matcher
// KHÔNG ép kiểu (chuỗi <= Date luôn false) như LocalDB JSON — đúng bệnh
// thật. claimDaily/pray phải tự đọc lại và nhận thưởng thay vì chặn oan.
const { test } = require("node:test");
const assert = require("node:assert/strict");

// Stub discord.js/zihooks (repo không có node_modules khi test stub).
const Module = require("node:module");
const useHooks = new Map();
class EmbedBuilder {
	constructor() {
		this.data = { fields: [] };
	}
	setTitle(v) { this.data.title = v; return this; }
	setColor() { return this; }
	setDescription(v) { this.data.description = v; return this; }
	addFields(...fields) { this.data.fields.push(...fields.flat()); return this; }
	setThumbnail() { return this; }
	setFooter() { return this; }
	setTimestamp() { return this; }
}
const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "zihooks") return { useHooks };
	if (request === "discord.js") return { EmbedBuilder };
	return originalLoad.call(this, request, ...args);
};

const { claimDaily, dailyResetWaitMs } = require("../utils/dailyStreak.js");
const { waitText } = require("../utils/todayChecklist.js");
const dailyCommand = require("../commands/utility/daily.js");
const prayCommand = require("../commands/games/pray.js");
const { makeTodayButton } = require("../utils/todayButtons.js");

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-12-28T04:49:00+07:00");

function clone(v) {
	return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

// Matcher cố ý giống lớp DB thật trước v3.2.2: không ép kiểu ngày.
function matchValue(actual, expected) {
	if (expected && typeof expected === "object" && !(expected instanceof Date) && !Array.isArray(expected)) {
		return Object.entries(expected).every(([op, val]) => {
			switch (op) {
				case "$lt":
					return actual < val;
				case "$lte":
					return actual <= val;
				case "$exists":
					return val ? actual !== undefined : actual === undefined;
				case "$ne":
					return actual !== val;
				default:
					return false;
			}
		});
	}
	return actual === expected;
}

function matches(doc, filter) {
	return Object.entries(filter).every(([key, expected]) => {
		if (key === "$or") return expected.some((f) => matches(doc, f));
		return matchValue(doc[key], expected);
	});
}

function applyUpdate(doc, update, isInsert) {
	for (const [op, fields] of Object.entries(update)) {
		if (op === "$setOnInsert" && !isInsert) continue;
		for (const [field, value] of Object.entries(fields)) {
			if (op === "$set" || op === "$setOnInsert") doc[field] = clone(value instanceof Date ? value.toISOString() : value);
			else if (op === "$inc") doc[field] = (doc[field] || 0) + value;
		}
	}
}

function makeDB(users) {
	const docs = users.map(clone);
	return {
		_users: docs,
		ZiUser: {
			async findOne(filter) {
				const doc = docs.find((d) => matches(d, filter));
				return doc ? clone(doc) : null;
			},
			async create(data) {
				const doc = clone(data);
				docs.push(doc);
				return clone(doc);
			},
			async updateOne(filter, update) {
				const doc = docs.find((d) => matches(d, filter));
				if (doc) applyUpdate(doc, update, false);
				return { modifiedCount: doc ? 1 : 0 };
			},
			async findOneAndUpdate(filter, update, options = {}) {
				let doc = docs.find((d) => matches(d, filter));
				if (!doc && options.upsert) {
					doc = {};
					applyUpdate(doc, update, true);
					docs.push(doc);
					return clone(doc);
				}
				if (!doc) return null;
				applyUpdate(doc, update, false);
				return clone(doc);
			},
		},
	};
}

function makeInteraction(userId, customId) {
	const replies = [];
	return {
		user: {
			id: userId,
			username: "OHCatarina",
			globalName: "OHCatarina",
			bot: false,
			displayAvatarURL: () => "https://example.com/avatar.png",
		},
		member: { displayName: "OHCatarina" },
		client: { user: { displayAvatarURL: () => "https://example.com/bot.png" } },
		customId,
		replies,
		async reply(payload) {
			replies.push(payload);
			return payload;
		},
	};
}

function embedText(payload) {
	const embed = payload.embeds?.[0];
	if (!embed) return payload.content || "";
	const data = embed.data || embed;
	return [data.title, data.description, ...(data.fields || []).map((f) => `${f.name} ${f.value}`)].join("\n");
}

test("claimDaily: lastDaily chuỗi ISO ngày VN trước vẫn nhận được Sao", async () => {
	const db = makeDB([
		{
			userID: "u1",
			level: 1,
			coin: 1000,
			starterGranted: true,
			dailyStreak: 1,
			bestDailyStreak: 1,
			lastDaily: new Date(NOW.getTime() - 25 * HOUR).toISOString(),
		},
	]);
	const result = await claimDaily(db, "u1", NOW);
	assert.equal(result.ok, true);
	assert.ok(result.totalReward > 0);
	assert.equal(db._users[0].coin, 1000 + result.totalReward);
});

test("claimDaily: bấm lần hai cùng ngày VN báo chờ tới 00:00 ngày mai", async () => {
	const db = makeDB([{ userID: "u1", level: 1, coin: 1000, starterGranted: true, dailyStreak: 0, bestDailyStreak: 0 }]);
	const first = await claimDaily(db, "u1", NOW);
	assert.equal(first.ok, true);
	const second = await claimDaily(db, "u1", new Date(NOW.getTime() + 60 * 1000));
	assert.equal(second.ok, false);
	assert.equal(second.waitMs, dailyResetWaitMs(new Date(NOW.getTime() + 60 * 1000)));
	assert.equal(waitText(second.waitMs), "19 giờ 10 phút");
	assert.equal(db._users[0].coin, 1000 + first.totalReward);
});

test("nút Điểm danh homnay và /daily cho kết quả nhất quán", async () => {
	const db = makeDB([
		{
			userID: "u1",
			level: 1,
			coin: 1000,
			starterGranted: true,
			dailyStreak: 0,
			bestDailyStreak: 0,
			lastDaily: new Date(Date.now() - 30 * HOUR).toISOString(),
		},
	]);
	useHooks.set("db", db);
	useHooks.set("commands", new Map([["daily", dailyCommand]]));

	const button = makeTodayButton("B_today_daily", "daily");
	const click1 = makeInteraction("u1", "B_today_daily:u1");
	await button.execute({ interaction: click1 });
	assert.match(embedText(click1.replies[0]), /Điểm danh thành công/);
	assert.match(embedText(click1.replies[0]), /Star nhận được/);
	const coinAfterButton = db._users[0].coin;
	assert.ok(coinAfterButton > 1000);

	const click2 = makeInteraction("u1", "B_today_daily:u1");
	await button.execute({ interaction: click2 });
	assert.match(embedText(click2.replies[0]), /Đã điểm danh rồi/);
	assert.doesNotMatch(embedText(click2.replies[0]), /24 giờ 0 phút/);
	assert.equal(db._users[0].coin, coinAfterButton);
});

test("nút Cầu may: lần đầu thành công, lần hai hiện thời gian còn lại", async () => {
	const db = makeDB([
		{
			userID: "u1",
			level: 1,
			coin: 1000,
			starterGranted: true,
			luckPoints: 0,
			lastPray: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
		},
	]);
	useHooks.set("db", db);
	useHooks.set("commands", new Map([["pray", prayCommand]]));

	const button = makeTodayButton("B_today_pray", "pray");
	const click1 = makeInteraction("u1", "B_today_pray:u1");
	await button.execute({ interaction: click1 });
	assert.match(embedText(click1.replies[0]), /Cầu may mắn/);
	assert.equal(db._users[0].luckPoints, 1);

	const click2 = makeInteraction("u1", "B_today_pray:u1");
	await button.execute({ interaction: click2 });
	assert.match(click2.replies[0].content, /phút \d+ giây/);
	assert.equal(db._users[0].luckPoints, 1);
});
