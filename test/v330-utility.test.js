// Cosmicstar v3.3.0 (utility/music): regression tests cho confession,
// TempVoice, dev-unban, /play next, disconnect, queue, filter, autoplay
// và cờ lock/ckeckVoice. Stub discord.js/zihooks/ziplayer bằng
// Module._load như test/v322-daily-pray.test.js (repo không có node_modules).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const Module = require("node:module");
const useHooks = new Map();
let stubPlayer = null;

function makeBuilder() {
	const target = { texts: [], components: [], data: {} };
	const proxy = new Proxy(target, {
		get(t, prop) {
			if (prop in t) return t[prop];
			return (...args) => {
				if (prop === "setContent") t.texts.push(args[0]);
				if (prop === "setTitle") t.data.title = args[0];
				if (prop === "setDescription") t.data.description = args[0];
				if (prop === "setCustomId") t.data.customId = args[0];
				if (prop === "setLabel") t.data.label = args[0];
				if (prop === "addFields") (t.data.fields ??= []).push(...args.flat());
				if (prop === "addTextDisplayComponents") {
					for (const arg of args) {
						if (typeof arg === "function") {
							const child = makeBuilder();
							arg(child);
							t.texts.push(...child.texts);
						}
					}
				}
				if (prop === "addSeparatorComponents") {
					for (const arg of args) if (typeof arg === "function") arg(makeBuilder());
				}
				if (prop === "addComponents" || prop === "addActionRowComponents") t.components.push(...args.flat());
				return proxy;
			};
		},
	});
	return proxy;
}
class Builder {
	constructor() {
		return makeBuilder();
	}
}

const discordStub = {
	EmbedBuilder: Builder,
	ButtonBuilder: Builder,
	ActionRowBuilder: Builder,
	ModalBuilder: Builder,
	TextInputBuilder: Builder,
	ContainerBuilder: Builder,
	TextDisplayBuilder: Builder,
	MediaGalleryBuilder: Builder,
	MediaGalleryItemBuilder: Builder,
	AttachmentBuilder: Builder,
	ButtonStyle: { Success: 3, Danger: 4, Primary: 1, Secondary: 2 },
	TextInputStyle: { Short: 1, Paragraph: 2 },
	ChannelType: { GuildVoice: 2 },
	PermissionFlagsBits: { ViewChannel: 1, ManageChannels: 2, DeafenMembers: 4, MuteMembers: 8, MoveMembers: 16 },
	PermissionsBitField: { Flags: { ManageGuild: 32 } },
	MessageFlags: { Ephemeral: 64, IsComponentsV2: 32768 },
	ApplicationCommandOptionType: { String: 3 },
};

const originalLoad = Module._load;
Module._load = function (request, ...args) {
	if (request === "zihooks") return { useHooks, usePlayer: () => null };
	if (request === "discord.js") return discordStub;
	if (request === "ziplayer")
		return {
			getPlayer: () => stubPlayer,
			getManager: () => ({ getAll: () => [], getall: async () => [], search: async () => ({ tracks: [] }) }),
		};
	return originalLoad.call(this, request, ...args);
};

const lang = {
	until: { noPermission: "no-permission", noDB: "no-db", notHavePremission: "no-permission" },
	music: {
		Next: "next-ok",
		NOres: "no-result",
		NoPlaying: "no-playing",
		Disconnect: "disconnected",
		DisconnectDes: "destroyed",
		filterCleared: "filter-cleared",
		filterApplied: "filter-applied",
		filterFailed: "filter-failed",
		NoActiveFilters: "no-active-filters",
	},
};

