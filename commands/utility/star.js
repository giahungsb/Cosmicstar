const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { xpProgress, fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { useHooks } = require("zihooks");

const starCoinEmoji = "✨"; // Star emoji

module.exports.data = {
	name: "star",
	alias: ["sao", "balance", "bal"],
	description: "Kiểm tra số dư Star của bạn",
	type: 1,
	options: [
		{
			name: "user",
			description: "Kiểm tra Star của người dùng khác",
			type: 6,
			required: false,
		},
	],
	integration_types: [0],
	contexts: [0, 1],
};

/**
 * @param { object } command - object command
 * @param { import("discord.js").CommandInteraction } command.interaction - interaction
 * @param { import("../../lang/vi.js") } command.lang - language
 */
module.exports.execute = async ({ interaction, lang }) => {
	const targetUser = interaction.options.getUser("user") || interaction.user;
	const DataBase = useHooks.get("db");

	let coin = 0;
	let bankCoin = 0; // Cosmicstar v3.1: ngân hàng Star
	let level = 1;
	let xp = 1;
	let starPoints = 0;
	let luckPoints = 0;
	let huntStreak = 0;
	let totalAnimals = 0;

	try {
		if (DataBase) {
			const userDB = await DataBase.ZiUser.findOne({ userID: targetUser.id });
			if (userDB) {
				coin = userDB.coin || 0;
				bankCoin = userDB.bankCoin || 0;
				level = userDB.level || 1;
				xp = userDB.xp || 1;
				starPoints = userDB.starPoints || 0;
				luckPoints = userDB.luckPoints || 0;
				huntStreak = userDB.huntStreak || 0;
				totalAnimals = userDB.totalAnimals || 0;
			}
		} else {
			const errorEmbed = new EmbedBuilder()
				.setTitle("❌ Lỗi Database")
				.setColor("#FF0000")
				.setDescription("Không thể kết nối đến database. Vui lòng thử lại sau!");
			return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
		}
	} catch (error) {
		console.error("Star command error:", error);
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Lỗi")
			.setColor("#FF0000")
			.setDescription("Có lỗi xảy ra khi truy xuất thông tin. Vui lòng thử lại!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}

	const targetUserName = targetUser.member?.displayName ?? targetUser.globalName ?? targetUser.username;
	const displayName = targetUser.id === interaction.user.id ? "bạn" : targetUserName;
	const possessive = targetUser.id === interaction.user.id ? "của bạn" : `của ${targetUserName}`;

	const xpInfo = xpProgress(level, xp);
	const embed = new EmbedBuilder()
		.setTitle("✨ Ví Star")
		.setColor("#FFD700")
		.setDescription(
			`**${displayName}** đang có **${fmt(coin + bankCoin)} Star** ✨\n` +
				`👛 Ví **${fmt(coin)}** · 🏦 Ngân hàng **${fmt(bankCoin)}** (\`/nganhang sodu\`)\n` +
				`📈 Cấp **${level}** ${xpInfo.bar} \`${fmt(xpInfo.current)}/${fmt(xpInfo.threshold)} XP\``,
		)
		.addFields(
			{ name: "🌟 Điểm Tinh Tú", value: `**${fmt(starPoints)}**`, inline: true },
			{ name: "🍀 May mắn", value: `**${fmt(luckPoints)}**`, inline: true },
			{ name: "🦁 Tổng thú", value: `**${fmt(totalAnimals)}**`, inline: true },
		)
		.setThumbnail(targetUser.displayAvatarURL({ dynamic: true }))
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();

	if (huntStreak >= 3) {
		embed.addFields({ name: "🔥 Chuỗi săn", value: `Đang nóng tay **x${huntStreak}** — săn tiếp kẻo nguội!`, inline: false });
	}
	if (coin + bankCoin === 0) {
		embed.setDescription(`**${displayName}** chưa có Star nào! Gõ \`/daily\` nhận Star đầu tiên ${possessive} đi nè ✨`);
	}

	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId("B_startHunt").setLabel("Đi săn").setStyle(ButtonStyle.Success).setEmoji("🏹"),
		new ButtonBuilder().setCustomId("B_huntZoo").setLabel("Vườn thú").setStyle(ButtonStyle.Secondary).setEmoji("🦁"),
	);

	await interaction.reply({ embeds: [embed], components: [row] });
};
