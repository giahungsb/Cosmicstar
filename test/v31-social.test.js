// Cosmicstar v3.1 (nhóm A): test logic sinh nhật / starboard /
// nhắc việc / role cấp độ bằng stub thuần (không cần Discord/DB thật).
const test = require("node:test");
const assert = require("node:assert/strict");
const birthday = require("../utils/birthdayCore.js");
const starboard = require("../utils/starboardCore.js");
const reminder = require("../utils/reminderCore.js");
const levelRoles = require("../utils/levelRoles.js");

// --- DB giả ZiData tối thiểu ---
function makeZiDataDB() {
	const rows = [];
	const matches = (row, filter) => Object.entries(filter).every(([k, v]) => row[k] === v);
	return {
		_rows: rows,
		ZiData: {
			async find(filter = {}) {
				return rows.filter((r) => matches(r, filter)).map((r) => ({ ...r }));
			},
			async findOne(filter = {}) {
				const row = rows.find((r) => matches(r, filter));
				return row ? { ...row } : null;
			},
			async create(data) {
				rows.push({ ...data });
				return { ...data };
			},
			async deleteOne(filter) {
				const index = rows.findIndex((r) => matches(r, filter));
				if (index === -1) return { deletedCount: 0 };
				rows.splice(index, 1);
				return { deletedCount: 1 };
			},
			async findOneAndUpdate(filter, update, options = {}) {
				let row = rows.find((r) => matches(r, filter));
				if (!row) {
					if (!options.upsert) return null;
					row = { ...filter };
					rows.push(row);
				}
				Object.assign(row, update.$set || {});
				return { ...row };
			},
		},
	};
}

// --- Sinh nhật ---
test("parse sinh nhật DD/MM, bỏ năm, chặn ngày không tồn tại", () => {
	assert.equal(birthday.parseBirthdayInput("15/08").stored, "08-15");
	assert.equal(birthday.parseBirthdayInput("1-2-2000").stored, "02-01");
	assert.equal(birthday.parseBirthdayInput("29/02").stored, "02-29");
	assert.equal(birthday.parseBirthdayInput("31/04").ok, false);
	assert.equal(birthday.parseBirthdayInput("15/13").ok, false);
	assert.equal(birthday.parseBirthdayInput("hello").ok, false);
	assert.equal(birthday.formatBirthday("08-15"), "15/08");
});

test("nextBirthday/isToday theo giờ VN, 29/02 năm không nhuận chúc 28/02", () => {
	// 2026-08-14 20:00 UTC = 2026-08-15 03:00 VN -> hôm nay là 15/08.
	const now = new Date("2026-08-14T20:00:00Z");
	assert.equal(birthday.isBirthdayToday("08-15", now), true);
	assert.deepEqual(birthday.nextBirthday("08-16", now), { dateKey: "2026-08-16", daysUntil: 1, isToday: false });
	// Đã qua trong năm nay -> sang năm sau.
	assert.equal(birthday.nextBirthday("08-14", now).dateKey, "2027-08-14");
	// 2027 không nhuận: 29/02 chúc 28/02/2027.
	const feb = new Date("2027-02-27T20:00:00Z"); // 28/02 VN
	assert.equal(birthday.isBirthdayToday("02-29", feb), true);
});

test("parseBirthdayConfig từ object/chuỗi JSON/rác", () => {
	assert.deepEqual(birthday.parseBirthdayConfig({ channelId: "123456789012345678", roleId: "123456789012345679" }), {
		channelId: "123456789012345678",
		roleId: "123456789012345679",
	});
	assert.deepEqual(birthday.parseBirthdayConfig('{"channelId":"123456789012345678"}'), {
		channelId: "123456789012345678",
		roleId: null,
	});
	assert.deepEqual(birthday.parseBirthdayConfig(null), { channelId: null, roleId: null });
	assert.deepEqual(birthday.parseBirthdayConfig("rác"), { channelId: null, roleId: null });
});

// --- Starboard ---
test("starboardDecision: ngưỡng, trùng bài, kênh starboard, bot", () => {
	const base = { threshold: 3, alreadyPosted: false, channelId: "111", starboardChannelId: "222", authorBot: false };
	assert.equal(starboard.starboardDecision({ ...base, count: 2 }), "skip");
	assert.equal(starboard.starboardDecision({ ...base, count: 3 }), "post");
	assert.equal(starboard.starboardDecision({ ...base, count: 5, alreadyPosted: true }), "update");
	assert.equal(starboard.starboardDecision({ ...base, count: 9, channelId: "222" }), "skip");
	assert.equal(starboard.starboardDecision({ ...base, count: 9, authorBot: true }), "skip");
});

test("parseStarboardConfig + lưu/đọc bản ghi chống trùng", async () => {
	assert.deepEqual(starboard.parseStarboardConfig({ enabled: true, channelId: "123456789012345678", threshold: 999 }), {
		enabled: true,
		channelId: "123456789012345678",
		threshold: starboard.MAX_THRESHOLD,
	});
	assert.equal(starboard.parseStarboardConfig({ enabled: true, channelId: null }).enabled, false);
	const db = makeZiDataDB();
	await starboard.saveStarboardRecord(db, "g1", "m1", { starboardMessageId: "s1", count: 3 });
	const record = await starboard.getStarboardRecord(db, "g1", "m1");
	assert.equal(record.starboardMessageId, "s1");
	assert.equal(await starboard.getStarboardRecord(db, "g1", "m2"), null);
});