function makeInteraction(overrides = {}) {
	const calls = [];
	const interaction = {
		calls,
		user: { id: "u1", username: "User", tag: "User#1", displayAvatarURL: () => "https://example.com/a.png" },
		guildId: "g1",
		guild: {
			id: "g1",
			name: "Guild",
			members: {
				fetch: async () => ({ permissions: { has: () => true } }),
				me: { voice: { disconnect: async () => calls.push(["voiceDisconnect"]) } },
				cache: new Map(),
			},
			channels: { fetch: async () => null, cache: new Map() },
		},
		member: { voice: { channel: { id: "vc1" } } },
		client: { user: { displayAvatarURL: () => "https://example.com/bot.png" } },
		message: { id: "m1", components: [], edit: async (p) => calls.push(["messageEdit", p]) },
		channel: { id: "c1" },
		deferred: false,
		replied: false,
		async reply(p) {
			calls.push(["reply", p]);
			this.replied = true;
			return p;
		},
		async deferReply(p) {
			calls.push(["deferReply", p]);
			this.deferred = true;
			return this;
		},
		async deferUpdate() {
			calls.push(["deferUpdate"]);
			this.deferred = true;
		},
		async editReply(p) {
			calls.push(["editReply", p]);
			return p;
		},
		async followUp(p) {
			calls.push(["followUp", p]);
			return p;
		},
		async showModal(m) {
			calls.push(["showModal", m]);
		},
		async deleteReply() {
			calls.push(["deleteReply"]);
		},
		async fetchReply() {
			return { edit: async () => {} };
		},
		...overrides,
	};
	return interaction;
}
const callNames = (i) => i.calls.map(([name]) => name);

// ---------- 1. Confession accept/reject ----------
test("B_Cfs_Accept dùng currentConfession.id cho tiêu đề và thread", async () => {
	const accept = require("../functions/button/B_Cfs_Accept.js");
	let threadName;
	let sentEmbed;
	const cfsChannel = {
		send: async ({ embeds }) => {
			sentEmbed = embeds[0];
			return {
				id: "sent1",
				startThread: async ({ name }) => {
					threadName = name;
					return { id: "th1" };
				},
			};
		},
	};
	useHooks.set("db", {
		ZiConfess: {
			findOne: async () => ({
				enabled: true,
				channelId: "cfs",
				currentId: 99,
				confessions: [
					{ id: 7, content: "hi", type: "anonymous", status: "pending", reviewMessageId: "m1" },
				],
			}),
			updateOne: async () => {},
		},
	});
	const interaction = makeInteraction();
	interaction.guild.channels.fetch = async () => cfsChannel;
	await accept.execute({ interaction, lang });
	assert.equal(sentEmbed.data.title, "Confession #7");
	assert.equal(threadName, "Thảo luận Confession #7");
});

test("B_Cfs_Reject không crash khi không tìm thấy confession", async () => {
	const reject = require("../functions/button/B_Cfs_Reject.js");
	useHooks.set("db", {
		ZiConfess: {
			findOne: async () => ({ enabled: true, channelId: "cfs", confessions: [] }),
			updateOne: async () => assert.fail("không được update"),
		},
	});
	const interaction = makeInteraction();
	await reject.execute({ interaction, lang });
	assert.match(interaction.calls[0][1].content, /đã được kiểm duyệt/);
});

// ---------- 2. Confession setup/info/enable-review ----------
function confessionInteraction(sub, options) {
	const interaction = makeInteraction();
	interaction.options = {
		getSubcommand: () => sub,
		getChannel: (name) => options[name] ?? null,
		getBoolean: (name) => options[name] ?? null,
		getInteger: (name) => options[name] ?? null,
		getString: (name) => options[name] ?? null,
	};
	return interaction;
}
function setupConfessionDb(doc) {
	const updates = [];
	useHooks.set("functions", new Map([
		["createSuccessEmbed", { execute: (text) => ({ data: { description: text } }) }],
		["createErrorEmbed", { execute: (text) => ({ data: { description: text } }) }],
	]));
	useHooks.set("db", {
		ZiConfess: {
			findOne: async () => doc,
			updateOne: async (filter, update) => updates.push(update.$set),
		},
	});
	return updates;
}

test("confession setup lưu reviewSystem boolean và reviewChannelId thật/null", async () => {
	const confession = require("../commands/utility/confession.js");
	let updates = setupConfessionDb(null);
	await confession.execute({
		interaction: confessionInteraction("setup", { channel: { id: "c1" } }),
		lang,
	});
	assert.deepEqual(updates[0], { enabled: true, channelId: "c1", reviewSystem: false, reviewChannelId: null });

	updates = setupConfessionDb(null);
	await confession.execute({
		interaction: confessionInteraction("setup", { channel: { id: "c1" }, "review-channel": { id: "r1" } }),
		lang,
	});
	assert.deepEqual(updates[0], { enabled: true, channelId: "c1", reviewSystem: true, reviewChannelId: "r1" });
});

