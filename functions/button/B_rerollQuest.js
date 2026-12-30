// Cosmicstar v3.0: nút đổi quest ngày (1 lần/ngày).
// customId: "B_rerollQuest:<userId>:<questId>" — chỉ chủ quest bấm được.
const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { rerollDailyQuest, questTypes } = require("../../utils/questsCore.js");
const { fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports.data = {
	name: "B_rerollQuest",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const ownerId = parts[1];
	const questId = parts.slice(2).join(":");
	if (!ownerId || interaction.user.id !== ownerId) {
		return interaction.reply({ content: "📋 Đây là quest của người khác nè — gõ `cs quests` để xem quest của mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	const result = await rerollDailyQuest(DataBase, interaction.user.id, questId);
	if (!result.ok) {
		const messages = {
			not_found: "Quest này không còn nữa (có thể đã qua ngày mới). Gõ `cs quests` để xem quest hiện tại nha!",
			stale_quest: "Nút này là của quest hôm qua rồi — gõ `cs quests` để xem quest hôm nay nha (chưa tốn lượt đổi đâu)!",
			already_completed: "Quest đã hoàn thành rồi thì không đổi được nữa — nhận thưởng thôi!",
			already_rerolled_today: "Hôm nay bạn đã đổi quest một lần rồi, mai lại được đổi tiếp nha!",
		};
		return interaction.reply({ content: `🔄 ${messages[result.reason] || "Không đổi được quest, thử lại sau nha!"}`, ephemeral: true });
	}

	const config = questTypes[result.newQuest.type];
	const embed = new EmbedBuilder()
		.setTitle("🔄 Đã đổi quest!")
		.setColor("#4ECDC4")
		.setDescription(
			`Quest cũ đã được thay bằng quest mới:\n\n${config.emoji} **${config.name}**\n${result.newQuest.description}\n🎁 Thưởng: **${fmt(result.newQuest.reward.zigold)} Star** + ${result.newQuest.reward.xp} XP\n\nGõ \`cs quests\` để xem toàn bộ quest hôm nay.`,
		)
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
	return interaction.reply({ embeds: [embed], ephemeral: true });
};
