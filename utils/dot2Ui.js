// Cosmicstar v3.0 đợt 2: dựng embed/menu dùng chung cho shop, túi đồ, đổi thú
// (lệnh và nút/select handler cùng dùng để câu chữ nhất quán).
const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { fmt, BRAND_FOOTER } = require("./gameEmbed.js");
const {
	CATEGORIES,
	SHOP_ITEMS,
	itemsByCategory,
	priceLabel,
	normalizeInventory,
	ownsItem,
	titleDisplayName,
	frameDisplayName,
	colorDisplayName,
	badgeLine,
	getItem,
} = require("./shopCatalog.js");
const { SHARD_RATES, rateLabel } = require("./shardExchange.js");
const { rarityMeta } = require("./gameEmbed.js");

function footer(interaction) {
	return { text: BRAND_FOOTER, iconURL: interaction?.client?.user?.displayAvatarURL?.() };
}

// Giới hạn 1024 ký tự/field của Discord (danh hiệu tuần tích lũy dần).
function capField(text) {
	return text.length > 1000 ? `${text.slice(0, 990)}\n…và nhiều nữa (đeo bằng \`cs tui deo <tên>\`)` : text;
}

function shopEmbed(interaction, userDB) {
	const embed = new EmbedBuilder()
		.setTitle("🛍️ Cửa hàng Cosmicstar")
		.setColor("#FFD166")
		.setDescription(
			`Bạn đang có **${fmt(userDB?.coin || 0)} Star** ✨ và **${fmt(userDB?.starShards || 0)} mảnh Tinh Tú** 💠\n` +
				"Toàn đồ trang trí để khoe cá tính — không cộng sức mạnh hay tỉ lệ săn.\n" +
				"Mua bằng menu bên dưới hoặc gõ `cs shop mua <mã>` (vd `cs shop mua tho-san-sao-bang`).\n" +
				"Mảnh Tinh Tú đổi từ thú thừa bằng `cs doithu`.",
		)
		.setFooter(footer(interaction))
		.setTimestamp();

	for (const [categoryKey, category] of Object.entries(CATEGORIES)) {
		const lines = itemsByCategory(categoryKey).map((item) => {
			const owned = ownsItem(userDB, item);
			const ownedMark = item.category === "ring" ? (owned ? ` · đang có ${normalizeInventory(userDB).ringTiers[item.code]} chiếc` : "") : owned ? " · ✅ đã có" : "";
			return `${item.icon} **${item.name}** \`${item.code}\` — ${priceLabel(item)}${ownedMark}`;
		});
		embed.addFields({ name: `${category.icon} ${category.label}`, value: lines.join("\n"), inline: false });
	}
	return embed;
}

function shopSelectRow(userId, userDB) {
	const menu = new StringSelectMenuBuilder()
		.setCustomId(`S_shop_buy:${userId}`)
		.setPlaceholder("🛍️ Chọn món muốn mua...")
		.setMinValues(1)
		.setMaxValues(1)
		.addOptions(
			SHOP_ITEMS.map((item) => ({
				label: `${item.name}`.slice(0, 100),
				description: `${CATEGORIES[item.category].label} · ${priceLabel(item)}${ownsItem(userDB, item) && item.category !== "ring" ? " · đã có" : ""}`.slice(0, 100),
				value: item.code,
				emoji: item.icon.length <= 2 ? item.icon : "✨",
			})),
		);
	return new ActionRowBuilder().addComponents(menu);
}

