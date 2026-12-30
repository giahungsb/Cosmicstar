// Cosmicstar v3.4.0 (đợt C): giao diện embed/nút cho tính năng server
// (cửa hàng role Star ✨, xác minh, antinuke, poll, góp ý). Chỉ dựng
// payload discord.js; logic nằm ở các *Core.js tương ứng.

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { BRAND_FOOTER, progressBar } = require("./gameEmbed.js");
const { fmtNum } = require("./serverStoreCore.js");
const { tallyPoll } = require("./pollCore.js");
const { tallySuggestion } = require("./suggestionCore.js");

function buttonRows(buttons, perRow = 5) {
	const rows = [];
	for (let i = 0; i < buttons.length; i += perRow) {
		rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + perRow)));
	}
	return rows;
}

// --- Cửa hàng role -------------------------------------------------
// items: [{ roleId, price, label, emoji }]; guild để lấy tên role thật;
// ownedRoleIds: Set roleId người xem đã sở hữu/đã mua; balance: Star.
function roleShopPayload({ shop, guild, ownedRoleIds = new Set(), balance = 0 }) {
	const items = shop?.items || [];
	const embed = new EmbedBuilder()
		.setTitle("🛒 Cửa hàng role server")
		.setColor("#FFD166")
		.setFooter({ text: BRAND_FOOTER })
		.setTimestamp();
	if (!items.length) {
		embed.setDescription(
			"Gian hàng đang trống. Admin bày role bằng `/muarole them role:@Role gia:500` nha.\n" +
				"Role server không tự cấp — kiếm **Star ✨** rồi mua ở đây nè!",
		);
		return { embeds: [embed], components: [] };
	}
	const lines = items.map((item) => {
		const role = guild?.roles?.cache?.get?.(item.roleId);
		const name = item.label || role?.name || "Role";
		const owned = ownedRoleIds.has(item.roleId);
		const status = owned
			? "✅ đã sở hữu"
			: balance >= item.price
				? "bấm nút bên dưới để mua"
				: `còn thiếu **${fmtNum(item.price - balance)} Star ✨**`;
		return `${item.emoji || "🎭"} <@&${item.roleId}> **${name}** — **${fmtNum(item.price)} Star ✨** · ${status}`;
	});
	embed.setDescription(
		`Số dư của bạn: **${fmtNum(balance)} Star ✨**\nRole mua một lần dùng mãi (bị gỡ/rời server quay lại bấm mua để cấp lại miễn phí). Admin nhận role miễn phí.\n\n${lines.join("\n")}`,
	);
	const buttons = items.map((item) => {
		const role = guild?.roles?.cache?.get?.(item.roleId);
		const owned = ownedRoleIds.has(item.roleId);
		const btn = new ButtonBuilder()
			.setCustomId(`B_muarole:${item.roleId}`)
			.setLabel(`${(item.label || role?.name || "Role").slice(0, 40)} · ${fmtNum(item.price)} Star`.slice(0, 80))
			.setStyle(owned ? ButtonStyle.Secondary : ButtonStyle.Primary)
			.setDisabled(owned);
		if (item.emoji) btn.setEmoji(item.emoji);
		return btn;
	});
	return { embeds: [embed], components: buttonRows(buttons) };
}

// --- Xác minh ------------------------------------------------------
function verifyPanelPayload(roleId) {
	return {
		embeds: [
			new EmbedBuilder()
				.setTitle("🛡️ Xác minh thành viên")
				.setColor("#57F287")
				.setDescription(
					`Bấm nút **Xác minh** bên dưới và trả lời một câu hỏi nhỏ để nhận role <@&${roleId}> vào server nha!\n` +
						"Chỉ mất vài giây, giúp server tránh bot spam nè ✨",
				)
				.setFooter({ text: BRAND_FOOTER }),
		],
		components: [
			new ActionRowBuilder().addComponents(
				new ButtonBuilder().setCustomId("B_xacminh").setLabel("Xác minh").setStyle(ButtonStyle.Success).setEmoji("🛡️"),
			),
		],
	};
}

function captchaPayload(session, note) {
	const { captcha, token } = session;
	const buttons = captcha.options.map((label, index) =>
		new ButtonBuilder()
			.setCustomId(`B_xacminh:${token}:${index}`)
			.setLabel(String(label).slice(0, 80))
			.setStyle(ButtonStyle.Secondary),
	);
	return {
		content: `${note ? `${note}\n` : ""}🧮 ${captcha.question}`,
		embeds: [],
		components: buttonRows(buttons, 4),
	};
}

