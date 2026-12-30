const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { doWork, workResultText } = require("../../utils/workCore.js");
const { fmt } = require("../../utils/gameEmbed.js");
const { waitText } = require("../../utils/todayChecklist.js");

// Cosmicstar v3.4.0 (đợt B): nút chọn nghề đi làm.
// customId: "B_dilam:<ownerId>:<jobId>". Chỉ chủ danh sách bấm được;
// cooldown và chống nhận lặp khi bấm song song nằm ở workCore.
module.exports.data = {
	name: "B_dilam",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const ownerId = parts[1] || null;
	const jobId = parts[2] || "";
	if (!ownerId || interaction.user.id !== ownerId) {
		return interaction.reply({
			content: "💼 Đây là ca làm của người khác nè — gõ `cs dilam` để chọn nghề của mình nha!",
			ephemeral: true,
		});
	}

	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const result = await doWork(DataBase, interaction.user.id, jobId, new Date());

	if (!result.ok) {
		const message =
			result.reason === "cooldown" ?
				`💼 Bạn vừa làm xong một ca rồi, ca tiếp theo sau **${waitText(result.waitMs ?? 0)}** nữa nha!`
			: result.reason === "unknown_job" ? "💼 Nghề này không còn nữa — gõ `cs dilam` để chọn lại nha!"
			: "💼 Chưa bắt đầu ca được, thử lại sau vài giây nha!";
		await interaction.update({ components: [] }).catch(() => null);
		return interaction.followUp({ content: message, ephemeral: true }).catch(() => null);
	}

	const view = workResultText(result, userName, fmt);
	const embed = new EmbedBuilder()
		.setTitle(view.title)
		.setColor(view.color)
		.setDescription(view.description)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({ text: "Cosmicstar ✨ Đi làm kiếm Star ✨, mỗi giờ một ca", iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
	return interaction.update({ embeds: [embed], components: [] }).catch(() =>
		interaction.reply({ embeds: [embed], ephemeral: true }),
	);
};
