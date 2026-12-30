const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const pkg = require("../package.json");

test("version 3.4.5 để auto update nhận bản vá daily", () => {
	assert.equal(pkg.version, "3.4.5");
});

test("hunt thiếu Star chỉ sang các cách kiếm Star miễn phí khác", () => {
	const source = fs.readFileSync(path.join(__dirname, "../commands/games/hunt.js"), "utf8");
	for (const command of ["/daily", "/dilam", "/dovui", "/rutque", "/pray"]) assert.match(source, new RegExp(command.replace("/", "\\/")));
});

test("daily đang chờ hiện số dư và cách kiếm Star khác", () => {
	const source = fs.readFileSync(path.join(__dirname, "../commands/utility/daily.js"), "utf8");
	assert.match(source, /Số dư hiện tại/);
	for (const command of ["/dilam", "/dovui", "/rutque", "/pray"]) assert.match(source, new RegExp(command.replace("/", "\\/")));
});
