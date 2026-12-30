// Cosmicstar v3.0 đợt 3: dựng embed/nút/modal dùng chung cho thú cưng
// đồng hành, kết duyên, xổ số và trade (lệnh và handler nút/modal cùng
// dùng để câu chữ nhất quán). Câu chữ tự viết, nguyên bản.
const {
	EmbedBuilder,
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	StringSelectMenuBuilder,
	ModalBuilder,
	TextInputBuilder,
	TextInputStyle,
} = require("discord.js");
const { fmt, progressBar, rarityMeta, BRAND_FOOTER } = require("./gameEmbed.js");
const {
	FEED_COST,
	FEED_AFFECTION,
	PLAY_AFFECTION,
	companionStatus,
	ownedSpecies,
	affectionTier,
} = require("./companionCore.js");
const { TICKET_PRICE, MAX_TICKETS_PER_DAY, prizeForPot } = require("./lotteryCore.js");
const { offerSummary, TRADE_TTL_MS } = require("./tradeCore.js");
const { waitText } = require("./todayChecklist.js");

function footer(interaction) {
	return { text: BRAND_FOOTER, iconURL: interaction?.client?.user?.displayAvatarURL?.() };
}

function escapeMd(text) {
	return String(text || "").replace(/([\\`*_~|>])/g, "\\$1");
}

function speciesLabel(species) {
	if (!species) return "🐾 loài lạ";
	const meta = rarityMeta(species.rarity);
	return `${species.animal.emoji || "🐾"} ${species.animal.displayName || species.animal.name} ${meta.icon} ${meta.label}`;
}

// ---------- Thú cưng đồng hành ----------

function companionEmbed(interaction, userDB, userName) {
	const status = companionStatus(userDB);
	const embed = new EmbedBuilder().setFooter(footer(interaction)).setTimestamp();

	if (status.state === "none") {
		const owned = ownedSpecies(userDB, 5);
		embed
			.setTitle("🐾 Thú cưng đồng hành")
			.setColor("#FFB6C1")
			.setDescription(
				"Bạn chưa chọn bạn đồng hành nào.\n" +
					"Chọn một loài trong vườn, đặt tên riêng, rồi cho ăn/chơi cùng để tăng thân thiết — thuần gắn bó, không cộng sức mạnh.\n\n" +
					(owned.length ?
						"Gợi ý từ vườn của bạn:\n" + owned.map((row) => `• ${speciesLabel(row)} ×${fmt(row.count)}`).join("\n") + "\n\n"
					:	"Vườn đang trống — đi săn bằng `cs hunt` trước nha!\n\n") +
					"Chọn bằng menu bên dưới hoặc gõ `cs thucung chon meo Mit` (loài + tên).",
			);
		return embed;
	}

	const { companion, species } = status;
	if (status.state === "left") {
		embed
			.setTitle(`🌙 ${escapeMd(companion.name)} đã rời vườn`)
			.setColor("#95A5A6")
			.setDescription(
				`**${escapeMd(companion.name)}** (${speciesLabel(species)}) không còn trong vườn nữa — chắc loài này đã được bán/đổi/tặng hết.\n\n` +
					`Thân thiết đã tích: **${fmt(companion.affection)}**. Chọn bạn đồng hành mới bằng menu bên dưới hoặc \`cs thucung chon <loài> <tên>\` nha (thân thiết tính lại từ đầu).`,
			);
		return embed;
	}

	const tier = affectionTier(companion.affection);
	const bar = tier.next ? progressBar(companion.affection - tier.current.at, tier.next.at - tier.current.at) : progressBar(1, 1);
	const nextLine = tier.next ?
		`${bar} còn **${fmt(tier.next.at - companion.affection)}** điểm tới mốc **${tier.next.label}**`
	:	`${bar} đã chạm mốc thân thiết cao nhất!`;
	const adopted = companion.adoptedAt ? `\n📅 Đồng hành từ <t:${Math.floor(new Date(companion.adoptedAt).getTime() / 1000)}:d>` : "";
	embed
		.setTitle(`${species.animal.emoji || "🐾"} ${escapeMd(companion.name)}`)
		.setColor(rarityMeta(species.rarity).color)
		.setDescription(
			`${speciesLabel(species)} · trong vườn có **${fmt(status.count)}** con${status.shinyCount ? ` (✨ ${fmt(status.shinyCount)} shiny)` : ""}${adopted}\n\n` +
				`💖 Thân thiết: **${fmt(companion.affection)}** — **${tier.current.label}**\n${nextLine}\n` +
				`💬 *${tier.current.line}*\n\n` +
				`Cho ăn: ${FEED_COST} Star, +${FEED_AFFECTION} thân thiết, hồi 1 giờ · Chơi cùng: miễn phí, +${PLAY_AFFECTION} thân thiết, hồi 1 giờ.`,
		);
	return embed;
}

function companionRows(interaction, userDB, userId) {
	const status = companionStatus(userDB);
	const rows = [];
	if (status.state === "active") {
		rows.push(
			new ActionRowBuilder().addComponents(
				new ButtonBuilder().setCustomId(`B_companion:feed:${userId}`).setLabel(`Cho ăn (${FEED_COST} Star)`).setEmoji("🍖").setStyle(ButtonStyle.Success),
				new ButtonBuilder().setCustomId(`B_companion:play:${userId}`).setLabel("Chơi cùng").setEmoji("🎾").setStyle(ButtonStyle.Primary),
				new ButtonBuilder().setCustomId(`B_companion:rename:${userId}`).setLabel("Đổi tên").setEmoji("✏️").setStyle(ButtonStyle.Secondary),
				new ButtonBuilder().setCustomId(`B_companion:release:${userId}`).setLabel("Thả bạn đồng hành").setEmoji("🌙").setStyle(ButtonStyle.Danger),
			),
		);
	}
	const owned = ownedSpecies(userDB, 25);
	if (owned.length) {
		const menu = new StringSelectMenuBuilder()
			.setCustomId(`S_companion_pick:${userId}`)
			.setPlaceholder(status.state === "active" ? "🐾 Đổi bạn đồng hành (thân thiết tính lại)..." : "🐾 Chọn bạn đồng hành...")
			.setMinValues(1)
			.setMaxValues(1)
			.addOptions(
				owned.map((row) => ({
					label: `${row.animal.displayName || row.animal.name} ×${row.count}`.slice(0, 100),
					description: `${rarityMeta(row.rarity).label} · ${row.speciesKey}`.slice(0, 100),
					value: row.speciesKey,
					emoji: row.animal.emoji || "🐾",
				})),
			);
		rows.push(new ActionRowBuilder().addComponents(menu));
	}
	return rows;
}

function companionResultEmbed(interaction, result, userDB, userName) {
	if (!result.ok) {
		const messages = {
			no_user: "Bạn chưa có hồ sơ vườn thú — gõ `cs hunt` để bắt đầu nha!",
			species_not_found: "Không tìm thấy loài đó. Gõ `cs zoo` xem vườn rồi chọn lại nha!",
			not_owned: `Bạn chưa có ${speciesLabel(result.species)} trong vườn nên chưa nhận nuôi được. Săn thêm bằng \`cs hunt\` nè!`,
			bad_name: "Tên đó không dùng được — đặt tên ngắn gọn, không ký tự lạ nha!",
			no_companion: "Bạn chưa có bạn đồng hành nào. Gõ `cs thucung` để chọn nè!",
			left_garden: "Bạn đồng hành đã rời vườn rồi (loài đó không còn con nào). Gõ `cs thucung` để chọn bạn mới nha!",
			insufficient_coin: `Chưa đủ Star cho ăn: cần **${fmt(result.need)} Star**, bạn có **${fmt(result.have)} Star**.`,
			cooldown: `Bạn đồng hành đang no/đang nghỉ — quay lại sau **${waitText(result.waitMs || 0)}** nữa nha!`,
			confirm_stale: "Bạn đồng hành hiện tại đã khác lúc bấm nút xác nhận — gõ lại `cs thucung` để xác nhận lại nha!",
			confirm_expired: "Nút xác nhận đã hết hạn — gõ lại `cs thucung` để xác nhận lại nha!",
			race: "Dữ liệu vừa thay đổi ở nơi khác — gõ lại `cs thucung` để xem trạng thái mới nhất nha!",
		};
		return new EmbedBuilder()
			.setTitle("🐾 Chưa được rồi")
			.setColor("#FF6B9D")
			.setDescription(messages[result.reason] || "Có lỗi xảy ra, thử lại sau nha!")
			.setFooter(footer(interaction))
			.setTimestamp();
	}
	if (result.renamedOnly) {
		return new EmbedBuilder()
			.setTitle("✏️ Đã đổi tên bạn đồng hành")
			.setColor("#2ECC71")
			.setDescription(`Từ nay gọi là **${escapeMd(result.companion.name)}** nha! Thân thiết giữ nguyên **${fmt(result.companion.affection)}**.`)
			.setFooter(footer(interaction))
			.setTimestamp();
	}
	if (result.released) {
		return new EmbedBuilder()
			.setTitle("🌙 Đã thả bạn đồng hành")
			.setColor("#95A5A6")
			.setDescription(
				`**${escapeMd(result.released.name)}** (${speciesLabel(result.species)}) trở về vườn thú, vẫn là thú của bạn như thường.\nChọn bạn mới bằng \`cs thucung\` bất cứ lúc nào.`,
			)
			.setFooter(footer(interaction))
			.setTimestamp();
	}
	if (result.kind) {
		const isFeed = result.kind === "feed";
		return new EmbedBuilder()
			.setTitle(isFeed ? `🍖 ${escapeMd(result.companion.name)} ăn ngon lành` : `🎾 Chơi cùng ${escapeMd(result.companion.name)}`)
			.setColor("#2ECC71")
			.setDescription(
				(isFeed ? `-${fmt(result.cost)} Star · còn **${fmt(result.coin)} Star**\n` : "") +
					`💖 Thân thiết **+${result.gain}** → **${fmt(result.companion.affection)}** (${result.tier.current.label})` +
					(result.tierUp ? `\n\n🎉 Lên mốc **${result.tierUp.label}**!\n💬 *${result.tierUp.line}*` : "") +
					`\n\nQuay lại sau 1 giờ để ${isFeed ? "cho ăn" : "chơi"} tiếp nha.`,
			)
			.setFooter(footer(interaction))
			.setTimestamp();
	}
	// Chọn bạn đồng hành mới thành công: hiện luôn thẻ.
	return companionEmbed(interaction, result.user || userDB, userName);
}

// Cảnh báo đổi loài khi đã có thân thiết (reset về 0). customId kèm
// snapshot loài cũ + thân thiết cũ + expiry để nút cũ không reset nhầm
// bạn đồng hành hiện tại (handler đối chiếu lại DB trước khi forceReset).
const COMPANION_CHANGE_TTL_MS = 5 * 60 * 1000;

function companionChangeConfirm(interaction, result, userId) {
	const encodedName = Buffer.from(result.name || "", "utf8").toString("base64url");
	const expiresAt = Date.now() + COMPANION_CHANGE_TTL_MS;
	const embed = new EmbedBuilder()
		.setTitle("⚠️ Đổi bạn đồng hành?")
		.setColor("#FFA500")
		.setDescription(
			`Bạn đang đồng hành cùng **${escapeMd(result.existing.name)}** với thân thiết **${fmt(result.existing.affection)}**.\n` +
				`Đổi sang ${speciesLabel(result.species)} tên **${escapeMd(result.name)}** thì thân thiết sẽ **tính lại từ 0**.\n\nChắc chắn đổi không?`,
		)
		.setFooter(footer(interaction))
		.setTimestamp();
	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId(
				`B_companion:change:${userId}:${result.speciesKey}:${encodedName}:${result.existing.speciesKey}:${result.existing.affection}:${expiresAt}`,
			)
			.setLabel("Đổi, tính lại thân thiết")
			.setStyle(ButtonStyle.Danger),
		new ButtonBuilder().setCustomId(`B_companion:cancel:${userId}`).setLabel("Giữ bạn cũ").setStyle(ButtonStyle.Secondary),
	);
	return { embeds: [embed], components: [row] };
}