function buyResultEmbed(interaction, result) {
	if (!result.ok) {
		const messages = {
			not_found: "Không thấy món này trong cửa hàng. Gõ `cs shop` xem danh sách mã nha!",
			already_owned: `Bạn đã có **${result.item?.name}** rồi, không cần mua lại đâu! Đeo/tháo bằng \`cs tui\` nha.`,
			insufficient_coin: `Chưa đủ Star cho **${result.item?.name}**: cần **${fmt(result.need)} Star**, bạn có **${fmt(result.have)} Star**. Săn thú/bán thú/điểm danh thêm nè!`,
			insufficient_shards: `Chưa đủ mảnh Tinh Tú cho **${result.item?.name}**: cần **${fmt(result.need)} mảnh**, bạn có **${fmt(result.have)} mảnh**. Đổi thú thừa bằng \`cs doithu\` nha!`,
		};
		return new EmbedBuilder()
			.setTitle("🛍️ Chưa mua được")
			.setColor("#FF6B9D")
			.setDescription(messages[result.reason] || "Có lỗi khi mua, thử lại sau nha!")
			.setFooter(footer(interaction))
			.setTimestamp();
	}
	const { item, user } = result;
	const autoEquip = ["title", "color", "frame"].includes(item.category) ? "\nĐã tự đeo luôn cho bạn — xem trong `cs profile` hoặc đổi bằng `cs tui`." : "";
	const ringNote = item.category === "ring" ? `\nBạn đang giữ **${fmt(normalizeInventory(user).rings)} chiếc nhẫn** — để dành cho đợt kết duyên sắp tới 💍` : "";
	return new EmbedBuilder()
		.setTitle(`${item.icon} Đã mua ${item.name}!`)
		.setColor(item.hex || "#2ECC71")
		.setDescription(
			`${item.desc}\n\nĐã trừ **${priceLabel(item)}** · còn **${fmt(user.coin || 0)} Star** ✨ và **${fmt(user.starShards || 0)} mảnh** 💠${autoEquip}${ringNote}`,
		)
		.setFooter(footer(interaction))
		.setTimestamp();
}

