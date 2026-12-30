const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { summarizeAchievements } = require("../../utils/achievementsCore.js");
const { fmt, progressBar } = require("../../utils/gameEmbed.js");

// Cosmicstar v3.4.0 (đợt B): danh sách thành tựu/huy hiệu, tính thuần
// từ hồ sơ sẵn có (utils/achievementsCore.js). Đợt tích hợp sẽ nối
// thêm dòng huy hiệu vào profile bằng achievementBadgeLine().
module.exports.data = {
	name: "thanhtuu",
	alias: ["huyhieu", "achievements"],
	description: "Xem thành tựu và huy hiệu đã đạt",
	type: 1,
	options: [
		{
			type: 6,
			name: "user",
			description: "Người bạn muốn xem thành tựu (để trống = xem của mình)",
			required: false,
		},
	],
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

	const target = interaction.options?.getUser?.("user") || interaction.user;
	if (target.bot) {
		return interaction.reply({ content: "Bot thì thành tựu đầy mình sẵn rồi, xem của người thật đi nè 😄", ephemeral: true });
	}
	const targetName =
		target.id === interaction.user.id ?
			(interaction.member?.displayName ?? target.globalName ?? target.username)
		:	(target.globalName ?? target.username);

	const userDB = (await DataBase.ZiUser.findOne({ userID: target.id })) || {};
	const summary = summarizeAchievements(userDB);

	const unlockedLines = summary.unlocked.length ?
		summary.unlocked.map((a) => `${a.icon} **${a.name}** — ${a.description}`)
	:	["Chưa có thành tựu nào. Săn thú, điểm danh, rút quẻ, đố vui, đi làm... thành tựu đầu tiên gần lắm rồi!"];
	const lockedLines = summary.locked.length ?
		summary.locked.map(
			(a) =>
				`🔒 **${a.name}** ${progressBar(a.current, a.target)} ${fmt(Math.min(a.current, a.target))}/${fmt(a.target)} ${a.unit}`,
		)
	:	["Đã đạt toàn bộ thành tựu. Đỉnh của chóp! 👑"];

	// Chia dòng thành nhiều field, mỗi field dưới giới hạn 1024 ký tự.
	const chunkFields = (name, lines) => {
		const fields = [];
		let current = "";
		for (const line of lines) {
			if (current && current.length + 1 + line.length > 1000) {
				fields.push({ name: fields.length ? `${name} (tiếp)` : name, value: current, inline: false });
				current = line;
			} else {
				current = current ? `${current}\n${line}` : line;
			}
		}
		if (current) fields.push({ name: fields.length ? `${name} (tiếp)` : name, value: current, inline: false });
		return fields;
	};

	const embed = new EmbedBuilder()
		.setTitle(`🏅 Thành tựu của ${targetName}`)
		.setColor("#FFD166")
		.setDescription(
			`Đã đạt **${fmt(summary.unlockedCount)}/${fmt(summary.total)}** thành tựu (một số mốc tính theo số dư Star ✨).` +
				(summary.next ?
					`\n🎯 Gần nhất: **${summary.next.icon} ${summary.next.name}** — còn ${fmt(summary.next.target - summary.next.current)} ${summary.next.unit} nữa thôi!`
				:	""),
		)
		.addFields(
			...chunkFields(`✅ Đã đạt (${fmt(summary.unlockedCount)})`, unlockedLines),
			...chunkFields(`⏳ Chưa đạt (${fmt(summary.locked.length)})`, lockedLines),
		)
		.setThumbnail(target.displayAvatarURL({ dynamic: true }))
		.setFooter({ text: "Cosmicstar ✨ Sưu tập huy hiệu dưới bầu trời đêm", iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
	return interaction.reply({ embeds: [embed] });
};
