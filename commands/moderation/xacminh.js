// Cosmicstar v3.4.0 (đợt C): xác minh thành viên mới (admin cấu hình).
//
// NGOẠI LỆ VẬN HÀNH: role xác minh được cấp khi thành viên giải đúng
// captcha — đây là đường cấp role không qua mua Star ✨ duy nhất, chỉ
// để vào được server. Role trang trí/đặc quyền vẫn mua ở /muarole.
// Role xác minh vẫn bị chặn nếu có quyền quản trị (roleSafetyCore).
//
// Slash: /xacminh dat kenh:#xac-minh role:@ThanhVien · /xacminh tat · /xacminh xem
// Prefix: cs xacminh dat #xac-minh @ThanhVien · cs xacminh tat · cs xacminh xem
const { EmbedBuilder, PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const { getVerifyConfig, saveVerifyConfig } = require("../../utils/verifyCore.js");
const { validateAssignableRole, reasonText } = require("../../utils/roleSafetyCore.js");
const { verifyPanelPayload } = require("../../utils/serverUi.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { withLocks } = require("../../utils/keyedMutex.js");

module.exports.data = {
	name: "xacminh",
	alias: ["verify"],
	description: "Xác minh thành viên mới: captcha nhỏ rồi cấp role vào server (admin)",
	type: 1,
	options: [
		{
			type: 1,
			name: "dat",
			description: "Bật xác minh: bot đăng nút xác minh vào kênh, đúng captcha cấp role",
			options: [
				{ type: 7, name: "kenh", description: "Kênh đăng nút xác minh", required: true, channel_types: [0] },
				{ type: 8, name: "role", description: "Role cấp sau khi xác minh (không có quyền quản trị)", required: true },
			],
		},
		{ type: 1, name: "tat", description: "Tắt xác minh và gỡ tin nhắn nút xác minh" },
		{ type: 1, name: "xem", description: "Xem cấu hình xác minh hiện tại" },
	],
	integration_types: [0],
	contexts: [0],
	default_member_permissions: String(PermissionsBitField.Flags.ManageGuild),
	ephemeral: true,
	cooldown: 0,
};

function canManageGuild(interaction) {
	const perms = interaction.member?.permissions;
	return Boolean(
		perms?.has?.(PermissionsBitField.Flags.ManageGuild) || perms?.has?.(PermissionsBitField.Flags.Administrator),
	);
}

async function deleteOldPanel(guild, config) {
	if (!config?.channelId || !config?.messageId) return;
	try {
		const channel = guild.channels?.cache?.get?.(config.channelId) || (await guild.channels?.fetch?.(config.channelId).catch(() => null));
		const message = await channel?.messages?.fetch?.(config.messageId).catch(() => null);
		await message?.delete?.().catch(() => {});
	} catch {
		/* tin cũ đã bị xóa tay thì thôi */
	}
}

async function executeLocked({ interaction }) {
	if (!interaction.guild) return interaction.reply({ content: "Lệnh này chỉ dùng trong server nha.", ephemeral: true });
	if (!canManageGuild(interaction)) {
		return interaction.reply({
			content: "Bạn cần quyền **Quản lý server** (Manage Server) hoặc Admin để cấu hình xác minh nha.",
			ephemeral: true,
		});
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData) return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });

	const action = interaction._xacminhAction || interaction.options?.getSubcommand?.(false) || "xem";
	const config = await getVerifyConfig(DataBase, interaction.guild.id);

	if (action === "xem") {
		const embed = new EmbedBuilder()
			.setTitle("🛡️ Xác minh thành viên")
			.setColor("#57F287")
			.setDescription(
				config.enabled
					? `Đang bật tại <#${config.channelId}> — giải đúng captcha sẽ nhận <@&${config.roleId}>.\nĐây là ngoại lệ vận hành để vào server; role khác vẫn mua bằng Star ✨ ở \`/muarole\`.`
					: "Đang tắt. Bật bằng `/xacminh dat kenh:#xac-minh role:@ThanhVien` nha.",
			)
			.setFooter({ text: BRAND_FOOTER })
			.setTimestamp();
		return interaction.reply({ embeds: [embed], ephemeral: true });
	}

	if (action === "tat") {
		await deleteOldPanel(interaction.guild, config);
		await saveVerifyConfig(DataBase, interaction.guild.id, { ...config, enabled: false, messageId: null });
		return interaction.reply({ content: "Đã tắt xác minh và gỡ nút xác minh. Role đã cấp trước đó vẫn giữ nguyên.", ephemeral: true });
	}

	if (action === "dat") {
		const channel = interaction.options?.getChannel?.("kenh");
		const role = interaction.options?.getRole?.("role");
		if (!channel || !role) {
			return interaction.reply({ content: "Chọn kênh + role nè: `cs xacminh dat #xac-minh @ThanhVien`", ephemeral: true });
		}
		const safety = validateAssignableRole(role, {
			guildId: interaction.guild.id,
			botHighestPosition: interaction.guild.members?.me?.roles?.highest?.position,
		});
		if (!safety.ok) return interaction.reply({ content: `⚠️ Không dùng role này được: ${reasonText(safety.reason)}`, ephemeral: true });
		if (typeof channel.send !== "function") {
			return interaction.reply({ content: "Kênh này bot không đăng tin được, chọn kênh chữ khác nha.", ephemeral: true });
		}
		await deleteOldPanel(interaction.guild, config);
		let panel;
		try {
			panel = await channel.send(verifyPanelPayload(role.id));
		} catch {
			return interaction.reply({
				content: `Bot không đăng được vào <#${channel.id}> (thiếu quyền Xem kênh/Gửi tin nhắn ở kênh đó). Cấp quyền rồi thử lại nha.`,
				ephemeral: true,
			});
		}
		await saveVerifyConfig(DataBase, interaction.guild.id, {
			enabled: true,
			channelId: channel.id,
			roleId: role.id,
			messageId: panel?.id || null,
		});
		return interaction.reply({
			content: `🛡️ Đã bật xác minh tại <#${channel.id}>: thành viên bấm nút, giải captcha nhỏ là nhận <@&${role.id}>. Nhớ khóa các kênh khác với người chưa có role này nha!`,
			ephemeral: true,
		});
	}

	return interaction.reply({ content: "Dùng `/xacminh xem` để xem hướng dẫn nha.", ephemeral: true });
}

// Khóa cấu hình theo server quanh toàn bộ đoạn đọc -> sửa -> ghi:
// hai admin thao tác cùng lúc không ghi đè mất thay đổi của nhau.
module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild) return executeLocked({ interaction });
	return withLocks([`verify-config:${interaction.guild.id}`], () => executeLocked({ interaction }));
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const first = String(tokens[0] || "").toLowerCase();
	const aliases = { dat: "dat", set: "dat", bat: "dat", tat: "tat", off: "tat", xem: "xem", list: "xem" };
	const action = aliases[first] || "xem";
	const channel = message.mentions?.channels?.first?.() || null;
	const role = message.mentions?.roles?.first?.() || null;
	message._xacminhAction = action;
	message.options = {
		getSubcommand: () => action,
		getChannel: (name) => (name === "kenh" ? channel : null),
		getRole: (name) => (name === "role" ? role : null),
	};
	return module.exports.execute({ interaction: message });
};
