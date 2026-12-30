const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { answerQuiz } = require("../../utils/quizCore.js");
const { fmt } = require("../../utils/gameEmbed.js");
const { waitText } = require("../../utils/todayChecklist.js");

// Cosmicstar v3.4.0 (đợt B): nút trả lời đố vui.
// customId: "B_dovui:<ownerId>:<ngày YYYY-MM-DD>:<vị trí nút 0-3>".
// Chỉ chủ câu hỏi bấm được; lượt trả lời ghi nguyên tử ở quizCore nên
// bấm nhiều nút cùng lúc cũng chỉ tính một lượt.
module.exports.data = {
	name: "B_dovui",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const ownerId = parts[1] || null;
	const dateKey = parts[2] || "";
	const choicePos = Number(parts[3]);
	if (!ownerId || interaction.user.id !== ownerId) {
		return interaction.reply({
			content: "🧠 Đây là câu đố của người khác nè — gõ `cs dovui` để nhận câu hỏi của mình nha!",
			ephemeral: true,
		});
	}

	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	const result = await answerQuiz(DataBase, interaction.user.id, choicePos, dateKey, new Date());

	if (!result.ok) {
		const messages = {
			already: `🧠 Hôm nay bạn đã trả lời rồi nè. Câu hỏi mới đến sau **${waitText(result.waitMs ?? 0)}** nữa nha!`,
			stale: "🧠 Câu đố này của ngày cũ rồi — gõ `cs dovui` để nhận câu hỏi hôm nay nha!",
			invalid_choice: "🧠 Đáp án không hợp lệ, gõ `cs dovui` để thử lại nha!",
		};
		// Gỡ nút khỏi tin nhắn cũ để khỏi bấm nhầm lần nữa (nếu sửa được).
		await interaction.update({ components: [] }).catch(() => null);
		return interaction.followUp({
			content: messages[result.reason] || "🧠 Chưa ghi được câu trả lời, thử lại sau nha!",
			ephemeral: true,
		}).catch(() => null);
	}

	const embed = new EmbedBuilder()
		.setTitle(result.correct ? "🎉 Chính xác!" : "💡 Chưa đúng rồi")
		.setColor(result.correct ? "#2ECC71" : "#E74C3C")
		.setDescription(
			(result.correct ?
				`Bạn chọn **${result.chosenChoice}** — đúng đáp án!\n\n🎁 Thưởng: **+${fmt(result.reward)} Star ✨**`
			:	`Bạn chọn **${result.chosenChoice}**, đáp án đúng là **${result.correctChoice}**.`) +
				`\n\n${result.explain}\n\n🏦 Số dư mới: **${fmt(result.user.coin)} Star ✨** · 🧠 Đã đúng ${fmt(result.user.quizCorrect || 0)}/${fmt(result.user.quizTotal || 0)} câu`,
		)
		.setFooter({ text: "Cosmicstar ✨ Mai quay lại đố vui tiếp nha", iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
	// Cập nhật chính tin nhắn câu hỏi thành kết quả và gỡ nút.
	return interaction.update({ embeds: [embed], components: [] }).catch(() =>
		interaction.reply({ embeds: [embed], ephemeral: true }),
	);
};