function companionNameModal(ownerId, speciesKey) {
	const modal = new ModalBuilder()
		.setCustomId(speciesKey ? `M_companion:${ownerId}:${speciesKey}` : `M_companion:${ownerId}`)
		.setTitle(speciesKey ? "Đặt tên bạn đồng hành" : "Đổi tên bạn đồng hành");
	const input = new TextInputBuilder()
		.setCustomId("ten")
		.setLabel("Tên riêng (tối đa 24 ký tự)")
		.setStyle(TextInputStyle.Short)
		.setMaxLength(24)
		.setRequired(true)
		.setPlaceholder("Vd: Mít, Bông, Sao Nhỏ...");
	modal.addComponents(new ActionRowBuilder().addComponents(input));
	return modal;
}

// ---------- Kết duyên ----------

function proposalEmbed(interaction, proposer, target, ring, expiresAt) {
	const ringLabel = ring?.item ? `${ring.item.icon} **${ring.item.name}**` : "💍 **một chiếc nhẫn kết duyên**";
	return new EmbedBuilder()
		.setTitle("💞 Lời cầu hôn dưới bầu trời sao")
		.setColor("#FF9FB2")
		.setDescription(
			`${proposer} ngỏ lời kết duyên với ${target} bằng ${ringLabel}!\n\n` +
				`${target} ơi, bạn có đồng ý không? Chấp nhận thì nhẫn sẽ được trao và hai bạn thành một cặp trong hồ sơ, điểm danh mỗi ngày thêm +25 Star.\n\n` +
				`⏳ Lời cầu hết hạn <t:${Math.floor(expiresAt / 1000)}:R>. Chỉ ${target} bấm được hai nút bên dưới.`,
		)
		.setFooter(footer(interaction))
		.setTimestamp();
}

