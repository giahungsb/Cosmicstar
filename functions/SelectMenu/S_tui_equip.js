// Cosmicstar v3.0 đợt 2: menu đeo/tháo đồ trong `cs tui` (chỉ chủ túi bấm được).
const { useHooks } = require("zihooks");
const { equipItem, unequipItem } = require("../../utils/shopCore.js");
const { tuiEmbed, tuiSelectRow } = require("../../utils/dot2Ui.js");

module.exports.data = {
	name: "S_tui_equip",
	type: "selectmenu",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const ownerId = String(interaction.customId || "").split(":")[1];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "🎒 Đây là túi đồ của người khác nè — gõ `cs tui` để xem túi của mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const value = String(interaction.values?.[0] || "");
	const [kind, ...rest] = value.split(":");
	const target = rest.join(":");

	const result = kind === "thao" ? await unequipItem(DataBase, userId, target) : await equipItem(DataBase, userId, target);
	if (!result.ok) {
		return interaction.reply({ content: "Món này không còn trong túi nữa rồi — gõ `cs tui` xem lại nha!", ephemeral: true });
	}
	const row = tuiSelectRow(userId, result.user);
	return interaction.update({
		content: kind === "thao" ? "Đã tháo đồ đang đeo 🌙" : `👑 Đã đeo **${result.name}**!`,
		embeds: [tuiEmbed(interaction, result.user, userName)],
		components: row ? [row] : [],
	});
};
