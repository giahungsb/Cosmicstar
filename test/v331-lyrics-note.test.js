// Cosmicstar v3.3.1: ghi chú karaoke/highlight ở đầu embed /lyrics thường.
const assert = require("node:assert");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const { karaokeNote } = require("../utils/lyricsCore.js");

test("lyrics thường, bài đang phát có synced lines: chỉ cách bật highlight", () => {
	const note = karaokeNote({ karaoke: false, usingCurrentTrack: true, hasSynced: true });
	assert.match(note, /\/lyrics karaoke:true/);
	assert.match(note, /cs lyrics karaoke/);
});

test("lyrics thường tra theo tên: nói rõ highlight chỉ chạy với bài đang phát", () => {
	const note = karaokeNote({ karaoke: false, usingCurrentTrack: false, hasSynced: true });
	assert.match(note, /chỉ chạy với bài bot đang phát/);
	assert.match(note, /karaoke:true/);
});

test("bật karaoke nhưng không phải bài đang phát: lý do ở đầu embed", () => {
	const note = karaokeNote({ karaoke: true, usingCurrentTrack: false, hasSynced: true });
	assert.match(note, /^⚠️ Chưa bật được highlight/);
	assert.match(note, /không phải bài đang phát/);
});

test("bật karaoke, đúng bài đang phát nhưng không có synced lines: lý do rõ", () => {
	const note = karaokeNote({ karaoke: true, usingCurrentTrack: true, hasSynced: false });
	assert.match(note, /^⚠️ Chưa bật được highlight/);
	assert.match(note, /chưa có lời đồng bộ/);
});

test("lyrics.js đưa headerNote lên đầu trang 1, không giấu ở footer", () => {
	const src = fs.readFileSync(path.join(__dirname, "..", "commands", "music", "lyrics.js"), "utf8");
	assert.match(src, /result\.headerNote/);
	assert.match(src, /karaokeNote\(\{/);
	assert.doesNotMatch(src, /result\.note/);
});

test("version 3.4.2 để auto update nhận bản mới", () => {
	const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
	assert.strictEqual(pkg.version, "3.4.2");
});
