// Cosmicstar v3.0 đợt 2: nút hủy đổi thú (chỉ chủ vườn bấm được).
module.exports.data = {
	name: "B_doithu_cancel",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const ownerId = String(interaction.customId || "").split(":")[1];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "💠 Đây là vườn thú của người khác nè!", ephemeral: true });
	}
	return interaction.update({ content: "🦁 Đã hủy — thú vẫn ở yên trong vườn, không đổi nữa.", embeds: [], components: [] });
};
