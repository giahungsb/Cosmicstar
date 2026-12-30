// Cosmicstar v3.4.0 (đợt C): antinuke — chống phá server.
//
// Theo dõi hành động phá hoại hàng loạt: xóa kênh, xóa role, ban, kick.
// Cùng một người làm > ngưỡng (mặc định >3) trong cửa sổ ngắn (mặc định
// 10 giây) → bot gỡ các role có quyền nguy hiểm của kẻ phá (role thấp
// hơn bot), timeout 1 giờ nếu được, và báo vào kênh log. Chủ server,
// whitelist và chính bot KHÔNG bao giờ bị phạt — kể cả khi audit log
// ghi tên họ. Người tự rời server không tính (chỉ tính kick có audit
// log xác nhận thủ phạm).
//
// Cách xác định thủ phạm: sự kiện Discord không kèm người thực hiện,
// nên đọc audit log (cần quyền View Audit Log + intent GuildModeration
// cho sự kiện ban) tìm entry cùng loại, cùng đối tượng, mới trong 15
// giây. Không tìm thấy thủ phạm thì KHÔNG phạt ai (thà bỏ sót còn hơn
// phạt oan). Entry đã xử lý được ghi nhớ để một entry không bị đếm hai
// lần khi nhiều sự kiện đến gần nhau.
//
// Cấu hình bền qua restart: ZiData type="antinukeconfig",
// key="<guildId>" { enabled, logChannelId, whitelist: [userId],
// threshold, windowMs }. Bộ đếm hành động nằm trong bộ nhớ (cửa sổ 10
// giây, restart là quên — chấp nhận được).
//
// Logic đếm/ngưỡng tách hàm thuần (createAntinukeTracker,
// evaluateWindow, isExempt) để test không cần Discord.

const { getJson, setJson, isId } = require("./serverStoreCore.js");
const { hasDangerousPermission } = require("./roleSafetyCore.js");

const ANTINUKE_TYPE = "antinukeconfig";
const DEFAULT_THRESHOLD = 3; // phạt khi SỐ hành động > ngưỡng
const DEFAULT_WINDOW_MS = 10 * 1000;
const AUDIT_LOOKBACK_MS = 15 * 1000;
const PUNISH_COOLDOWN_MS = 60 * 1000;
const TIMEOUT_MS = 60 * 60 * 1000;
const MAX_WHITELIST = 50;

// Mã AuditLogEvent của Discord API (ổn định): ChannelDelete=12,
// MemberKick=20, MemberBanAdd=22, RoleDelete=32.
const AUDIT_TYPES = {
	channel_delete: 12,
	kick: 20,
	ban: 22,
	role_delete: 32,
};
const ACTION_LABELS = {
	channel_delete: "xóa kênh",
	kick: "kick thành viên",
	ban: "ban thành viên",
	role_delete: "xóa role",
};

function clampInt(value, fallback, min, max) {
	const n = Math.floor(Number(value));
	if (!Number.isFinite(n)) return fallback;
	return Math.min(max, Math.max(min, n));
}

function parseAntinukeConfig(raw) {
	const whitelist = Array.isArray(raw?.whitelist)
		? [...new Set(raw.whitelist.map(String).filter(isId))].slice(0, MAX_WHITELIST)
		: [];
	return {
		enabled: raw?.enabled === true,
		logChannelId: isId(raw?.logChannelId) ? String(raw.logChannelId) : null,
		whitelist,
		threshold: clampInt(raw?.threshold, DEFAULT_THRESHOLD, 1, 20),
		windowMs: clampInt(raw?.windowMs, DEFAULT_WINDOW_MS, 3000, 120000),
	};
}

async function getAntinukeConfig(DataBase, guildId) {
	return parseAntinukeConfig(await getJson(DataBase, ANTINUKE_TYPE, guildId));
}

async function saveAntinukeConfig(DataBase, guildId, config) {
	const clean = parseAntinukeConfig(config);
	await setJson(DataBase, ANTINUKE_TYPE, guildId, clean);
	return clean;
}

// Ai không bao giờ bị antinuke phạt: chủ server, chính bot, whitelist.
function isExempt(executorId, { ownerId, botId, whitelist = [] } = {}) {
	const id = String(executorId ?? "");
	if (!id) return true;
	if (ownerId && id === String(ownerId)) return true;
	if (botId && id === String(botId)) return true;
	return whitelist.map(String).includes(id);
}

// Đánh giá thuần một dãy mốc thời gian hành động: còn bao nhiêu hành
// động trong cửa sổ [now-windowMs, now] và đã vượt ngưỡng chưa.
function evaluateWindow(timestamps, now, { windowMs = DEFAULT_WINDOW_MS, threshold = DEFAULT_THRESHOLD } = {}) {
	const recent = (timestamps || []).filter((t) => t > now - windowMs && t <= now);
	return { count: recent.length, triggered: recent.length > threshold, recent };
}

