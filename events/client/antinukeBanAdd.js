// Cosmicstar v3.4.0 (đợt C): antinuke — thành viên bị ban.
// Cần intent GuildModeration trong index.js thì sự kiện này mới đến.
const { Events } = require("discord.js");
const { makeAntinukeHandler } = require("../../utils/antinukeEventCore.js");

module.exports = {
	name: Events.GuildBanAdd,
	type: "events",
	enable: true,
	execute: makeAntinukeHandler("ban", (ban) => ({
		guild: ban?.guild,
		targetId: ban?.user?.id,
	})),
};
