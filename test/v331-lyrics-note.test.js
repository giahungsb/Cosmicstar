// Cosmicstar v3.3.1: embed /lyrics thường phải giải thích cách bật
// highlight ngay trang đầu; bật karaoke mà không chạy được thì lý do
// nằm ở đầu embed, không giấu ở footer trang cuối.
const { test } = require("node:test");
const assert = require("node:assert/strict");

// Stub discord.js (repo không có node_modules khi test stub).
const Module = require("node:module");
class EmbedBuilder {
	constructor() {
		this.data = {};
	}
	setTitle(v) { this.data.title = v; return this; }
	setColor() { return this; }
	setDescription(v) { this.data.description = v; return this; }
	setFooter(v) { this.data.footer = v; return this; }
}
const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "discord.js") return { EmbedBuilder };
	return originalLoad.call(this, request, ...args);
};

const { plainEmbeds, KARAOKE_HINT } = require("../commands/music/lyrics.js")._test;

const base = {
	trackName: "Giấc Mơ",
	artistName: "Đăng Khoa",
	sourceLabel: "LRCLIB",
	plainLyrics: "dòng một\ndòng hai",
	lines: [],
};
const user = { username: "tester", displayAvatarURL: () => null };

test("lời thường: trang đầu có ghi chú cách bật highlight", () => {
	const embeds = plainEmbeds({ ...base }, user);
	assert.ok(embeds[0].data.description.startsWith(KARAOKE_HINT));
	assert.match(embeds[0].data.description, /\/lyrics karaoke:true/);
	assert.match(embeds[0].data.description, /cs lyrics stop/);
	assert.match(embeds[0].data.description, /dòng một/);
});

test("karaoke không chạy được: lý do ở đầu embed, trước ghi chú", () => {
	const note = "Highlight chưa chạy vì bài tra cứu không phải bài bot đang phát, nên mình hiện lời thường.";
	const embeds = plainEmbeds({ ...base, note }, user);
	assert.ok(embeds[0].data.description.startsWith(`⚠️ ${note}`));
	assert.ok(embeds[0].data.description.indexOf(note) < embeds[0].data.description.indexOf(KARAOKE_HINT));
	assert.ok(!embeds[0].data.footer.text.includes(note));
});