// Bộ đếm theo (guild, executor). record() trả { count, triggered }.
function createAntinukeTracker() {
	const buckets = new Map(); // key -> [timestamps]
	const punishedAt = new Map(); // key -> mốc phạt gần nhất

	function record(guildId, executorId, now = Date.now(), config = {}) {
		const windowMs = clampInt(config.windowMs, DEFAULT_WINDOW_MS, 3000, 120000);
		const threshold = clampInt(config.threshold, DEFAULT_THRESHOLD, 1, 20);
		const key = `${guildId}:${executorId}`;
		const stamps = [...(buckets.get(key) || []), now];
		const { count, triggered, recent } = evaluateWindow(stamps, now, { windowMs, threshold });
		if (triggered) buckets.delete(key);
		else buckets.set(key, recent);
		return { count, triggered, recent };
	}

	// Sau khi phạt, 60 giây không phạt lại cùng người (tránh spam log +
	// gỡ role lặp khi kẻ phá vẫn đang quậy trong lúc chờ timeout).
	function markPunished(guildId, executorId, now = Date.now()) {
		punishedAt.set(`${guildId}:${executorId}`, now);
	}
	function inPunishCooldown(guildId, executorId, now = Date.now()) {
		const at = punishedAt.get(`${guildId}:${executorId}`) || 0;
		return now - at < PUNISH_COOLDOWN_MS;
	}
	// Phạt hụt (không gỡ được role, không timeout được): trả lại mốc
	// hành động vào bucket để hành động phá tiếp theo xét phạt ngay,
	// thay vì bắt chờ phá thêm vượt ngưỡng từ đầu.
	function restore(guildId, executorId, timestamps) {
		const key = `${guildId}:${executorId}`;
		buckets.set(key, [...(timestamps || [])]);
	}
	function reset() {
		buckets.clear();
		punishedAt.clear();
	}
	return { record, restore, markPunished, inPunishCooldown, reset, _buckets: buckets };
}

const tracker = createAntinukeTracker();
// Audit entry đã đếm rồi (tránh đếm trùng khi sự kiện + audit lệch nhịp).
const seenAuditEntries = new Map(); // entryId -> mốc thấy
function rememberAuditEntry(entryId, now) {
	seenAuditEntries.set(String(entryId), now);
	if (seenAuditEntries.size > 500) {
		for (const [id, at] of seenAuditEntries) {
			if (now - at > 5 * 60 * 1000) seenAuditEntries.delete(id);
		}
	}
}

// Tìm thủ phạm trong audit log cho một sự kiện phá hoại.
// guild.fetchAuditLogs({ type, limit }) → { entries: Collection }.
// Audit log Discord thường xuất hiện chậm hơn gateway event vài giây,
// nên phải thử lại vài lần trong cửa sổ lookback; chỉ fetch một lần
// sẽ bỏ sót vĩnh viễn đúng lúc server đang bị phá hàng loạt.
const AUDIT_RETRY_DELAYS_MS = [750, 1500, 3000];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function findExecutor(guild, action, targetId, now = Date.now(), options = {}) {
	const type = AUDIT_TYPES[action];
	if (!type || typeof guild?.fetchAuditLogs !== "function") return null;
	const delays = Array.isArray(options.retryDelaysMs) ? options.retryDelaysMs : AUDIT_RETRY_DELAYS_MS;
	for (let attempt = 0; attempt <= delays.length; attempt += 1) {
		if (attempt > 0 && delays[attempt - 1] > 0) await sleep(delays[attempt - 1]);
		let logs;
		try {
			logs = await guild.fetchAuditLogs({ type, limit: 20 });
		} catch {
			continue; // thiếu quyền/lỗi tạm thời: thử lại, không đoán mò
		}
		const entries = logs?.entries ? [...logs.entries.values()] : [];
		for (const entry of entries) {
			if (!entry?.id || seenAuditEntries.has(String(entry.id))) continue;
			const created = Number(entry.createdTimestamp) || 0;
			if (!created || now - created > AUDIT_LOOKBACK_MS || created - now > 5000) continue;
			// Đối tượng bị tác động phải khớp sự kiện (kênh/role/user bị xóa/ban/kick).
			if (targetId && String(entry.target?.id ?? entry.targetId ?? "") !== String(targetId)) continue;
			const executorId = entry.executor?.id || entry.executorId;
			if (!executorId) continue;
			rememberAuditEntry(entry.id, now);
			return { executorId: String(executorId), entryId: String(entry.id) };
		}
	}
	return null;
}

