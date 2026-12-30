// Cosmicstar v3.4.0 (đợt C): xác minh thành viên mới bằng captcha nhỏ.
//
// NGOẠI LỆ VẬN HÀNH: đây là đường duy nhất bot cấp role không qua mua
// Star ✨ — role xác minh chỉ để thành viên vào được server (admin tự
// cấu hình kênh + role), và vẫn qua chốt roleSafetyCore nên không thể
// là role quản trị. Role trang trí/đặc quyền vẫn phải mua ở /muarole.
//
// Luồng: admin /xacminh dat kenh:#xac-minh role:@ThanhVien → bot đăng
// embed + nút "Xác minh" vào kênh. Thành viên bấm nút → nhận captcha
// riêng (ephemeral): phép tính nhỏ hoặc chọn đúng emoji, 4 lựa chọn.
// Đúng → cấp role. Sai 3 lần → khóa thử 5 phút. Phiên hết hạn 2 phút.
// Bấm nút liên tục không tạo phiên mới chồng nhau (trả lại phiên đang
// chờ) nên không spam được.
//
// Cấu hình bền qua restart: ZiData type="verifyconfig", key="<guildId>"
//   { enabled, channelId, roleId, messageId }
// Phiên captcha nằm trong bộ nhớ (ngắn hạn, restart là mất — thành viên
// bấm lại nút là xong, giống captcha chống farm ở utils/antiFarm.js).

const { getJson, setJson, isId } = require("./serverStoreCore.js");

const VERIFY_TYPE = "verifyconfig";
const SESSION_TTL_MS = 2 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const LOCKOUT_MS = 5 * 60 * 1000;
const CAPTCHA_EMOJIS = ["🍓", "🍊", "🍋", "🍇", "🍉", "🥝", "🍑", "🫐"];

function parseVerifyConfig(raw) {
	const channelId = isId(raw?.channelId) ? String(raw.channelId) : null;
	const roleId = isId(raw?.roleId) ? String(raw.roleId) : null;
	return {
		enabled: raw?.enabled === true && Boolean(channelId && roleId),
		channelId,
		roleId,
		messageId: isId(raw?.messageId) ? String(raw.messageId) : null,
	};
}

async function getVerifyConfig(DataBase, guildId) {
	return parseVerifyConfig(await getJson(DataBase, VERIFY_TYPE, guildId));
}

async function saveVerifyConfig(DataBase, guildId, config) {
	const clean = parseVerifyConfig(config);
	// parseVerifyConfig ép enabled=false khi thiếu kênh/role; giữ nguyên
	// ý định tắt/bật của admin ở bản ghi thô bằng cách lưu đúng clean.
	await setJson(DataBase, VERIFY_TYPE, guildId, clean);
	return clean;
}

function shuffle(list, rng) {
	const arr = [...list];
	for (let i = arr.length - 1; i > 0; i -= 1) {
		const j = Math.floor(rng() * (i + 1));
		[arr[i], arr[j]] = [arr[j], arr[i]];
	}
	return arr;
}

// Tạo một captcha: { kind: "math"|"emoji", question, options: [nhãn],
// answerIndex }. Thuần + rng tiêm được để test.
function makeCaptcha(rng = Math.random) {
	if (rng() < 0.5) {
		const subtract = rng() < 0.5;
		let a = 3 + Math.floor(rng() * 18); // 3-20
		let b = 2 + Math.floor(rng() * 14); // 2-15
		if (subtract && b > a) [a, b] = [b, a];
		const answer = subtract ? a - b : a + b;
		const distractors = new Set();
		// Giới hạn vòng lặp + fallback xác định: rng xấu/lặp vẫn phải
		// sinh đủ 3 đáp án nhiễu, không treo bot.
		for (let attempt = 0; attempt < 30 && distractors.size < 3; attempt += 1) {
			const delta = [1, 2, 3, 5, 10][Math.floor(rng() * 5)] * (rng() < 0.5 ? -1 : 1);
			const candidate = answer + delta;
			if (candidate >= 0 && candidate !== answer) distractors.add(candidate);
		}
		for (const fallback of [answer + 1, answer + 2, answer + 3, answer + 5]) {
			if (distractors.size >= 3) break;
			if (fallback !== answer) distractors.add(fallback);
		}
		const options = shuffle([answer, ...distractors], rng).map(String);
		return {
			kind: "math",
			question: `**${a} ${subtract ? "−" : "+"} ${b} = ?**`,
			options,
			answerIndex: options.indexOf(String(answer)),
		};
	}
	const picked = shuffle(CAPTCHA_EMOJIS, rng).slice(0, 4);
	const answerIndex = Math.floor(rng() * 4);
	return {
		kind: "emoji",
		question: `Bấm vào emoji **${picked[answerIndex]}**`,
		options: picked,
		answerIndex,
	};
}

