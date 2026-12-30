// Cosmicstar v3.0 đợt 3: nút chấp nhận/từ chối cầu hôn + xác nhận ly hôn.
// customId:
//   B_marry:accept|reject:<proposerId>:<targetId>:<ringCode|any>:<expiresAt>
//   B_marry:divorce:<userId>:<partnerId>[:<expiresAt>]
//   B_marry:divorce_cancel:<userId>[:<expiresAt>]
// Chỉ người được cầu hôn bấm được accept/reject; lời cầu hết hạn 5 phút.
// Nút ly hôn đối chiếu snapshot partnerId (nút cũ thiếu expiry vẫn đối
// chiếu) để nút cũ không ly hôn nhầm bạn đời mới.
const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { acceptMarriage, divorce } = require("../../utils/marriageCore.js");
const { marriageErrorText } = require("../../utils/dot3Ui.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports.data = {
	name: "B_marry",
	type: "button",
	cooldown: 0,
};

function resultEmbed(interaction, title, color, description) {
	return new EmbedBuilder()
		.setTitle(title)
		.setColor(color)
		.setDescription(description)
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client?.user?.displayAvatarURL?.() })
		.setTimestamp();
}

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const action = parts[1];
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	if (action === "accept" || action === "reject") {
		const [, , proposerId, targetId, ringCode, expiresAtRaw] = parts;
		if (interaction.user.id !== targetId) {
			return interaction.reply({ content: "💞 Lời cầu hôn này dành cho người khác — chỉ người được cầu mới trả lời được nha!", ephemeral: true });
		}
		if (Date.now() > Number(expiresAtRaw || 0)) {
			return interaction.update({
				content: "",
				embeds: [resultEmbed(interaction, "⏰ Lời cầu hôn đã hết hạn", "#95A5A6", `<@${proposerId}> ơi, lời cầu hôn đã quá 5 phút. Muốn ngỏ lời lại thì gõ \`cs ketduyen @bạn\` nha!`)],
				components: [],
			});
		}
		if (action === "reject") {
			return interaction.update({
				content: "",
				embeds: [resultEmbed(interaction, "💔 Lời cầu hôn bị từ chối", "#95A5A6", `<@${targetId}> đã nhẹ nhàng từ chối. Nhẫn vẫn ở nguyên trong túi của <@${proposerId}> — bầu trời sao còn nhiều duyên khác mà 🌙`)],
				components: [],
			});
		}
		const result = await acceptMarriage(DataBase, proposerId, targetId, new Date(), { ringCode });
		if (!result.ok) {
			return interaction.update({
				content: "",
				embeds: [resultEmbed(interaction, "💞 Chưa kết duyên được", "#FF6B9D", marriageErrorText(result))],
				components: [],
			});
		}
		const ringLabel = result.ringItem ? `${result.ringItem.icon} **${result.ringItem.name}**` : "💍 **nhẫn kết duyên**";
		return interaction.update({
			content: "",
			embeds: [
				resultEmbed(
					interaction,
					"🎉 Kết duyên thành công!",
					"#FF9FB2",
					`<@${proposerId}> 💞 <@${targetId}> chính thức thành một cặp dưới bầu trời sao, với ${ringLabel} làm chứng!\n\n` +
						"Hai bạn hiện trong hồ sơ của nhau (`cs profile`), điểm danh mỗi ngày thêm +25 Star. Chúc mừng hai bạn! ✨",
				),
			],
			components: [],
		});
	}

	if (action === "divorce" || action === "divorce_cancel") {
		const userId = parts[2];
		if (interaction.user.id !== userId) {
			return interaction.reply({ content: "💔 Đây là chuyện của người khác nè.", ephemeral: true });
		}
		// divorce: parts[3] = snapshot partner, parts[4] = expiry (nút mới).
		// divorce_cancel: parts[3] = expiry (nút mới). Nút cũ thiếu expiry
		// vẫn qua đối chiếu partner bên dưới.
		const partnerSnapshot = action === "divorce" ? parts[3] : null;
		const expiresAtRaw = action === "divorce" ? parts[4] : parts[3];
		if (expiresAtRaw && Date.now() > Number(expiresAtRaw)) {
			return interaction.update({
				embeds: [
					resultEmbed(
						interaction,
						"⏰ Xác nhận đã hết hạn",
						"#95A5A6",
						"Nút xác nhận này đã quá 5 phút nên không còn hiệu lực. Muốn ly hôn thì gõ lại `cs lyhon` để xác nhận lại nha!",
					),
				],
				components: [],
			});
		}
		if (action === "divorce_cancel") {
			return interaction.update({
				embeds: [resultEmbed(interaction, "💞 Vẫn ở lại bên nhau", "#FF9FB2", "Quyết định sáng suốt! Hai bạn vẫn là một cặp như cũ.")],
				components: [],
			});
		}
		if (!partnerSnapshot) {
			return interaction.update({
				embeds: [
					resultEmbed(
						interaction,
						"💔 Nút xác nhận đã cũ",
						"#FF6B9D",
						"Nút này không ghi rõ ly hôn với ai nên mình không dám xử lý. Gõ lại `cs lyhon` để xác nhận lại nha!",
					),
				],
				components: [],
			});
		}
		const result = await divorce(DataBase, userId, partnerSnapshot);
		if (!result.ok) {
			return interaction.update({
				embeds: [resultEmbed(interaction, "💔 Chưa ly hôn được", "#FF6B9D", marriageErrorText(result))],
				components: [],
			});
		}
		return interaction.update({
			embeds: [
				resultEmbed(
					interaction,
					"💔 Đã chia tay",
					"#95A5A6",
					`<@${userId}> và <@${result.partnerID}> đã đường ai nấy đi. Nhẫn không hoàn lại — chúc cả hai sớm tìm được duyên mới dưới bầu trời sao 🌙`,
				),
			],
			components: [],
		});
	}

	return interaction.reply({ content: "Nút này đã cũ rồi — gõ lại `cs ketduyen xem` nha!", ephemeral: true });
};