function tuiEmbed(interaction, userDB, userName) {
	const inv = normalizeInventory(userDB);
	const titleLines = inv.titles.map((entry) => {
		const item = getItem(entry);
		const code = item ? ` \`${item.code}\`` : "";
		const equipped = userDB?.equippedTitle === titleDisplayName(entry) ? " · 👑 đang đeo" : "";
		return `${item?.icon || "🏷️"} **${titleDisplayName(entry)}**${code}${equipped}`;
	});
	const colorLines = inv.colors.map((code) => {
		const item = getItem(code);
		const equipped = item && userDB?.equippedColor === item.hex ? " · 👑 đang đeo" : "";
		return `${item?.icon || "🎨"} **${item?.name || code}** \`${code}\`${equipped}`;
	});
	const frameLines = inv.frames.map((code) => {
		const item = getItem(code);
		const equipped = userDB?.equippedFrame === code ? " · 👑 đang đeo" : "";
		return `${item?.icon || "🖼️"} **${item?.name || code}** \`${code}\`${equipped}`;
	});
	const ringLines = Object.entries(inv.ringTiers)
		.filter(([, count]) => count > 0)
		.map(([code, count]) => {
			const item = getItem(code);
			return `${item?.icon || "💍"} **${item?.name || code}** ×${fmt(count)}`;
		});

	const equippedSummary = [
		userDB?.equippedTitle ? `🏷️ Danh hiệu: **${userDB.equippedTitle}**` : "🏷️ Danh hiệu: chưa đeo",
		colorDisplayName(userDB) ? `🎨 Màu: **${colorDisplayName(userDB)}**` : "🎨 Màu: mặc định",
		frameDisplayName(userDB) ? `🖼️ Khung: **${frameDisplayName(userDB)}**` : "🖼️ Khung: chưa đeo",
	].join("\n");

	return new EmbedBuilder()
		.setTitle(`🎒 Túi đồ của ${userName}`)
		.setColor(userDB?.equippedColor && /^#[0-9a-fA-F]{6}$/.test(userDB.equippedColor) ? userDB.equippedColor : "#4ECDC4")
		.setDescription(
			`${equippedSummary}\n💠 Mảnh Tinh Tú: **${fmt(userDB?.starShards || 0)}** · ✨ Star: **${fmt(userDB?.coin || 0)}**\n\n` +
				"Đeo bằng menu bên dưới hoặc `cs tui deo <mã>` · tháo bằng `cs tui thao danhhieu|mau|khung`.",
		)
		.addFields(
			{ name: "🏷️ Danh hiệu", value: capField(titleLines.join("\n")) || "Chưa có — mua ở `cs shop` hoặc đạt mốc điểm danh 30 ngày.", inline: false },
			{ name: "🎨 Màu hồ sơ", value: colorLines.join("\n") || "Chưa có.", inline: true },
			{ name: "🖼️ Khung hồ sơ", value: frameLines.join("\n") || "Chưa có.", inline: true },
			{ name: "🏅 Huy hiệu", value: capField(badgeLine(userDB)) || "Chưa có.", inline: false },
			{ name: "💍 Nhẫn kết duyên", value: ringLines.join("\n") || "Chưa có — mua để dành ở `cs shop`.", inline: false },
		)
		.setFooter(footer(interaction))
		.setTimestamp();
}

// Menu đeo đồ: danh hiệu (kể cả danh hiệu mốc/tuần) + màu + khung + tháo.
function tuiSelectRow(userId, userDB) {
	const inv = normalizeInventory(userDB);
	const options = [];
	for (const entry of inv.titles) {
		const item = getItem(entry);
		options.push({
			label: `Đeo danh hiệu: ${titleDisplayName(entry)}`.slice(0, 100),
			value: item ? `item:${item.code}` : `title:${entry}`.slice(0, 100),
			emoji: item?.icon?.length <= 2 ? item.icon : "🏷️",
		});
	}
	for (const code of [...inv.colors, ...inv.frames]) {
		const item = getItem(code);
		if (!item) continue;
		options.push({
			label: `Đeo ${CATEGORIES[item.category].label.toLowerCase()}: ${item.name}`.slice(0, 100),
			value: `item:${item.code}`,
			emoji: item.icon.length <= 2 ? item.icon : "✨",
		});
	}
	if (userDB?.equippedTitle) options.push({ label: "Tháo danh hiệu", value: "thao:danhhieu", emoji: "🚫" });
	if (userDB?.equippedColor) options.push({ label: "Tháo màu hồ sơ", value: "thao:mau", emoji: "🚫" });
	if (userDB?.equippedFrame) options.push({ label: "Tháo khung hồ sơ", value: "thao:khung", emoji: "🚫" });
	if (!options.length) return null;
	const menu = new StringSelectMenuBuilder()
		.setCustomId(`S_tui_equip:${userId}`)
		.setPlaceholder("👑 Chọn đồ muốn đeo/tháo...")
		.setMinValues(1)
		.setMaxValues(1)
		.addOptions(options.slice(0, 25));
	return new ActionRowBuilder().addComponents(menu);
}

function exchangeHelpEmbed(interaction, userDB) {
	const rateLines = Object.keys(SHARD_RATES).map((rarity) => {
		const meta = rarityMeta(rarity);
		return `${meta.icon} **${meta.label}** (\`${rarity}\`): ${rateLabel(rarity)}`;
	});
	return new EmbedBuilder()
		.setTitle("💠 Đổi thú thừa lấy mảnh Tinh Tú")
		.setColor("#00FFC6")
		.setDescription(
			`Bạn đang có **${fmt(userDB?.starShards || 0)} mảnh Tinh Tú** 💠 — dùng mua đồ độc quyền trong \`cs shop\`, không đổi ra Star.\n\n` +
				"**Cách đổi:**\n" +
				"• Theo loài: `cs doithu meo 20` (tên loài + số con)\n" +
				"• Theo bậc: `cs doithu common 50` hoặc `cs doithu thuong` (đổi hết bậc Thường)\n" +
				"Thú shiny được giữ lại trước, chỉ trừ khi hết thú thường (sẽ hỏi xác nhận).\n\n" +
				"**Tỉ lệ đổi:**\n" +
				rateLines.join("\n") +
				"\n\n💡 Bán thú lấy Star vẫn lời hơn; đổi mảnh là để lấy đồ trang trí chỉ mua bằng mảnh.",
		)
		.setFooter(footer(interaction))
		.setTimestamp();
}

function planLines(plan) {
	return plan.picks
		.map((pick) => `${pick.animal.emoji} **${fmt(pick.take)} con ${pick.animal.displayName || pick.animal.name}**${pick.shinyTake ? ` (gồm ${fmt(pick.shinyTake)} con shiny ✨)` : ""}`)
		.join("\n");
}

function exchangeConfirmEmbed(interaction, plan) {
	return new EmbedBuilder()
		.setTitle("💠 Xác nhận đổi thú lấy mảnh?")
		.setColor("#FFD166")
		.setDescription(
			`Đổi **${fmt(plan.totalAnimals)} con** bậc ${plan.rarityLabel}:\n${planLines(plan)}\n\n` +
				`Nhận **${fmt(plan.shards)} mảnh Tinh Tú** 💠${plan.kept ? ` · giữ lại ${fmt(plan.kept)} con lẻ chưa đủ tỉ lệ` : ""}` +
				(plan.shinyAnimals ? `\n⚠️ Trong đó có **${fmt(plan.shinyAnimals)} con shiny** sẽ bị đổi — chắc chắn chứ?` : "") +
				"\n\nThú đã đổi không lấy lại được. Bấm **Đổi luôn** để xác nhận.",
		)
		.setFooter(footer(interaction))
		.setTimestamp();
}

function exchangeConfirmRow(userId, plan) {
	return new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId(`B_doithu_confirm:${userId}:${plan.spec}`).setLabel(`Đổi lấy ${fmt(plan.shards)} mảnh`).setStyle(ButtonStyle.Success).setEmoji("💠"),
		new ButtonBuilder().setCustomId(`B_doithu_cancel:${userId}`).setLabel("Thôi, giữ thú").setStyle(ButtonStyle.Secondary).setEmoji("🦁"),
	);
}

