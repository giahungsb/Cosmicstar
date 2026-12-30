// Cosmicstar v3.4.0 (đợt C): antinuke — kênh bị xóa.
const { Events } = require("discord.js");
const { makeAntinukeHandler } = require("../../utils/antinukeEventCore.js");

module.exports = {
	name: Events.ChannelDelete,
	type: "events",
	enable: true,
	execute: makeAntinukeHandler("channel_delete", (channel) => ({
		guild: channel?.guild,
		targetId: channel?.id,
	})),
};
