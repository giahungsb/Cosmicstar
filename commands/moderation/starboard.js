// Cosmicstar v3.1 (nhóm A): starboard ⭐ (admin).
// Slash: /starboard dat|tat|xem
// Prefix: cs starboard dat #kenh 3 · cs starboard tat · cs starboard xem
// Tin nhắn được đủ ⭐ (không tính sao của chính tác giả/bot) sẽ được
// đăng vào kênh starboard kèm link gốc; thêm sao chỉ cập nhật số đếm.
const { EmbedBuilder, PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const { parseStarboardConfig, clampThreshold, clearStarboardCache, DEFAULT_THRESHOLD } = require("../../utils/starboardCore.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports.data = {
	name: "starboard",
	alias: ["sao-vang"],
	description: "Starboard ⭐: tin nhắn đủ sao được ghim vào kênh nổi bật (admin)",
	type: 1,
	options: [
		{
			type: 1,
			name: "dat",
			description: "Bật starboard: chọn kênh đăng và ngưỡng số sao",
			options: [
				{ type: 7, name: "kenh", description: "Kênh đăng bài starboard", required: true, channel_types: [0] },
				{
					type: 4,
					name: "nguong",
					description: `Số ⭐ tối thiểu để lên starboard (mặc định ${DEFAULT_THRESHOLD})`,
					required: false,
					min_value: 1,
					max_value: 50,
				},
			],
		},
		{ type: 1, name: "tat", description: "Tắt starboard cho server này" },
		{ type: 1, name: "xem", description: "Xem cấu hình starboard hiện tại" },
	],
	integration_types: [0],
	contexts: [0],
	default_member_permissions: String(PermissionsBitField.Flags.ManageGuild),
	cooldown: 0,
};

function canManage(interaction) {
	const perms = interaction.member?.permissions;
	return Boolean(
		perms?.has?.(PermissionsBitField.Flags.ManageGuild) || perms?.has?.(PermissionsBitField.Flags.Administrator),
	);
}

async function saveConfig(DataBase, guildId, config) {
	await DataBase.ZiGuild.findOneAndUpdate(
		{ guildId },
		{ $set: { guildId, starboard: config } },
		{ new: true, upsert: true },
	);
	clearStarboardCache(guildId);
}

module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild) return interaction.reply({ content: "Lệnh này chỉ dùng trong server nha.", ephemeral: true });
	if (!canManage(interaction)) {
		return interaction.reply({ content: "Bạn cần quyền **Quản lý server** (Manage Server) hoặc Admin để dùng lệnh này.", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiGuild) return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });

	const action = interaction._starboardAction || interaction.options?.getSubcommand?.(false) || "xem";
	const guildDB = await DataBase.ZiGuild.findOne({ guildId: interaction.guild.id });
	const config = parseStarboardConfig(guildDB?.starboard);

	if (action === "xem") {
		const embed = new EmbedBuilder()
			.setTitle("⭐ Starboard")
			.setColor("#FFD700")
			.setDescription(
				config.enabled
					? `Đang bật tại <#${config.channelId}> — tin nhắn đạt **${config.threshold} ⭐** sẽ được đăng kèm link gốc.`
					: "Đang tắt. Bật bằng `/starboard dat kenh:#noi-bat nguong:3` nha.",
			)
			.setFooter({ text: BRAND_FOOTER })
			.setTimestamp();
		return interaction.reply({ embeds: [embed] });
	}

	if (action === "tat") {
		await saveConfig(DataBase, interaction.guild.id, { enabled: false, channelId: config.channelId, threshold: config.threshold });
		return interaction.reply({ content: "Đã tắt starboard. Bài đã đăng vẫn giữ nguyên trong kênh." });
	}

	if (action === "dat") {
		const channel = interaction.options?.getChannel?.("kenh");
		if (!channel) return interaction.reply({ content: "Chọn kênh nè: `cs starboard dat #noi-bat 3`", ephemeral: true });
		const threshold = clampThreshold(interaction.options?.getInteger?.("nguong") ?? config.threshold ?? DEFAULT_THRESHOLD);
		await saveConfig(DataBase, interaction.guild.id, { enabled: true, channelId: channel.id, threshold });
		return interaction.reply({
			content: `⭐ Đã bật starboard tại <#${channel.id}>: tin nhắn đạt **${threshold} ⭐** (không tính sao của tác giả) sẽ lên bảng nổi bật.`,
		});
	}

	return interaction.reply({ content: "Dùng `/starboard xem` để xem hướng dẫn nha.", ephemeral: true });
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const first = String(tokens[0] || "").toLowerCase();
	const aliases = { dat: "dat", set: "dat", tat: "tat", off: "tat", xem: "xem", list: "xem" };
	const action = aliases[first] || "xem";
	const rest = aliases[first] ? tokens.slice(1) : tokens;
	const channel = message.mentions?.channels?.first?.() || null;
	const threshold = Number.parseInt(rest.find((t) => /^\d+$/.test(t)), 10) || null;
	message._starboardAction = action;
	message.options = {
		getSubcommand: () => action,
		getChannel: (name) => (name === "kenh" ? channel : null),
		getInteger: (name) => (name === "nguong" ? threshold : null),
	};
	return module.exports.execute({ interaction: message });
};
