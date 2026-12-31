// Cosmicstar v3.0 đợt 4: captcha chống farm khi lệnh game bất thường.
// Hunt không cooldown, người thật bấm "Săn tiếp" liên tục cũng chỉ khoảng
// 20-40 lệnh/phút (mỗi lượt còn chờ Discord render + reveal thú hiếm).
// Ngưỡng khóa đặt cao hơn hẳn nhịp người thật: >120 lệnh game/60 giây
// (2 lệnh/giây bền bỉ) hoặc >600 lệnh/10 phút (1 lệnh/giây suốt 10 phút)
// mới phải giải phép tính cộng/trừ. Sai 3 lần thì khóa lệnh game 10 phút.
// Chỉ chặn lệnh game; lệnh thường/nhạc/quản trị không bị đếm. Owner bypass
// ở tầng routing. Trạng thái trong bộ nhớ: bot khởi động lại là xóa sạch,
// chấp nhận được vì đây là lớp chống spam, không phải án phạt dài hạn.
const LIMITS = {
	perMinute: 120,
	perTenMinutes: 600,
	minuteMs: 60 * 1000,
	tenMinutesMs: 10 * 60 * 1000,
	maxAttempts: 3,
	hardLockMs: 10 * 60 * 1000,
	challengeTtlMs: 5 * 60 * 1000,
};

// Lệnh slash/prefix tính là lệnh game (tên lệnh gốc, không tính alias vì
// routing đã resolve về command.data.name).
const GAME_COMMANDS = new Set([
	"hunt",
	"sell",
	"battle",
	"lootbox",
	"doihinh",
	"feed",
	"petplay",
	"giveanimal",
	"give",
	"cookie",
	"slots",
	"coinflip",
	"dice",
	"wheel",
	"blackjack",
	"2048",
	"snake",
	"tic-tac-toe",
	"fast-type",
	"quests",
	"doithu",
	"xoso",
	"trade",
	"pray",
	"daily",
	"shop",
	"nganhang",
	"homnay",
	"ketduyen",
	"thucung",
	"rutque",
	"dovui",
	"dilam",
	"muarole",
	"autohunt",
	"autobattle",
]);

// Nút/menu game tính như một lệnh game (bấm săn tiếp là đường farm chính).
const GAME_COMPONENTS = new Set([
	"B_huntAgain",
	"B_startHunt",
	"B_battleAgain",
	"B_sellAnimals",
	"S_sell_select",
	"confirm_sell_all",
	"confirm_sell_rarity",
	"confirm_give",
	"claim_quest",
	"B_today_hunt",
	"B_today_lootbox",
	"B_today_pray",
	"B_rerollQuest",
	"B_lottery",
	"B_doithu_confirm",
	"S_team_pick",
	"S_weapon_pick",
	"B_shard_exchange",
	"B_huntMore",
	"B_today_daily",
	"B_today_claim",
	"B_trade",
	"S_shop_buy",
	"B_companion",
	"B_marry",
	"B_dovui",
	"B_dilam",
	"B_muarole",
]);

// Handler captcha không bao giờ bị chặn/đếm.
const CAPTCHA_COMPONENTS = new Set(["B_captcha_open", "M_captcha"]);

function isGameAction(name) {
	if (!name || CAPTCHA_COMPONENTS.has(name)) return false;
	return GAME_COMMANDS.has(name) || GAME_COMPONENTS.has(name);
}

function makeChallenge(rng) {
	const subtract = rng() < 0.5;
	let a = 3 + Math.floor(rng() * 48); // 3-50
	let b = 2 + Math.floor(rng() * 29); // 2-30
	if (subtract && b > a) [a, b] = [b, a];
	return {
		a,
		b,
		op: subtract ? "-" : "+",
		answer: subtract ? a - b : a + b,
		attempts: 0,
		createdAt: Date.now(),
	};
}

function challengeText(challenge) {
	return `${challenge.a} ${challenge.op} ${challenge.b} = ?`;
}

