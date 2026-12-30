const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const animals = require("../../data/animals.json");
const { RARITY_ORDER, rarityMeta, progressBar, fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { animalForKey, allSeasonalAnimals } = require("../../utils/seasonal.js");

module.exports.data = {
	name: "zoo",
	description: "Xem vườn thú của bạn!",
	type: 1,
	options: [
		{
			type: 6,
			name: "user",
			description: "Xem vườn thú của người khác",
			required: false,
		},
		{
			type: 3,
			name: "rarity",
			description: "Lọc theo bậc hiếm",
			required: false,
			choices: RARITY_ORDER.map((rarity) => ({ name: rarityMeta(rarity).label, value: rarity })),
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
};

module.exports.execute = async ({ interaction }) => {
	const targetUser = interaction.options?.getUser("user") || interaction.user;
	const filterRarity = interaction.options?.getString("rarity") || null;
	await renderZoo(interaction, targetUser, filterRarity, 0, false);
};

// Dùng lại từ nút phân trang/lọc (functions/button/B_zooPage.js)
module.exports.renderZoo = renderZoo;

async function renderZoo(interaction, targetUser, filterRarity, page, isUpdate) {
	const DataBase = useHooks.get("db");
	const reply = (payload) => (isUpdate ? interaction.update(payload) : interaction.reply(payload));

	if (!DataBase?.ZiUser) {
		return reply({
			embeds: [
				new EmbedBuilder()
					.setTitle("⚠️ Hệ thống đang khởi tạo")
					.setColor("#FFD700")
					.setDescription("Đợi vài giây rồi thử lại nha!"),
			],
			ephemeral: true,
		});
	}

	const userDB = await DataBase.ZiUser.findOne({ userID: targetUser.id });
	const isOwnZoo = targetUser.id === interaction.user.id;
	const userName = targetUser.globalName || targetUser.username;
	const huntStats = userDB?.huntStats || {};

	// Gom số lượng đang sở hữu theo khóa "rarity_name" (kể cả thú mùa
	// "seasonal_<name>" đợt 4; khóa lạ khác vẫn bỏ qua, không crash).
	const owned = new Map();
	let totalAnimals = 0;
	let totalValue = 0;
	for (const [key, data] of Object.entries(huntStats)) {
		if (!data?.count || data.count <= 0) continue;
		const found = animalForKey(key);
		if (!found) continue;
		owned.set(key, { count: data.count, shinyCount: Math.min(data.shinyCount || 0, data.count) });
		totalAnimals += data.count;
		totalValue += found.animal.value * data.count;
	}

	if (totalAnimals === 0) {
		const embed = new EmbedBuilder()
			.setTitle(`🦁 Vườn thú ${isOwnZoo ? "của bạn" : "của " + userName}`)
			.setColor("#95A5A6")
			.setDescription(
				isOwnZoo ?
					"Vườn thú đang trống trơn dưới bầu trời sao...\n🏹 Gõ `/hunt` hoặc `cs hunt` để đón người bạn đầu tiên về nào!"
				:	`${userName} chưa săn được con thú nào. Rủ bạn ấy đi săn cùng đi!`,
			)
			.setThumbnail(targetUser.displayAvatarURL({ dynamic: true }))
			.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		const components = isOwnZoo ?
			[
				new ActionRowBuilder().addComponents(
					new ButtonBuilder().setCustomId("B_startHunt").setLabel("Đi săn ngay").setStyle(ButtonStyle.Success).setEmoji("🏹"),
				),
			]
		:	[];
		return reply({ embeds: [embed], components });
	}

	// Tiến trình sưu tập: số loài thường đã có / tổng số loài thường
	// (38). Thú mùa lễ hiện ở nhóm riêng bên dưới, không tính vào tử số
	// — trước đây owned gồm cả seasonal nên hiện vượt mẫu số (vd 41/38).
	const totalSpecies = RARITY_ORDER.reduce((sum, rarity) => sum + animals[rarity].length, 0);
	const ownedSpecies = [...owned.keys()].filter((key) => !key.startsWith("seasonal_")).length;

	// Dựng các nhóm theo bậc hiếm (hiếm trước), mỗi nhóm là một field.
	// Bậc Thường/Khá hiếm hiện ô ❔ cho loài chưa có để thấy còn thiếu con nào;
	// bậc cao chỉ hiện loài đã sở hữu cho giữ bí ẩn.
	const groups = [];
	for (const rarity of [...RARITY_ORDER].reverse()) {
		if (filterRarity && rarity !== filterRarity) continue;
		const meta = rarityMeta(rarity);
		const lines = [];
		let groupCount = 0;
		for (const animal of animals[rarity]) {
			const entry = owned.get(`${rarity}_${animal.name}`);
			if (entry) {
				groupCount += entry.count;
				const shiny = entry.shinyCount ? ` ✨x${entry.shinyCount}` : "";
				lines.push(`${animal.emoji} **${animal.displayName || animal.name}** ×${fmt(entry.count)}${shiny}`);
			} else if (rarity === "common" || rarity === "uncommon") {
				lines.push(`❔ *Chưa gặp*`);
			}
		}
		if (!lines.length) continue;
		// Xếp 2 loài mỗi dòng cho gọn
		const rows = [];
		for (let i = 0; i < lines.length; i += 2) rows.push(lines.slice(i, i + 2).join("　·　"));
		groups.push({
			name: `${meta.icon} ${meta.label} ${meta.stars} — ${fmt(groupCount)} con`,
			value: rows.join("\n").slice(0, 1024),
		});
	}

	// Phân trang theo nhóm: tối đa 3 nhóm/trang
	// Nhóm thú mùa lễ (chỉ hiện loài đã sở hữu, không lọc theo bậc thường)
	if (!filterRarity) {
		const seasonalLines = [];
		let seasonalCount = 0;
		for (const { event, animal } of allSeasonalAnimals()) {
			const entry = owned.get(`seasonal_${animal.name}`);
			if (!entry) continue;
			seasonalCount += entry.count;
			const shiny = entry.shinyCount ? ` ✨x${entry.shinyCount}` : "";
			seasonalLines.push(`${animal.emoji} **${animal.displayName || animal.name}** ×${fmt(entry.count)}${shiny} (${event.name})`);
		}
		if (seasonalLines.length) {
			const rows = [];
			for (let i = 0; i < seasonalLines.length; i += 2) rows.push(seasonalLines.slice(i, i + 2).join("　·　"));
			groups.push({
				name: `🎉 Thú mùa lễ — ${fmt(seasonalCount)} con`,
				value: rows.join("\n").slice(0, 1024),
			});
		}
	}

	const pageSize = 3;
	const totalPages = Math.max(1, Math.ceil(groups.length / pageSize));
	const currentPage = Math.max(0, Math.min(page, totalPages - 1));
	const pageGroups = groups.slice(currentPage * pageSize, currentPage * pageSize + pageSize);

	const embed = new EmbedBuilder()
		.setTitle(`🦁 Vườn thú ${isOwnZoo ? "của bạn" : "của " + userName}${filterRarity ? ` · ${rarityMeta(filterRarity).label}` : ""}`)
		.setColor(filterRarity ? rarityMeta(filterRarity).color : "#7C5CFF")
		.setThumbnail(targetUser.displayAvatarURL({ dynamic: true }))
		.setDescription(
			`🦁 **${fmt(totalAnimals)}** con · 💰 trị giá **${fmt(totalValue)}** Star · 🌟 **${fmt(userDB.starPoints)}** điểm Tinh Tú\n` +
				`🍀 May mắn **${fmt(userDB.luckPoints)}** · 📈 Cấp **${userDB.level || 1}**\n` +
				`📖 Sưu tập ${progressBar(ownedSpecies, totalSpecies)} **${ownedSpecies}/${totalSpecies}** loài` +
				(ownedSpecies < totalSpecies ? ` — còn ${totalSpecies - ownedSpecies} loài đang chờ ngoài kia!` : " — trọn bộ rồi, đỉnh quá! 🎉"),
		)
		.addFields(pageGroups)
		.setFooter({
			text: `${BRAND_FOOTER} · Trang ${currentPage + 1}/${totalPages}`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	const components = [];
	if (isOwnZoo) {
		components.push(
			new ActionRowBuilder().addComponents(
				new ButtonBuilder().setCustomId("B_startHunt").setLabel("Săn tiếp").setStyle(ButtonStyle.Success).setEmoji("🏹"),
				new ButtonBuilder().setCustomId("B_sellAnimals").setLabel("Bán thú").setStyle(ButtonStyle.Secondary).setEmoji("💰"),
			),
		);
	}

	// Hàng lọc theo bậc (giữ đúng người đang xem nhờ customId có tham số)
	const filterButtons = [
		{ label: "Tất cả", value: "all", emoji: "🔍" },
		...RARITY_ORDER.map((rarity) => ({
			label: rarityMeta(rarity).label,
			value: rarity,
			emoji: rarityMeta(rarity).icon,
		})),
	];
	for (let i = 0; i < filterButtons.length; i += 4) {
		components.push(
			new ActionRowBuilder().addComponents(
				filterButtons.slice(i, i + 4).map((btn) =>
					new ButtonBuilder()
						.setCustomId(`B_zooPage:${targetUser.id}:${btn.value}:0`)
						.setLabel(btn.label)
						.setEmoji(btn.emoji)
						.setStyle((filterRarity || "all") === btn.value ? ButtonStyle.Primary : ButtonStyle.Secondary),
				),
			),
		);
	}

	if (totalPages > 1) {
		components.push(
			new ActionRowBuilder().addComponents(
				new ButtonBuilder()
					.setCustomId(`B_zooPage:${targetUser.id}:${filterRarity || "all"}:${currentPage - 1}`)
					.setLabel("Trang trước")
					.setEmoji("⬅️")
					.setStyle(ButtonStyle.Secondary)
					.setDisabled(currentPage === 0),
				new ButtonBuilder()
					.setCustomId(`B_zooPage:${targetUser.id}:${filterRarity || "all"}:${currentPage + 1}`)
					.setLabel("Trang sau")
					.setEmoji("➡️")
					.setStyle(ButtonStyle.Secondary)
					.setDisabled(currentPage >= totalPages - 1),
			),
		);
	}

	return reply({ embeds: [embed], components });
}
