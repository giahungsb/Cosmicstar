const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const { buildChecklist } = require("../../utils/todayChecklist.js");
const { listUnclaimedAnnouncements } = require("../../utils/announcements.js");
const { progressBar, fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { nextMilestone } = require("../../utils/dailyStreak.js");

// Cosmicstar v3.0: checklist việc hằng ngày — mở Discord lên là biết
// còn gì để làm, kèm nút bấm đi thẳng tới từng việc (chỉ mình bấm được).
module.exports.data = {
	name: "homnay",
	alias: ["today", "viechangngay"],
	description: "Xem danh sách việc hôm nay: điểm danh, quest, cookie, cầu may, hộp quà, săn thú",
	type: 1,
	options: [],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	const unclaimed = await listUnclaimedAnnouncements(DataBase, userDB).catch(() => []);
	const checklist = buildChecklist(userDB, unclaimed, new Date());

	const lines = checklist.items.map((item) =>
		item.done ? `✅ ~~${item.label}~~ — ${item.detail}` : `⬜ **${item.label}** — ${item.detail}`,
	);

	const next = nextMilestone(checklist.streak);
	const streakLine =
		checklist.streak > 0 ?
			`🔥 Chuỗi điểm danh: **${fmt(checklist.streak)} ngày** (kỷ lục ${fmt(checklist.bestStreak)} ngày)` +
			(next ? `\n${progressBar(checklist.streak, next.days)} còn ${next.days - checklist.streak} ngày tới mốc ${next.label}` : "\n🏆 Đã chạm mốc chuỗi cao nhất!")
		:	"🔥 Chuỗi điểm danh: chưa bắt đầu — điểm danh hôm nay để mở chuỗi nha!";

	const embed = new EmbedBuilder()
		.setTitle(`📅 Hôm nay làm gì, ${userName}?`)
		.setColor("#FFD166")
		.setDescription(`${lines.join("\n")}\n\n${streakLine}\n\n📌 Đã xong **${checklist.doneCount}/${checklist.total}** việc. Bấm nút bên dưới để làm tiếp nè!`)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();

	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId(`B_today_daily:${userId}`).setLabel("Điểm danh").setStyle(ButtonStyle.Success).setEmoji("✨"),
		new ButtonBuilder().setCustomId(`B_today_quests:${userId}`).setLabel("Quest").setStyle(ButtonStyle.Primary).setEmoji("📋"),
		new ButtonBuilder().setCustomId(`B_today_pray:${userId}`).setLabel("Cầu may").setStyle(ButtonStyle.Primary).setEmoji("🍀"),
		new ButtonBuilder().setCustomId(`B_today_lootbox:${userId}`).setLabel("Mở hộp").setStyle(ButtonStyle.Secondary).setEmoji("🎁"),
		new ButtonBuilder().setCustomId(`B_today_hunt:${userId}`).setLabel("Đi săn").setStyle(ButtonStyle.Secondary).setEmoji("🏹"),
	);
	const components = [row];

	if (unclaimed.length) {
		const giftRow = new ActionRowBuilder();
		for (const ann of unclaimed.slice(0, 5)) {
			giftRow.addComponents(
				new ButtonBuilder()
					.setCustomId(`B_today_claim:${userId}:${ann.id}`)
					.setLabel(`Nhận quà: ${ann.title}`.slice(0, 80))
					.setStyle(ButtonStyle.Success)
					.setEmoji("🎁"),
			);
		}
		components.push(giftRow);
	}

	return interaction.reply({ embeds: [embed], components });
};
