// Cosmicstar v3.4.0 (đợt B): rút quẻ, đố vui, đi làm, thành tựu.
// DB giả mô phỏng backend lưu ngày dạng chuỗi ISO với matcher KHÔNG ép
// kiểu ngày (chuỗi <= Date luôn false) như bệnh v3.2.2, và mỗi thao tác
// có độ trễ để hai luồng song song thật sự chen nhau — mutex theo người
// dùng + update có điều kiện + nhánh race đọc lại phải giữ đúng một
// lần nhận thưởng.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Stub discord.js/zihooks (repo không có node_modules khi test stub).
const Module = require("node:module");
const useHooks = new Map();
class EmbedBuilder {
	constructor() {
		this.data = { fields: [] };
	}
	setTitle(v) { this.data.title = v; return this; }
	setColor(v) { this.data.color = v; return this; }
	setDescription(v) { this.data.description = v; return this; }
	addFields(...fields) { this.data.fields.push(...fields.flat()); return this; }
	setThumbnail() { return this; }
	setFooter() { return this; }
	setTimestamp() { return this; }
}
class ButtonBuilder {
	constructor() { this.data = {}; }
	setCustomId(v) { this.data.custom_id = v; return this; }
	setLabel(v) { this.data.label = v; return this; }
	setStyle(v) { this.data.style = v; return this; }
}
class ActionRowBuilder {
	constructor() { this.components = []; }
	addComponents(...components) { this.components.push(...components.flat()); return this; }
}
const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "zihooks") return { useHooks };
	if (request === "discord.js") {
		return { EmbedBuilder, ButtonBuilder, ActionRowBuilder, ButtonStyle: { Primary: 1, Secondary: 2, Success: 3, Danger: 4 } };
	}
	return originalLoad.call(this, request, ...args);
};

const { FORTUNES, FORTUNE_TIERS, pickFortune, drawFortune } = require("../utils/fortuneCore.js");
const { QUESTIONS, QUIZ_REWARD, questionForDay, choiceOrderFor, quizForUser, answerQuiz } = require("../utils/quizCore.js");
const { JOBS, WORK_COOLDOWN_MS, expectedValue, resolveJob, doWork } = require("../utils/workCore.js");
const { ACHIEVEMENTS, computeAchievements, summarizeAchievements, achievementBadgeLine } = require("../utils/achievementsCore.js");
const { vnDateKey } = require("../utils/vnTime.js");
const rutqueCommand = require("../commands/games/rutque.js");
const dovuiCommand = require("../commands/games/dovui.js");
const dilamCommand = require("../commands/games/dilam.js");
const thanhtuuCommand = require("../commands/utility/thanhtuu.js");
const dovuiButton = require("../functions/button/B_dovui.js");
const dilamButton = require("../functions/button/B_dilam.js");

const NOW = new Date("2026-12-30T10:00:00+07:00"); // 10:00 giờ VN
const NEXT_DAY = new Date("2026-12-31T00:30:00+07:00"); // qua nửa đêm VN