test("confession info và enable-review hoạt động", async () => {
	const confession = require("../commands/utility/confession.js");
	const doc = {
		enabled: true,
		channelId: "c1",
		reviewSystem: false,
		reviewChannelId: null,
		confessions: [{ id: 3, content: "nội dung", type: "anonymous", status: "approved", messageId: "mm" }],
	};
	let updates = setupConfessionDb(doc);
	const info = confessionInteraction("info", { id: 3 });
	await confession.execute({ interaction: info, lang });
	const embed = info.calls.find(([n]) => n === "editReply")[1].embeds[0];
	assert.equal(embed.data.title, "Confession #3");
	assert.match(JSON.stringify(embed.data.fields), /Ẩn danh/);

	const missing = confessionInteraction("info", { id: 404 });
	await confession.execute({ interaction: missing, lang });
	assert.match(JSON.stringify(missing.calls), /Không tìm thấy confession #404/);

	// Bật review khi chưa có kênh và không chọn kênh -> báo lỗi, không update.
	updates = setupConfessionDb(doc);
	const noChannel = confessionInteraction("enable-review", { option: true });
	await confession.execute({ interaction: noChannel, lang });
	assert.equal(updates.length, 0);
	assert.match(JSON.stringify(noChannel.calls), /cần chọn kênh kiểm duyệt/);

	updates = setupConfessionDb(doc);
	await confession.execute({
		interaction: confessionInteraction("enable-review", { option: true, channel: { id: "r9" } }),
		lang,
	});
	assert.deepEqual(updates[0], { reviewSystem: true, reviewChannelId: "r9" });

	updates = setupConfessionDb({ ...doc, reviewSystem: true, reviewChannelId: "r9" });
	await confession.execute({ interaction: confessionInteraction("enable-review", { option: false }), lang });
	assert.deepEqual(updates[0], { reviewSystem: false, reviewChannelId: "r9" });
});

// ---------- 3. TempVoice ----------
test("joinToCreate gửi panel vào kênh tạm, guard config undefined", async () => {
	const joinToCreate = require("../functions/other/joinToCreate.js");
	await joinToCreate.execute({}, {}, undefined);
	await joinToCreate.execute({}, {}, { joinToCreate: undefined });

	const sentTo = [];
	const tempChannel = { id: "temp1", send: async () => sentTo.push("temp") };
	const jtcChannel = { id: "jtc", send: async () => sentTo.push("jtc") };
	useHooks.set("config", { botConfig: {} });
	useHooks.set("db", { ZiGuild: { findOne: async () => null } });
	const member = {
		id: "u1",
		user: { id: "u1", username: "User" },
		voice: { channel: jtcChannel, setChannel: async () => {} },
	};
	const newState = {
		channelId: "jtc",
		channel: jtcChannel,
		member,
		guild: { id: "g1", channels: { create: async () => tempChannel, cache: new Map() } },
	};
	await joinToCreate.execute(
		{ channelId: null, guild: newState.guild },
		newState,
		{ joinToCreate: { enabled: true, voiceChannelId: "jtc", tempChannels: [] } },
	);
	assert.deepEqual(sentTo, ["temp"]);
});

test("TempVoice Kick: guard joinToCreate undefined, modal, M_Kick defer trước editReply", async () => {
	const button = require("../functions/button/B_TempVoice_Kick.js");
	useHooks.set("db", { ZiGuild: { findOne: async () => ({}) } }); // không có joinToCreate
	const disabled = makeInteraction();
	await button.execute({ interaction: disabled, lang });
	assert.deepEqual(callNames(disabled), ["reply"]);

	useHooks.set("db", {
		ZiGuild: {
			findOne: async () => ({
				joinToCreate: { enabled: true, tempChannels: [{ channelId: "c1", ownerId: "u1" }] },
			}),
		},
	});
	const ok = makeInteraction();
	ok.guild.channels.cache.set("c1", { id: "c1" });
	await button.execute({ interaction: ok, lang });
	assert.deepEqual(callNames(ok), ["showModal"]);

	const modal = require("../functions/modal/M_TempVoice_Kick.js");
	const kicked = [];
	const submit = makeInteraction();
	submit.fields = { getTextInputValue: () => "u2" };
	submit.guild.members.cache.set("u2", {
		user: { tag: "Victim#1" },
		voice: { setChannel: async (c) => kicked.push(c) },
	});
	submit.guild.channels.cache.set("c1", { id: "c1", members: new Map([["u2", {}]]) });
	await modal.execute({ interaction: submit, lang });
	assert.deepEqual(kicked, [null]);
	assert.deepEqual(callNames(submit), ["deferReply", "editReply"]);
});

// ---------- 4. dev-unban ----------
test("dev-unban gỡ khỏi devConfig.bannedUsers", async () => {
	const devUnban = require("../commands/owner/dev-unban.js");
	useHooks.set("config", { OwnerID: ["owner"] });
	const dir = path.join(__dirname, "..", "jsons");
	const file = path.join(dir, "developer.json");
	const hadDir = fs.existsSync(dir);
	const original = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
	try {
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(file, JSON.stringify({ bannedUsers: ["a", "b"] }));
		const interaction = makeInteraction();
		interaction.user.id = "owner";
		interaction.options = { getString: () => "a" };
		await devUnban.execute({ interaction, lang });
		assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).bannedUsers, ["b"]);
		assert.match(interaction.calls[0][1].content, /Đã gỡ cấm/);
	} finally {
		if (original !== null) fs.writeFileSync(file, original);
		else if (hadDir) fs.rmSync(file, { force: true });
		else fs.rmSync(dir, { recursive: true, force: true });
	}
});

