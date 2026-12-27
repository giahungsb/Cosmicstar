// Cosmicstar v3.0 đợt 3: nút trong phiên trade.
// customId: B_trade:<animal|coin|confirm|cancel>:<sessionId>
// Chỉ hai người trong phiên bấm được (kiểm tra ở tradeCore).
const { useHooks } = require("zihooks");
const { getSession, cancelSession, confirmTrade } = require("../../utils/tradeCore.js");
const { tradeEmbed, tradeRow, tradeAnimalModal, tradeCoinModal, tradeErrorText } = require("../../utils/dot3Ui.js");

module.exports.data = {
	name: "B_trade",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const action = parts[1];
	const sessionId = parts[2];
	const session = getSession(sessionId);
	if (!session) {
		return interaction.reply({ content: tradeErrorText({ reason: "session_not_found" }), ephemeral: true });
	}
	if (interaction.user.id !== session.aId && interaction.user.id !== session.bId) {
		return interaction.reply({ content: tradeErrorText({ reason: "not_participant" }), ephemeral: true });
	}
	const names = session.names || {};

	if (action === "animal") return interaction.showModal(tradeAnimalModal(session.id));
	if (action === "coin") return interaction.showModal(tradeCoinModal(session.id));

	if (action === "cancel") {
		const result = cancelSession(session.id, interaction.user.id);
		if (!result.ok) return interaction.reply({ content: tradeErrorText(result), ephemeral: true });
		return interaction.update({
			content: `❌ <@${interaction.user.id}> đã hủy phiên trade — không ai mất gì.`,
			embeds: [tradeEmbed(interaction, session, names)],
			components: [],
		});
	}

	if (action === "confirm") {
		const DataBase = useHooks.get("db");
		if (!DataBase?.ZiUser) {
			return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
		}
		// Gỡ nút ngay để tránh bấm đôi trong lúc chốt (tradeCore cũng chặn).
		await interaction.deferUpdate().catch(() => {});
		const result = await confirmTrade(DataBase, session.id, interaction.user.id);
		if (result.ok && result.waiting) {
			return interaction.message
				.edit({
					content: `✅ <@${interaction.user.id}> đã xác nhận — chờ người kia xác nhận nữa là chốt!`,
					embeds: [tradeEmbed(interaction, session, names)],
					components: tradeRow(session),
				})
				.catch(() => {});
		}
		if (result.ok && result.executed) {
			return interaction.message
				.edit({
					content: `🎉 Trao đổi thành công giữa <@${session.aId}> và <@${session.bId}>! Kiểm tra vườn thú bằng \`cs zoo\` nha.`,
					embeds: [tradeEmbed(interaction, session, names)],
					components: [],
				})
				.catch(() => {});
		}
		// Chốt không được: phiên mở lại (nếu còn hạn) để sửa bàn.
		return interaction.message
			.edit({
				content: `⚠️ ${tradeErrorText(result)}`,
				embeds: [tradeEmbed(interaction, session, names)],
				components: tradeRow(session),
			})
			.catch(() => {});
	}

	return interaction.reply({ content: "Nút này đã cũ rồi — mở phiên mới bằng `cs trade @bạn` nha!", ephemeral: true });
};
