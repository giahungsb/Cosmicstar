const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { claimDaily, dailyResetWaitMs, STREAK_BONUS_CAP } = require("../../utils/dailyStreak.js");
const { latestActiveAnnouncement, hasGift } = require("../../utils/announcements.js");
const { progressBar, fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { waitText } = require("../../utils/todayChecklist.js");

// Cosmicstar v3.0: điểm danh hằng ngày + chuỗi ngày liên tục.
// Thưởng gốc 500 + level*50, chuỗi cộng +10 Star/ngày (trần +200),
// mốc 7 ngày tặng 1 hộp quà, mốc 30 ngày tặng danh hiệu (1 lần trọn đời).
module.exports.data = {
	name: "daily",
	alias: ["diemdanh"],
	description: "Điểm danh nhận Star hằng ngày, giữ chuỗi để nhận thêm thưởng",
	type: 1,
	options: [],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	// v3.3.0: dispatcher defer ephemeral ngay từ đầu, thông báo
	// điểm danh (số dư Star...) không hiện công khai trong kênh.
	ephemeral: true,
	cooldown: 0,
};

async function announcementField(DataBase, userDB) {
	try {
		const ann = await latestActiveAnnouncement(DataBase, userDB);
		if (!ann) return null;
		const giftHint = hasGift(ann) ? "\n🎁 Có quà kèm theo — gõ `cs homnay` để nhận nha!" : "";
		return { name: `📣 Thông báo mới: ${ann.title}`, value: `${ann.message}${giftHint}`.slice(0, 1024), inline: false };
	} catch {
		return null;
	}
}

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const now = new Date();
	const result = await claimDaily(DataBase, interaction.user.id, now, {
		claimId: interaction.id || interaction.message?.id || null,
		source: interaction.commandName || String(interaction.customId || "daily").split(":")[0],
	});

	if (!result.ok) {
		const waitMs = result.waitMs ?? dailyResetWaitMs(now);
		const streak = result.userDB?.dailyStreak || 0;
		const balance = result.userDB?.coin || 0;
		const embed = new EmbedBuilder()
			.setTitle("⏰ Đã điểm danh rồi")
			.setColor("#FFA500")
			.setDescription(
				`**${userName}** đã nhận Star điểm danh hôm nay rồi nè.\nDaily reset lúc **00:00 ngày mai giờ Việt Nam**, quay lại sau **${waitText(waitMs)}** nữa nha!` +
					`\n\n💰 Số dư hiện tại: **${fmt(balance)} Star**` +
					(streak ? `\n\n🔥 Chuỗi hiện tại: **${fmt(streak)} ngày** — nhớ điểm danh ngày mai để giữ chuỗi.` : "") +
					`\n\n🔄 Trong lúc chờ, kiếm thêm Star miễn phí bằng \`/dilam\`, \`/dovui\`, \`/rutque\` hoặc \`/pray\` nha!`,
			)
			.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
			.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		const field = await announcementField(DataBase, result.userDB);
		if (field) embed.addFields(field);
		return interaction.reply({ embeds: [embed], ephemeral: true });
	}

	const milestoneLines = result.milestonesHit.map((m) =>
		m.lootboxes ?
			`🎉 Mốc ${m.label}: tặng **${m.lootboxes} hộp quà**! Gõ \`cs lootbox\` để mở.`
		:	`🏆 Mốc ${m.label}: nhận danh hiệu **"${m.title}"**${result.user.equippedTitle === m.title ? " (đã đeo cho bạn luôn rồi)" : ""}!`,
	);
	const next = result.nextMilestone;
	const progressLine = next ?
		`${progressBar(result.streak, next.days)} ${result.streak}/${next.days} ngày tới mốc ${next.label}`
	:	"🏆 Đã chạm mốc chuỗi cao nhất — giữ chuỗi để nhận tối đa thưởng chuỗi mỗi ngày!";

	const embed = new EmbedBuilder()
		.setTitle("✨ Điểm danh thành công!")
		.setColor("#FFD166")
		.setDescription(
			`**${userName}** đã nhận Star điểm danh hôm nay.` + (milestoneLines.length ? `\n\n${milestoneLines.join("\n")}` : ""),
		)
		.addFields(
			{
				name: "💰 Star nhận được",
				value:
					`**+${fmt(result.totalReward)} Star**\n` +
					`• Gốc: ${fmt(result.baseReward)} + cấp độ ${fmt(result.levelBonus)}\n` +
					`• Chuỗi ${fmt(result.streak)} ngày: +${fmt(result.streakBonus)}${result.streakBonus >= STREAK_BONUS_CAP ? " (đã chạm trần)" : ""}` +
					(result.partnerBonus ? `\n• 💞 Kết duyên: +${fmt(result.partnerBonus)} Star` : ""),
				inline: true,
			},
			{ name: "⭐ XP", value: `+${fmt(result.xp)} XP`, inline: true },
			{ name: "🏦 Số dư mới", value: `${fmt(result.user.coin)} Star`, inline: true },
			{
				name: `🔥 Chuỗi điểm danh: ${fmt(result.streak)} ngày (kỷ lục ${fmt(result.bestDailyStreak)})`,
				value: progressLine,
				inline: false,
			},
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({ text: `${BRAND_FOOTER} • Gõ cs homnay xem việc hôm nay`, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();

	const field = await announcementField(DataBase, result.user);
	if (field) embed.addFields(field);
	return interaction.reply({ embeds: [embed] });
};
