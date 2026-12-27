// Cosmicstar v3.0 đợt 3: menu chọn loài làm bạn đồng hành.
// Chọn loài xong mở modal đặt tên (M_companion). Chỉ chủ thẻ chọn được.
const { companionNameModal } = require("../../utils/dot3Ui.js");

module.exports.data = {
	name: "S_companion_pick",
	type: "selectmenu",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const ownerId = String(interaction.customId || "").split(":")[1];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "🐾 Đây là vườn thú của người khác nè — gõ `cs thucung` để chọn bạn đồng hành của mình nha!", ephemeral: true });
	}
	const speciesKey = interaction.values?.[0];
	if (!speciesKey) return interaction.reply({ content: "Chưa chọn loài nào cả.", ephemeral: true });
	return interaction.showModal(companionNameModal(interaction.user.id, speciesKey));
};
