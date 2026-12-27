// Cosmicstar v3.0.2: test phân trang help (lỗi runtime: help hiện
// "Page: 1/3" nhưng không lật sang trang 2/3 được vì menu không gắn
// nút và handler nút chờ footer không bao giờ được tạo).
const test = require("node:test");
const assert = require("node:assert/strict");
const {
	paginateLines,
	clampPage,
	buildPageCustomId,
	parsePageCustomId,
	isOwner,
	buildCategoryPages,
} = require("../utils/helpPages.js");

const lang = {
	Help: {
		Placeholder: "Chọn danh mục",
		GuildCommands: "Lệnh server",
		MessCommands: "Lệnh tin nhắn",
		ContextCommands: "Lệnh context",
		PlayerButtons: "Nút nhạc",
		VoiceCommands: "Lệnh giọng nói",
		Attention: "Lưu ý",
		Note: "Ghi chú",
	},
	voiceCommands: { Note: "n", LanguageNote: "l" },
	until: { requestBy: "Yêu cầu bởi:" },
};
const config = { prefix: "cs " };

// 60 lệnh giả, mỗi dòng ~120 ký tự -> nhiều hơn 1 trang (giới hạn 4095).
function fakeGuildCommands(count = 60) {
	return Array.from({ length: count }, (_, i) => ({
		id: String(1000 + i),
		name: `lenh${i}`,
		description: "Mô tả lệnh ".repeat(8).trim(),
		type: 1,
	}));
}

test("paginateLines chia đúng số trang và không vượt giới hạn embed", () => {
	const lines = Array.from({ length: 30 }, (_, i) => `dòng ${i} ${"x".repeat(200)}\n`);
	const pages = paginateLines(lines);
	assert.ok(pages.length > 1);
	for (const page of pages) assert.ok(page.length <= 4095);
	assert.equal(pages.join(""), lines.join(""));
});

test("lật trang 1 -> 2 -> 3 -> quay lại, chạm biên thì kẹp lại", () => {
	const pages = buildCategoryPages("guild_commands", {
		lang,
		config,
		deps: { guildCommands: fakeGuildCommands(120) },
	});
	assert.ok(pages.length >= 3, `cần >=3 trang, có ${pages.length}`);

	// Mô phỏng handler nút: parse customId -> trang đích -> clamp.
	let page = 1;
	const press = (action) => {
		const state = parsePageCustomId(buildPageCustomId(action, "111", "guild_commands", page));
		assert.ok(state);
		page = clampPage(state.page + (action === "B_help_next" ? 1 : -1), pages.length);
		return page;
	};
	assert.equal(press("B_help_next"), 2);
	assert.equal(press("B_help_next"), 3);
	assert.equal(press("B_help_prev"), 2);
	assert.equal(press("B_help_prev"), 1);
	assert.equal(press("B_help_prev"), 1); // trang đầu, nút mờ + clamp
	page = pages.length;
	assert.equal(press("B_help_next"), pages.length); // trang cuối, clamp
});

test("người khác bấm nút/menu bị chặn, chủ embed thì qua", () => {
	const state = parsePageCustomId(buildPageCustomId("B_help_next", "111", "guild_commands", 1));
	assert.equal(isOwner(state.ownerId, "111"), true);
	assert.equal(isOwner(state.ownerId, "222"), false);
	assert.equal(isOwner("", "111"), false);
});

test("customId lạ hoặc danh mục không hợp lệ bị loại", () => {
	assert.equal(parsePageCustomId("B_help_next"), null);
	assert.equal(parsePageCustomId("B_help_next:111:danh_muc_la:1"), null);
	assert.equal(parsePageCustomId(""), null);
});

test("chọn danh mục khác lọc đúng nội dung từng loại", () => {
	const game = buildCategoryPages("game_commands", { lang, config, deps: {} });
	assert.match(game[0], /Săn thú/);

	const msg = buildCategoryPages("msg_commands", {
		lang,
		config,
		deps: {
			mCommandsf: new Map([
				["hunt", { run: () => {}, data: { name: "hunt", alias: ["h"], description: "Săn thú" } }],
				["norun", { data: { name: "norun", description: "bỏ qua" } }],
			]),
		},
	});
	assert.match(msg[0], /`cs hunt \| cs h`: Săn thú/);
	assert.doesNotMatch(msg[0], /norun/);

	const ctx = buildCategoryPages("context_commands", {
		lang,
		config,
		deps: { contextCommands: [{ name: "Xem hồ sơ" }] },
	});
	assert.match(ctx[0], /### Xem hồ sơ/);
});
