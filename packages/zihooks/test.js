/* eslint-disable no-console */
const { modinteraction } = require("./");

/* =======================
   Mock Discord structures
======================= */
const mockClient = {
	users: {
		cache: new Map([
			["1001", { id: "1001", username: "UserA" }],
			["1002", { id: "1002", username: "UserB" }],
		]),
	},
	application: {
		owner: { id: "9999" },
	},
};

const mockGuild = {
	id: "guild-1",
	channels: {
		cache: new Map([
			["2001", { id: "2001", name: "general" }],
			["2002", { id: "2002", name: "music" }],
		]),
	},
	roles: {
		cache: new Map([["3001", { id: "3001", name: "Admin" }]]),
	},
};

const mockMember = {
	permissions: {
		has: (perm) => perm === "Administrator",
	},
};

const mockMessage = {
	content: "hello <@1001> và <@!1002> vào <#2001> <#2002> với <@&3001>",
	author: { id: "1001", username: "UserA", send: async () => "DM_SENT" },
	channel: {
		id: "2001",
		sendTyping: async () => true,
		send: async (c) => c,
	},
	guild: mockGuild,
	member: mockMember,
	client: mockClient,
	reply: async (c) => c,
};

/* =======================
   Run tests
======================= */
(async () => {
	console.log("=== modinteraction TEST ===");

	await modinteraction(mockMessage);

	/* ---------- basic ---------- */
	console.assert(mockMessage.user.id === "1001", "❌ user mapping failed");
	console.assert(mockMessage.guildId === "guild-1", "❌ guildId failed");
	console.assert(mockMessage.channelId === "2001", "❌ channelId failed");

	/* ---------- content ---------- */
	console.assert(mockMessage.getText().includes("hello"), "❌ getText failed");

	console.assert(mockMessage.getArgs().length > 3, "❌ getArgs failed");

	console.assert(mockMessage.hasText("HELLO") === true, "❌ hasText failed");

	/* ---------- mention extract ---------- */
	console.assert(JSON.stringify(mockMessage.getUserId()) === JSON.stringify(["1001", "1002"]), "❌ getUserId failed");

	console.assert(JSON.stringify(mockMessage.getChannelId()) === JSON.stringify(["2001", "2002"]), "❌ getChannelId failed");

	console.assert(JSON.stringify(mockMessage.getRoleId()) === JSON.stringify(["3001"]), "❌ getRoleId failed");

	const mentions = mockMessage.getAllMentions();
	console.assert(mentions.users.length === 2, "❌ getAllMentions users");
	console.assert(mentions.channels.length === 2, "❌ getAllMentions channels");
	console.assert(mentions.roles.length === 1, "❌ getAllMentions roles");

	/* ---------- resolve ---------- */
	console.assert(mockMessage.getUsers().length === 2, "❌ getUsers failed");

	console.assert(mockMessage.getChannels().length === 2, "❌ getChannels failed");

	console.assert(mockMessage.getRoles().length === 1, "❌ getRoles failed");

	/* ---------- permissions ---------- */
	console.assert(mockMessage.hasPermission("Administrator") === true, "❌ hasPermission failed");

	console.assert(mockMessage.isOwner() === false, "❌ isOwner failed");

	/* ---------- reply helpers ---------- */
	console.assert((await mockMessage.deferReply()) === true, "❌ deferReply failed");

	console.assert((await mockMessage.editReply("OK")) === "OK", "❌ editReply failed");

	console.assert((await mockMessage.followUp("FOLLOW")) === "FOLLOW", "❌ followUp failed");

	console.assert((await mockMessage.replyEphemeral("SECRET")) === "DM_SENT", "❌ replyEphemeral failed");

	/* ---------- cooldown ---------- */
	const cooldown = new Map();

	console.assert(mockMessage.cooldown(cooldown, 1000) === true, "❌ cooldown first");

	console.assert(mockMessage.cooldown(cooldown, 1000) === false, "❌ cooldown second");

	/* ---------- state ---------- */
	console.assert(mockMessage.isGuild() === true, "❌ isGuild failed");
	console.assert(mockMessage.isDM() === false, "❌ isDM failed");

	console.log("✅ ALL TESTS PASSED");
})();
