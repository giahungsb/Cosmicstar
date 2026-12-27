// Cosmicstar v3.0 đợt 2: menu mua đồ trong `cs shop` (chỉ người mở shop bấm được).
const { useHooks } = require("zihooks");
const { buyItem } = require("../../utils/shopCore.js");
const { buyResultEmbed } = require("../../utils/dot2Ui.js");

module.exports.data = {
	name: "S_shop_buy",
	type: "selectmenu",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const ownerId = String(interaction.customId || "").split(":")[1];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "🛍️ Đây là giỏ hàng của người khác nè — gõ `cs shop` để mở cửa hàng của mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const code = interaction.values?.[0];
	const result = await buyItem(DataBase, interaction.user.id, code);
	return interaction.reply({ embeds: [buyResultEmbed(interaction, result)], ephemeral: true });
};
