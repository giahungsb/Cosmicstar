// Cosmicstar v3.0 đợt 3: modal đặt tên bạn đồng hành.
// customId: M_companion:<ownerId>[:<speciesKey>] — có speciesKey là chọn
// loài mới, không có là đổi tên bạn hiện tại.
const { useHooks } = require("zihooks");
const { chooseCompanion, renameCompanion } = require("../../utils/companionCore.js");
const { ensureStarterGrant } = require("../../utils/starterGrant.js");
const { companionEmbed, companionRows, companionResultEmbed, companionChangeConfirm } = require("../../utils/dot3Ui.js");

module.exports.data = {
	name: "M_companion",
	type: "modal",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const ownerId = parts[1];
	const speciesKey = parts[2] || null;
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "🐾 Đây là bạn đồng hành của người khác nè!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const name = interaction.fields.getTextInputValue("ten");

	if (!speciesKey) {
		const result = await renameCompanion(DataBase, userId, name);
		if (!result.ok) return interaction.reply({ embeds: [companionResultEmbed(interaction, result)], ephemeral: true });
		return interaction.reply({
			embeds: [companionEmbed(interaction, result.user, userName)],
			components: companionRows(interaction, result.user, userId),
		});
	}

	await ensureStarterGrant(DataBase, userId);
	const result = await chooseCompanion(DataBase, userId, speciesKey, name);
	if (!result.ok && result.reason === "needs_confirm_reset") {
		return interaction.reply(companionChangeConfirm(interaction, result, userId));
	}
	if (!result.ok) return interaction.reply({ embeds: [companionResultEmbed(interaction, result)], ephemeral: true });
	return interaction.reply({
		content: result.renamedOnly ? undefined : `🎉 **${result.companion.name}** chính thức thành bạn đồng hành của bạn!`,
		embeds: [companionEmbed(interaction, result.user, userName)],
		components: companionRows(interaction, result.user, userId),
	});
};