function proposalRow(proposerId, targetId, ringCode, expiresAt) {
	return new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId(`B_marry:accept:${proposerId}:${targetId}:${ringCode || "any"}:${expiresAt}`)
			.setLabel("Chấp nhận 💞")
			.setStyle(ButtonStyle.Success),
		new ButtonBuilder()
			.setCustomId(`B_marry:reject:${proposerId}:${targetId}:${ringCode || "any"}:${expiresAt}`)
			.setLabel("Từ chối")
			.setStyle(ButtonStyle.Secondary),
	);
}

function marriageErrorText(result) {
	// Chỉ khẳng định nhẫn đã hoàn khi rollback thật sự thành công
	// (rolledBack/refund === true); rollback null/throw thì nói rõ chưa
	// chắc và hướng kiểm tra lại, không hứa suông.
	const refunded = result.rolledBack === true || result.refund === true;
	const refundUnknown =
		"⚠️ Hệ thống trục trặc giữa chừng và chưa xác nhận được nhẫn đã hoàn hay chưa — gõ `cs ketduyen xem` kiểm tra lại túi đồ, nếu mất nhẫn thì báo admin kèm thời gian này nha!";
	const messages = {
		self: "Không tự kết duyên với chính mình được đâu 😄",
		proposer_has_partner: "Bạn đã có người kết duyên rồi — muốn đổi ý thì `cs lyhon` trước đã.",
		target_has_partner:
			"Người ấy đã có đôi rồi, tiếc quá 💔" + (result.rolledBack === false ? `\n${refundUnknown}` : ""),
		no_ring: "Bạn chưa có nhẫn kết duyên. Mua ở `cs shop` (Nhẫn Bạc Ánh Sao 10.000 Star) rồi quay lại nha!",
		db_error:
			// Ly hôn lỗi DB: restored cho biết cặp có được khôi phục không,
			// không liên quan nhẫn.
			result.restored !== undefined ?
				result.restored ?
					"Hệ thống trục trặc giữa chừng khi ly hôn, hai bạn vẫn là một cặp như cũ — thử lại sau nha!"
				:	"⚠️ Hệ thống trục trặc giữa chừng khi ly hôn và chưa xác nhận được trạng thái cặp đôi — gõ `cs ketduyen xem` kiểm tra lại, nếu lệch thì báo admin nha!"
			: refunded ? "Hệ thống trục trặc giữa chừng, nhẫn đã được hoàn lại — thử lại sau nha!"
			: refundUnknown,
		no_partner: "Bạn đang độc thân, chưa có ai để ly hôn cả 🌙",
		partner_changed:
			"Trạng thái kết duyên vừa thay đổi (không còn đúng người trong nút xác nhận) — gõ `cs ketduyen xem` kiểm tra lại, muốn ly hôn thì gõ `cs lyhon` xác nhận lại nha!",
	};
	return messages[result.reason] || "Có lỗi xảy ra, thử lại sau nha!";
}