// Phạt kẻ phá: gỡ role có quyền nguy hiểm (chỉ role thấp hơn bot,
// không managed, không @everyone) + timeout 1 giờ nếu bot đủ quyền.
// Không bao giờ ném lỗi; trả báo cáo những gì đã làm được.
async function punishExecutor(guild, executorId, reason) {
	const report = { removedRoleIds: [], timedOut: false, memberFound: false };
	let member = guild.members?.cache?.get?.(executorId) || null;
	if (!member && typeof guild.members?.fetch === "function") {
		member = await guild.members.fetch(executorId).catch(() => null);
	}
	if (!member) return report;
	report.memberFound = true;

	const botHighest = guild.members?.me?.roles?.highest?.position;
	const cache = member.roles?.cache;
	const roleList = cache ? [...(typeof cache.values === "function" ? cache.values() : cache)] : [];
	const dangerous = roleList.filter(
		(role) =>
			role &&
			String(role.id) !== String(guild.id) &&
			!role.managed &&
			hasDangerousPermission(role.permissions) &&
			(typeof botHighest !== "number" || typeof role.position !== "number" || role.position < botHighest),
	);
	if (dangerous.length && typeof member.roles?.remove === "function") {
		try {
			await member.roles.remove(
				dangerous.map((role) => role.id),
				reason,
			);
			report.removedRoleIds = dangerous.map((role) => String(role.id));
		} catch {
			// Gỡ cả cụm lỗi (một role vướng quyền): thử từng role.
			for (const role of dangerous) {
				try {
					await member.roles.remove(role.id, reason);
					report.removedRoleIds.push(String(role.id));
				} catch {
					/* role này không gỡ được, ghi nhận thiếu trong báo cáo */
				}
			}
		}
	}
	if (typeof member.timeout === "function" && member.moderatable !== false) {
		try {
			await member.timeout(TIMEOUT_MS, reason);
			report.timedOut = true;
		} catch {
			/* thiếu Moderate Members hoặc member cao hơn bot */
		}
	}
	return report;
}

// Đường dùng thật từ các event antinuke*.js.
// deps: { DataBase, notify(guild, config, report) } — notify do tầng
// event/UI cung cấp để core không phụ thuộc discord.js builder.
// Trả báo cáo { action, ignored?, executorId?, count?, triggered?,
// punished?, ... } để log/test.
async function handleDestructiveEvent({ guild, action, targetId, now = Date.now(), DataBase, notify, auditRetryDelaysMs }) {
	if (!guild?.id || !AUDIT_TYPES[action]) return { action, ignored: "bad_event" };
	const config = await getAntinukeConfig(DataBase, guild.id);
	if (!config.enabled) return { action, ignored: "disabled" };

	const found = await findExecutor(guild, action, targetId, now, { retryDelaysMs: auditRetryDelaysMs });
	if (!found) return { action, ignored: "no_executor" };
	const { executorId } = found;

	const botId = guild.members?.me?.id || guild.client?.user?.id;
	if (isExempt(executorId, { ownerId: guild.ownerId, botId, whitelist: config.whitelist })) {
		return { action, ignored: "exempt", executorId };
	}

	const { count, triggered, recent } = tracker.record(guild.id, executorId, now, config);
	if (!triggered) return { action, executorId, count, triggered: false };
	if (tracker.inPunishCooldown(guild.id, executorId, now)) {
		return { action, executorId, count, triggered: true, punished: false, ignored: "punish_cooldown" };
	}

	const reason = `Cosmicstar antinuke: ${count} hành động phá hoại (${ACTION_LABELS[action]}...) trong ${Math.round(config.windowMs / 1000)} giây`;
	const punishment = await punishExecutor(guild, executorId, reason);
	// Chỉ tính là đã phạt khi thật sự gỡ được role hoặc timeout được.
	// Phạt hụt (role kẻ phá cao hơn bot, thiếu quyền...) thì không vào
	// cooldown 60 giây và giữ lại bucket để hành động tiếp theo xét lại.
	const punished = punishment.removedRoleIds.length > 0 || punishment.timedOut === true;
	if (punished) tracker.markPunished(guild.id, executorId, now);
	else tracker.restore(guild.id, executorId, recent);
	const report = { action, executorId, count, triggered: true, punished, config, ...punishment };
	if (typeof notify === "function") {
		try {
			await notify(guild, config, report);
		} catch {
			/* kênh log lỗi không được làm hỏng luồng antinuke */
		}
	}
	return report;
}

module.exports = {
	ANTINUKE_TYPE,
	DEFAULT_THRESHOLD,
	DEFAULT_WINDOW_MS,
	AUDIT_TYPES,
	AUDIT_RETRY_DELAYS_MS,
	ACTION_LABELS,
	TIMEOUT_MS,
	MAX_WHITELIST,
	parseAntinukeConfig,
	getAntinukeConfig,
	saveAntinukeConfig,
	isExempt,
	evaluateWindow,
	createAntinukeTracker,
	findExecutor,
	punishExecutor,
	handleDestructiveEvent,
	tracker,
};