function exchangeResultEmbed(interaction, result) {
	if (!result.ok) {
		const messages = {
			species_not_found: "Không tìm thấy loài này. Gõ `cs doithu` xem hướng dẫn, hoặc tra loài bằng `cs thongtin <tên>`.",
			none_owned: "Bạn không có con thú nào như vậy trong vườn để đổi.",
			need_amount: `Cho mình biết số con muốn đổi nha, vd \`cs doithu ${result.animal?.name || "meo"} 20\` (bạn đang có ${fmt(result.have || 0)} con).`,
			not_enough: `Bạn chỉ có **${fmt(result.have || 0)} con ${result.animal?.displayName || ""}**, không đủ ${fmt(result.wanted || 0)} con để đổi.`,
			too_few: `Bậc này cần ít nhất **${fmt(result.need || 0)} con** mới được 1 mảnh (bạn đang tính đổi chưa đủ). Gom thêm thú rồi đổi một thể nha!`,
			race: "Vườn thú vừa thay đổi (có lệnh khác chạy cùng lúc) nên chưa đổi được. Kiểm tra lại rồi thử tiếp nha!",
			no_user: "Bạn chưa có hồ sơ — săn thú hoặc điểm danh trước đã nha!",
		};
		return new EmbedBuilder()
			.setTitle("💠 Chưa đổi được")
			.setColor("#FF6B9D")
			.setDescription(messages[result.reason] || "Có lỗi khi đổi thú, thử lại sau nha!")
			.setFooter(footer(interaction))
			.setTimestamp();
	}
	const { plan, user } = result;
	return new EmbedBuilder()
		.setTitle("💠 Đổi thú thành công!")
		.setColor("#00FFC6")
		.setDescription(
			`Đã đổi:\n${planLines(plan)}\n\nNhận **+${fmt(plan.shards)} mảnh Tinh Tú** 💠 (đang có **${fmt(user.starShards || 0)} mảnh**)` +
				(plan.kept ? `\nGiữ lại ${fmt(plan.kept)} con lẻ chưa đủ tỉ lệ trong vườn.` : "") +
				"\nGhé `cs shop` xem đồ mua bằng mảnh nha!",
		)
		.setFooter(footer(interaction))
		.setTimestamp();
}

module.exports = {
	shopEmbed,
	shopSelectRow,
	buyResultEmbed,
	tuiEmbed,
	tuiSelectRow,
	exchangeHelpEmbed,
	exchangeConfirmEmbed,
	exchangeConfirmRow,
	exchangeResultEmbed,
};
