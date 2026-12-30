const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const { quizForUser, getQuizState, QUIZ_REWARD } = require("../../utils/quizCore.js");
const { waitText } = require("../../utils/todayChecklist.js");

// Cosmicstar v3.4.0 (đợt B): đố vui hằng ngày — một câu chung cho mọi
// người theo ngày VN, đáp án xáo trộn riêng từng người, bấm nút trả lời
// (functions/button/B_dovui.js). Đúng thưởng 100 Star ✨, mỗi người đúng
// 1 lượt/ngày; chốt chống farm nằm ở utils/quizCore.js.
module.exports.data = {
	name: "dovui",
	alias: ["quiz"],
	description: "Đố vui hằng ngày, trả lời đúng nhận 100 Star ✨ (1 lượt/ngày)",
	type: 1,
	options: [],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	ephemeral: true,
	cooldown: 0,
};

const LETTERS = ["A", "B", "C", "D"];

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	const now = new Date();
	const state = await getQuizState(DataBase, interaction.user.id, now);
	if (state.answered) {
		const embed = new EmbedBuilder()
			.setTitle("🧠 Hôm nay bạn đã trả lời rồi")
			.setColor("#FFA500")
			.setDescription(
				`Mỗi người chỉ có một lượt đố vui mỗi ngày thôi nè.\nCâu hỏi mới sẽ đến sau **${waitText(state.waitMs)}** nữa (qua 0 giờ giờ Việt Nam).`,
			)
			.setFooter({ text: "Cosmicstar ✨ Đố vui mỗi ngày", iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		return interaction.reply({ embeds: [embed], ephemeral: true });
	}

	const quiz = quizForUser(interaction.user.id, now);
	const embed = new EmbedBuilder()
		.setTitle("🧠 Đố vui hôm nay")
		.setColor("#3498DB")
		.setDescription(
			`**${quiz.question}**\n\n` +
				quiz.choices.map((choice, i) => `**${LETTERS[i]}.** ${choice}`).join("\n") +
				`\n\nTrả lời đúng nhận **${QUIZ_REWARD} Star ✨**. Chỉ có một lượt thôi, chọn kỹ nha!`,
		)
		.setFooter({ text: "Cosmicstar ✨ Đố vui mỗi ngày", iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();

	// customId "B_dovui:<ownerId>:<ngày>:<vị trí nút>" — dispatcher định
	// tuyến theo tên trước dấu ":" đầu tiên.
	const row = new ActionRowBuilder().addComponents(
		quiz.choices.map((choice, i) =>
			new ButtonBuilder()
				.setCustomId(`B_dovui:${interaction.user.id}:${quiz.dateKey}:${i}`)
				.setLabel(`${LETTERS[i]}. ${choice}`.slice(0, 80))
				.setStyle(ButtonStyle.Primary),
		),
	);
	return interaction.reply({ embeds: [embed], components: [row] });
};
