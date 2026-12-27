const { EmbedBuilder } = require("discord.js");
const { socialLine, boiAnswer, shipPercent, shipVerdict } = require("../../utils/socialFun.js");
const { progressBar, BRAND_FOOTER } = require("../../utils/gameEmbed.js");

// Cosmicstar v3.0: tương tác xã hội vui, câu chữ tự viết, không ảnh ngoài.
// Slash dùng subcommand (/tuongtac om...), prefix dùng alias thẳng:
// cs om @bạn, cs xoa @bạn, cs batay @bạn, cs ghepdoi @a @b, cs boi <câu hỏi>
const ACTION_ALIASES = { hug: "om", pat: "xoa", ship: "ghepdoi", "8ball": "boi" };
const ACTIONS = ["om", "xoa", "batay", "ghepdoi", "boi"];
const ACTION_META = {
	om: { title: "🤗 Ôm một cái", color: "#FF9FB2" },
	xoa: { title: "🖐️ Xoa đầu", color: "#FFD166" },
	batay: { title: "🤝 Bắt tay", color: "#4ECDC4" },
};

module.exports.data = {
	name: "tuongtac",
	alias: ["om", "xoa", "batay", "ghepdoi", "boi", "hug", "pat", "ship", "8ball"],
	description: "Tương tác vui: ôm, xoa đầu, bắt tay, ghép đôi, quả cầu tiên tri",
	type: 1,
	options: [
		{
			type: 1,
			name: "om",
			description: "Ôm một người bạn",
			options: [{ type: 6, name: "user", description: "Người bạn muốn ôm", required: true }],
		},
		{
			type: 1,
			name: "xoa",
			description: "Xoa đầu một người bạn",
			options: [{ type: 6, name: "user", description: "Người bạn muốn xoa đầu", required: true }],
		},
		{
			type: 1,
			name: "batay",
			description: "Bắt tay một người bạn",
			options: [{ type: 6, name: "user", description: "Người bạn muốn bắt tay", required: true }],
		},
		{
			type: 1,
			name: "ghepdoi",
			description: "Xem độ hợp của hai người theo các ngôi sao hôm nay",
			options: [
				{ type: 6, name: "user1", description: "Người thứ nhất", required: true },
				{ type: 6, name: "user2", description: "Người thứ hai (để trống = ghép với bạn)", required: false },
			],
		},
		{
			type: 1,
			name: "boi",
			description: "Hỏi quả cầu tiên tri dưới bầu trời sao",
			options: [{ type: 3, name: "cauhoi", description: "Câu hỏi của bạn", required: false }],
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
};

function displayName(user) {
	return user?.globalName || user?.username || "bạn";
}

// Prefix: alias nằm ở token thứ hai của tin nhắn ("cs om @bạn").
// Slash: subcommand cho biết hành động.
function resolveAction(interaction) {
	const sub = interaction.options?.getSubcommand?.(false);
	if (sub && ACTIONS.includes(sub)) return sub;
	const content = typeof interaction.content === "string" ? interaction.content.trim() : "";
	const tokens = content.split(/\s+/);
	for (const token of tokens.slice(0, 3)) {
		const clean = token.toLowerCase().replace(/[^a-z0-9]/g, "");
		if (ACTIONS.includes(clean)) return clean;
		if (ACTION_ALIASES[clean]) return ACTION_ALIASES[clean];
	}
	return null;
}

function mentionedUsers(interaction) {
	const users = interaction.mentions?.users;
	if (!users) return [];
	if (typeof users.values === "function") return [...users.values()];
	return Array.isArray(users) ? users : [];
}

function helpEmbed(interaction) {
	return new EmbedBuilder()
		.setTitle("💫 Tương tác vui")
		.setColor("#FF9FB2")
		.setDescription(
			"Chọn một cách tương tác nè:\n\n" +
				"🤗 `cs om @bạn` — ôm một cái\n" +
				"🖐️ `cs xoa @bạn` — xoa đầu\n" +
				"🤝 `cs batay @bạn` — bắt tay kết giao\n" +
				"💞 `cs ghepdoi @a @b` — xem độ hợp hôm nay\n" +
				"🔮 `cs boi <câu hỏi>` — hỏi quả cầu tiên tri",
		)
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
}

module.exports.execute = async ({ interaction }) => {
	const action = resolveAction(interaction);
	if (!action) return interaction.reply({ embeds: [helpEmbed(interaction)] });

	const mentions = mentionedUsers(interaction);
	const me = interaction.user;

	if (action === "boi") {
		let question = interaction.options?.getString?.("cauhoi") || "";
		if (!question && typeof interaction.content === "string") {
			question = interaction.content
				.replace(/^\S+\s+(boi|8ball)\s*/i, "")
				.replace(/^\S+\s+tuongtac\s+(boi|8ball)\s*/i, "")
				.trim();
		}
		const embed = new EmbedBuilder()
			.setTitle("🔮 Quả cầu tiên tri")
			.setColor("#9B59B6")
			.setDescription(
				(question ? `**${displayName(me)}** hỏi: *${question}*\n\n` : `**${displayName(me)}** lặng lẽ ngước nhìn bầu trời sao...\n\n`) +
					`✨ ${boiAnswer()}`,
			)
			.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		return interaction.reply({ embeds: [embed] });
	}

	if (action === "ghepdoi") {
		const user1 = interaction.options?.getUser?.("user1") || mentions[0] || me;
		const user2 = interaction.options?.getUser?.("user2") || mentions[1] || (user1.id === me.id ? mentions[0] : me);
		if (!user2 || user1.id === user2.id) {
			return interaction.reply({ content: "💞 Ghép đôi cần hai người khác nhau nè — thử `cs ghepdoi @a @b` nha!", ephemeral: true });
		}
		const percent = shipPercent(user1.id, user2.id, new Date());
		const embed = new EmbedBuilder()
			.setTitle("💞 Ghép đôi dưới sao")
			.setColor("#FF6B9D")
			.setDescription(
				`**${displayName(user1)}** 💫 **${displayName(user2)}**\n\n${progressBar(percent, 100)} **${percent}%**\n\n${shipVerdict(percent)}\n\n*Độ hợp tính theo ngày — mai các ngôi sao có thể đổi ý.*`,
			)
			.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		return interaction.reply({ embeds: [embed] });
	}

	// om / xoa / batay
	const target = interaction.options?.getUser?.("user") || mentions[0];
	if (!target) {
		return interaction.reply({ content: `Nhắc tên người bạn muốn tương tác nè — vd \`cs ${action} @bạn\``, ephemeral: true });
	}
	if (target.id === me.id) {
		return interaction.reply({ content: "🌙 Tự tương tác với mình thì hơi cô đơn — rủ một người bạn đi nè!", ephemeral: true });
	}
	const meta = ACTION_META[action];
	const embed = new EmbedBuilder()
		.setTitle(meta.title)
		.setColor(meta.color)
		.setDescription(socialLine(action, displayName(me), displayName(target)))
		.setThumbnail(target.displayAvatarURL({ dynamic: true }))
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
	return interaction.reply({ embeds: [embed] });
};
