const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const { JOBS, resolveJob, getWorkState, doWork, workResultText } = require("../../utils/workCore.js");
const { fmt } = require("../../utils/gameEmbed.js");
const { waitText } = require("../../utils/todayChecklist.js");

// Cosmicstar v3.4.0 (đợt B): đi làm kiếm Star ✨, mỗi giờ một ca.
// Chọn nghề bằng option (slash: /dilam nghe:...; prefix: cs dilam thomo
// hoặc cs dilam thợ mỏ) hoặc bấm nút khi gọi không tham số.
// Cân bằng/cooldown/chống nhận lặp nằm ở utils/workCore.js.
module.exports.data = {
	name: "dilam",
	alias: ["lamviec", "work"],
	description: "Đi làm kiếm Star ✨ theo nghề (1 giờ/ca)",
	type: 1,
	options: [
		{
			type: 3,
			name: "nghe",
			description: "Nghề bạn muốn làm ca này (để trống để chọn bằng nút)",
			required: false,
			choices: JOBS.map((job) => ({ name: `${job.icon} ${job.name} (${job.min}-${job.max} Star ✨)`, value: job.id })),
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	ephemeral: true,
	cooldown: 0,
};

function cooldownEmbed(interaction, waitMs) {
	return new EmbedBuilder()
		.setTitle("💼 Đang trong giờ nghỉ")
		.setColor("#FFA500")
		.setDescription(`Bạn vừa làm xong một ca rồi nè, nghỉ ngơi chút đã.\nCa tiếp theo bắt đầu sau **${waitText(waitMs)}** nữa nha!`)
		.setFooter({ text: "Cosmicstar ✨ Đi làm mỗi giờ một ca", iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
}

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const now = new Date();
	const jobInput = interaction.options?.getString?.("nghe") || null;
	const job = resolveJob(jobInput);

	if (jobInput && !job) {
		return interaction.reply({
			content: `💼 Chưa có nghề "${jobInput}" đâu nè. Chọn một trong các nghề: ${JOBS.map((j) => `${j.icon} ${j.name}`).join(", ")}.`,
			ephemeral: true,
		});
	}

	// Đã chọn nghề: làm ca ngay (core tự chặn cooldown/nhận lặp).
	if (job) {
		const result = await doWork(DataBase, interaction.user.id, job.id, now);
		if (!result.ok) {
			if (result.reason === "cooldown") {
				return interaction.reply({ embeds: [cooldownEmbed(interaction, result.waitMs)], ephemeral: true });
			}
			return interaction.reply({ content: "💼 Chưa bắt đầu ca được, thử lại sau vài giây nha!", ephemeral: true });
		}
		const view = workResultText(result, userName, fmt);
		const embed = new EmbedBuilder()
			.setTitle(view.title)
			.setColor(view.color)
			.setDescription(view.description)
			.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
			.setFooter({ text: "Cosmicstar ✨ Đi làm mỗi giờ một ca", iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		return interaction.reply({ embeds: [embed] });
	}

	// Chưa chọn nghề: đang cooldown thì báo chờ, sẵn sàng thì hiện nút.
	const state = await getWorkState(DataBase, interaction.user.id, now);
	if (state.ok && !state.ready) {
		return interaction.reply({ embeds: [cooldownEmbed(interaction, state.waitMs)], ephemeral: true });
	}

	const embed = new EmbedBuilder()
		.setTitle("💼 Chọn nghề cho ca này")
		.setColor("#3498DB")
		.setDescription(
			`**${userName}** muốn làm nghề gì?\n\n` +
				JOBS.map(
					(j) =>
						`${j.icon} **${j.name}**: ${fmt(j.min)}-${fmt(j.max)} Star ✨/ca · rủi ro sự cố ${Math.round(j.riskChance * 100)}%`,
				).join("\n") +
				"\n\nMỗi ca cách nhau 1 giờ. Nghề thưởng cao thường rủi ro hơn một chút!",
		)
		.setFooter({ text: "Cosmicstar ✨ Đi làm mỗi giờ một ca", iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();

	// customId "B_dilam:<ownerId>:<jobId>", hai hàng nút (tối đa 5/hàng).
	const rows = [];
	for (let i = 0; i < JOBS.length; i += 3) {
		rows.push(
			new ActionRowBuilder().addComponents(
				JOBS.slice(i, i + 3).map((j) =>
					new ButtonBuilder()
						.setCustomId(`B_dilam:${interaction.user.id}:${j.id}`)
						.setLabel(`${j.icon} ${j.name}`)
						.setStyle(ButtonStyle.Primary),
				),
			),
		);
	}
	return interaction.reply({ embeds: [embed], components: rows });
};
