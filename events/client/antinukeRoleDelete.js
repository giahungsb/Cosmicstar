// Cosmicstar v3.4.0 (đợt C): antinuke — role bị xóa.
const { Events } = require("discord.js");
const { makeAntinukeHandler } = require("../../utils/antinukeEventCore.js");

module.exports = {
	name: Events.GuildRoleDelete,
	type: "events",
	enable: true,
	execute: makeAntinukeHandler("role_delete", (role) => ({
		guild: role?.guild,
		targetId: role?.id,
	})),
};
