// Cosmicstar v3.2.1: nút điều hướng giao diện không bị cooldown lệnh;
// lệnh thật vẫn bị cooldown và mốc hết hạn hiển thị đúng.
const { test } = require("node:test");
const assert = require("node:assert");
const { isUiComponent, cooldownDisplayName, checkAndSetCooldown } = require("../utils/cooldown.js");

const button = (customId) => ({
	customId,
	isMessageComponent: () => true,
	isButton: () => true,
});
const slash = (commandName) => ({
	commandName,
	isMessageComponent: () => false,
	isButton: () => false,
});

test("nút help lật trang liên tiếp không bị chặn", () => {
	const cooldowns = new Map();
	// Mô phỏng đúng luồng checkStatus: component thì bỏ qua cooldown.
	for (let page = 1; page <= 5; page++) {
		const interaction = button(`B_help_next:1087589669455282207:guild_commands:${page}`);
		assert.strictEqual(isUiComponent(interaction), true);
		if (!isUiComponent(interaction)) {
			assert.strictEqual(checkAndSetCooldown(cooldowns, "u1", 5000).blocked, false);
		}
	}
	assert.strictEqual(cooldowns.size, 0);
});

test("menu chọn và nút zoo/queue cũng là UI component", () => {
	assert.strictEqual(isUiComponent({ isMessageComponent: () => true, isStringSelectMenu: () => true }), true);
	assert.strictEqual(isUiComponent(button("B_filterRare")), true);
	assert.strictEqual(isUiComponent(slash("hunt")), false);
	assert.strictEqual(isUiComponent(null), false);
});

test("lệnh thật vẫn bị cooldown trong thời lượng, hết hạn thì qua", () => {
	const cooldowns = new Map();
	const t0 = 1_000_000;
	assert.strictEqual(checkAndSetCooldown(cooldowns, "u1", 5000, t0).blocked, false);
	const second = checkAndSetCooldown(cooldowns, "u1", 5000, t0 + 1000);
	assert.strictEqual(second.blocked, true);
	assert.strictEqual(second.expirationTime, t0 + 5000);
	assert.strictEqual(checkAndSetCooldown(cooldowns, "u1", 5000, t0 + 5001).blocked, false);
});

test("mốc hết hạn không bị lệnh sau đổi thời lượng làm sai", () => {
	const cooldowns = new Map();
	const t0 = 2_000_000;
	checkAndSetCooldown(cooldowns, "u1", 30000, t0); // lệnh trước cooldown 30s
	// Lệnh sau chỉ khai 3s nhưng vẫn phải chờ đủ mốc cũ, hiển thị đúng.
	const res = checkAndSetCooldown(cooldowns, "u1", 3000, t0 + 6000);
	assert.strictEqual(res.blocked, true);
	assert.strictEqual(res.expirationTime, t0 + 30000);
});

test("cooldown 0 hoặc âm thì không chặn (hunt)", () => {
	const cooldowns = new Map();
	assert.strictEqual(checkAndSetCooldown(cooldowns, "u1", 0).blocked, false);
	assert.strictEqual(checkAndSetCooldown(cooldowns, "u1", -1).blocked, false);
	assert.strictEqual(cooldowns.size, 0);
});

test("tên hiển thị không lộ customId thô kèm tham số", () => {
	assert.strictEqual(
		cooldownDisplayName(button("B_help_next:1087589669455282207:guild_commands:2"), { data: { name: "B_help_next" } }),
		"B_help_next",
	);
	assert.strictEqual(cooldownDisplayName(slash("daily"), { data: { name: "daily" } }), "daily");
	assert.strictEqual(cooldownDisplayName({ customId: "confirm_sell:abc:3" }, null), "confirm_sell");
});
