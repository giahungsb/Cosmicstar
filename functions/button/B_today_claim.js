// Cosmicstar v3.0: nút "Nhận quà" sự kiện từ checklist homnay.
// customId: "B_today_claim:<userId>:<announcementId>" — chỉ chủ danh sách
// bấm được, và quà chỉ nhận 1 lần (claimedEvents + update có điều kiện).
const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { claimAnnouncementGift } = require("../../utils/announcements.js");
const { rejectIfNotOwner } = require("../../utils/todayButtons.js");
const { fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports.data = {
	name: "B_today_claim",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	if (await rejectIfNotOwner(interaction)) return;
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser || !DataBase?.ZiData) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const announcementId = String(interaction.customId || "").split(":").slice(2).join(":");
	const result = await claimAnnouncementGift(DataBase, interaction.user.id, announcementId);

	if (!result.ok) {
		const messages = {
			not_found: "Quà này không còn tồn tại nữa rồi.",
			inactive: "Sự kiện này đã kết thúc mất rồi.",
			no_gift: "Thông báo này không kèm quà.",
			already_claimed: "Bạn đã nhận quà này rồi nè, mỗi người một phần thôi!",
		};
		return interaction.reply({ content: `📣 ${messages[result.reason] || "Không nhận được quà, thử lại sau nha!"}`, ephemeral: true });
	}

	const ann = result.announcement;
	const giftLines = [];
	if (ann.giftCoin > 0) giftLines.push(`✨ +${fmt(ann.giftCoin)} Star`);
	if (ann.giftLootbox > 0) giftLines.push(`🎁 +${fmt(ann.giftLootbox)} hộp quà`);
	const embed = new EmbedBuilder()
		.setTitle(`🎁 Đã nhận quà: ${ann.title}`)
		.setColor("#FFD166")
		.setDescription(`${ann.message ? `${ann.message}\n\n` : ""}${giftLines.join("\n")}\n\n🏦 Số dư mới: **${fmt(result.user.coin)} Star**`)
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
	return interaction.reply({ embeds: [embed], ephemeral: true });
};
