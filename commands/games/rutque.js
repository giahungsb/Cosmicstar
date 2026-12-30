const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { drawFortune, FORTUNE_TIERS } = require("../../utils/fortuneCore.js");
const { fmt } = require("../../utils/gameEmbed.js");
const { waitText } = require("../../utils/todayChecklist.js");

// Cosmicstar v3.4.0 (đợt B): rút quẻ hằng ngày, 1 lần/ngày theo giờ VN.
// Thưởng Star ✨ theo bậc quẻ; quẻ Thần thoại cực hiếm (0,5%) thưởng
// 2.000 Star ✨. Chống nhận lặp nằm ở utils/fortuneCore.js.
module.exports.data = {
	name: "rutque",
	alias: ["xinque"],
	description: "Rút quẻ hôm nay nhận Star ✨ (1 lần/ngày)",
	type: 1,
	options: [],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	ephemeral: true,
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const result = await drawFortune(DataBase, interaction.user.id, new Date());

	if (!result.ok) {
		const embed = new EmbedBuilder()
			.setTitle("🧧 Hôm nay bạn đã rút quẻ rồi")
			.setColor("#FFA500")
			.setDescription(
				`**${userName}** đã nhận quẻ của hôm nay rồi nè.\nQuẻ mới sẽ sẵn sàng sau **${waitText(result.waitMs ?? 0)}** nữa (qua 0 giờ giờ Việt Nam).`,
			)
			.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
			.setFooter({ text: "Cosmicstar ✨ Rút quẻ mỗi ngày", iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		return interaction.reply({ embeds: [embed], ephemeral: true });
	}

	const meta = FORTUNE_TIERS[result.tier];
	const embed = new EmbedBuilder()
		.setTitle(`${meta.icon} ${meta.label}: ${result.fortune.title}`)
		.setColor(meta.color)
		.setDescription(`**${userName}** rút được quẻ hôm nay:\n\n“${result.fortune.text}”`)
		.addFields(
			{ name: "🎁 Thưởng quẻ", value: `**+${fmt(result.reward)} Star ✨**`, inline: true },
			{ name: "🏦 Số dư mới", value: `${fmt(result.user.coin)} Star ✨`, inline: true },
			{ name: "🧧 Tổng số quẻ đã rút", value: `${fmt(result.user.fortuneCount || 0)} lần`, inline: true },
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({ text: "Cosmicstar ✨ Mai quay lại rút quẻ tiếp nha", iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
	return interaction.reply({ embeds: [embed] });
};
