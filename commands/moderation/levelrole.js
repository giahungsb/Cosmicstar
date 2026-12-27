// Cosmicstar v3.1 (nhóm A): role thưởng theo cấp độ (admin).
// Slash: /levelrole dat|xoamoc|danhsach
// Prefix: cs levelrole dat 5 @role · cs levelrole xoa 5 · cs levelrole list
// Thành viên đạt mốc cấp sẽ tự được cấp role (chỉ thêm, không gỡ role khác).
const { EmbedBuilder, PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const { parseLevelRoles, validateLevelRole, clearLevelRolesCache } = require("../../utils/levelRoles.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports.data = {
	name: "levelrole",
	alias: ["rolereward"],
	description: "Role thưởng cấp độ: đạt mốc cấp tự được cấp role (admin)",
	type: 1,
	options: [
		{
			type: 1,
			name: "dat",
			description: "Đặt role thưởng cho một mốc cấp (vd: cấp 5 nhận @Role)",
			options: [
				{ type: 4, name: "cap", description: "Mốc cấp (1-1000)", required: true, min_value: 1, max_value: 1000 },
				{ type: 8, name: "role", description: "Role sẽ cấp khi đạt mốc", required: true },
			],
		},
		{
			type: 1,
			name: "xoamoc",
			description: "Xóa mốc cấp khỏi cấu hình (không gỡ role đã cấp)",
			options: [{ type: 4, name: "cap", description: "Mốc cấp cần xóa", required: true, min_value: 1, max_value: 1000 }],
		},
		{ type: 1, name: "danhsach", description: "Xem các mốc cấp → role hiện tại" },
	],
	integration_types: [0],
	contexts: [0],
	// ManageRoles: Discord ẩn lệnh với người không có quyền; prefix vẫn
	// kiểm tra lại trong execute.
	default_member_permissions: String(PermissionsBitField.Flags.ManageRoles),
	cooldown: 0,
};

function canManage(interaction) {
	const perms = interaction.member?.permissions;
	return Boolean(
		perms?.has?.(PermissionsBitField.Flags.ManageRoles) || perms?.has?.(PermissionsBitField.Flags.Administrator),
	);
}

module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild) return interaction.reply({ content: "Lệnh này chỉ dùng trong server nha.", ephemeral: true });
	if (!canManage(interaction)) {
		return interaction.reply({ content: "Bạn cần quyền **Quản lý role** (Manage Roles) hoặc Admin để dùng lệnh này.", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiGuild) return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });

	const action = interaction._levelRoleAction || interaction.options?.getSubcommand?.(false) || "danhsach";
	const guildDB = await DataBase.ZiGuild.findOne({ guildId: interaction.guild.id });
	const config = parseLevelRoles(guildDB?.levelRoles);

	if (action === "danhsach") {
		const entries = Object.entries(config).sort((a, b) => Number(a[0]) - Number(b[0]));
		const embed = new EmbedBuilder()
			.setTitle("🎖️ Role thưởng cấp độ")
			.setColor("#FFD700")
			.setDescription(
				entries.length
					? entries.map(([level, roleId]) => `Cấp **${level}** → <@&${roleId}>`).join("\n")
					: "Chưa có mốc nào. Đặt bằng `/levelrole dat cap:5 role:@Role` nha.",
			)
			.setFooter({ text: BRAND_FOOTER })
			.setTimestamp();
		return interaction.reply({ embeds: [embed] });
	}

	if (action === "dat") {
		const level = interaction.options?.getInteger?.("cap");
		const role = interaction.options?.getRole?.("role");
		if (!role) return interaction.reply({ content: "Chọn role nè: `cs levelrole dat 5 @role`", ephemeral: true });
		const checked = validateLevelRole(level, role.id);
		if (!checked.ok) return interaction.reply({ content: "Mốc cấp phải là số nguyên 1-1000 nha.", ephemeral: true });
		if (role.id === interaction.guild.id || role.managed) {
			return interaction.reply({ content: "Role này không cấp tay được (@everyone hoặc role của bot khác).", ephemeral: true });
		}
		const botHighest = interaction.guild.members?.me?.roles?.highest?.position;
		if (typeof botHighest === "number" && role.position >= botHighest) {
			return interaction.reply({
				content: `Role <@&${role.id}> đang cao hơn hoặc bằng role của bot nên bot không cấp được. Kéo role của bot lên trên role đó trong Cài đặt server → Vai trò nha.`,
				ephemeral: true,
			});
		}
		config[checked.level] = checked.roleId;
		await DataBase.ZiGuild.findOneAndUpdate(
			{ guildId: interaction.guild.id },
			{ $set: { guildId: interaction.guild.id, levelRoles: config } },
			{ new: true, upsert: true },
		);
		clearLevelRolesCache(interaction.guild.id);
		return interaction.reply({
			content: `🎖️ Đã đặt: đạt cấp **${checked.level}** sẽ tự nhận <@&${checked.roleId}>. Thành viên đã qua mốc sẽ nhận role ở lần dùng lệnh/tin nhắn prefix kế tiếp.`,
		});
	}

	if (action === "xoamoc") {
		const level = interaction.options?.getInteger?.("cap");
		if (!config[level]) return interaction.reply({ content: `Chưa có mốc cấp **${level}** nào để xóa.`, ephemeral: true });
		delete config[level];
		await DataBase.ZiGuild.findOneAndUpdate(
			{ guildId: interaction.guild.id },
			{ $set: { guildId: interaction.guild.id, levelRoles: config } },
			{ new: true, upsert: true },
		);
		clearLevelRolesCache(interaction.guild.id);
		return interaction.reply({ content: `Đã xóa mốc cấp **${level}**. Role đã cấp trước đó vẫn giữ nguyên (bot không tự gỡ).` });
	}

	return interaction.reply({ content: "Dùng `/levelrole danhsach` để xem hướng dẫn nha.", ephemeral: true });
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const first = String(tokens[0] || "").toLowerCase();
	const aliases = { dat: "dat", set: "dat", xoa: "xoamoc", xoamoc: "xoamoc", remove: "xoamoc", danhsach: "danhsach", list: "danhsach", xem: "danhsach" };
	const action = aliases[first] || "danhsach";
	const rest = aliases[first] ? tokens.slice(1) : tokens;
	const level = Number.parseInt(rest.find((t) => /^\d+$/.test(t)), 10) || null;
	const role = message.mentions?.roles?.first?.() || null;
	message._levelRoleAction = action;
	message.options = {
		getSubcommand: () => action,
		getInteger: (name) => (name === "cap" ? level : null),
		getRole: (name) => (name === "role" ? role : null),
	};
	return module.exports.execute({ interaction: message });
};