// ---------- Xổ số ----------

function lotteryEmbed(interaction, view, userName) {
	const { state, myTickets, date, drawAt, lastResult } = view;
	const prize = prizeForPot(state.pot);
	const lines = [
		`🎟️ Vé **${fmt(TICKET_PRICE)} Star** · tối đa **${MAX_TICKETS_PER_DAY} vé/người/ngày** · xổ **20:00 giờ VN**`,
		"",
		`💰 Quỹ kỳ **${date}**: **${fmt(state.pot)} Star** (${fmt(state.totalTickets)} vé)`,
		`🏆 Người trúng nhận **95% quỹ = ${fmt(prize)} Star** (nhà cái giữ 5% làm hố tiêu tiền)`,
		`🎫 Vé của bạn: **${fmt(myTickets)}/${MAX_TICKETS_PER_DAY}**${state.totalTickets ? ` · tỉ lệ trúng hiện tại khoảng **${((myTickets / state.totalTickets) * 100).toFixed(1)}%**` : ""}`,
		`⏳ Xổ lúc <t:${Math.floor(drawAt.getTime() / 1000)}:F> (<t:${Math.floor(drawAt.getTime() / 1000)}:R>)`,
		"",
		"Mua bằng nút bên dưới hoặc `cs xoso mua 5`. Mua sau 20:00 tính cho kỳ ngày mai.",
	];
	if (lastResult) {
		lines.push(
			"",
			lastResult.winnerID ?
				`📜 Kỳ ${lastResult.date}: <@${lastResult.winnerID}> trúng **${fmt(lastResult.prize)} Star** (quỹ ${fmt(lastResult.pot)} Star, ${fmt(lastResult.totalTickets)} vé) 🎉`
			:	`📜 Kỳ ${lastResult.date}: không ai mua vé nên không xổ.`,
		);
	}
	return new EmbedBuilder()
		.setTitle("🎰 Xổ số quỹ chung Cosmicstar")
		.setColor("#FFD166")
		.setDescription(lines.join("\n"))
		.setFooter(footer(interaction))
		.setTimestamp();
}

