const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const { ensureUser } = require("../../utils/shopCore.js");
const { validateProposal, bestRing } = require("../../utils/marriageCore.js");
const { companionProfileLine } = require("../../utils/companionCore.js");
const { normalizeInventory } = require("../../utils/shopCatalog.js");
const { proposalEmbed, proposalRow, marriageErrorText, escapeMd } = require("../../utils/dot3Ui.js");
const { fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");

// Cosmicstar v3.0 đợt 3: kết duyên bằng nhẫn + ly hôn.
// Prefix: cs ketduyen @bạn · cs ketduyen xem · cs lyhon
// Slash: /ketduyen cauhon|lyhon|xem
// Lời cầu hết hạn 5 phút, chỉ người được cầu bấm Chấp nhận/Từ chối;
// nhẫn chỉ bị trừ khi chấp nhận (xem utils/marriageCore.js).
const PROPOSAL_TTL_MS = 5 * 60 * 1000;
const DIVORCE_TTL_MS = 5 * 60 * 1000;

module.exports.data = {
	name: "ketduyen",
	alias: ["marry", "ketdoi", "lyhon"],
	description: "Kết duyên bằng nhẫn, xem cặp của mình, hoặc ly hôn",
	type: 1,
	options: [
		{
			type: 1,
			name: "cauhon",
			description: "Cầu hôn một người bằng nhẫn kết duyên trong túi",
			options: [{ type: 6, name: "user", description: "Người bạn muốn cầu hôn", required: true }],
		},
		{ type: 1, name: "lyhon", description: "Chia tay người kết duyên hiện tại (không hoàn nhẫn)" },
		{ type: 1, name: "xem", description: "Xem trạng thái kết duyên của mình" },
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	cooldown: 0,
};

function mentionedUser(interaction) {
	const users = interaction.mentions?.users;
	if (!users) return null;
	if (typeof users.first === "function") return users.first() || null;
	if (typeof users.values === "function") return [...users.values()][0] || null;
	return Array.isArray(users) ? users[0] || null : null;
}

async function showStatus(interaction, DataBase, userId, userName) {
	const userDB = await ensureUser(DataBase, userId);
	const inv = normalizeInventory(userDB);
	const ring = bestRing(userDB);
	const lines = [];
	if (userDB.partnerID) {
		const since = userDB.partnerSince ? new Date(userDB.partnerSince) : null;
		lines.push(
			`💞 Bạn đang kết duyên với <@${userDB.partnerID}>${since && !Number.isNaN(since.getTime()) ? ` từ <t:${Math.floor(since.getTime() / 1000)}:d>` : ""}.`,
			"Điểm danh mỗi ngày được thêm +25 Star. Muốn chia tay: `cs lyhon`.",
		);
		const partnerDB = await DataBase.ZiUser.findOne({ userID: userDB.partnerID }).catch(() => null);
		const partnerCompanion = partnerDB ? companionProfileLine(partnerDB) : null;
		if (partnerCompanion) lines.push(`🐾 Thú đồng hành của người ấy: ${partnerCompanion}`);
	} else {
		lines.push("🌙 Bạn đang độc thân.");
		lines.push(
			ring ?
				`💍 Nhẫn sẵn sàng: ${ring.item ? `${ring.item.icon} **${ring.item.name}**` : "**nhẫn kết duyên**"} (đang giữ ${fmt(inv.rings)} chiếc). Cầu hôn bằng \`cs ketduyen @bạn\`.`
			:	"💍 Chưa có nhẫn — mua ở `cs shop` (Nhẫn Bạc Ánh Sao 10.000 Star, Nhẫn Vàng Thiên Hà 50.000 Star) rồi cầu hôn bằng `cs ketduyen @bạn`.",
		);
	}
	const embed = new EmbedBuilder()
		.setTitle(`💞 Kết duyên của ${escapeMd(userName)}`)
		.setColor("#FF9FB2")
		.setDescription(lines.join("\n"))
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client?.user?.displayAvatarURL?.() })
		.setTimestamp();
	return interaction.reply({ embeds: [embed] });
}

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const action = interaction._dot3Action || interaction.options?.getSubcommand?.(false) || "xem";

	if (action === "lyhon") {
		const userDB = await DataBase.ZiUser.findOne({ userID: userId });
		if (!userDB?.partnerID) {
			return interaction.reply({ content: marriageErrorText({ reason: "no_partner" }), ephemeral: true });
		}
		const embed = new EmbedBuilder()
			.setTitle("💔 Xác nhận ly hôn?")
			.setColor("#95A5A6")
			.setDescription(
				`Bạn sắp chia tay <@${userDB.partnerID}>. Nhẫn đã trao **không được hoàn lại**, bonus điểm danh cặp đôi cũng mất.\n\nChắc chắn chứ? Chỉ mình bạn bấm xác nhận là đủ.`,
			)
			.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client?.user?.displayAvatarURL?.() })
			.setTimestamp();
		const expiresAt = Date.now() + DIVORCE_TTL_MS;
		const row = new ActionRowBuilder().addComponents(
			new ButtonBuilder()
				.setCustomId(`B_marry:divorce:${userId}:${userDB.partnerID}:${expiresAt}`)
				.setLabel("Ly hôn")
				.setStyle(ButtonStyle.Danger),
			new ButtonBuilder().setCustomId(`B_marry:divorce_cancel:${userId}:${expiresAt}`).setLabel("Thôi, ở lại").setStyle(ButtonStyle.Secondary),
		);
		return interaction.reply({ embeds: [embed], components: [row] });
	}

	if (action === "cauhon") {
		const target = interaction.options?.getUser?.("user") || mentionedUser(interaction);
		if (!target) return interaction.reply({ content: "Cầu hôn ai nè? `cs ketduyen @bạn`", ephemeral: true });
		if (target.bot) return interaction.reply({ content: "Bot thì không kết duyên được đâu, chọn người thật nha 😄", ephemeral: true });
		const result = await validateProposal(DataBase, userId, target.id);
		if (!result.ok) return interaction.reply({ content: marriageErrorText(result), ephemeral: true });
		const expiresAt = Date.now() + PROPOSAL_TTL_MS;
		return interaction.reply({
			content: `${target}`,
			embeds: [proposalEmbed(interaction, interaction.user, target, result.ring, expiresAt)],
			components: [proposalRow(userId, target.id, result.ring.code, expiresAt)],
		});
	}

	return showStatus(interaction, DataBase, userId, userName);
};

module.exports.run = async ({ message, args }) => {
	const tokens = (args || []).map((a) => String(a).toLowerCase());
	// Alias "lyhon" chỉ tính khi là token lệnh (sau prefix "cs") hoặc
	// token đầu args — chữ lyhon ở giữa câu (vd nhắc tên ai) không kích
	// hoạt ly hôn.
	const contentTokens = String(message.content || "").trim().split(/\s+/).map((t) => t.toLowerCase());
	const commandToken = contentTokens[0] === "cs" ? contentTokens[1] : contentTokens[0]?.replace(/^[^a-z0-9]+/, "");
	let action = "xem";
	if (commandToken === "lyhon" || tokens[0] === "lyhon") action = "lyhon";
	else if (tokens[0] === "xem" || tokens[0] === "view") action = "xem";
	else if (mentionedUser(message)) action = "cauhon";
	message._dot3Action = action;
	const target = mentionedUser(message);
	message.options = {
		getSubcommand: () => action,
		getUser: () => target,
	};
	return module.exports.execute({ interaction: message });
};
