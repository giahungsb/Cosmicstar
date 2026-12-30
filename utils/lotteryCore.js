// Cosmicstar v3.0 đợt 3: xổ số quỹ chung hằng ngày (nguyên bản).
// Vé 100 Star, mỗi người tối đa 20 vé/ngày (trần góp 2.000 Star để người
// giàu không nuốt trọn quỹ), xổ 20:00 giờ VN, người trúng nhận 95% quỹ
// theo trọng số vé, nhà cái giữ 5% làm hố tiêu tiền chống lạm phát.
// Mua vé sau 20:00 tính cho ngày mai.
//
// Lưu ở ZiData type="lottery", key = ngày VN "YYYY-MM-DD", value JSON
// { date, pot, entries: { userID: tickets }, drawn, winnerID, prize,
//   totalTickets, drawnAt, paid }.
//
// Chống race/lặp:
// - Mutex trong tiến trình quanh mua vé + xổ (đọc-ghi ZiData không chen nhau).
// - Mua vé: trừ Star có điều kiện số dư TRƯỚC, ghi quỹ lỗi thì hoàn Star.
// - Xổ: ghi drawn + winnerID + prize trước khi trao (paid=false), trao
//   bằng update có điều kiện claimedEvents chưa chứa
//   "lottery_reward:<ngày>" + $addToSet cùng update (như chốt tuần đợt 2),
//   xong mới ghi paid=true. Bot sập giữa chừng thì lần xổ bù sau trao
//   tiếp đúng người trúng đã ghi, không xổ lại, không cộng đôi.
const { vnDateKey, VN_OFFSET_MS } = require("./vnTime.js");
const { ensureUser } = require("./shopCore.js");
const { withLocks } = require("./keyedMutex.js");

const LOTTERY_TYPE = "lottery";
const TICKET_PRICE = 100;
const MAX_TICKETS_PER_DAY = 20;
const DRAW_HOUR_VN = 20;
const HOUSE_CUT_RATE = 0.05;
const CATCH_UP_DAYS = 7; // xổ bù tối đa 7 ngày gần nhất khi bot tắt lâu