function lotteryRow(userId) {
	return new ActionRowBuilder().addComponents(
		...[1, 5, 10, 20].map((n) =>
			new ButtonBuilder()
				.setCustomId(`B_lottery:buy:${userId}:${n}`)
				.setLabel(`Mua ${n} vé (${fmt(n * TICKET_PRICE)} Star)`)
				.setEmoji("🎟️")
				.setStyle(n === 1 ? ButtonStyle.Primary : ButtonStyle.Secondary),
		),
	);
}

function lotteryBuyResultText(result) {
	if (!result.ok) {
		const messages = {
			invalid_count: "Số vé không hợp lệ — mua từ 1 vé trở lên nha!",
			cap_reached: `Bạn đã có **${fmt(result.mine)} vé** kỳ này, trần là ${MAX_TICKETS_PER_DAY} vé/ngày nên chỉ mua thêm được **${fmt(result.remaining)} vé** nữa.`,
			insufficient_coin: `Chưa đủ Star: cần **${fmt(result.need)} Star**, bạn có **${fmt(result.have)} Star**.`,
			already_drawn: "Kỳ này vừa xổ xong — mua lại để vào kỳ ngày mai nha!",
			db_error: result.refunded
				? "Hệ thống trục trặc khi ghi quỹ, Star đã được hoàn lại — thử lại sau nha!"
				: "Hệ thống trục trặc khi ghi quỹ và chưa hoàn được Star tự động — báo admin kiểm tra giúp nha!",
			charge_failed: "Số dư vẫn đủ nhưng giao dịch mua vé chưa ghi được — thử lại sau vài giây nha!",
			no_db: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!",
		};
		return messages[result.reason] || "Có lỗi xảy ra, thử lại sau nha!";
	}
	return (
		`🎟️ Đã mua **${fmt(result.tickets)} vé** kỳ ${result.date} (-${fmt(result.cost)} Star, còn ${fmt(result.coin)} Star).\n` +
		`Bạn đang có **${fmt(result.mine)}/${MAX_TICKETS_PER_DAY} vé** · quỹ hiện **${fmt(result.state.pot)} Star** · xổ 20:00 giờ VN. Chúc may mắn! 🍀`
	);
}

