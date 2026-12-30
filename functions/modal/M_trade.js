// Cosmicstar v3.0 đợt 3: modal đặt thú/Star lên bàn trade.
// customId: M_trade:<animal|coin>:<sessionId>
// Đặt bàn xong sửa lại tin nhắn phiên và reset xác nhận (tradeCore lo).
const { useHooks } = require("zihooks");
const { getSession, addAnimal, setCoin } = require("../../utils/tradeCore.js");
const { tradeEmbed, tradeRow, tradeErrorText } = require("../../utils/dot3Ui.js");

module.exports.data = {
	name: "M_trade",
	type: "modal",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const kind = parts[1];
	const sessionId = parts[2];
	const session = getSession(sessionId);
	if (!session) {
		return interaction.reply({ content: tradeErrorText({ reason: "session_not_found" }), ephemeral: true });
	}
	if (interaction.user.id !== session.aId && interaction.user.id !== session.bId) {
		return interaction.reply({ content: tradeErrorText({ reason: "not_participant" }), ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userDB = await DataBase.ZiUser.findOne({ userID: interaction.user.id });

	let result;
	if (kind === "animal") {
		const loai = interaction.fields.getTextInputValue("loai");
		const soluong = parseInt(interaction.fields.getTextInputValue("soluong"), 10);
		result = addAnimal(session.id, interaction.user.id, loai, soluong, userDB);
	} else {
		const sao = parseInt(String(interaction.fields.getTextInputValue("sao")).replace(/[.,\s]/g, ""), 10);
		result = setCoin(session.id, interaction.user.id, sao, userDB);
	}

	if (!result.ok) {
		return interaction.reply({ content: tradeErrorText(result), ephemeral: true });
	}

	// Sửa tin nhắn phiên tại chỗ; modal submit không update trực tiếp
	// được tin nhắn gốc nên dùng session.message đã gắn lúc mở phiên.
	const names = session.names || {};
	if (session.message?.edit) {
		await session.message
			.edit({
				content: `🧺 <@${interaction.user.id}> vừa cập nhật bàn — xác nhận của cả hai đã reset, xem kỹ rồi cùng bấm Xác nhận nha!`,
				embeds: [tradeEmbed(interaction, session, names)],
				components: tradeRow(session),
			})
			.catch(() => {});
		return interaction.reply({ content: "✅ Đã đặt lên bàn! Xem lại phiên trade rồi cùng xác nhận nha.", ephemeral: true });
	}
	return interaction.reply({
		embeds: [tradeEmbed(interaction, session, names)],
		components: tradeRow(session),
	});
};
