// Cosmicstar v3.4.0 (đợt C): antinuke chống phá server (admin).
// Cùng một người xóa kênh/role, ban/kick hàng loạt vượt ngưỡng trong
// cửa sổ ngắn → bot gỡ role nguy hiểm + timeout + báo kênh log.
// Chủ server, whitelist và chính bot không bao giờ bị phạt.
// Bot cần quyền View Audit Log (tìm thủ phạm), Manage Roles +
// Moderate Members (phạt), và role của bot phải nằm trên role kẻ phá.
//
// Slash: /antinuke bat [kenhlog:#log] [nguong:3] [giay:10] · /antinuke tat
//        /antinuke xem · /antinuke kenhlog kenh:#log
//        /antinuke themwl user:@Ai · /antinuke xoawl user:@Ai
// Prefix: cs antinuke bat #log · cs antinuke tat · cs antinuke xem
//         cs antinuke themwl @Ai · cs antinuke xoawl @Ai
const { EmbedBuilder, PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const { getAntinukeConfig, saveAntinukeConfig, MAX_WHITELIST } = require("../../utils/antinukeCore.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { withLocks } = require("../../utils/keyedMutex.js");

module.exports.data = {
	name: "antinuke",
	alias: ["chongpha"],
	description: "Antinuke: chống xóa kênh/role, ban/kick hàng loạt phá server (admin)",
	type: 1,
	options: [
		{
			type: 1,
			name: "bat",
			description: "Bật antinuke (tùy chọn kênh log, ngưỡng hành động, cửa sổ giây)",
			options: [
				{ type: 7, name: "kenhlog", description: "Kênh nhận cảnh báo antinuke", required: false, channel_types: [0] },
				{ type: 4, name: "nguong", description: "Phạt khi vượt quá số hành động này (mặc định 3)", required: false, min_value: 1, max_value: 20 },
				{ type: 4, name: "giay", description: "Cửa sổ đếm tính bằng giây (mặc định 10)", required: false, min_value: 3, max_value: 120 },
			],
		},
		{ type: 1, name: "tat", description: "Tắt antinuke cho server này" },
		{ type: 1, name: "xem", description: "Xem cấu hình antinuke + whitelist hiện tại" },
		{
			type: 1,
			name: "kenhlog",
			description: "Đặt kênh nhận cảnh báo antinuke",
			options: [{ type: 7, name: "kenh", description: "Kênh log", required: true, channel_types: [0] }],
		},
		{
			type: 1,
			name: "themwl",
			description: "Thêm người vào whitelist (không bao giờ bị antinuke phạt)",
			options: [{ type: 6, name: "user", description: "Người được miễn trừ", required: true }],
		},
		{
			type: 1,
			name: "xoawl",
			description: "Gỡ người khỏi whitelist antinuke",
			options: [{ type: 6, name: "user", description: "Người cần gỡ khỏi whitelist", required: true }],
		},
	],
	integration_types: [0],
	contexts: [0],
	default_member_permissions: String(PermissionsBitField.Flags.Administrator),
	ephemeral: true,
	cooldown: 0,
};

function isAdmin(interaction) {
	const perms = interaction.member?.permissions;
	return Boolean(
		interaction.guild?.ownerId === interaction.user?.id || perms?.has?.(PermissionsBitField.Flags.Administrator),
	);
}

async function executeLocked({ interaction }) {
	if (!interaction.guild) return interaction.reply({ content: "Lệnh này chỉ dùng trong server nha.", ephemeral: true });
	if (!isAdmin(interaction)) {
		return interaction.reply({
			content: "Chỉ **chủ server / Administrator** mới cấu hình được antinuke nha (whitelist là quyền rất mạnh).",
			ephemeral: true,
		});
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData) return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });

	const action = interaction._antinukeAction || interaction.options?.getSubcommand?.(false) || "xem";
	const config = await getAntinukeConfig(DataBase, interaction.guild.id);
	const save = (next) => saveAntinukeConfig(DataBase, interaction.guild.id, next);

	if (action === "xem") {
		const embed = new EmbedBuilder()
			.setTitle("🛡️ Antinuke chống phá server")
			.setColor(config.enabled ? "#57F287" : "#95A5A6")
			.setDescription(
				[
					`Trạng thái: **${config.enabled ? "Đang bật" : "Đang tắt"}**`,
					`Ngưỡng: vượt quá **${config.threshold} hành động** phá hoại (xóa kênh/role, ban, kick) trong **${Math.round(config.windowMs / 1000)} giây** → gỡ role nguy hiểm + timeout 1 giờ.`,
					`Kênh log: ${config.logChannelId ? `<#${config.logChannelId}>` : "chưa đặt (cảnh báo gửi vào kênh hệ thống nếu có)"}`,
					`Whitelist (không bao giờ bị phạt): ${config.whitelist.length ? config.whitelist.map((id) => `<@${id}>`).join(", ") : "trống"} — chủ server và bot luôn được miễn trừ.`,
					"Bot cần quyền **View Audit Log**, **Manage Roles**, **Moderate Members** và role nằm trên các role quản trị khác thì mới phạt được kẻ phá.",
				].join("\n"),
			)
			.setFooter({ text: BRAND_FOOTER })
			.setTimestamp();
		return interaction.reply({ embeds: [embed], ephemeral: true });
	}

	if (action === "bat") {
		const channel = interaction.options?.getChannel?.("kenhlog");
		const threshold = interaction.options?.getInteger?.("nguong");
		const seconds = interaction.options?.getInteger?.("giay");
		const next = await save({
			...config,
			enabled: true,
			logChannelId: channel?.id || config.logChannelId,
			threshold: threshold ?? config.threshold,
			windowMs: seconds ? seconds * 1000 : config.windowMs,
		});
		return interaction.reply({
			content:
				`🛡️ Đã bật antinuke: vượt quá **${next.threshold} hành động** phá hoại trong **${Math.round(next.windowMs / 1000)} giây** sẽ bị gỡ role nguy hiểm + timeout 1 giờ.` +
				(next.logChannelId ? ` Cảnh báo gửi vào <#${next.logChannelId}>.` : " Chưa có kênh log — đặt bằng `/antinuke kenhlog` nha.") +
				" Nhớ cấp cho bot quyền View Audit Log + Manage Roles + Moderate Members và kéo role bot lên cao nha!",
			ephemeral: true,
		});
	}

	if (action === "tat") {
		await save({ ...config, enabled: false });
		return interaction.reply({ content: "Đã tắt antinuke. Cấu hình + whitelist vẫn giữ để bật lại sau.", ephemeral: true });
	}

	if (action === "kenhlog") {
		const channel = interaction.options?.getChannel?.("kenh");
		if (!channel) return interaction.reply({ content: "Chọn kênh log nè: `cs antinuke kenhlog #log`", ephemeral: true });
		await save({ ...config, logChannelId: channel.id });
		return interaction.reply({ content: `Đã đặt kênh log antinuke là <#${channel.id}>.`, ephemeral: true });
	}

	if (action === "themwl" || action === "xoawl") {
		const user = interaction.options?.getUser?.("user");
		if (!user) return interaction.reply({ content: "Tag người cần thêm/gỡ whitelist nè: `cs antinuke themwl @Ai`", ephemeral: true });
		if (action === "themwl") {
			if (config.whitelist.includes(user.id)) {
				return interaction.reply({ content: `<@${user.id}> đã có trong whitelist rồi.`, ephemeral: true });
			}
			if (config.whitelist.length >= MAX_WHITELIST) {
				return interaction.reply({ content: `Whitelist đầy rồi (tối đa ${MAX_WHITELIST} người).`, ephemeral: true });
			}
			await save({ ...config, whitelist: [...config.whitelist, user.id] });
			return interaction.reply({
				content: `Đã thêm <@${user.id}> vào whitelist antinuke — người này sẽ không bao giờ bị antinuke phạt, cân nhắc kỹ nha!`,
				ephemeral: true,
			});
		}
		if (!config.whitelist.includes(user.id)) {
			return interaction.reply({ content: `<@${user.id}> không có trong whitelist.`, ephemeral: true });
		}
		await save({ ...config, whitelist: config.whitelist.filter((id) => id !== user.id) });
		return interaction.reply({ content: `Đã gỡ <@${user.id}> khỏi whitelist antinuke.`, ephemeral: true });
	}

	return interaction.reply({ content: "Dùng `/antinuke xem` để xem hướng dẫn nha.", ephemeral: true });
}

// Khóa cấu hình theo server quanh toàn bộ đoạn đọc -> sửa -> ghi:
// hai admin thao tác cùng lúc không ghi đè mất thay đổi của nhau.
module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild) return executeLocked({ interaction });
	return withLocks([`antinuke-config:${interaction.guild.id}`], () => executeLocked({ interaction }));
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const first = String(tokens[0] || "").toLowerCase();
	const aliases = {
		bat: "bat",
		on: "bat",
		tat: "tat",
		off: "tat",
		xem: "xem",
		list: "xem",
		kenhlog: "kenhlog",
		log: "kenhlog",
		themwl: "themwl",
		whitelist: "themwl",
		xoawl: "xoawl",
	};
	const action = aliases[first] || "xem";
	const channel = message.mentions?.channels?.first?.() || null;
	const user = message.mentions?.users?.first?.() || null;
	message._antinukeAction = action;
	message.options = {
		getSubcommand: () => action,
		getChannel: (name) => (name === "kenhlog" || name === "kenh" ? channel : null),
		getUser: (name) => (name === "user" ? user : null),
		getInteger: () => null,
	};
	return module.exports.execute({ interaction: message });
};