// ---------- Trade ----------

function offerLines(session, userId) {
	const summary = offerSummary(session, userId);
	const lines = summary.animals.map((row) => `${speciesLabel(row.species)} ×${fmt(row.qty)}`);
	if (summary.coin) lines.push(`✨ **${fmt(summary.coin)} Star**`);
	return lines.length ? lines.join("\n") : "*(bàn trống)*";
}

function tradeEmbed(interaction, session, names = {}) {
	const aName = names[session.aId] || `<@${session.aId}>`;
	const bName = names[session.bId] || `<@${session.bId}>`;
	const confirmMark = (userId) => (session.confirmed[userId] ? "✅ đã xác nhận" : "⏳ chưa xác nhận");
	const statusLine =
		session.status === "done" ? "🎉 **Đã chốt trao đổi!**"
		: session.status === "cancelled" ? "❌ **Phiên đã hủy — không ai mất gì.**"
		: session.status === "expired" ? "⏰ **Phiên đã hết hạn — không ai mất gì.**"
		: session.status === "executing" ? "🔄 **Đang chốt trao đổi...**"
		: `⏳ Hết hạn <t:${Math.floor(session.expiresAt / 1000)}:R> · đổi bàn sẽ reset xác nhận của cả hai`;
	return new EmbedBuilder()
		.setTitle("🔁 Trao đổi hai chiều")
		.setColor(session.status === "done" ? "#2ECC71" : "#4ECDC4")
		.setDescription(
			`${statusLine}\n\n` +
				"Chỉ thú **thường** mới trao đổi được (shiny ở lại vườn). Cả hai cùng bấm Xác nhận mới chốt.\n" +
				"Thêm thú: nhập loài + số lượng (số lượng 0 = rút loài đó khỏi bàn). Thêm Star: nhập số Star muốn đặt (0 = rút).",
		)
		.addFields(
			{ name: `🧺 Bàn của ${aName}`, value: `${offerLines(session, session.aId)}\n${confirmMark(session.aId)}`, inline: true },
			{ name: `🧺 Bàn của ${bName}`, value: `${offerLines(session, session.bId)}\n${confirmMark(session.bId)}`, inline: true },
		)
		.setFooter({ text: `${BRAND_FOOTER} · Phiên ${session.id}`, iconURL: interaction?.client?.user?.displayAvatarURL?.() })
		.setTimestamp();
}

function tradeRow(session) {
	if (session.status !== "open") return [];
	return [
		new ActionRowBuilder().addComponents(
			new ButtonBuilder().setCustomId(`B_trade:animal:${session.id}`).setLabel("Thêm thú").setEmoji("🐾").setStyle(ButtonStyle.Primary),
			new ButtonBuilder().setCustomId(`B_trade:coin:${session.id}`).setLabel("Thêm Star").setEmoji("✨").setStyle(ButtonStyle.Primary),
			new ButtonBuilder().setCustomId(`B_trade:confirm:${session.id}`).setLabel("Xác nhận").setEmoji("✅").setStyle(ButtonStyle.Success),
			new ButtonBuilder().setCustomId(`B_trade:cancel:${session.id}`).setLabel("Hủy phiên").setEmoji("❌").setStyle(ButtonStyle.Danger),
		),
	];
}

function tradeAnimalModal(sessionId) {
	const modal = new ModalBuilder().setCustomId(`M_trade:animal:${sessionId}`).setTitle("Thêm thú lên bàn");
	modal.addComponents(
		new ActionRowBuilder().addComponents(
			new TextInputBuilder()
				.setCustomId("loai")
				.setLabel("Loài thú (vd: meo, chuot dong, lion)")
				.setStyle(TextInputStyle.Short)
				.setRequired(true)
				.setMaxLength(50),
		),
		new ActionRowBuilder().addComponents(
			new TextInputBuilder()
				.setCustomId("soluong")
				.setLabel("Số lượng (0 = rút loài này khỏi bàn)")
				.setStyle(TextInputStyle.Short)
				.setRequired(true)
				.setMaxLength(7)
				.setPlaceholder("Vd: 3"),
		),
	);
	return modal;
}

