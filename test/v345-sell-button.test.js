// Cosmicstar v3.4.5: nút Bán thú mở thẳng menu sell của người bấm,
// /sell không tham số vẫn hiện menu như cũ.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const pkg = require("../package.json");

const useHooks = new Map();
class EmbedBuilder {
	constructor() { this.data = { fields: [] }; }
	setTitle(v) { this.data.title = v; return this; }
	setColor() { return this; }
	setDescription(v) { this.data.description = v; return this; }
	addFields(...f) { this.data.fields.push(...f.flat()); return this; }
	setThumbnail() { return this; }
	setFooter(v) { this.data.footer = v; return this; }
	setTimestamp() { return this; }
}
class ActionRowBuilder {
	constructor() { this.components = []; }
	addComponents(...c) { this.components.push(...c.flat()); return this; }
}
class StringSelectMenuBuilder {
	constructor() { this.options = []; }
	setCustomId(v) { this.customId = v; return this; }
	setPlaceholder() { return this; }
	setMinValues() { return this; }
	setMaxValues() { return this; }
	addOptions(...o) { this.options.push(...o.flat()); return this; }
}
const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "zihooks") return { useHooks };
	if (request === "discord.js") {
		return {
			EmbedBuilder,
			ActionRowBuilder,
			StringSelectMenuBuilder,
			ButtonBuilder: class {},
			ButtonStyle: { Primary: 1, Secondary: 2, Success: 3, Danger: 4 },
		};
	}
	return originalLoad.call(this, request, ...args);
};

const sellCommand = require("../commands/games/sell.js");
const sellButton = require("../functions/button/B_sellAnimals.js");

function setup(user) {
	useHooks.set("db", {
		ZiUser: {
			async findOne({ userID }) {
				if (user && user.userID === userID) return user;
				return null;
			},
		},
	});
	useHooks.set("functions", new Map([["ZiRank", { execute: async () => null }]]));
}

function interaction(userId = "u1", options = {}) {
	const replies = [];
	return {
		user: {
			id: userId,
			username: userId,
			globalName: userId,
			displayAvatarURL: () => "https://example.invalid/avatar.png",
		},
		member: { displayName: userId },
		client: { user: { displayAvatarURL: () => "https://example.invalid/bot.png" } },
		options: {
			getString: (name) => options[name] ?? null,
			getInteger: (name) => options[name] ?? null,
		},
		replies,
		async reply(payload) { replies.push(payload); return payload; },
	};
}

function assertSellMenu(reply, ownerId, ephemeral) {
	assert.equal(reply.ephemeral, ephemeral);
	assert.match(reply.embeds[0].data.title, /Animal Market/);
	assert.doesNotMatch(reply.embeds[0].data.description, /Sử dụng lệnh \/sell/);
	assert.equal(reply.components[0].components[0].customId, `S_sell_select:${ownerId}`);
	assert.ok(reply.components[0].components[0].options.some((option) => option.value === "all"));
}

test("version 3.4.5 để auto update nhận bản vá nút bán thú", () => {
	assert.equal(pkg.version, "3.4.5");
});

test("nút Bán thú mở thẳng menu sell ephemeral của người bấm", async () => {
	setup({ userID: "u1", coin: 0, totalAnimals: 3, huntStats: { common_cat: { count: 3, shinyCount: 1 } } });
	const click = interaction("u1");
	await sellButton.execute({ interaction: click });
	assert.equal(click.replies.length, 1);
	assertSellMenu(click.replies[0], "u1", true);
});

test("/sell không tham số vẫn hiện menu sell bình thường", async () => {
	setup({ userID: "u1", coin: 0, totalAnimals: 3, huntStats: { common_cat: { count: 3, shinyCount: 1 } } });
	const command = interaction("u1");
	await sellCommand.execute({ interaction: command });
	assert.equal(command.replies.length, 1);
	assertSellMenu(command.replies[0], "u1", false);
});

test("nút Bán thú: collection trống hoặc chỉ shiny báo trống ephemeral", async () => {
	for (const user of [
		{ userID: "u1", huntStats: {} },
		{ userID: "u1", huntStats: { common_cat: { count: 2, shinyCount: 2 } } },
	]) {
		setup(user);
		const click = interaction("u1");
		await sellButton.execute({ interaction: click });
		assert.equal(click.replies[0].ephemeral, true);
		assert.match(click.replies[0].embeds[0].data.title, /Collection trống/);
		assert.equal(click.replies[0].components, undefined);
	}
});

test("nút Bán thú: DB lỗi báo lỗi ephemeral, không hiện hướng dẫn gõ lệnh", async () => {
	useHooks.set("db", { ZiUser: { findOne: async () => { throw new Error("db down"); } } });
	useHooks.set("functions", new Map([["ZiRank", { execute: async () => null }]]));
	const click = interaction("u1");
	await sellButton.execute({ interaction: click });
	assert.equal(click.replies[0].ephemeral, true);
	assert.match(click.replies[0].embeds[0].data.title, /Lỗi/);
});