// ---------- 5. Nhạc: /play next + disconnect ----------
test("/play next: chưa có player phát bình thường, khóa thì chặn, host thì insert", async () => {
	const play = require("../commands/music/music_play.js");
	const controllerCalls = [];
	useHooks.set("functions", new Map([
		["playerController", { execute: async (...args) => controllerCalls.push(args) }],
	]));
	const mk = () => {
		const i = makeInteraction();
		i.options = { getSubcommand: () => "next", getString: () => "query" };
		return i;
	};
	stubPlayer = null;
	await play.execute({ interaction: mk(), lang });
	assert.equal(controllerCalls.length, 1);

	const inserted = [];
	stubPlayer = {
		connection: {},
		userdata: { LockStatus: true, requestedBy: { id: "host" } },
		search: async () => ({ tracks: [{ title: "t" }] }),
		insert: (...args) => inserted.push(args),
	};
	const locked = mk();
	await play.execute({ interaction: locked, lang });
	assert.equal(inserted.length, 0);
	assert.equal(locked.calls[0][1].content, "no-permission");

	const host = mk();
	host.user.id = "host";
	await play.execute({ interaction: host, lang });
	assert.equal(inserted.length, 1);
	assert.equal(host.calls[0][1].content, "next-ok");
	stubPlayer = null;
});

test("disconnect: không player/khóa đều thông báo, không còn trùng tên lệnh", async () => {
	const disconnect = require("../commands/music/disconnect.js");
	assert.equal(disconnect.data.lock, true);
	assert.equal(disconnect.data.ckeckVoice, true);
	assert.deepEqual(disconnect.data.alias, ["leave"]);
	const leave = require("../commands/music/leave.js");
	assert.equal(leave.data.enable, false, "leave.js cũ phải tắt để không trùng disconnect");

	const noPlayer = makeInteraction();
	await disconnect.execute({ interaction: noPlayer, lang, player: undefined });
	assert.equal(noPlayer.calls.at(-1)[1], "disconnected");

	const locked = makeInteraction();
	await disconnect.execute({
		interaction: locked,
		lang,
		player: { connection: {}, userdata: { LockStatus: true, requestedBy: { id: "host" } }, destroy() {} },
	});
	assert.equal(locked.calls.at(-1)[1], "no-permission");
});