function clone(v) {
	return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

// Matcher cố ý không ép kiểu ngày, giống lớp DB thật trước v3.2.2.
function matchValue(actual, expected) {
	if (expected && typeof expected === "object" && !(expected instanceof Date) && !Array.isArray(expected)) {
		return Object.entries(expected).every(([op, val]) => {
			switch (op) {
				case "$lt": return actual < val;
				case "$lte": return actual <= val;
				case "$gte": return actual >= val;
				case "$exists": return val ? actual !== undefined : actual === undefined;
				case "$ne": return actual !== val;
				default: return false;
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

const tick = () => new Promise((resolve) => setImmediate(resolve));

function makeDB(users) {
	const docs = users.map(clone);
	return {
		_users: docs,
		ZiUser: {
			async findOne(filter) {
				await tick();
				const doc = docs.find((d) => matches(d, filter));
				return doc ? clone(doc) : null;
			},
			async create(data) {
				await tick();
				const doc = clone(data);
				docs.push(doc);
				return clone(doc);
			},
			async updateOne(filter, update) {
				await tick();
				const doc = docs.find((d) => matches(d, filter));
				if (doc) applyUpdate(doc, update, false);
				return { modifiedCount: doc ? 1 : 0 };
			},
			async findOneAndUpdate(filter, update, options = {}) {
				await tick();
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

function seedUser(userID, extra = {}) {
	return { userID, level: 1, coin: 1000, starterGranted: true, ...extra };
}

function rngQueue(values) {
	let i = 0;
	return () => values[Math.min(i++, values.length - 1)];
}

function makeInteraction(userId, { customId, options = {} } = {}) {
	const replies = [];
	const updates = [];
	const followUps = [];
	return {
		user: {
			id: userId,
			username: `user-${userId}`,
			globalName: `User ${userId}`,
			bot: false,
			displayAvatarURL: () => "https://example.com/avatar.png",
		},
		member: { displayName: `User ${userId}` },
		client: { user: { displayAvatarURL: () => "https://example.com/bot.png" } },
		customId,
		options: {
			getString: (name) => options[name] ?? null,
			getUser: (name) => options[name] ?? null,
			getInteger: () => null,
			getBoolean: () => null,
			getSubcommand: () => null,
		},
		replies,
		updates,
		followUps,
		async reply(payload) { replies.push(payload); return payload; },
		async update(payload) { updates.push(payload); return payload; },
		async followUp(payload) { followUps.push(payload); return payload; },
	};
}

function embedText(payload) {
	const embed = payload?.embeds?.[0];
	if (!embed) return payload?.content || "";
	const data = embed.data || embed;
	return [data.title, data.description, ...(data.fields || []).map((f) => `${f.name} ${f.value}`)].join("\n");
}

// ---------- Rút quẻ ----------

test("rút quẻ: ngân hàng >= 16 quẻ, đủ 3 bậc, thưởng đúng khoảng", () => {
	assert.ok(FORTUNES.length >= 16);
	for (const tier of ["thuong", "tot", "thanthoai"]) {
		assert.ok(FORTUNES.some((f) => f.tier === tier), `thiếu bậc ${tier}`);
	}
	// rng ép từng bậc: roll đầu tiên quyết định bậc.
	assert.equal(pickFortune(rngQueue([0.001, 0, 0])).tier, "thanthoai");
	assert.equal(pickFortune(rngQueue([0.001, 0, 0])).reward, 2000);
	const tot = pickFortune(rngQueue([0.1, 0, 0.999]));
	assert.equal(tot.tier, "tot");
	assert.ok(tot.reward >= 200 && tot.reward <= 400);
	const thuong = pickFortune(rngQueue([0.9, 0, 0]));
	assert.equal(thuong.tier, "thuong");
	assert.equal(thuong.reward, 50);
	// Kỳ vọng mỗi ngày khiêm tốn so với điểm danh gốc 500.
	const ev = Object.values(FORTUNE_TIERS).reduce((sum, t) => sum + t.chance * ((t.min + t.max) / 2), 0);
	assert.ok(ev > 100 && ev < 200, `EV rút quẻ = ${ev}`);
});

test("rút quẻ: 1 lần/ngày VN, bấm song song chỉ nhận một, qua ngày mới nhận tiếp", async () => {
	const db = makeDB([seedUser("u1")]);
	const [a, b] = await Promise.all([
		drawFortune(db, "u1", NOW, rngQueue([0.9, 0, 0.5])),
		drawFortune(db, "u1", NOW, rngQueue([0.1, 0, 0.5])),
	]);
	const oks = [a, b].filter((r) => r.ok);
	assert.equal(oks.length, 1);
	assert.equal(db._users[0].coin, 1000 + oks[0].reward);
	assert.equal(db._users[0].fortuneCount, 1);
	assert.equal(db._users[0].lastFortuneDay, vnDateKey(NOW));

	// Cùng ngày (kể cả 23:30 giờ VN) vẫn bị chặn, tiền không đổi.
	const again = await drawFortune(db, "u1", new Date("2026-12-30T23:30:00+07:00"), rngQueue([0.1, 0, 0]));
	assert.equal(again.ok, false);
	assert.equal(again.reason, "already");
	assert.ok(again.waitMs > 0 && again.waitMs <= 30 * 60 * 1000);
	assert.equal(db._users[0].coin, 1000 + oks[0].reward);

	// Qua nửa đêm VN: rút tiếp được.
	const next = await drawFortune(db, "u1", NEXT_DAY, rngQueue([0.1, 0, 0]));
	assert.equal(next.ok, true);
	assert.equal(db._users[0].fortuneCount, 2);
	assert.equal(db._users[0].coin, 1000 + oks[0].reward + next.reward);
});

// ---------- Đố vui ----------

test("đố vui: ngân hàng >= 30 câu hợp lệ, câu hỏi theo ngày ổn định, đáp án xáo trộn theo người", () => {
	assert.ok(QUESTIONS.length >= 30);
	for (const q of QUESTIONS) {
		assert.equal(q.choices.length, 4);
		assert.equal(new Set(q.choices).size, 4, `đáp án trùng: ${q.question}`);
		assert.ok(q.answerIndex >= 0 && q.answerIndex <= 3);
	}
	const dateKey = vnDateKey(NOW);
	assert.equal(questionForDay(dateKey).index, questionForDay(dateKey).index);
	const quizA = quizForUser("u1", NOW);
	const quizB = quizForUser("u2", NOW);
	assert.equal(quizA.question, quizB.question); // cùng câu hỏi trong ngày
	assert.deepEqual([...quizA.choices].sort(), [...quizB.choices].sort()); // cùng bộ đáp án
	assert.equal(quizA.dateKey, dateKey);
});

function correctPos(userId, now) {
	const dateKey = vnDateKey(now);
	const q = questionForDay(dateKey);
	return choiceOrderFor(userId, dateKey).indexOf(q.answerIndex);
}

test("đố vui: đúng thưởng 100, sai không thưởng, mỗi người 1 lượt/ngày, nút cũ bị từ chối", async () => {
	const db = makeDB([seedUser("u1"), seedUser("u2")]);
	const dateKey = vnDateKey(NOW);

	// Nút của ngày cũ: từ chối, không mất lượt hôm nay.
	const stale = await answerQuiz(db, "u1", correctPos("u1", NOW), "2026-12-29", NOW);
	assert.equal(stale.ok, false);
	assert.equal(stale.reason, "stale");
	assert.equal(db._users[0].coin, 1000);

	// Trả lời đúng song song hai lần: chỉ một lượt được tính.
	const pos = correctPos("u1", NOW);
	const [a, b] = await Promise.all([
		answerQuiz(db, "u1", pos, dateKey, NOW),
		answerQuiz(db, "u1", pos, dateKey, NOW),
	]);
	assert.equal([a, b].filter((r) => r.ok).length, 1);
	assert.equal(db._users[0].coin, 1000 + QUIZ_REWARD);
	assert.equal(db._users[0].quizCorrect, 1);
	assert.equal(db._users[0].quizTotal, 1);

	// Lượt thứ hai cùng ngày bị chặn.
	const again = await answerQuiz(db, "u1", pos, dateKey, NOW);
	assert.equal(again.ok, false);
	assert.equal(again.reason, "already");
	assert.equal(db._users[0].coin, 1000 + QUIZ_REWARD);

	// Người khác trả lời sai: không thưởng, vẫn mất lượt.
	const wrongPos = (correctPos("u2", NOW) + 1) % 4;
	const wrong = await answerQuiz(db, "u2", wrongPos, dateKey, NOW);
	assert.equal(wrong.ok, true);
	assert.equal(wrong.correct, false);
	assert.equal(wrong.reward, 0);
	assert.equal(db._users[1].coin, 1000);
	assert.equal(db._users[1].quizTotal, 1);
	assert.equal(db._users[1].quizCorrect, 0);
	const wrongAgain = await answerQuiz(db, "u2", correctPos("u2", NOW), dateKey, NOW);
	assert.equal(wrongAgain.ok, false);

	// Qua ngày mới: trả lời tiếp được.
	const next = await answerQuiz(db, "u1", correctPos("u1", NEXT_DAY), vnDateKey(NEXT_DAY), NEXT_DAY);
	assert.equal(next.ok, true);
	assert.equal(db._users[0].quizTotal, 2);
});

// ---------- Đi làm ----------

test("đi làm: 6 nghề, thưởng 60-180, kỳ vọng khiêm tốn, resolveJob bỏ dấu", () => {
	assert.ok(JOBS.length >= 5);
	for (const job of JOBS) {
		assert.ok(job.min >= 60 && job.max <= 180, job.id);
		assert.ok(job.riskChance > 0 && job.riskChance < 0.5, job.id);
		const ev = expectedValue(job);
		assert.ok(ev > 50 && ev < 130, `${job.id} EV=${ev}`);
	}
	assert.equal(resolveJob("thomo").id, "thomo");
	assert.equal(resolveJob("thợ mỏ").id, "thomo");
	assert.equal(resolveJob("tho mo").id, "thomo");
	assert.equal(resolveJob("ĐẦU BẾP").id, "daubep");
	assert.equal(resolveJob("phi hành gia"), null);
});

test("đi làm: cooldown 1 giờ, bấm song song không nhân đôi, qua cooldown làm tiếp", async () => {
	const db = makeDB([seedUser("u1")]);
	// rng: không sự cố (0.99), thưởng giữa khoảng, câu thoại đầu.
	const [a, b] = await Promise.all([
		doWork(db, "u1", "nongdan", NOW, rngQueue([0.99, 0.5, 0])),
		doWork(db, "u1", "thomo", NOW, rngQueue([0.99, 0.5, 0])),
	]);
	const oks = [a, b].filter((r) => r.ok);
	assert.equal(oks.length, 1);
	assert.equal(db._users[0].coin, 1000 + oks[0].amount);
	assert.equal(db._users[0].workCount, 1);
	const loser = [a, b].find((r) => !r.ok);
	assert.equal(loser.reason, "cooldown");
	assert.ok(loser.waitMs > 0 && loser.waitMs <= WORK_COOLDOWN_MS);

	// Sau 59 phút vẫn cooldown; sau 61 phút làm tiếp được (backend lưu
	// lastWork dạng chuỗi nên nhánh race phải tự xử lý, không chặn oan).
	const early = await doWork(db, "u1", "nongdan", new Date(NOW.getTime() + 59 * 60 * 1000), rngQueue([0.99, 0, 0]));
	assert.equal(early.ok, false);
	assert.equal(early.reason, "cooldown");
	const later = await doWork(db, "u1", "nongdan", new Date(NOW.getTime() + 61 * 60 * 1000), rngQueue([0.99, 0, 0]));
	assert.equal(later.ok, true);
	assert.equal(db._users[0].workCount, 2);
	assert.equal(db._users[0].coin, 1000 + oks[0].amount + later.amount);
});

test("đi làm: sự cố trừ ít và không làm số dư âm, nghề lạ bị từ chối", async () => {
	const db = makeDB([seedUser("u1", { coin: 5 })]);
	// rng đầu 0 < riskChance => sự cố, phạt giữa khoảng của thợ mỏ (> 5).
	const result = await doWork(db, "u1", "thomo", NOW, rngQueue([0, 0.5]));
	assert.equal(result.ok, true);
	assert.equal(result.success, false);
	assert.equal(result.amount, -5); // chặn theo số dư
	assert.equal(db._users[0].coin, 0);

	const unknown = await doWork(db, "u1", "phihanhgia", new Date(NOW.getTime() + 2 * 60 * 60 * 1000));
	assert.equal(unknown.ok, false);
	assert.equal(unknown.reason, "unknown_job");
});

// ---------- Thành tựu ----------

test("thành tựu: >= 12 mốc, tính đúng biên, tóm tắt và dòng huy hiệu", () => {
	assert.ok(ACHIEVEMENTS.length >= 12);

	const empty = summarizeAchievements({});
	assert.equal(empty.unlockedCount, 0);
	assert.equal(achievementBadgeLine({}), "");
	const level5 = empty.all.find((a) => a.id === "level-5");
	assert.equal(level5.current, 1); // cấp mặc định 1
	assert.equal(level5.unlocked, false);

	// Đúng mốc thì đạt, thiếu 1 thì chưa.
	const atTarget = computeAchievements({ totalAnimals: 100 }).find((a) => a.id === "hunt-100");
	assert.equal(atTarget.unlocked, true);
	assert.equal(atTarget.progress, 1);
	const below = computeAchievements({ totalAnimals: 99 }).find((a) => a.id === "hunt-100");
	assert.equal(below.unlocked, false);
	assert.ok(below.progress < 1);

	// Chuỗi kỷ lục lấy max với chuỗi hiện tại (hồ sơ cũ thiếu cột kỷ lục);
	// số dư cộng ví + ngân hàng; chỉ số mới của đợt B tính được.
	const rich = summarizeAchievements({
		totalAnimals: 150,
		dailyStreak: 8,
		level: 6,
		starPoints: 1200,
		huntStreak: 12,
		coin: 6000,
		bankCoin: 5000,
		battleStats: { wins: 30 },
		fortuneCount: 31,
		quizCorrect: 10,
		workCount: 49,
	});
	const unlockedIds = rich.unlocked.map((a) => a.id).sort();
	assert.deepEqual(unlockedIds, [
		"balance-10000",
		"battle-25",
		"daily-7",
		"fortune-30",
		"hunt-10",
		"hunt-100",
		"huntstreak-10",
		"level-5",
		"quiz-10",
		"starpoints-1000",
	].sort());
	assert.equal(rich.next.id, "work-50"); // 49/50 gần nhất
	assert.ok(achievementBadgeLine({ totalAnimals: 150 }).includes("🐾"));
});

// ---------- Lệnh + nút bấm (smoke) ----------

test("lệnh rutque/dovui/dilam/thanhtuu + nút B_dovui/B_dilam chạy qua stub", async () => {
	const db = makeDB([seedUser("u1"), seedUser("u2", { totalAnimals: 150 })]);
	useHooks.set("db", db);

	// rutque: nhận thưởng, hiện Star ✨; lần hai báo đã rút.
	const rq1 = makeInteraction("u1");
	await rutqueCommand.execute({ interaction: rq1 });
	assert.match(embedText(rq1.replies[0]), /Star ✨/);
	const coinAfterFortune = db._users[0].coin;
	assert.ok(coinAfterFortune > 1000);
	const rq2 = makeInteraction("u1");
	await rutqueCommand.execute({ interaction: rq2 });
	assert.match(embedText(rq2.replies[0]), /đã rút quẻ rồi/);
	assert.equal(db._users[0].coin, coinAfterFortune);

	// dovui: hiện 4 nút đúng mẫu customId; người khác bấm bị từ chối;
	// chủ bấm đáp án đúng nhận thưởng qua nút.
	const dv = makeInteraction("u1");
	await dovuiCommand.execute({ interaction: dv });
	const buttons = dv.replies[0].components.flatMap((row) => row.components);
	assert.equal(buttons.length, 4);
	for (const btn of buttons) assert.match(btn.data.custom_id, /^B_dovui:u1:\d{4}-\d{2}-\d{2}:[0-3]$/);
	const dateKey = buttons[0].data.custom_id.split(":")[2];
	const pos = correctPos("u1", new Date());
	assert.equal(dateKey, vnDateKey(new Date()));

	const intruder = makeInteraction("u2", { customId: `B_dovui:u1:${dateKey}:${pos}` });
	await dovuiButton.execute({ interaction: intruder });
	assert.match(intruder.replies[0].content, /người khác/);
	assert.equal(db._users[0].quizTotal ?? 0, 0);

	const click = makeInteraction("u1", { customId: `B_dovui:u1:${dateKey}:${pos}` });
	await dovuiButton.execute({ interaction: click });
	assert.match(embedText(click.updates[0]), /Chính xác/);
	assert.equal(db._users[0].coin, coinAfterFortune + QUIZ_REWARD);

	// dovui lần hai cùng ngày: báo đã trả lời, không hiện nút.
	const dv2 = makeInteraction("u1");
	await dovuiCommand.execute({ interaction: dv2 });
	assert.match(embedText(dv2.replies[0]), /đã trả lời rồi/);
	assert.equal(dv2.replies[0].components, undefined);

	// dilam không tham số: hiện nút chọn nghề; bấm nút làm ca; bấm lại
	// ngay bị cooldown.
	const dl = makeInteraction("u1");
	await dilamCommand.execute({ interaction: dl });
	const jobButtons = dl.replies[0].components.flatMap((row) => row.components);
	assert.equal(jobButtons.length, JOBS.length);
	for (const btn of jobButtons) assert.match(btn.data.custom_id, /^B_dilam:u1:[a-z]+$/);
	const workClick = makeInteraction("u1", { customId: "B_dilam:u1:nongdan" });
	await dilamButton.execute({ interaction: workClick });
	assert.match(embedText(workClick.updates[0]), /Star ✨/);
	assert.equal(db._users[0].workCount, 1);
	const workAgain = makeInteraction("u1", { customId: "B_dilam:u1:nongdan" });
	await dilamButton.execute({ interaction: workAgain });
	assert.match(workAgain.followUps[0].content, /ca tiếp theo/);
	assert.equal(db._users[0].workCount, 1);

	// dilam có option nghề qua prefix-style string vẫn resolve được
	// (ở đây đang cooldown nên nhận embed chờ, không lỗi).
	const dlOpt = makeInteraction("u1", { options: { nghe: "thợ mỏ" } });
	await dilamCommand.execute({ interaction: dlOpt });
	assert.match(embedText(dlOpt.replies[0]), /giờ nghỉ/);

	// thanhtuu: hiện đã đạt/chưa đạt kèm tiến trình.
	const tt = makeInteraction("u2");
	await thanhtuuCommand.execute({ interaction: tt });
	const ttText = embedText(tt.replies[0]);
	assert.match(ttText, /Thành tựu của/);
	assert.match(ttText, /Đã đạt \*\*2\/16\*\*/);
	assert.match(ttText, /Thợ săn dày dạn/);
});

// ---------- Đồng bộ cột DB + tên tiền tệ ----------

test("cột DB mới có mặt ở cả hai schema và prismaDB; file mới không dùng tên tiền tệ cũ", () => {
	const root = path.join(__dirname, "..");
	const columns = ["lastFortuneDay", "fortuneCount", "lastQuizDay", "quizTotal", "quizCorrect", "lastWork", "workCount"];
	const sqliteSchema = fs.readFileSync(path.join(root, "prisma/sqlite/schema.prisma"), "utf8");
	const mongoSchema = fs.readFileSync(path.join(root, "prisma/mongo/schema.prisma"), "utf8");
	const prismaDB = fs.readFileSync(path.join(root, "startup/prismaDB.js"), "utf8");
	for (const column of columns) {
		assert.ok(sqliteSchema.includes(column), `thiếu ${column} ở schema sqlite`);
		assert.ok(mongoSchema.includes(column), `thiếu ${column} ở schema mongo`);
		// fields + DDL + danh sách tự thêm cột: ít nhất 3 chỗ trong prismaDB.
		assert.ok(prismaDB.split(column).length - 1 >= 3, `thiếu ${column} ở prismaDB`);
	}

	const newFiles = [
		"utils/fortuneCore.js",
		"utils/quizCore.js",
		"utils/workCore.js",
		"utils/achievementsCore.js",
		"commands/games/rutque.js",
		"commands/games/dovui.js",
		"commands/games/dilam.js",
		"commands/utility/thanhtuu.js",
		"functions/button/B_dovui.js",
		"functions/button/B_dilam.js",
	];
	const oldCurrency = new RegExp(["S" + "ao", "Zi" + "gold"].join("|"));
	for (const file of newFiles) {
		const content = fs.readFileSync(path.join(root, file), "utf8");
		assert.ok(!oldCurrency.test(content), `${file} còn dùng tên tiền tệ cũ`);
		assert.ok(content.includes("Star ✨"), `${file} chưa hiển thị Star ✨`);
	}
});