// --- Poll ----------------------------------------------------------
function pollPayload(poll) {
	const { total, results, winners } = tallyPoll(poll);
	const lines = results.map((r) => {
		const crown = poll.closed && winners.includes(r.index) ? " 👑" : "";
		return `**${r.index + 1}. ${r.label}**${crown}\n${progressBar(r.count, Math.max(total, 1), 10)} **${r.percent}%** (${r.count} phiếu)`;
	});
	const embed = new EmbedBuilder()
		.setTitle(`📊 ${poll.question}`)
		.setColor(poll.closed ? "#95A5A6" : "#5865F2")
		.setDescription(lines.join("\n\n"))
		.setFooter({
			text: poll.closed
				? `${BRAND_FOOTER} · Đã đóng · ${total} phiếu`
				: `${BRAND_FOOTER} · ${total} phiếu · bấm để bỏ/đổi/rút phiếu`,
		})
		.setTimestamp(poll.createdAt ? new Date(poll.createdAt) : new Date());
	const voteButtons = poll.options.map((label, index) =>
		new ButtonBuilder()
			.setCustomId(`B_poll:${poll.pollId}:vote:${index}`)
			.setLabel(`${index + 1}. ${label}`.slice(0, 80))
			.setStyle(ButtonStyle.Primary)
			.setDisabled(Boolean(poll.closed)),
	);
	const components = buttonRows(voteButtons);
	if (!poll.closed) {
		components.push(
			new ActionRowBuilder().addComponents(
				new ButtonBuilder()
					.setCustomId(`B_poll:${poll.pollId}:close`)
					.setLabel("Đóng bình chọn")
					.setStyle(ButtonStyle.Danger)
					.setEmoji("🔒"),
			),
		);
	}
	return { embeds: [embed], components };
}

// --- Góp ý ---------------------------------------------------------
const SUGGESTION_STATUS = {
	pending: { label: "⏳ Đang chờ duyệt", color: "#FEE75C" },
	approved: { label: "✅ Đã duyệt", color: "#57F287" },
	rejected: { label: "❌ Đã từ chối", color: "#ED4245" },
};

function suggestionPayload(suggestion, authorName) {
	const { up, down } = tallySuggestion(suggestion);
	const status = SUGGESTION_STATUS[suggestion.status] || SUGGESTION_STATUS.pending;
	const embed = new EmbedBuilder()
		.setTitle(`💡 Góp ý · ${status.label}`)
		.setColor(status.color)
		.setDescription(suggestion.content)
		.addFields(
			{ name: "Người góp ý", value: suggestion.authorId ? `<@${suggestion.authorId}>` : authorName || "Ẩn danh", inline: true },
			{ name: "Ủng hộ", value: `👍 ${up} · 👎 ${down}`, inline: true },
		)
		.setFooter({ text: `${BRAND_FOOTER} · Mã góp ý ${suggestion.suggestionId}` })
		.setTimestamp(suggestion.createdAt ? new Date(suggestion.createdAt) : new Date());
	if (suggestion.decidedBy) {
		embed.addFields({ name: "Quyết định bởi", value: `<@${suggestion.decidedBy}>`, inline: true });
	}
	const decided = suggestion.status !== "pending";
	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId(`B_gopy:${suggestion.suggestionId}:up`)
			.setLabel(`👍 ${up}`)
			.setStyle(ButtonStyle.Success)
			.setDisabled(decided),
		new ButtonBuilder()
			.setCustomId(`B_gopy:${suggestion.suggestionId}:down`)
			.setLabel(`👎 ${down}`)
			.setStyle(ButtonStyle.Danger)
			.setDisabled(decided),
		new ButtonBuilder()
			.setCustomId(`B_gopy:${suggestion.suggestionId}:approve`)
			.setLabel("Duyệt")
			.setStyle(ButtonStyle.Primary)
			.setEmoji("✅"),
		new ButtonBuilder()
			.setCustomId(`B_gopy:${suggestion.suggestionId}:reject`)
			.setLabel("Từ chối")
			.setStyle(ButtonStyle.Secondary)
			.setEmoji("❌"),
	);
	return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

// --- Antinuke ------------------------------------------------------
function antinukeAlertPayload(report) {
	const { ACTION_LABELS } = require("./antinukeCore.js");
	const lines = [
		`🚨 **Antinuke đã can thiệp!**`,
		`<@${report.executorId}> vừa thực hiện **${report.count} hành động phá hoại** trong thời gian ngắn (gần nhất: ${ACTION_LABELS[report.action] || report.action}).`,
		report.removedRoleIds?.length
			? `Đã gỡ ${report.removedRoleIds.length} role có quyền nguy hiểm: ${report.removedRoleIds.map((id) => `<@&${id}>`).join(", ")}`
			: "Không gỡ được role nguy hiểm nào (kẻ phá không có role nguy hiểm thấp hơn bot, hoặc bot thiếu quyền Quản lý role).",
		report.timedOut ? "Đã timeout 1 giờ." : "Chưa timeout được (bot thiếu quyền Moderate Members hoặc thành viên cao hơn bot).",
		"Admin kiểm tra lại audit log của server và xử lý tiếp nha!",
	];
	return {
		content: lines.join("\n"),
		embeds: [
			new EmbedBuilder()
				.setTitle("🛡️ Antinuke")
				.setColor("#ED4245")
				.setDescription(lines.slice(1).join("\n"))
				.setFooter({ text: BRAND_FOOTER })
				.setTimestamp(),
		],
		allowedMentions: { parse: [] },
	};
}

module.exports = {
	buttonRows,
	roleShopPayload,
	verifyPanelPayload,
	captchaPayload,
	pollPayload,
	suggestionPayload,
	antinukeAlertPayload,
	SUGGESTION_STATUS,
};