// ---------- 6. Queue ----------
test("queue buttons: category musix, pageDelta đúng, không followUp khi chưa ack, shuffle await", async () => {
	const queueCalls = [];
	let queueDone = false;
	useHooks.set("functions", new Map([
		[
			"Queue",
			{
				execute: async (args) => {
					await new Promise((r) => setTimeout(r, 5));
					queueCalls.push(args);
					queueDone = true;
				},
			},
		],
	]));
	for (const [file, delta] of [
		["B_Queue_next", 1],
		["B_Queue_prev", -1],
		["B_Queue_refresh", 0],
	]) {
		const mod = require(`../functions/button/${file}.js`);
		assert.equal(mod.data.category, "musix", file);
		const interaction = makeInteraction();
		await mod.execute({ interaction, lang, player: { connection: {} } });
		assert.equal(queueCalls.at(-1).pageDelta, delta, file);

		stubPlayer = null;
		const noPlayer = makeInteraction();
		await mod.execute({ interaction: noPlayer, lang, player: undefined });
		assert.deepEqual(callNames(noPlayer), ["reply"], file);
	}
	const shuffle = require("../functions/button/B_Queue_shuffle.js");
	queueDone = false;
	const interaction = makeInteraction();
	await shuffle.execute({
		interaction,
		lang,
		player: { connection: {}, shuffle() {} },
	});
	assert.equal(queueDone, true, "shuffle phải await Queue.execute");
	assert.equal(queueCalls.at(-1).pageDelta, 0);
	assert.ok(!callNames(interaction).includes("deferUpdate"));
});

test("Queue refresh giữ nguyên trang, next lật trang", async () => {
	const queue = require("../functions/player/Queue.js");
	useHooks.set("config", {});
	const tracks = Array.from({ length: 25 }, (_, i) => ({
		title: `track${i + 1}`,
		duration: 1000,
		url: `https://example.com/${i}`,
	}));
	const mk = () => {
		const i = makeInteraction();
		i.message.components = [
			{ components: [{ customId: "B_queue_Page", label: "Page: 2 / 2" }] },
		];
		return i;
	};
	const refresh = mk();
	await queue.execute({ interaction: refresh, player: { queue: { tracks } }, pageDelta: 0 });
	let edited = refresh.calls.find(([n]) => n === "messageEdit")[1];
	assert.match(edited.components[0].texts.join("\n"), /Page: 2 \/ 2/);

	const next = mk();
	await queue.execute({ interaction: next, player: { queue: { tracks } }, pageDelta: 1 });
	edited = next.calls.find(([n]) => n === "messageEdit")[1];
	assert.match(edited.components[0].texts.join("\n"), /Page: 1 \/ 2/);
});

// ---------- 7. Filter ----------
test("filter: clear defer trước editReply, modal không editReply sau showModal, OFF/off chạy", async () => {
	const player = {
		connection: {},
		filter: {
			cleared: 0,
			async clearAll() {
				this.cleared++;
			},
			getAvailableFilters: () => [{ name: "bassboost", description: "b" }],
			getActiveFilters: () => [],
			async applyFilter() {},
			async applyFilters() {
				return true;
			},
			async removeFilter() {},
		},
	};
	const clear = require("../functions/button/B_filter_clear.js");
	const clearInteraction = makeInteraction();
	await clear.execute({ interaction: clearInteraction, lang, player });
	assert.deepEqual(callNames(clearInteraction), ["deferReply", "editReply"]);
	assert.equal(player.filter.cleared, 1);

	const modalButton = require("../functions/button/B_filter_modal.js");
	const modalInteraction = makeInteraction();
	await modalButton.execute({ interaction: modalInteraction, lang, player });
	assert.deepEqual(callNames(modalInteraction), ["showModal"]);

	const filterCommand = require("../commands/music/filter.js");
	const offInteraction = makeInteraction();
	offInteraction.options = { getString: () => "OFF" };
	await filterCommand.execute({ interaction: offInteraction, lang, player });
	assert.equal(player.filter.cleared, 2);
	assert.equal(offInteraction.calls.at(-1)[1].content, "filter-cleared");

	const modal = require("../functions/modal/M_filter.js");
	const submit = makeInteraction();
	submit.fields = { getTextInputValue: () => "off" };
	await modal.execute({ interaction: submit, lang, player });
	assert.equal(player.filter.cleared, 3);
});

