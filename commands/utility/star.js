// Slash: /star xem|them|tru
// Prefix: cs sao [@user] · cs addstar @user 1000 [lý do] ·
//         cs removestar @user 1000 [lý do]
// Thêm/trừ Star chỉ dành cho chủ server, Administrator hoặc Owner bot.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField } = require("discord.js");
const { xpProgress, fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { useHooks } = require("zihooks");

const MAX_ADMIN_AMOUNT = 1000000;
const amountOption = {
	name: "sotien",
	description: "Số Star (1 - 1.000.000)",
	type: 4,
	required: true,
	min_value: 1,
	max_value: MAX_ADMIN_AMOUNT,
};
const reasonOption = {
	name: "lydo",
	description: "Lý do điều chỉnh Star (không bắt buộc)",
	type: 3,
	required: false,
	max_length: 100,
};

module.exports.data = {
	name: "star",
	alias: ["sao", "balance", "bal", "addstar", "add-star", "removestar", "remove-star"],
	description: "Xem số dư Star; admin thêm hoặc trừ Star",
	type: 1,
	options: [
		{
			type: 1,
			name: "xem",
			description: "Kiểm tra số dư Star",
			options: [{ name: "user", description: "Kiểm tra Star của người dùng khác", type: 6, required: false }],
		},
		{
			type: 1,
			name: "them",
			description: "Thêm Star cho người dùng (chỉ admin)",
			options: [{ name: "user", description: "Người được thêm Star", type: 6, required: true }, amountOption, reasonOption],
		},
		{
			type: 1,
			name: "tru",
			description: "Trừ Star của người dùng (chỉ admin)",
			options: [{ name: "user", description: "Người bị trừ Star", type: 6, required: true }, amountOption, reasonOption],
		},
	],
	integration_types: [0],
	contexts: [0, 1],
};

function isAdmin(interaction) {
	const config = useHooks.get("config");
	const userId = interaction.user?.id || interaction.author?.id;
	if (userId && config?.OwnerID?.includes(userId)) return true;
	if (interaction.guild?.ownerId && interaction.guild.ownerId === userId) return true;
	return Boolean(interaction.member?.permissions?.has?.(PermissionsBitField.Flags.Administrator));
}

async function adjustStar(interaction, action) {
	if (!isAdmin(interaction)) {
		return interaction.reply({ content: "Chỉ **chủ server / Administrator** mới thêm hoặc trừ Star được nha.", ephemeral: true });
	}
	const targetUser = interaction.options?.getUser?.("user");
	const amount = interaction.options?.getInteger?.("sotien");
	const reason = interaction.options?.getString?.("lydo") || "Admin điều chỉnh Star";
	const usage = action === "them" ? "`cs addstar @user 1000 [lý do]`" : "`cs removestar @user 1000 [lý do]`";
	if (!targetUser) return interaction.reply({ content: `Thiếu người dùng rồi nè. Dùng ${usage} nha.`, ephemeral: true });
	if (targetUser.bot) return interaction.reply({ content: "Bot không giữ Star đâu, chọn người thật nha.", ephemeral: true });
	if (!Number.isInteger(amount) || amount < 1 || amount > MAX_ADMIN_AMOUNT) {
		return interaction.reply({ content: `Số Star phải là số nguyên từ **1** tới **${fmt(MAX_ADMIN_AMOUNT)}**. Dùng ${usage} nha.`, ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) return interaction.reply({ content: "Không kết nối được dữ liệu Star, thử lại sau nha.", ephemeral: true });

	let updatedUser;
	if (action === "them") {
		updatedUser = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: targetUser.id },
			{ $inc: { coin: amount }, $setOnInsert: { name: targetUser.username, userID: targetUser.id, xp: 0, level: 1 } },
			{ new: true, upsert: true, setDefaultsOnInsert: true },
		);
	} else {
		updatedUser = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: targetUser.id, coin: { $gte: amount } },
			{ $inc: { coin: -amount } },
			{ new: true, upsert: false },
		);
		if (!updatedUser) {
			const existingUser = await DataBase.ZiUser.findOne({ userID: targetUser.id }).catch(() => null);
			return interaction.reply({
				content: `**${targetUser.username}** chỉ còn **${fmt(Number(existingUser?.coin || 0))} Star** trong ví, chưa đủ để trừ **${fmt(amount)} Star**.`,
				ephemeral: true,
			});
		}
	}

	const embed = new EmbedBuilder()
		.setTitle(action === "them" ? "✨ Đã thêm Star" : "✨ Đã trừ Star")
		.setColor(action === "them" ? "#00C853" : "#FF7043")
		.setDescription(
			`${action === "them" ? "Đã thêm" : "Đã trừ"} **${fmt(amount)} Star** ${action === "them" ? "cho" : "của"} <@${targetUser.id}>.\n` +
				`👛 Số dư ví mới: **${fmt(Number(updatedUser?.coin || 0))} Star**\n📝 Lý do: ${reason}`,
		)
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client?.user?.displayAvatarURL?.() })
		.setTimestamp();
	return interaction.reply({ embeds: [embed], ephemeral: true, allowedMentions: { parse: [] } });
}

