const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { fmt, xpProgress, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { hasClaimedTodayVn, parseDailyTime } = require("../../utils/dailyStreak.js");

// Cosmicstar v3.4.7: kiểm tra tài khoản của chính mình, gọn kiểu OwO.
// Chỉ đọc dữ liệu: người mới chưa có hồ sơ vẫn hiện 0, không tự tạo/tặng Star.
module.exports.data = {
	name: "taikhoan",
	alias: ["checktaikhoan", "account"],
	description: "Kiểm tra tài khoản Star của bạn",
	type: 1,
	options: [],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	ephemeral: true,
	cooldown: 0,
};

function num(value, fallback = 0) {
	const n = Number(value);
	return Number.isFinite(n) ? n : fallback;
}

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "❌ Database chưa sẵn sàng, thử lại sau nha!", ephemeral: true });
	}

	let userDB = null;
	try {
		userDB = await DataBase.ZiUser.findOne({ userID: String(interaction.user.id) });
	} catch (error) {
		console.error("Account command error:", error);
		return interaction.reply({ content: "❌ Không đọc được tài khoản, thử lại sau nha!", ephemeral: true });
	}

	const coin = num(userDB?.coin);
	const bankCoin = num(userDB?.bankCoin);
	const level = Math.max(1, Math.floor(num(userDB?.level, 1)) || 1);
	const xpInfo = xpProgress(level, Math.max(0, num(userDB?.xp)));
	const dailyClaimed = hasClaimedTodayVn(parseDailyTime(userDB?.lastDaily), new Date());
	const streak = Math.max(0, Math.floor(num(userDB?.dailyStreak)));
	const displayName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;

	const embed = new EmbedBuilder()
		.setTitle(`🧾 ${displayName}`)
		.setColor("#FFD700")
		.setDescription(
			`👛 Ví: **${fmt(coin)} Star**\n` +
				`🏦 Ngân hàng: **${fmt(bankCoin)} Star**\n` +
				`✨ Tổng: **${fmt(coin + bankCoin)} Star**\n` +
				`📈 Cấp **${fmt(level)}** ${xpInfo.bar} \`${fmt(xpInfo.current)}/${fmt(xpInfo.threshold)} XP\`\n` +
				`📅 Daily: ${dailyClaimed ? "✅ đã nhận" : "⏳ chưa nhận"} · chuỗi **${fmt(streak)} ngày**\n` +
				`🎁 Lootbox: **${fmt(Math.max(0, Math.floor(num(userDB?.lootboxes))))}**` +
				(userDB ? "" : "\n🌱 Chưa có hồ sơ — gõ `/daily` để bắt đầu nha!"),
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client?.user?.displayAvatarURL?.() });

	return interaction.reply({ embeds: [embed], ephemeral: true });
};
