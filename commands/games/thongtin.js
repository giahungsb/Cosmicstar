const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { findSpecies, speciesOwnership } = require("../../utils/speciesInfo.js");
const { rarityMeta, fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");

// Cosmicstar v3.0: thẻ thông tin loài — tra theo tên tiếng Việt hoặc tên
// khóa, gõ không dấu cũng được. Loài chưa gặp thì số liệu nằm sau spoiler
// cho giữ chút bí ẩn, bấm vào là xem được.
module.exports.data = {
	name: "thongtin",
	alias: ["loai", "species"],
	description: "Tra thông tin một loài thú: bậc hiếm, giá trị, điểm Tinh Tú, mình đang có bao nhiêu con",
	type: 1,
	options: [
		{
			type: 3,
			name: "loai",
			description: "Tên loài, vd: mèo, chuot dong, cat",
			required: false,
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
};

module.exports.execute = async ({ interaction }) => {
	const query = interaction.options?.getString("loai")?.trim();

	if (!query) {
		const embed = new EmbedBuilder()
			.setTitle("📖 Tra thông tin loài")
			.setColor("#4ECDC4")
			.setDescription(
				"Gõ tên loài để xem thẻ thông tin nè, không dấu cũng tìm được:\n\n" +
					"• `cs thongtin meo`\n• `cs thongtin Chuột đồng`\n• `cs thongtin cat`\n• `/thongtin loai:cáo`\n\n" +
					"Thẻ hiện bậc hiếm, giá bán, điểm Tinh Tú, XP và số con bạn đang có trong vườn.",
			)
			.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		return interaction.reply({ embeds: [embed] });
	}

	const { found, suggestions } = findSpecies(query);
	if (!found) {
		const embed = new EmbedBuilder()
			.setTitle("❔ Không tìm thấy loài này")
			.setColor("#95A5A6")
			.setDescription(
				`Vườn sao chưa có loài nào tên giống "**${query}**" hết.\nThử gõ ngắn hơn, vd \`cs thongtin meo\` hoặc \`cs thongtin ca\` nha!`,
			)
			.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		return interaction.reply({ embeds: [embed], ephemeral: true });
	}

	const { rarity, animal } = found;
	const meta = rarityMeta(rarity);
	const DataBase = useHooks.get("db");
	const userDB = DataBase?.ZiUser ? await DataBase.ZiUser.findOne({ userID: interaction.user.id }).catch(() => null) : null;
	const owned = speciesOwnership(userDB, rarity, animal.name);
	const met = owned.count > 0;
	const blur = (text) => (met ? text : `||${text}||`);

	const embed = new EmbedBuilder()
		.setTitle(`${animal.emoji} ${animal.displayName || animal.name}`)
		.setColor(meta.color)
		.setDescription(
			`${meta.icon} Bậc hiếm: **${meta.label}** ${meta.stars}\n` +
				(met ?
					`🏡 Trong vườn của bạn: **${fmt(owned.count)} con**${owned.shinyCount ? ` (✨ ${fmt(owned.shinyCount)} con shiny)` : ""}`
				:	"❔ Bạn chưa gặp loài này trong vườn — số liệu bên dưới đang ẩn, bấm vào để xem gợi ý."),
		)
		.addFields(
			{ name: "💰 Giá trị bán", value: blur(`${fmt(animal.value)} Star/con`), inline: true },
			{ name: "🌌 Điểm Tinh Tú", value: blur(`${fmt(meta.points)} điểm/con (shiny ×5)`), inline: true },
			{ name: "⭐ XP khi săn được", value: blur(`${fmt(animal.xp)} XP`), inline: true },
		)
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();

	if (suggestions.length) {
		embed.addFields({
			name: "🔎 Có thể bạn tìm",
			value: suggestions.map((s) => `${s.animal.emoji} ${s.animal.displayName || s.animal.name}`).join(" · "),
			inline: false,
		});
	}

	return interaction.reply({ embeds: [embed] });
};
