const { EmbedBuilder, ButtonBuilder, ActionRowBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const { createImageStudioAttachment } = require("../../utility/imageStudio");
const { fmt, xpProgress, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { applyFrame, equippedColorHex, badgeLine, normalizeInventory } = require("../../utils/shopCatalog.js");
const { companionProfileLine } = require("../../utils/companionCore.js");
const { achievementBadgeLine, summarizeAchievements } = require("../../utils/achievementsCore.js");

// Cosmicstar: hồ sơ người chơi — ảnh thẻ cấp độ như cũ + embed chi tiết
// đợt 2 (danh hiệu/khung/màu đang đeo, huy hiệu, mảnh Tinh Tú, chuỗi
// điểm danh, điểm Tinh Tú/may mắn). Ảnh lỗi/chậm thì vẫn còn embed.
module.exports.data = {
	name: "profile",
	alias: ["hoso"],
	description: "View profile.",
	description_localizations: {
		"en-US": "View profile.",
		vi: "Xem thông tin hồ sơ của bạn.",
		ja: "プロフィールを見る",
		ko: "プロフィール 보기",
	},
	options: [
		{
			name: "user",
			description: "Rank of user.",
			type: 6,
			required: false,
			description_localizations: {
				"en-US": "Select user",
				vi: "Chọn người dùng",
				ja: "ユーザーを選択",
				ko: "사용자 선택",
			},
		},
		{
			name: "theme",
			description: "Choose the rank card theme",
			type: 3,
			required: false,
			choices: [
				{ name: "Ruby Poly", value: "ruby-poly" },
				{ name: "Cyber Neon", value: "cyber-neon" },
				{ name: "Glass Minimal", value: "glass-minimal" },
				{ name: "Gold Legend", value: "gold-legend" },
			],
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	cooldown: 0,
};

function profileEmbed(interaction, { displayName, userDB, partnerDB, balance, rank, level, xp }) {
	const inv = normalizeInventory(userDB);
	const xpInfo = xpProgress(level, xp);
	const badges = badgeLine(userDB);
	const fields = [
		{ name: "✨ Star", value: balance, inline: true },
		{ name: "💠 Mảnh Tinh Tú", value: `**${fmt(userDB?.starShards || 0)}**`, inline: true },
		{ name: "🏆 Hạng cấp độ", value: `**#${fmt(rank)}**`, inline: true },
		{ name: "🌟 Điểm Tinh Tú", value: `**${fmt(userDB?.starPoints || 0)}**`, inline: true },
		{ name: "🍀 May mắn", value: `**${fmt(userDB?.luckPoints || 0)}**`, inline: true },
		{ name: "🦁 Tổng thú", value: `**${fmt(userDB?.totalAnimals || 0)}** con`, inline: true },
		{
			name: "🔥 Chuỗi điểm danh",
			value: `**${fmt(userDB?.dailyStreak || 0)} ngày** (kỷ lục ${fmt(userDB?.bestDailyStreak || 0)})`,
			inline: true,
		},
		{
			name: "🏹 Chuỗi săn",
			value: `đang **x${fmt(userDB?.huntStreak || 0)}** (kỷ lục x${fmt(Math.max(userDB?.bestHuntStreak || 0, userDB?.huntStreak || 0))})`,
			inline: true,
		},
		{ name: "💍 Nhẫn kết duyên", value: inv.rings ? `**${fmt(inv.rings)} chiếc**` : "Chưa có", inline: true },
	];
	if (badges) fields.push({ name: "🏅 Huy hiệu", value: badges, inline: false });
	// v3.4.0: thành tựu sưu tập (suy từ hồ sơ, xem cs thanhtuu).
	try {
		const ach = summarizeAchievements(userDB);
		const line = achievementBadgeLine(userDB);
		fields.push({
			name: `🏆 Thành tựu (${ach.unlockedCount}/${ach.total})`,
			value: (line || "Chưa đạt thành tựu nào") + (ach.next ? `\n🎯 Gần nhất: **${ach.next.name}** — ${ach.next.current}/${ach.next.target} ${ach.next.unit}` : ""),
			inline: false,
		});
	} catch {}

	// Đợt 3: thú cưng đồng hành + người kết duyên (kèm thú của người ấy).
	const companionLine = companionProfileLine(userDB);
	if (companionLine) fields.push({ name: "🐾 Bạn đồng hành", value: companionLine, inline: false });
	if (userDB?.partnerID) {
		const since = userDB.partnerSince ? new Date(userDB.partnerSince) : null;
		const sinceText = since && !Number.isNaN(since.getTime()) ? ` · từ <t:${Math.floor(since.getTime() / 1000)}:d>` : "";
		const partnerCompanion = partnerDB ? companionProfileLine(partnerDB) : null;
		fields.push({
			name: "💞 Kết duyên",
			value: `<@${userDB.partnerID}>${sinceText}${partnerCompanion ? `\n🐾 Thú của người ấy: ${partnerCompanion}` : ""}`,
			inline: false,
		});
	}

	const titleLine = userDB?.equippedTitle ? `🏷️ **${userDB.equippedTitle}**\n` : "";
	return new EmbedBuilder()
		.setTitle(applyFrame(userDB, displayName))
		.setColor(equippedColorHex(userDB) || "#FFD166")
		.setDescription(`${titleLine}📈 Cấp **${fmt(level)}** ${xpInfo.bar} \`${fmt(xpInfo.current)}/${fmt(xpInfo.threshold)} XP\``)
		.addFields(fields)
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client?.user?.displayAvatarURL?.() })
		.setTimestamp();
}

/**
 * @param { object } command - object command
 * @param { import ("discord.js").CommandInteraction } command.interaction - interaction
 * @param { import('../../lang/vi.js') } command.lang - language
 */
module.exports.execute = async ({ interaction, lang }) => {
	const isButton = typeof interaction.isButton === "function" && interaction.isButton();
	if (!isButton && typeof interaction.deferReply === "function" && !interaction.deferred && !interaction.replied) {
		await interaction.deferReply().catch(() => {});
	}

	const targetUser = interaction.options?.getUser?.("user") || interaction.user;
	const member = (await interaction.guild?.members?.fetch?.(targetUser).catch(() => null)) || null;
	const profileUser = member?.user || targetUser;

	const db = useHooks.get("db");
	if (!db?.ZiUser) {
		const payload = { content: lang?.until?.noDB || "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true };
		if (isButton) return interaction.reply(payload).catch(() => {});
		return interaction.editReply(payload).catch(() => {});
	}

	const [userDB, UserI] = await Promise.all([
		db.ZiUser.findOne({ userID: profileUser.id }),
		db.ZiUser.find({}, { userID: 1, level: 1, xp: 1 }),
	]);

	const usersort = [...(UserI || [])].sort((a, b) => {
		const levelDiff = (b.level ?? 0) - (a.level ?? 0);
		if (levelDiff !== 0) return levelDiff;
		return (b.xp ?? 0) - (a.xp ?? 0);
	});
	const rankIndex = usersort.findIndex((user) => String(user.userID) === String(profileUser.id));
	const rank = Math.max(rankIndex + 1, 1);
	const userLevel = userDB?.level ?? 1;
	const userXp = userDB?.xp ?? 0;
	const coinValue = userDB?.coin ?? 0;
	const balance = coinValue < 0 ? `bạn nợ ngân hàng ${fmt(Math.abs(coinValue))} Star` : `${fmt(coinValue)} Star ✨`;
	const theme = isButton ? "ruby-poly" : interaction.options?.getString?.("theme") || "ruby-poly";
	const displayName = member?.displayName || profileUser.displayName || profileUser.username;

	const editProf = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setLabel("Edit ✎").setCustomId("B_editProfile").setStyle(ButtonStyle.Secondary),
		new ButtonBuilder().setLabel("↻").setCustomId("B_refProfile").setStyle(ButtonStyle.Secondary),
		new ButtonBuilder().setEmoji("<:leaderboard:1154355691063087195>").setCustomId("B_refLeaderboard").setStyle(ButtonStyle.Secondary),
		new ButtonBuilder().setLabel("❌").setCustomId("B_cancel").setStyle(ButtonStyle.Secondary),
	);

	// Ảnh thẻ như cũ, có trần thời gian; lỗi thì bỏ ảnh, giữ embed chi tiết.
	let attachment = null;
	try {
		const imagePromise = createImageStudioAttachment(
			{
				type: "profile",
				data: {
					username: displayName,
					balance,
					avatar: profileUser.displayAvatarURL({ size: 1024, forceStatic: true, extension: "png" }),
					level: userLevel,
					currentXp: userXp,
					requiredXp: userLevel * 50 + 1,
					rank: `#${rank}`,
					theme,
				},
			},
			"rank.png",
		);
		const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 20000).unref?.());
		attachment = await Promise.race([imagePromise.catch(() => null), timeout]);
	} catch {
		attachment = null;
	}

	const partnerDB = userDB?.partnerID ? await db.ZiUser.findOne({ userID: userDB.partnerID }).catch(() => null) : null;
	const embed = profileEmbed(interaction, { displayName, userDB, partnerDB, balance, rank, level: userLevel, xp: userXp });
	embed.setThumbnail(profileUser.displayAvatarURL({ dynamic: true }));

	const response = {
		content: "",
		files: attachment ? [attachment] : [],
		embeds: [embed],
		components: interaction.guild ? [editProf] : [],
	};

	if (isButton) {
		await interaction.deferUpdate?.().catch(() => {});
		return interaction.message.edit(response).catch(() => interaction.reply({ ...response, ephemeral: true }).catch(() => {}));
	}
	return interaction.editReply(response).catch(() => interaction.channel?.send(response).catch(() => {}));
};