function createAntiFarm({ rng = Math.random, limits = LIMITS } = {}) {
	const users = new Map(); // userId -> { stamps: [], challenge, hardLockUntil }

	function stateFor(userId) {
		let state = users.get(userId);
		if (!state) {
			state = { stamps: [], challenge: null, hardLockUntil: 0 };
			users.set(userId, state);
		}
		return state;
	}

	function prune(state, now) {
		const cutoff = now - limits.tenMinutesMs;
		while (state.stamps.length && state.stamps[0] <= cutoff) state.stamps.shift();
	}

	// Gọi trước khi chạy một lệnh game. Trả { allowed: true } hoặc
	// { allowed: false, reason: "captcha"|"hard_lock", challenge?, retryAfterMs? }.
	// Lệnh bị chặn không được đếm thêm để khóa không tự kéo dài.
	function check(userId, now = Date.now()) {
		const state = stateFor(String(userId));
		if (state.hardLockUntil > now) {
			return { allowed: false, reason: "hard_lock", retryAfterMs: state.hardLockUntil - now };
		}
		if (state.hardLockUntil) state.hardLockUntil = 0;

		if (state.challenge) {
			if (now - state.challenge.createdAt <= limits.challengeTtlMs) {
				return { allowed: false, reason: "captcha", challenge: state.challenge };
			}
			state.challenge = null; // hết hạn: cấp phép tính mới ở dưới
			state.stamps = [];
		}

		prune(state, now);
		state.stamps.push(now);
		const lastMinute = state.stamps.filter((t) => t > now - limits.minuteMs).length;
		if (lastMinute > limits.perMinute || state.stamps.length > limits.perTenMinutes) {
			state.challenge = { ...makeChallenge(rng), createdAt: now };
			return { allowed: false, reason: "captcha", challenge: state.challenge };
		}
		return { allowed: true };
	}

	function currentChallenge(userId, now = Date.now()) {
		const state = users.get(String(userId));
		if (!state?.challenge) return null;
		if (now - state.challenge.createdAt > limits.challengeTtlMs) return null;
		return state.challenge;
	}

	// Giải captcha. Đúng: mở khóa + xóa bộ đếm. Sai: đếm lần sai, đủ
	// maxAttempts thì khóa cứng hardLockMs.
	function solve(userId, answer, now = Date.now()) {
		const state = users.get(String(userId));
		if (!state?.challenge) return { ok: false, reason: "no_challenge" };
		if (now - state.challenge.createdAt > limits.challengeTtlMs) {
			state.challenge = null;
			state.stamps = [];
			return { ok: false, reason: "expired" };
		}
		const value = Number.parseInt(String(answer).trim(), 10);
		if (Number.isInteger(value) && value === state.challenge.answer) {
			state.challenge = null;
			state.stamps = [];
			state.hardLockUntil = 0;
			return { ok: true };
		}
		state.challenge.attempts += 1;
		const attemptsLeft = limits.maxAttempts - state.challenge.attempts;
		if (attemptsLeft <= 0) {
			state.challenge = null;
			state.stamps = [];
			state.hardLockUntil = now + limits.hardLockMs;
			return { ok: false, reason: "hard_lock", retryAfterMs: limits.hardLockMs };
		}
		return { ok: false, reason: "wrong", attemptsLeft };
	}

	function reset(userId) {
		users.delete(String(userId));
	}

	return { check, solve, currentChallenge, reset, _users: users };
}

// Singleton dùng chung cho interactionCreate + messageCommands.
const shared = createAntiFarm();

module.exports = {
	LIMITS,
	GAME_COMMANDS,
	GAME_COMPONENTS,
	CAPTCHA_COMPONENTS,
	isGameAction,
	challengeText,
	createAntiFarm,
	check: shared.check,
	solve: shared.solve,
	currentChallenge: shared.currentChallenge,
	reset: shared.reset,
};
