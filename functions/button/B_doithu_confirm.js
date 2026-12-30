// Cosmicstar v3.0 đợt 2: nút xác nhận đổi thú số lượng lớn.
// customId: B_doithu_confirm:<userId>:<spec>:<token> — token một lần
// gắn đúng kế hoạch đã cảnh báo (số con/shiny/mảnh) + hạn 5 phút.
// Nút cũ không token, nút hết hạn hoặc bấm đúp đều không đổi thêm.
const { useHooks } = require("zihooks");
const { parseConfirmSpec, exchangeAnimals } = require("../../utils/shardExchange.js");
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
	const { mode, token, baseSpec } = parseConfirmSpec(parts.slice(2).join(":"));
	if (!mode || !token) {
		return interaction.update({ content: "Nút này đã cũ rồi — gõ lại `cs doithu` nha!", embeds: [], components: [] });
	}
	const result = await exchangeAnimals(DataBase, interaction.user.id, {
		...mode,
		confirmToken: token,
		confirmBaseSpec: baseSpec,
	});
	if (!result.ok && result.reason === "stale_confirm") {
		return interaction.update({ content: "Nút xác nhận này đã hết hạn hoặc đã dùng rồi — gõ lại `cs doithu` nha!", embeds: [], components: [] });
	}
	return interaction.update({ embeds: [exchangeResultEmbed(interaction, result)], components: [] });
};