function tradeCoinModal(sessionId) {
	const modal = new ModalBuilder().setCustomId(`M_trade:coin:${sessionId}`).setTitle("Đặt Star lên bàn");
	modal.addComponents(
		new ActionRowBuilder().addComponents(
			new TextInputBuilder()
				.setCustomId("sao")
				.setLabel("Số Star muốn đặt (0 = rút Star khỏi bàn)")
				.setStyle(TextInputStyle.Short)
				.setRequired(true)
				.setMaxLength(10)
				.setPlaceholder("Vd: 5000"),
		),
	);
	return modal;
}

function tradeErrorText(result) {
	const who = result.who ? `<@${result.who}> ` : "";
	const messages = {
		session_not_found: "Phiên trade này không còn nữa (bot vừa khởi động lại hoặc phiên đã kết thúc). Mở phiên mới bằng `cs trade @bạn` nha!",
		expired: "Phiên trade đã hết hạn 5 phút — không ai mất gì. Mở phiên mới bằng `cs trade @bạn` nha!",
		closed: "Phiên trade này đã kết thúc rồi.",
		executing: "Đang chốt trao đổi, đợi một nhịp nha!",
		not_participant: "Đây là phiên trade của hai người khác — bạn không bấm được đâu. Mở phiên của mình bằng `cs trade @bạn` nha!",
		self: "Không tự trade với chính mình được đâu 😄",
		already_in_trade: `${who}đang ở trong một phiên trade khác rồi — chốt hoặc hủy phiên đó trước đã.`,
		species_not_found: "Không tìm thấy loài đó. Kiểm tra tên loài trong `cs zoo` rồi nhập lại nha!",
		invalid_amount: "Số lượng không hợp lệ — nhập số nguyên dương nha!",
		not_enough_animals: `${who}không đủ ${speciesLabel(result.species)}: cần **${fmt(result.need)}** con thường, đang có **${fmt(result.haveNormal)}**.`,
		shiny_not_tradable: `${who}chỉ đủ nếu tính cả shiny, mà shiny không trao đổi được: cần **${fmt(result.need)}** con thường, đang có **${fmt(result.haveNormal)}** thường + **${fmt(result.shinyCount)}** shiny ✨. Giảm số lượng xuống nha!`,
		insufficient_coin: `${who}không đủ Star: cần **${fmt(result.need)} Star**, đang có **${fmt(result.have)} Star**.`,
		empty_trade: "Cả hai bàn đều trống thì chốt làm gì nè — đặt thú hoặc Star lên bàn trước đã!",
		deduct_failed: `${who}vừa thay đổi số thú/Star ở nơi khác nên chốt không được — phiên vẫn mở, kiểm tra lại bàn rồi xác nhận lại nha. Không ai mất gì.`,
		credit_failed: "Hệ thống trục trặc khi chuyển đồ, phần đã trừ đã được hoàn lại — thử xác nhận lại nha!",
		refund_failed:
			"⚠️ Hệ thống trục trặc khi chốt và hoàn lại cũng chưa thành công — kiểm tra lại vườn thú/số Star của hai bạn, nếu lệch thì báo admin kèm thời gian này nha!",
		db_error:
			result.rolledBack ?
				"Hệ thống trục trặc khi chốt, các bước đã làm đã được hoàn lại — thử lại sau nha!"
			:	"Hệ thống trục trặc khi chốt nên chưa trao đổi được — kiểm tra lại bàn rồi thử lại sau nha!",
	};
	return messages[result.reason] || "Có lỗi xảy ra, thử lại sau nha!";
}

module.exports = {
	escapeMd,
	speciesLabel,
	companionEmbed,
	companionRows,
	companionResultEmbed,
	companionChangeConfirm,
	companionNameModal,
	proposalEmbed,
	proposalRow,
	marriageErrorText,
	lotteryEmbed,
	lotteryRow,
	lotteryBuyResultText,
	tradeEmbed,
	tradeRow,
	tradeAnimalModal,
	tradeCoinModal,
	tradeErrorText,
	TRADE_TTL_MS,
};
