// Cosmicstar v3.0 đợt 3: nút mua vé xổ số nhanh.
// customId: B_lottery:buy:<userId>:<số vé> — chỉ người mở bảng mua được
// (vé vào đúng tài khoản người bấm, không mua hộ).
const { useHooks } = require("zihooks");
const { buyTickets, getLotteryView } = require("../../utils/lotteryCore.js");
const { lotteryEmbed, lotteryRow, lotteryBuyResultText } = require("../../utils/dot3Ui.js");

module.exports.data = {
	name: "B_lottery",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const ownerId = parts[2];
	const count = parseInt(parts[3], 10);
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "🎟️ Đây là bảng xổ số của người khác — gõ `cs xoso` để mua vé cho mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser || !DataBase?.ZiData) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const result = await buyTickets(DataBase, userId, count);
	if (!result.ok) return interaction.reply({ content: lotteryBuyResultText(result), ephemeral: true });
	const view = await getLotteryView(DataBase, userId);
	return interaction.update({
		content: lotteryBuyResultText(result),
		embeds: [lotteryEmbed(interaction, view, userName)],
		components: [lotteryRow(userId)],
	});
};