async function viewStar(interaction) {
	const targetUser = interaction.options?.getUser?.("user") || interaction.user;
	const DataBase = useHooks.get("db");
	let coin = 0;
	let bankCoin = 0;
	let level = 1;
	let xp = 1;
	let starPoints = 0;
	let luckPoints = 0;
	let huntStreak = 0;
	let totalAnimals = 0;
	try {
		if (!DataBase) {
			return interaction.reply({
				embeds: [new EmbedBuilder().setTitle("❌ Lỗi Database").setColor("#FF0000").setDescription("Không thể kết nối đến database. Vui lòng thử lại sau!")],
				ephemeral: true,
			});
		}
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
	} catch (error) {
		console.error("Star command error:", error);
		return interaction.reply({
			embeds: [new EmbedBuilder().setTitle("❌ Lỗi").setColor("#FF0000").setDescription("Có lỗi xảy ra khi truy xuất thông tin. Vui lòng thử lại!")],
			ephemeral: true,
		});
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
	if (huntStreak >= 3) embed.addFields({ name: "🔥 Chuỗi săn", value: `Đang nóng tay **x${huntStreak}** — săn tiếp kẻo nguội!`, inline: false });
	if (coin + bankCoin === 0) embed.setDescription(`**${displayName}** chưa có Star nào! Gõ \`/daily\` nhận Star đầu tiên ${possessive} đi nè ✨`);
	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId("B_startHunt").setLabel("Đi săn").setStyle(ButtonStyle.Success).setEmoji("🏹"),
		new ButtonBuilder().setCustomId("B_huntZoo").setLabel("Vườn thú").setStyle(ButtonStyle.Secondary).setEmoji("🦁"),
	);
	return interaction.reply({ embeds: [embed], components: [row] });
}

module.exports.execute = async ({ interaction }) => {
	const action = interaction._starAction || interaction.options?.getSubcommand?.(false) || "xem";
	if (action === "them" || action === "tru") return adjustStar(interaction, action);
	return viewStar(interaction);
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const invoked = String(message.content || "").trim().split(/\s+/)[1]?.toLowerCase();
	const first = String(tokens[0] || "").toLowerCase();
	let action = "xem";
	let rest = tokens;
	if (["addstar", "add-star"].includes(invoked)) action = "them";
	else if (["removestar", "remove-star"].includes(invoked)) action = "tru";
	else if (["them", "add"].includes(first)) {
		action = "them";
		rest = tokens.slice(1);
	} else if (["tru", "remove"].includes(first)) {
		action = "tru";
		rest = tokens.slice(1);
	} else if (first === "xem") rest = tokens.slice(1);
	const mention = message.mentions?.users?.first?.() || null;
	const withoutMention = rest.filter((token) => !/^<@!?[\w-]+>$/.test(token));
	const amountToken = withoutMention.find((token) => /^\d[\d.,]*$/.test(token)) || null;
	const amount = amountToken ? Number(amountToken.replace(/[.,]/g, "")) : null;
	const reasonTokens = withoutMention.filter((token) => token !== amountToken);
	message._starAction = action;
	message.options = {
		getSubcommand: () => action,
		getUser: () => mention,
		getInteger: () => amount,
		getString: () => (reasonTokens.length ? reasonTokens.join(" ") : null),
	};
	return module.exports.execute({ interaction: message });
};
