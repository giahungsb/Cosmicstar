// Cosmicstar v3.1 (nhóm A): role thưởng theo cấp độ (admin).
// Slash: /levelrole dat|xoamoc|danhsach
// Prefix: cs levelrole dat 5 @role · cs levelrole xoa 5 · cs levelrole list
// v3.4.0: ĐÃ TẮT tự cấp role theo cấp (chị Đặng chốt role không tự cấp
// cho member; kiếm Star rồi mua role qua /muarole). Lệnh chỉ còn thông báo.
const { EmbedBuilder, PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const { parseLevelRoles, validateLevelRole, clearLevelRolesCache } = require("../../utils/levelRoles.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports.data = {
	name: "levelrole",
	alias: ["rolereward"],
	description: "Đã tắt từ v3.4.0: role không tự cấp theo cấp, mua bằng Star qua /muarole",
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
	return interaction.reply({
		content: "🏷️ Role không còn tự cấp theo cấp độ nữa nha. Thành viên kiếm **Star ✨** rồi mua role server bằng `/muarole xem` — admin bày bán role bằng `/muarole them`.",
		ephemeral: true,
	});
};

module.exports.run = async ({ message }) => {
	return message.reply("🏷️ Role không còn tự cấp theo cấp độ nữa nha. Kiếm **Star ✨** rồi mua role server bằng `cs muarole` — admin bày bán bằng `cs muarole them @Role <giá>`.");
};