// Quản lý phiên captcha theo (guild, user). Factory để test độc lập;
// singleton `sessions` dùng thật ở nút bấm.
function createVerifySessions({ rng = Math.random, ttlMs = SESSION_TTL_MS, maxAttempts = MAX_ATTEMPTS, lockoutMs = LOCKOUT_MS } = {}) {
	const active = new Map(); // key -> { token, captcha, attempts, expiresAt }
	const lockouts = new Map(); // key -> until
	// Số lần sai tích lũy qua các phiên: chờ phiên hết hạn rồi bấm lại
	// KHÔNG được reset lượt sai, nếu không khóa 5 phút né được dễ dàng.
	const failures = new Map(); // key -> { count, expiresAt }
	let counter = 0;

	const keyOf = (guildId, userId) => `${guildId}:${userId}`;

	// Bắt đầu (hoặc lấy lại) phiên. Trả { ok, session, reused } hoặc
	// { ok: false, reason: "locked", retryAfterMs }.
	function prune(now) {
		for (const [key, session] of active) if (session.expiresAt <= now) active.delete(key);
		for (const [key, until] of lockouts) if (until <= now) lockouts.delete(key);
		for (const [key, failure] of failures) if (failure.expiresAt <= now) failures.delete(key);
	}

	function start(guildId, userId, now = Date.now()) {
		prune(now);
		const key = keyOf(guildId, userId);
		const lockedUntil = lockouts.get(key) || 0;
		if (lockedUntil > now) return { ok: false, reason: "locked", retryAfterMs: lockedUntil - now };

		const existing = active.get(key);
		if (existing && existing.expiresAt > now) return { ok: true, session: existing, reused: true };

		counter += 1;
		const session = {
			token: `${counter.toString(36)}${Math.floor(rng() * 36 ** 4).toString(36)}`,
			captcha: makeCaptcha(rng),
			attempts: failures.get(key)?.count || 0,
			expiresAt: now + ttlMs,
		};
		active.set(key, session);
		return { ok: true, session, reused: false };
	}

	// Trả lời một lựa chọn. token phải khớp phiên hiện tại (nút cũ của
	// phiên đã hết hạn/khóa không dùng lại được).
	// Trả { ok: true } | { ok: false, reason: "no_session"|"expired"|
	// "wrong"|"locked", attemptsLeft?, retryAfterMs?, session? }.
	// Sai nhưng còn lượt: cấp captcha mới ngay trong cùng phiên.
	function answer(guildId, userId, token, choiceIndex, now = Date.now()) {
		const key = keyOf(guildId, userId);
		const session = active.get(key);
		if (!session || session.token !== String(token)) return { ok: false, reason: "no_session" };
		if (session.expiresAt <= now) {
			active.delete(key);
			// Phiên hết hạn không xóa số lần sai đã tích lũy.
			return { ok: false, reason: "expired" };
		}
		if (Number(choiceIndex) === session.captcha.answerIndex) {
			active.delete(key);
			failures.delete(key);
			return { ok: true };
		}
		session.attempts += 1;
		failures.set(key, { count: session.attempts, expiresAt: now + lockoutMs });
		const attemptsLeft = maxAttempts - session.attempts;
		if (attemptsLeft <= 0) {
			active.delete(key);
			failures.delete(key);
			lockouts.set(key, now + lockoutMs);
			return { ok: false, reason: "locked", retryAfterMs: lockoutMs };
		}
		session.captcha = makeCaptcha(rng);
		session.expiresAt = now + ttlMs;
		return { ok: false, reason: "wrong", attemptsLeft, session };
	}

	function reset(guildId, userId) {
		const key = keyOf(guildId, userId);
		active.delete(key);
		lockouts.delete(key);
		failures.delete(key);
	}

	return { start, answer, reset, _active: active, _lockouts: lockouts, _failures: failures };
}

const sessions = createVerifySessions();

module.exports = {
	VERIFY_TYPE,
	SESSION_TTL_MS,
	MAX_ATTEMPTS,
	LOCKOUT_MS,
	parseVerifyConfig,
	getVerifyConfig,
	saveVerifyConfig,
	makeCaptcha,
	createVerifySessions,
	sessions,
};
