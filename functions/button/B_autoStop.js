// Cosmicstar v3.4.13: nút tắt phiên autohunt/autobattle.
// customId: "B_autoStop:<ownerId>". Chỉ chủ phiên bấm được.
const { useHooks } = require("zihooks");
const { stopSession } = require("../../utils/autoCore.js");

module.exports.data = {
	name: "B_autoStop",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const ownerId = String(interaction.customId || "").split(":")[1] || null;
	if (!ownerId || interaction.user.id !== ownerId) {
		return interaction.reply({ content: "⏹️ Đây là phiên tự động của người khác nè!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const stopped = await stopSession(DataBase, ownerId);
	if (!stopped.ok) {
		return interaction.reply({ content: "Phiên tự động đã dừng từ trước rồi nha!", ephemeral: true });
	}
	await interaction.update({ components: [] }).catch(() => null);
	return interaction.followUp({ content: stopped.summary }).catch(() =>
		interaction.reply({ content: stopped.summary, ephemeral: true }),
	);
};