function shiftDateKey(dateKey, days) {
	const [y, m, d] = String(dateKey).split("-").map(Number);
	const date = new Date(Date.UTC(y, m - 1, d + days));
	const pad = (n) => String(n).padStart(2, "0");
	return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

// Thời điểm xổ của một ngày VN (20:00 VN = 13:00 UTC cùng ngày).
function drawTimeFor(dateKey) {
	const [y, m, d] = String(dateKey).split("-").map(Number);
	return new Date(Date.UTC(y, m - 1, d, DRAW_HOUR_VN) - VN_OFFSET_MS);
}

// Ngày quỹ đang bán vé tại thời điểm now: qua 20:00 VN thì sang ngày mai.
function buyingDateKey(now = new Date()) {
	const today = vnDateKey(now);
	return now.getTime() >= drawTimeFor(today).getTime() ? shiftDateKey(today, 1) : today;
}

function emptyState(dateKey) {
	return { date: dateKey, pot: 0, entries: {}, drawn: false, winnerID: null, prize: 0, totalTickets: 0, drawnAt: null, paid: false };
}

function parseState(row, dateKey) {
	if (!row) return emptyState(dateKey);
	let value = row.value;
	if (typeof value === "string") {
		try {
			value = JSON.parse(value);
		} catch {
			value = {};
		}
	}
	if (!value || typeof value !== "object") value = {};
	const entries = {};
	for (const [userId, tickets] of Object.entries(value.entries || {})) {
		const n = Math.floor(Number(tickets) || 0);
		if (n > 0) entries[String(userId)] = n;
	}
	const totalTickets = Object.values(entries).reduce((sum, n) => sum + n, 0);
	return {
		date: value.date || dateKey,
		pot: Math.max(0, Math.floor(value.pot || totalTickets * TICKET_PRICE)),
		entries,
		drawn: Boolean(value.drawn),
		winnerID: value.winnerID ? String(value.winnerID) : null,
		prize: Math.max(0, Math.floor(value.prize || 0)),
		totalTickets,
		drawnAt: value.drawnAt || null,
		paid: Boolean(value.paid),
	};
}

async function readState(DataBase, dateKey) {
	const row = await DataBase.ZiData.findOne({ type: LOTTERY_TYPE, key: dateKey });
	return parseState(row, dateKey);
}

async function writeState(DataBase, state) {
	return DataBase.ZiData.findOneAndUpdate(
		{ type: LOTTERY_TYPE, key: state.date },
		{ $set: { type: LOTTERY_TYPE, key: state.date, value: JSON.stringify(state) } },
		{ new: true, upsert: true },
	);
}

function prizeForPot(pot) {
	return Math.floor(Math.max(0, pot) * (1 - HOUSE_CUT_RATE));
}

// Chọn người trúng theo trọng số vé. rng trả [0,1) để test cố định được.
function pickWinner(entries, rng = Math.random) {
	const rows = Object.entries(entries || {})
		.map(([userId, tickets]) => [String(userId), Math.floor(Number(tickets) || 0)])
		.filter(([, tickets]) => tickets > 0)
		.sort((a, b) => a[0].localeCompare(b[0]));
	const total = rows.reduce((sum, [, tickets]) => sum + tickets, 0);
	if (!total) return null;
	let roll = Math.floor(Math.min(0.999999999, Math.max(0, rng())) * total);
	for (const [userId, tickets] of rows) {
		if (roll < tickets) return userId;
		roll -= tickets;
	}
	return rows[rows.length - 1][0];
}

// Mua vé. reason: invalid_count | cap_reached | insufficient_coin |
// already_drawn | db_error (đã hoàn Star)
async function buyTickets(DataBase, userId, count, now = null) {
	const tickets = Math.floor(Number(count));
	if (!Number.isFinite(tickets) || tickets < 1) return { ok: false, reason: "invalid_count" };
	if (!DataBase?.ZiData) return { ok: false, reason: "no_db" };
	await ensureUser(DataBase, userId);

	return withLocks(["lottery"], async () => {
		// Lấy now BÊN TRONG khóa (khi caller không truyền tường minh):
		// xếp hàng qua mốc 20:00 thì vé vào kỳ ngày mai, không lọt vào
		// kỳ vừa xổ. Caller truyền now cố định (test) thì giữ nguyên.
		const effectiveNow = now ? new Date(now) : new Date();
		const dateKey = buyingDateKey(effectiveNow);
		const state = await readState(DataBase, dateKey);
		if (state.drawn) return { ok: false, reason: "already_drawn", date: dateKey, state };
		const mine = state.entries[String(userId)] || 0;
		if (mine + tickets > MAX_TICKETS_PER_DAY) {
			return { ok: false, reason: "cap_reached", date: dateKey, mine, remaining: MAX_TICKETS_PER_DAY - mine, state };
		}

		const cost = tickets * TICKET_PRICE;
		const charged = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId, coin: { $gte: cost } },
			{ $inc: { coin: -cost } },
			{ new: true },
		);
		if (!charged) {
			const fresh = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
			if (fresh && Number(fresh.coin || 0) >= cost) {
				return { ok: false, reason: "charge_failed", need: cost, have: Number(fresh.coin || 0), date: dateKey, state };
			}
			return { ok: false, reason: "insufficient_coin", need: cost, have: fresh?.coin || 0, date: dateKey, state };
		}

		const next = {
			...state,
			entries: { ...state.entries, [String(userId)]: mine + tickets },
			pot: state.pot + cost,
			totalTickets: state.totalTickets + tickets,
		};
		try {
			const written = await writeState(DataBase, next);
			if (!written) throw new Error("ZiData write returned null");
		} catch (error) {
			// Ghi quỹ lỗi thì hoàn Star ngay và KIỂM kết quả hoàn để báo
			// đúng (trước đây luôn báo refunded=true kể cả khi hoàn trượt).
			const refund = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: userId },
				{ $inc: { coin: cost } },
				{ new: true },
			).catch(() => null);
			return {
				ok: false,
				reason: "db_error",
				error: error?.message || String(error),
				refunded: Boolean(refund),
				refundAmount: refund ? cost : 0,
				date: dateKey,
			};
		}
		return { ok: true, date: dateKey, tickets, cost, mine: mine + tickets, coin: charged.coin, state: next };
	});
}

// Trạng thái để hiển thị: quỹ đang bán + kết quả kỳ gần nhất đã xổ
// (trước 20:00 là hôm qua, sau 20:00 là hôm nay vừa xổ).
async function getLotteryView(DataBase, userId, now = new Date()) {
	const dateKey = buyingDateKey(now);
	const [current, last] = await Promise.all([readState(DataBase, dateKey), readState(DataBase, shiftDateKey(dateKey, -1))]);
	return {
		date: dateKey,
		drawAt: drawTimeFor(dateKey),
		state: current,
		myTickets: current.entries[String(userId)] || 0,
		lastResult: last.drawn ? last : null,
	};
}

async function grantPrize(DataBase, state) {
	const flag = `lottery_reward:${state.date}`;
	await ensureUser(DataBase, state.winnerID).catch(() => null);
	let updated = null;
	try {
		updated = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: state.winnerID, claimedEvents: { $ne: flag } },
			{ $inc: { coin: state.prize }, $addToSet: { claimedEvents: flag } },
			{ new: true },
		);
	} catch (error) {
		console.error("Lottery grant error:", error);
	}
	if (updated) return { granted: true, alreadyClaimed: false, coin: updated.coin };
	// Update trượt chưa chắc đã nhận: chỉ coi alreadyClaimed khi đọc
	// lại thấy cờ; chưa có cờ thì pending để lần sau trao tiếp, không
	// chốt paid vĩnh viễn làm mất giải.
	const fresh = await DataBase.ZiUser.findOne({ userID: state.winnerID }).catch(() => null);
	const hasFlag = Array.isArray(fresh?.claimedEvents) && fresh.claimedEvents.map(String).includes(flag);
	return { granted: false, alreadyClaimed: hasFlag, pending: !hasFlag, coin: fresh?.coin };
}