// ---------- 8. M_Queue_del ----------
test("M_Queue_del khử trùng theo số chuẩn hóa, lọc ngoài phạm vi, không embed rỗng", async () => {
	const del = require("../functions/modal/M_Queue_del.js");
	const removed = [];
	stubPlayer = {
		isEmpty: false,
		userdata: {},
		queue: {
			tracks: [{ title: "A" }, { title: "B" }, { title: "C" }],
			remove(index) {
				removed.push(index);
				this.tracks.splice(index, 1);
			},
		},
	};
	const interaction = makeInteraction();
	interaction.fields = { getTextInputValue: () => "01, 1, 2, 99, 0, -1, abc" };
	await del.execute({ interaction, lang });
	assert.deepEqual(removed, [1, 0]);
	const embed = interaction.calls.at(-1)[1].embeds[0];
	assert.match(embed.data.description, /B/);
	assert.match(embed.data.description, /A/);

	const outOfRange = makeInteraction();
	outOfRange.fields = { getTextInputValue: () => "99, 100" };
	await del.execute({ interaction: outOfRange, lang });
	assert.deepEqual(callNames(outOfRange), ["reply"]);
	assert.equal(outOfRange.calls[0][1].embeds, undefined);
	stubPlayer = null;
});

// ---------- 9. Autoplay ----------
test("autoPlay chỉ skip khi vừa bật và idle, không skip khi tắt/pause/đang phát", async () => {
	const autoPlay = require("../functions/button/B_player_autoPlay.js");
	const run = async ({ state, isPlaying, isPaused }) => {
		let skips = 0;
		let current = state;
		const player = {
			connection: {},
			isPlaying,
			isPaused,
			autoPlay(value) {
				if (value === undefined) return current;
				current = value;
			},
			skip() {
				skips++;
			},
		};
		await autoPlay.execute({ interaction: makeInteraction(), lang, player });
		return { skips, current };
	};
	assert.deepEqual(await run({ state: false, isPlaying: false, isPaused: false }), { skips: 1, current: true });
	assert.deepEqual(await run({ state: false, isPlaying: false, isPaused: true }), { skips: 0, current: true });
	assert.deepEqual(await run({ state: false, isPlaying: true, isPaused: false }), { skips: 0, current: true });
	assert.deepEqual(await run({ state: true, isPlaying: false, isPaused: false }), { skips: 0, current: false });
	assert.deepEqual(await run({ state: true, isPlaying: false, isPaused: true }), { skips: 0, current: false });
});

// ---------- 10. Cờ lock/ckeckVoice ----------
test("lock/ckeckVoice gắn đúng chỗ; search-select/modal check lock trong handler", async () => {
	for (const file of [
		"../commands/music/volume.js",
		"../commands/music/filter.js",
		"../commands/music/music_player.js",
		"../commands/music/disconnect.js",
		"../functions/button/B_player_autoPlay.js",
		"../functions/button/B_player_search.js",
		"../functions/SelectMenu/S_player_Track.js",
	]) {
		const mod = require(file);
		assert.equal(mod.data.category, "musix", file);
		assert.equal(mod.data.lock, true, file);
		assert.equal(mod.data.ckeckVoice, true, file);
	}

	const controllerCalls = [];
	useHooks.set("functions", new Map([
		["playerController", { execute: async (...args) => controllerCalls.push(args) }],
	]));
	const lockedPlayer = { connection: {}, userdata: { LockStatus: true, requestedBy: { id: "host" } } };

	const searchSelect = require("../functions/SelectMenu/S_player_Search.js");
	assert.equal(searchSelect.data.category, "musix");
	assert.equal(searchSelect.data.ckeckVoice, true);
	const blocked = makeInteraction();
	blocked.values = ["https://example.com/song"];
	await searchSelect.execute({ interaction: blocked, lang, player: lockedPlayer });
	assert.equal(controllerCalls.length, 0);
	assert.equal(blocked.calls[0][1].content, "no-permission");

	// Chưa có player: vẫn chọn bài để bắt đầu phát được.
	const start = makeInteraction();
	start.values = ["https://example.com/song"];
	await searchSelect.execute({ interaction: start, lang, player: undefined });
	assert.equal(controllerCalls.length, 1);

	const searchModal = require("../functions/modal/M_player_search.js");
	assert.equal(searchModal.data.category, "musix");
	assert.equal(searchModal.data.ckeckVoice, true);
	const modalBlocked = makeInteraction();
	modalBlocked.fields = { getTextInputValue: () => "query" };
	await searchModal.execute({ interaction: modalBlocked, lang, player: lockedPlayer });
	assert.equal(controllerCalls.length, 1);
	assert.equal(modalBlocked.calls[0][1].content, "no-permission");
});
