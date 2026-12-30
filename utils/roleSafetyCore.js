// Cosmicstar v3.4.0 (đợt C): chốt an toàn role dùng chung cho cửa hàng
// role + xác minh thành viên.
//
// Nguyên tắc của chị Đặng: role server KHÔNG tự cấp miễn phí — thành
// viên kiếm Star ✨ rồi mua ở cửa hàng role. Ngoại lệ vận hành duy nhất
// là role xác minh (vào được server), và cả hai đường đều phải qua chốt
// này: không bao giờ bán/cấp role có quyền quản trị (tránh leo thang
// quyền: mua role rẻ mà thành admin), không cấp role cao hơn hoặc bằng
// role cao nhất của bot (Discord cũng sẽ từ chối), không cấp @everyone
// hay role managed của bot khác.
//
// File này không import discord.js: bit quyền là hằng số Discord API
// ổn định, kiểm tra bằng BigInt để test thuần được.

const PERMISSION_BITS = {
	KickMembers: 1n << 1n,
	BanMembers: 1n << 2n,
	Administrator: 1n << 3n,
	ManageChannels: 1n << 4n,
	ManageGuild: 1n << 5n,
	ViewAuditLog: 1n << 7n,
	ManageMessages: 1n << 13n,
	MentionEveryone: 1n << 17n,
	MuteMembers: 1n << 22n,
	DeafenMembers: 1n << 23n,
	MoveMembers: 1n << 24n,
	ManageNicknames: 1n << 27n,
	ManageRoles: 1n << 28n,
	ManageWebhooks: 1n << 29n,
	ManageGuildExpressions: 1n << 30n,
	ManageEvents: 1n << 33n,
	ManageThreads: 1n << 34n,
	ModerateMembers: 1n << 40n,
};

// Quyền "quản trị" không được xuất hiện trong role bán ở cửa hàng hay
// role xác minh. Cố ý chặt: role trang trí/màu/tên gọi không cần các
// quyền này; admin muốn bán role có quyền kiểm duyệt thì phải tự cấp tay.
const DANGEROUS_PERMISSIONS = Object.keys(PERMISSION_BITS);

function toBitfield(permissions) {
	if (permissions == null) return 0n;
	if (typeof permissions === "bigint") return permissions;
	// discord.js PermissionsBitField có .bitfield (bigint).
	if (typeof permissions === "object" && "bitfield" in permissions) {
		try {
			return BigInt(permissions.bitfield);
		} catch {
			return 0n;
		}
	}
	try {
		return BigInt(permissions);
	} catch {
		return 0n;
	}
}

// Danh sách tên quyền nguy hiểm mà một bitfield đang có.
function dangerousPermissionsOf(permissions) {
	const bits = toBitfield(permissions);
	return DANGEROUS_PERMISSIONS.filter((name) => (bits & PERMISSION_BITS[name]) === PERMISSION_BITS[name]);
}

function hasDangerousPermission(permissions) {
	return dangerousPermissionsOf(permissions).length > 0;
}

// Kiểm tra một role có được phép bán/cấp tự động không.
// role: { id, managed, position, permissions } (GuildRole hoặc stub).
// guildId: để nhận diện @everyone (role id === guild id).
// botHighestPosition: vị trí role cao nhất của bot (số) hoặc null nếu
// không biết (khi đó bỏ qua kiểm tra vị trí, Discord là chốt cuối).
// Trả { ok: true } hoặc { ok: false, reason, dangerous? } với reason:
// role_not_found | everyone_role | managed_role | dangerous_role |
// role_above_bot
function validateAssignableRole(role, { guildId, botHighestPosition } = {}) {
	if (!role?.id) return { ok: false, reason: "role_not_found" };
	if (guildId && String(role.id) === String(guildId)) return { ok: false, reason: "everyone_role" };
	if (role.managed) return { ok: false, reason: "managed_role" };
	const dangerous = dangerousPermissionsOf(role.permissions);
	if (dangerous.length) return { ok: false, reason: "dangerous_role", dangerous };
	if (
		typeof botHighestPosition === "number" &&
		typeof role.position === "number" &&
		role.position >= botHighestPosition
	) {
		return { ok: false, reason: "role_above_bot" };
	}
	return { ok: true };
}

const REASON_TEXT = {
	role_not_found: "Role không còn tồn tại trong server.",
	everyone_role: "Không dùng được @everyone cho việc này.",
	managed_role: "Role này do bot/hệ thống khác quản lý nên bot không cấp được.",
	dangerous_role:
		"Role này có quyền quản trị/kiểm duyệt nên không được bán hay cấp tự động (tránh leo thang quyền). Hãy tạo role trang trí riêng không có các quyền đó nha.",
	role_above_bot:
		"Role này đang cao hơn hoặc bằng role cao nhất của bot nên bot không cấp được. Kéo role của bot lên trên role đó trong Cài đặt server → Vai trò nha.",
};

function reasonText(reason) {
	return REASON_TEXT[reason] || "Role này không dùng được.";
}

module.exports = {
	PERMISSION_BITS,
	DANGEROUS_PERMISSIONS,
	toBitfield,
	dangerousPermissionsOf,
	hasDangerousPermission,
	validateAssignableRole,
	reasonText,
};