// Xổ một ngày cụ thể (giả định đã tới giờ; now < giờ xổ thì not_due
// trừ khi options.force). Gọi lại nhiều lần vẫn chỉ trao một lần.
async function drawLottery(DataBase, dateKey, now = new Date(), rng = Math.random, options = {}) {
	if (!DataBase?.ZiData) return { ok: false, reason: "no_db" };
	if (!options.force && now.getTime() < drawTimeFor(dateKey).getTime()) {
		return { ok: false, reason: "not_due", date: dateKey, drawAt: drawTimeFor(dateKey) };
	}
	return withLocks(["lottery"], async () => {
		let state = await readState(DataBase, dateKey);

		if (!state.drawn) {
			if (!state.totalTickets) {
				state = { ...state, drawn: true, winnerID: null, prize: 0, drawnAt: now.toISOString(), paid: true };
				const written = await writeState(DataBase, state).catch(() => null);
				if (!written) return { ok: false, reason: "write_failed", pending: true, date: dateKey, state };
				return { ok: true, skipped: true, reason: "no_entries", date: dateKey, state };
			}
			const winnerID = pickWinner(state.entries, rng);
			state = {
				...state,
				drawn: true,
				winnerID,
				prize: prizeForPot(state.pot),
				drawnAt: now.toISOString(),
				paid: false,
			};
			// Ghi người trúng TRƯỚC khi trao tiền; ghi trượt thì chưa
			// trao (tránh xổ lại ra người khác và trao hai giải).
			const written = await writeState(DataBase, state).catch(() => null);
			if (!written) return { ok: false, reason: "write_failed", pending: true, date: dateKey, state };
		}

		if (state.paid || !state.winnerID) {
			return { ok: true, alreadyDrawn: true, date: dateKey, state, winnerID: state.winnerID, prize: state.prize };
		}

		const grant = await grantPrize(DataBase, state);
		if (!grant.granted && !grant.alreadyClaimed) {
			// Chưa trao được và chưa có cờ: giữ paid=false để xổ bù sau
			// trao tiếp đúng người trúng này.
			return { ok: false, reason: "grant_pending", pending: true, date: dateKey, state, winnerID: state.winnerID, prize: state.prize, ...grant };
		}
		state = { ...state, paid: true };
		const written = await writeState(DataBase, state).catch(() => null);
		if (!written) {
			return { ok: false, reason: "write_failed", pending: true, date: dateKey, state: { ...state, paid: false }, winnerID: state.winnerID, prize: state.prize, ...grant };
		}
		return { ok: true, alreadyDrawn: false, date: dateKey, state, winnerID: state.winnerID, prize: state.prize, ...grant };
	});
}

// Xổ mọi kỳ đã tới giờ mà chưa xổ xong: hôm nay (nếu qua 20:00) + xổ bù
// CATCH_UP_DAYS ngày trước (bot tắt qua giờ xổ). Ngày không có vé và chưa
// từng ghi quỹ thì bỏ qua, không tạo rác ZiData cho ngày trước khi có tính năng.
async function drawDueLotteries(DataBase, now = new Date(), rng = Math.random) {
	if (!DataBase?.ZiUser || !DataBase?.ZiData) return { ok: false, reason: "no_db", results: [] };
	const today = vnDateKey(now);
	const candidates = [];
	if (now.getTime() >= drawTimeFor(today).getTime()) candidates.push(today);
	for (let i = 1; i <= CATCH_UP_DAYS; i++) candidates.push(shiftDateKey(today, -i));

	const results = [];
	for (const dateKey of candidates) {
		const state = await readState(DataBase, dateKey);
		const needsDraw = (!state.drawn && state.totalTickets > 0) || (state.drawn && !state.paid && state.winnerID);
		if (!needsDraw) continue;
		results.push(await drawLottery(DataBase, dateKey, now, rng));
	}
	return { ok: true, results };
}

module.exports = {
	LOTTERY_TYPE,
	TICKET_PRICE,
	MAX_TICKETS_PER_DAY,
	DRAW_HOUR_VN,
	HOUSE_CUT_RATE,
	shiftDateKey,
	drawTimeFor,
	buyingDateKey,
	parseState,
	readState,
	prizeForPot,
	pickWinner,
	buyTickets,
	getLotteryView,
	drawLottery,
	drawDueLotteries,
};
