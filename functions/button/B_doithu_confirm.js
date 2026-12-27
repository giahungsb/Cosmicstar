// Cosmicstar v3.0 đợt 2: nút xác nhận đổi thú số lượng lớn.
// customId: B_doithu_confirm:<userId>:<spec> — kế hoạch được lập lại từ
// DB mới nhất lúc bấm, không dùng số liệu cũ trên embed.
const { useHooks } = require("zihooks");
const { parseSpec, exchangeAnimals } = require("../../utils/shardExchange.js");
const { exchangeResultEmbed } = require("../../utils/dot2Ui.js");

module.exports.data = {
	name: "B_doithu_confirm",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const ownerId = parts[1];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "💠 Đây là vườn thú của người khác nè — gõ `cs doithu` để đổi thú của mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const mode = parseSpec(parts.slice(2).join(":"));
	if (!mode) {
		return interaction.update({ content: "Nút này đã cũ rồi — gõ lại `cs doithu` nha!", embeds: [], components: [] });
	}
	const result = await exchangeAnimals(DataBase, interaction.user.id, mode);
	return interaction.update({ embeds: [exchangeResultEmbed(interaction, result)], components: [] });
};
