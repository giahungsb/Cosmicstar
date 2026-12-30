// Cosmicstar v3.4.0 (đợt C): antinuke — thành viên rời/bị kick.
// Chỉ tính khi audit log xác nhận có người kick (tự rời server không
// có entry kick nên không bị đếm). File này chạy song song với
// guildMemberRemove.js (lời chào tạm biệt), loader đăng ký cả hai.
const { Events } = require("discord.js");
const { makeAntinukeHandler } = require("../../utils/antinukeEventCore.js");

module.exports = {
	name: Events.GuildMemberRemove,
	type: "events",
	enable: true,
	execute: makeAntinukeHandler("kick", (member) => ({
		guild: member?.guild,
		targetId: member?.id || member?.user?.id,
	})),
};
