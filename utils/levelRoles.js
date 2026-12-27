// Cosmicstar v3.1 (nhóm A): role thưởng theo cấp độ — học ý tưởng từ
// TitanBot (MIT), code viết mới nguyên bản.
//
// Cấu hình lưu ở ZiGuild.levelRoles dạng JSON { "<level>": "<roleId>" }.
// Chỉ THÊM role khi thành viên đạt mốc, không bao giờ gỡ role khác
// (kể cả role mốc thấp hơn — server muốn giữ hay gỡ là việc của admin).
// Role không tồn tại / role quản lý bởi bot khác (managed) / @everyone /
// role cao hơn hoặc bằng role cao nhất của bot đều bị bỏ qua an toàn.

const MAX_LEVEL = 1000;
const ROLE_ID_PATTERN = /^\d{5,25}$/;

// Cache cấu hình theo guild 60 giây để ZiRank không đọc DB mỗi tương tác.
// Lệnh /levelrole gọi clearLevelRolesCache() sau khi sửa cấu hình.
const CACHE_TTL_MS = 60 * 1000;
const configCache = new Map();

function clearLevelRolesCache(guildId) {
	if (guildId) configCache.delete(String(guildId));
	else configCache.clear();
}

// Parse cấu hình thô (object từ Mongo, chuỗi JSON từ SQLite/LocalDB,
// hoặc null) thành { level: roleId } đã lọc mục hợp lệ.
function parseLevelRoles(raw) {
	let value = raw;
	if (typeof value === "string") {
		if (!value.trim()) return {};
		try {
			value = JSON.parse(value);
		} catch {
			return {};
		}
	}
	if (!value || typeof value !== "object" || Array.isArray(value)) return {};
	const config = {};
	for (const [levelKey, roleId] of Object.entries(value)) {
		const level = Number(levelKey);
		const id = String(roleId ?? "").trim();
		if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) continue;
		if (!ROLE_ID_PATTERN.test(id)) continue;
		config[level] = id;
	}
	return config;
}

// Kiểm tra một cặp (level, roleId) trước khi lưu. Trả { ok, level, roleId }
// hoặc { ok: false, reason: "invalid_level" | "invalid_role" }.
function validateLevelRole(level, roleId) {
	const lv = Number(level);
	if (!Number.isInteger(lv) || lv < 1 || lv > MAX_LEVEL) return { ok: false, reason: "invalid_level" };
	const id = String(roleId ?? "").trim();
	if (!ROLE_ID_PATTERN.test(id)) return { ok: false, reason: "invalid_role" };
	return { ok: true, level: lv, roleId: id };
}

// Danh sách mốc đã đạt ở cấp `level`, sắp xếp tăng dần theo cấp.
function rolesForLevel(config, level) {
	const parsed = parseLevelRoles(config);
	const current = Math.floor(Number(level) || 0);
	return Object.entries(parsed)
		.map(([lv, roleId]) => ({ level: Number(lv), roleId }))
		.filter((entry) => entry.level <= current)
		.sort((a, b) => a.level - b.level);
}

// Thêm các role mốc mà member đã đạt nhưng chưa có.
// member: GuildMember (hoặc stub cùng hình dạng khi test).
// Trả { added: [roleId], skipped: [{ roleId, level, reason }] }.
async function applyLevelRoles(member, level, config) {
	const result = { added: [], skipped: [] };
	if (!member?.guild || !member?.roles) return result;
	const due = rolesForLevel(config, level);
	if (!due.length) return result;

	const guild = member.guild;
	const botHighest = guild.members?.me?.roles?.highest?.position;
	const seen = new Set();
	for (const { level: milestone, roleId } of due) {
		if (seen.has(roleId)) continue;
		seen.add(roleId);
		if (member.roles.cache?.has?.(roleId)) continue; // đã có rồi
		const role = guild.roles?.cache?.get?.(roleId);
		if (!role) {
			result.skipped.push({ roleId, level: milestone, reason: "role_not_found" });
			continue;
		}
		if (roleId === guild.id || role.managed) {
			result.skipped.push({ roleId, level: milestone, reason: "role_managed" });
			continue;
		}
		if (typeof botHighest === "number" && typeof role.position === "number" && role.position >= botHighest) {
			result.skipped.push({ roleId, level: milestone, reason: "role_above_bot" });
			continue;
		}
		try {
			await member.roles.add(roleId, `Cosmicstar: đạt cấp ${milestone}`);
			result.added.push(roleId);
		} catch (error) {
			result.skipped.push({ roleId, level: milestone, reason: "add_failed", error: error?.message || String(error) });
		}
	}
	return result;
}

async function getLevelRolesConfig(DataBase, guildId) {
	if (!DataBase?.ZiGuild || !guildId) return {};
	const id = String(guildId);
	const cached = configCache.get(id);
	if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.config;
	const guildDB = await DataBase.ZiGuild.findOne({ guildId: id });
	const config = parseLevelRoles(guildDB?.levelRoles);
	configCache.set(id, { config, at: Date.now() });
	return config;
}

// Đường dùng trong ZiRank: đọc cấu hình của guild rồi áp role cho member.
// Không bao giờ ném lỗi ra ngoài (lên cấp không được hỏng vì role).
async function applyLevelRolesForMember(DataBase, member, level) {
	try {
		if (!member?.guild?.id) return { added: [], skipped: [] };
		const config = await getLevelRolesConfig(DataBase, member.guild.id);
		if (!Object.keys(config).length) return { added: [], skipped: [] };
		return await applyLevelRoles(member, level, config);
	} catch {
		return { added: [], skipped: [] };
	}
}

module.exports = {
	MAX_LEVEL,
	parseLevelRoles,
	validateLevelRole,
	rolesForLevel,
	applyLevelRoles,
	getLevelRolesConfig,
	applyLevelRolesForMember,
	clearLevelRolesCache,
};