// --- Nhắc việc ---
test("parseDurationMinutes: phút/giờ/ngày và giới hạn", () => {
	assert.equal(reminder.parseDurationMinutes("10"), 10);
	assert.equal(reminder.parseDurationMinutes("10p"), 10);
	assert.equal(reminder.parseDurationMinutes("1h"), 60);
	assert.equal(reminder.parseDurationMinutes("2d"), 2880);
	assert.equal(reminder.parseDurationMinutes("0"), null);
	assert.equal(reminder.parseDurationMinutes("8d"), null);
	assert.equal(reminder.parseDurationMinutes("abc"), null);
});

test("nhắc việc: tạo/list/hủy đúng chủ, đến hạn, claim chống gửi đôi", async () => {
	const db = makeZiDataDB();
	const now = new Date("2026-12-27T10:00:00Z");
	const created = await reminder.createReminder(db, {
		userId: "u1",
		guildId: "g1",
		channelId: "c1",
		content: "uống nước",
		minutes: 10,
		now,
	});
	assert.equal(created.ok, true);
	assert.equal(created.reminder.dueAt, "2026-12-27T10:10:00.000Z");
	assert.equal((await reminder.listReminders(db, "u1")).length, 1);
	assert.equal((await reminder.listReminders(db, "u2")).length, 0);

	// Chưa đến hạn / đã đến hạn.
	assert.equal((await reminder.dueReminders(db, new Date("2026-12-27T10:09:00Z"))).length, 0);
	assert.equal((await reminder.dueReminders(db, new Date("2026-12-27T10:10:00Z"))).length, 1);

	// Người khác không hủy được; claim chỉ một lượt thắng.
	assert.equal((await reminder.cancelReminder(db, "u2", created.reminder.key)).reason, "not_owner");
	assert.equal(await reminder.claimReminder(db, created.reminder.key), true);
	assert.equal(await reminder.claimReminder(db, created.reminder.key), false);
	assert.equal((await reminder.listReminders(db, "u1")).length, 0);
});

test("nhắc việc: giới hạn số lượng và hẹn lại khi gửi lỗi", async () => {
	const db = makeZiDataDB();
	for (let i = 0; i < reminder.MAX_PER_USER; i++) {
		const r = await reminder.createReminder(db, { userId: "u1", channelId: "c1", content: `việc ${i}`, minutes: 5 });
		assert.equal(r.ok, true);
	}
	const over = await reminder.createReminder(db, { userId: "u1", channelId: "c1", content: "thừa", minutes: 5 });
	assert.equal(over.reason, "limit_reached");

	const [first] = await reminder.listReminders(db, "u1");
	assert.equal(await reminder.claimReminder(db, first.key), true);
	assert.equal(await reminder.requeueReminder(db, first, new Date()), true);
	const after = await reminder.listReminders(db, "u1");
	assert.equal(after.length, reminder.MAX_PER_USER);
	assert.equal(after.find((r) => r.key === first.key).retries, 1);
});

// --- Role cấp độ ---
test("parseLevelRoles lọc mục rác, rolesForLevel lấy mốc đã đạt", () => {
	const config = levelRoles.parseLevelRoles('{"5":"123456789012345678","10":"123456789012345679","x":"1","3":"abc"}');
	assert.deepEqual(config, { 5: "123456789012345678", 10: "123456789012345679" });
	assert.deepEqual(levelRoles.rolesForLevel(config, 7), [{ level: 5, roleId: "123456789012345678" }]);
	assert.equal(levelRoles.rolesForLevel(config, 10).length, 2);
	assert.equal(levelRoles.validateLevelRole(0, "123456789012345678").ok, false);
	assert.equal(levelRoles.validateLevelRole(5, "abc").ok, false);
});

function fakeMember({ botHighest = 10, roles = {}, owned = [] } = {}) {
	const added = [];
	const ownedSet = new Set(owned);
	return {
		added,
		guild: {
			id: "guild1",
			roles: { cache: new Map(Object.entries(roles)) },
			members: { me: { roles: { highest: { position: botHighest } } } },
		},
		roles: {
			cache: { has: (id) => ownedSet.has(id) },
			async add(id) {
				added.push(id);
				ownedSet.add(id);
			},
		},
	};
}

test("applyLevelRoles: chỉ thêm role đạt mốc, bỏ qua role cao hơn bot/không tồn tại/đã có", async () => {
	const config = {
		5: "111111111111111111", // hợp lệ
		10: "222222222222222222", // cao hơn bot
		15: "333333333333333333", // không tồn tại
		20: "444444444444444444", // đã có
		30: "555555555555555555", // chưa đạt mốc
	};
	const member = fakeMember({
		roles: {
			"111111111111111111": { id: "111111111111111111", position: 3, managed: false },
			"222222222222222222": { id: "222222222222222222", position: 99, managed: false },
			"444444444444444444": { id: "444444444444444444", position: 4, managed: false },
			"555555555555555555": { id: "555555555555555555", position: 5, managed: false },
		},
		owned: ["444444444444444444"],
	});
	const result = await levelRoles.applyLevelRoles(member, 20, config);
	assert.deepEqual(result.added, ["111111111111111111"]);
	assert.deepEqual(
		result.skipped.map((s) => s.reason).sort(),
		["role_above_bot", "role_not_found"],
	);
});
