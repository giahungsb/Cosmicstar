// Cosmicstar v3.0 đợt 3: trao đổi hai chiều giữa hai người chơi (nguyên bản).
// Phiên trade nằm trong bộ nhớ tiến trình (bot khởi động lại thì phiên
// đang mở tự hủy, không ai mất gì vì chưa chốt). Mỗi bên đặt thú thường
// (shiny KHÔNG chuyển) và/hoặc Star lên bàn; đổi bàn thì xác nhận của cả
// hai bị reset; cả hai cùng xác nhận mới chốt; hết hạn 5 phút; hủy bất cứ
// lúc nào; một người chỉ ở trong một phiên tại một thời gian.
//
// Chốt trade là chỗ rủi ro nhân đôi cao nhất nên làm nhiều lớp:
// 1. Trạng thái phiên chuyển open -> executing ngay khi đủ 2 xác nhận,
//    bấm xác nhận đôi/lặp chỉ nhận "đang chốt/đã xong", không chạy lại.
// 2. Mutex theo cặp userID (cùng khóa với kết duyên) quanh bước chốt.
// 3. Kiểm tra lại số thú thường (count - shinyCount) và Star tại thời điểm
//    chốt, không tin số liệu lúc đặt bàn.
// 4. Trừ từng phía bằng MỘT update có điều kiện (coin $gte, từng loài
//    count $gte số lượng + shinyCount lúc kiểm tra — nếu thú thường vừa
//    bị bán/tặng/đổi ở nơi khác, count tụt dưới ngưỡng và bước trừ bị
//    chặn thay vì ăn vào shiny). Cộng phía nhận ngay sau bước trừ.
// 5. Lỗi/thiếu ở bất kỳ bước nào thì hoàn ngược các bước đã làm theo
//    thứ tự đảo, giữ nguyên tổng thú/Star của hệ thống.
const crypto = require("node:crypto");
const { findSpecies, speciesOwnership } = require("./speciesInfo.js");
const { speciesFromKey: companionSpeciesFromKey, speciesKeyOf } = require("./companionCore.js");
const { animalForKey } = require("./seasonal.js");

// Tra loài thống nhất gồm thú mùa lễ: companionCore chỉ biết
// animals.json nên khóa seasonal_* trước đây validate/trade không được
// dù findSpecies (đặt bàn) tìm thấy.
function speciesFromKey(speciesKey) {
	const found = companionSpeciesFromKey(speciesKey);
	if (found) return found;
	const seasonal = animalForKey(speciesKey);
	return seasonal ? { rarity: seasonal.rarity, animal: seasonal.animal, speciesKey: String(speciesKey) } : null;
}
const { ensureUser } = require("./shopCore.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");

const TRADE_TTL_MS = 5 * 60 * 1000;
const MAX_ANIMALS_PER_SPECIES = 100000;
const MAX_COIN_OFFER = 100000000;

const sessions = new Map(); // sessionId -> session (kể cả phiên đã kết thúc gần đây)
const sessionByUser = new Map(); // userId -> sessionId (chỉ phiên đang mở/chốt)

function emptyOffer() {
	return { animals: {}, coin: 0 };
}

function isOfferEmpty(offer) {
	return !offer.coin && Object.values(offer.animals).every((qty) => !qty);
}

function cleanupLater(session) {
	const timer = setTimeout(() => {
		if (sessions.get(session.id) === session && session.status !== "open" && session.status !== "executing") {
			sessions.delete(session.id);
		}
	}, TRADE_TTL_MS);
	timer.unref?.();
}

function endSession(session, status) {
	session.status = status;
	session.endedAt = Date.now();
	for (const userId of [session.aId, session.bId]) {
		if (sessionByUser.get(userId) === session.id) sessionByUser.delete(userId);
	}
	if (session.timer) clearTimeout(session.timer);
	cleanupLater(session);
}

// Hết hạn lười: kiểm tra mỗi lần chạm vào phiên, cộng timer để dọn và
// báo cho giao diện sửa tin nhắn (onExpire do lệnh trade truyền vào).
function touch(session, now = Date.now()) {
	if (!session) return null;
	if (session.status === "open" && now >= session.expiresAt) {
		endSession(session, "expired");
		try {
			session.onExpire?.(session);
		} catch {
			/* giao diện lỗi không ảnh hưởng phiên */
		}
	}
	return session;
}

function getSession(sessionId, now = Date.now()) {
	return touch(sessions.get(String(sessionId)) || null, now);
}

function sessionOfUser(userId, now = Date.now()) {
	const id = sessionByUser.get(String(userId));
	if (!id) return null;
	const session = getSession(id, now);
	return session && (session.status === "open" || session.status === "executing") ? session : null;
}

// reason: self | already_in_trade (kèm who)
function createSession(aId, bId, now = Date.now(), options = {}) {
	aId = String(aId);
	bId = String(bId);
	if (aId === bId) return { ok: false, reason: "self" };
	for (const userId of [aId, bId]) {
		const existing = sessionOfUser(userId, now);
		if (existing) return { ok: false, reason: "already_in_trade", who: userId, session: existing };
	}
	const session = {
		id: crypto.randomBytes(6).toString("hex"),
		aId,
		bId,
		offers: { [aId]: emptyOffer(), [bId]: emptyOffer() },
		confirmed: { [aId]: false, [bId]: false },
		status: "open",
		createdAt: now,
		expiresAt: now + TRADE_TTL_MS,
		onExpire: options.onExpire || null,
		message: null, // giao diện gắn tin nhắn phiên vào đây để sửa khi hết hạn
		timer: null,
	};
	session.timer = setTimeout(() => touch(session), TRADE_TTL_MS + 50);
	session.timer.unref?.();
	sessions.set(session.id, session);
	sessionByUser.set(aId, session.id);
	sessionByUser.set(bId, session.id);
	return { ok: true, session };
}

function participantCheck(session, userId, now) {
	if (!session) return { ok: false, reason: "session_not_found" };
	touch(session, now);
	if (session.status === "expired") return { ok: false, reason: "expired", session };
	if (session.status !== "open") return { ok: false, reason: session.status === "executing" ? "executing" : "closed", session };
	if (String(userId) !== session.aId && String(userId) !== session.bId) return { ok: false, reason: "not_participant", session };
	return { ok: true, session };
}

function resetConfirmations(session) {
	session.confirmed[session.aId] = false;
	session.confirmed[session.bId] = false;
}

// Đặt thêm/bớt thú của một loài trên bàn của mình (qty cộng dồn;
// qty = 0 là rút loài đó khỏi bàn). Nếu truyền userDB thì kiểm tra ngay
// số thú thường đang có để báo sớm, nhất là trường hợp dính shiny.
function addAnimal(sessionId, userId, speciesQuery, qty, userDB = null, now = Date.now()) {
	const check = participantCheck(getSession(sessionId, now), userId, now);
	if (!check.ok) return check;
	const { session } = check;
	const amount = Math.floor(Number(qty));
	if (!Number.isFinite(amount) || amount < 0 || amount > MAX_ANIMALS_PER_SPECIES) {
		return { ok: false, reason: "invalid_amount", session };
	}
	const found = speciesFromKey(speciesQuery) || findSpecies(speciesQuery).found;
	if (!found) return { ok: false, reason: "species_not_found", suggestions: findSpecies(speciesQuery).suggestions, session };
	const speciesKey = speciesKeyOf(found.rarity, found.animal.name);
	const offer = session.offers[String(userId)];
	const nextQty = amount === 0 ? 0 : (offer.animals[speciesKey] || 0) + amount;
	if (nextQty > MAX_ANIMALS_PER_SPECIES) return { ok: false, reason: "invalid_amount", session };

	if (userDB && nextQty > 0) {
		const { count, shinyCount } = speciesOwnership(userDB, found.rarity, found.animal.name);
		const normal = count - shinyCount;
		if (nextQty > normal) {
			return {
				ok: false,
				reason: shinyCount > 0 && nextQty <= count ? "shiny_not_tradable" : "not_enough_animals",
				species: found,
				speciesKey,
				need: nextQty,
				haveNormal: normal,
				shinyCount,
				session,
			};
		}
	}

	if (nextQty === 0) delete offer.animals[speciesKey];
	else offer.animals[speciesKey] = nextQty;
	resetConfirmations(session);
	return { ok: true, session, species: found, speciesKey, qty: nextQty };
}

// Đặt số Star trên bàn của mình (ghi đè số cũ; 0 = rút Star khỏi bàn).
function setCoin(sessionId, userId, amount, userDB = null, now = Date.now()) {
	const check = participantCheck(getSession(sessionId, now), userId, now);
	if (!check.ok) return check;
	const { session } = check;
	const coin = Math.floor(Number(amount));
	if (!Number.isFinite(coin) || coin < 0 || coin > MAX_COIN_OFFER) return { ok: false, reason: "invalid_amount", session };
	if (userDB && coin > (userDB.coin || 0)) {
		return { ok: false, reason: "insufficient_coin", need: coin, have: userDB.coin || 0, session };
	}
	session.offers[String(userId)].coin = coin;
	resetConfirmations(session);
	return { ok: true, session, coin };
}

function cancelSession(sessionId, userId, now = Date.now()) {
	const session = getSession(sessionId, now);
	if (!session) return { ok: false, reason: "session_not_found" };
	if (String(userId) !== session.aId && String(userId) !== session.bId) return { ok: false, reason: "not_participant", session };
	if (session.status === "executing") return { ok: false, reason: "executing", session };
	if (session.status !== "open") return { ok: false, reason: session.status === "expired" ? "expired" : "closed", session };
	endSession(session, "cancelled");
	return { ok: true, session, cancelledBy: String(userId) };
}

// Kiểm tra một phía tại thời điểm chốt: đủ Star + đủ thú thường từng loài.
function validateOffer(userDB, offer) {
	if (offer.coin > (userDB?.coin || 0)) {
		return { ok: false, reason: "insufficient_coin", need: offer.coin, have: userDB?.coin || 0 };
	}
	for (const [speciesKey, qty] of Object.entries(offer.animals)) {
		if (!qty) continue;
		const species = speciesFromKey(speciesKey);
		if (!species) return { ok: false, reason: "species_not_found", speciesKey };
		const { count, shinyCount } = speciesOwnership(userDB, species.rarity, species.animal.name);
		const normal = count - shinyCount;
		if (qty > normal) {
			return {
				ok: false,
				reason: shinyCount > 0 && qty <= count ? "shiny_not_tradable" : "not_enough_animals",
				species,
				speciesKey,
				need: qty,
				haveNormal: normal,
				shinyCount,
			};
		}
	}
	return { ok: true };
}

// Một bước chuyển giver -> receiver. Trừ có điều kiện trước, cộng sau;
// cộng lỗi thì hoàn bước trừ. Trả { ok } hoặc { ok:false, reason, ... }.
async function transferSide(DataBase, giverId, receiverId, offer, giverDB) {
	const animalEntries = Object.entries(offer.animals).filter(([, qty]) => qty > 0);
	const totalAnimals = animalEntries.reduce((sum, [, qty]) => sum + qty, 0);
	if (!offer.coin && !totalAnimals) return { ok: true, skipped: true };

	const filter = { userID: giverId };
	const deductInc = {};
	if (offer.coin) {
		filter.coin = { $gte: offer.coin };
		deductInc.coin = -offer.coin;
	}
	for (const [speciesKey, qty] of animalEntries) {
		const species = speciesFromKey(speciesKey);
		const { shinyCount } = speciesOwnership(giverDB, species.rarity, species.animal.name);
		// Ngưỡng count gồm cả shiny: thú thường bị rút ở nơi khác sau
		// bước kiểm tra sẽ làm count tụt dưới ngưỡng -> chặn, không ăn shiny.
		filter[`huntStats.${speciesKey}.count`] = { $gte: qty + shinyCount };
		deductInc[`huntStats.${speciesKey}.count`] = -qty;
	}
	if (totalAnimals) deductInc.totalAnimals = -totalAnimals;

	const deducted = await DataBase.ZiUser.findOneAndUpdate(filter, { $inc: deductInc }, { new: true });
	if (!deducted) return { ok: false, reason: "deduct_failed", giverId };

	const creditInc = {};
	const creditSet = {};
	if (offer.coin) creditInc.coin = offer.coin;
	for (const [speciesKey, qty] of animalEntries) {
		creditInc[`huntStats.${speciesKey}.count`] = qty;
		creditSet[`huntStats.${speciesKey}.emoji`] = speciesFromKey(speciesKey)?.animal.emoji || "🐾";
	}
	if (totalAnimals) creditInc.totalAnimals = totalAnimals;

	try {
		const credited = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: receiverId },
			{ $inc: creditInc, ...(Object.keys(creditSet).length ? { $set: creditSet } : {}) },
			{ new: true },
		);
		if (!credited) throw new Error("receiver update returned null");
	} catch (error) {
		// Hoàn bước trừ cho người gửi và kiểm kết quả hoàn: hoàn lỗi
		// thì báo refund_failed, không khẳng định đã hoàn.
		const refundInc = Object.fromEntries(Object.entries(deductInc).map(([field, value]) => [field, -value]));
		const refunded = await DataBase.ZiUser.findOneAndUpdate({ userID: giverId }, { $inc: refundInc }, { new: true }).catch(() => null);
		if (!refunded) {
			return { ok: false, reason: "refund_failed", giverId, error: error?.message || String(error), refunded: false };
		}
		return { ok: false, reason: "credit_failed", giverId, error: error?.message || String(error), refunded: true };
	}
	return { ok: true, giverId, receiverId, offer: { animals: { ...offer.animals }, coin: offer.coin } };
}

// Hoàn ngược một bước đã chuyển xong (dùng khi phía còn lại thất bại).
// Lấy lại từ người nhận bằng update CÓ ĐIỀU KIỆN (coin/count/totalAnimals
// còn đủ) để không làm âm số dư/số thú nếu người nhận vừa tiêu/bán phần
// vừa nhận ở lệnh khác. Lấy lại không được thì KHÔNG cộng cho người gửi
// (tránh nhân đôi) và báo refund_failed để giao diện nói thật.
async function reverseTransfer(DataBase, transfer) {
	const { giverId, receiverId, offer } = transfer;
	const animalEntries = Object.entries(offer.animals).filter(([, qty]) => qty > 0);
	const totalAnimals = animalEntries.reduce((sum, [, qty]) => sum + qty, 0);
	const takeBackFilter = { userID: receiverId };
	const takeBackInc = {};
	const giveBackInc = {};
	if (offer.coin) {
		takeBackFilter.coin = { $gte: offer.coin };
		takeBackInc.coin = -offer.coin;
		giveBackInc.coin = offer.coin;
	}
	for (const [speciesKey, qty] of animalEntries) {
		takeBackFilter[`huntStats.${speciesKey}.count`] = { $gte: qty };
		takeBackInc[`huntStats.${speciesKey}.count`] = -qty;
		giveBackInc[`huntStats.${speciesKey}.count`] = qty;
	}
	if (totalAnimals) {
		takeBackFilter.totalAnimals = { $gte: totalAnimals };
		takeBackInc.totalAnimals = -totalAnimals;
		giveBackInc.totalAnimals = totalAnimals;
	}
	let takenBack = null;
	try {
		takenBack = await DataBase.ZiUser.findOneAndUpdate(takeBackFilter, { $inc: takeBackInc }, { new: true });
	} catch (error) {
		return { ok: false, reason: "refund_failed", error: error?.message || String(error) };
	}
	if (!takenBack) return { ok: false, reason: "refund_failed" };
	try {
		const givenBack = await DataBase.ZiUser.findOneAndUpdate({ userID: giverId }, { $inc: giveBackInc }, { new: true });
		if (!givenBack) throw new Error("give-back update returned null");
	} catch (error) {
		// Đã lấy lại mà cộng về lỗi: cố trả lại cho người nhận để tổng
		// hệ thống không mất, nhưng vẫn báo refund_failed.
		await DataBase.ZiUser.findOneAndUpdate({ userID: receiverId }, { $inc: giveBackInc }, { new: true }).catch(() => null);
		return { ok: false, reason: "refund_failed", error: error?.message || String(error) };
	}
	return { ok: true };
}

async function rollbackTransfers(DataBase, done) {
	let allOk = true;
	for (const transfer of [...done].reverse()) {
		const result = await reverseTransfer(DataBase, transfer).catch(() => ({ ok: false }));
		if (!result.ok) allOk = false;
	}
	return allOk;
}

async function executeTrade(DataBase, session) {
	return withLocks([userLockKey(session.aId), userLockKey(session.bId)], async () => {
		const done = [];
		try {
			const [aDB, bDB] = await Promise.all([ensureUser(DataBase, session.aId), ensureUser(DataBase, session.bId)]);
			const offerA = session.offers[session.aId];
			const offerB = session.offers[session.bId];

			for (const [userId, userDB, offer] of [
				[session.aId, aDB, offerA],
				[session.bId, bDB, offerB],
			]) {
				const valid = validateOffer(userDB, offer);
				if (!valid.ok) return { ok: false, ...valid, who: userId };
			}

			const first = await transferSide(DataBase, session.aId, session.bId, offerA, aDB);
			if (!first.ok) return { ok: false, ...first, who: session.aId };
			if (!first.skipped) done.push(first);

			const second = await transferSide(DataBase, session.bId, session.aId, offerB, bDB);
			if (!second.ok) {
				const rolledBack = await rollbackTransfers(DataBase, done);
				if (!rolledBack) {
					return { ok: false, reason: "refund_failed", who: session.bId, rolledBack: false, refundFailed: true };
				}
				return { ok: false, ...second, who: session.bId, rolledBack: true };
			}
			if (!second.skipped) done.push(second);
		} catch (error) {
			// ensure/validate/transfer throw ở bất kỳ đâu cũng không để
			// phiên kẹt "executing": hoàn các bước đã xong (kiểm kết quả)
			// rồi trả db_error/refund_failed cho confirmTrade mở lại phiên.
			const rolledBack = done.length ? await rollbackTransfers(DataBase, done) : true;
			if (!rolledBack) {
				return { ok: false, reason: "refund_failed", error: error?.message || String(error), rolledBack: false, refundFailed: true };
			}
			return { ok: false, reason: "db_error", error: error?.message || String(error), rolledBack: done.length > 0 };
		}
		return { ok: true, transfers: done };
	});
}

// Bấm xác nhận. Đủ hai phía thì chốt luôn trong lần gọi này.
// Kết quả chốt thất bại vì thiếu thú/Star: phiên mở lại, xác nhận reset,
// hai bên sửa bàn hoặc hủy — không ai mất gì.
async function confirmTrade(DataBase, sessionId, userId, now = Date.now()) {
	const check = participantCheck(getSession(sessionId, now), userId, now);
	if (!check.ok) return check;
	const { session } = check;
	session.confirmed[String(userId)] = true;

	if (!session.confirmed[session.aId] || !session.confirmed[session.bId]) {
		return { ok: true, waiting: true, session };
	}
	if (isOfferEmpty(session.offers[session.aId]) && isOfferEmpty(session.offers[session.bId])) {
		resetConfirmations(session);
		return { ok: false, reason: "empty_trade", session };
	}

	// Chuyển trạng thái TRƯỚC khi await: bấm xác nhận đôi trong lúc chốt
	// sẽ thấy "executing" và bị chặn, không chạy chốt lần hai.
	session.status = "executing";
	let result;
	try {
		result = await executeTrade(DataBase, session);
	} catch (error) {
		// Lớp cuối: executeTrade throw ngoài dự kiến cũng mở lại/kết thúc
		// phiên thay vì kẹt "executing" vĩnh viễn.
		result = { ok: false, reason: "db_error", error: error?.message || String(error), rolledBack: false };
	}
	if (result.ok) {
		endSession(session, "done");
		return { ok: true, executed: true, session, transfers: result.transfers };
	}
	// Chốt không được: mở lại phiên (nếu chưa quá hạn) để sửa bàn.
	if (Date.now() >= session.expiresAt) {
		endSession(session, "expired");
		return { ok: false, ...result, session, expired: true };
	}
	session.status = "open";
	resetConfirmations(session);
	return { ok: false, ...result, session };
}

// Tóm tắt bàn một phía cho giao diện: [{ speciesKey, species, qty }], coin.
function offerSummary(session, userId) {
	const offer = session.offers[String(userId)] || emptyOffer();
	return {
		coin: offer.coin,
		animals: Object.entries(offer.animals)
			.filter(([, qty]) => qty > 0)
			.map(([speciesKey, qty]) => ({ speciesKey, species: speciesFromKey(speciesKey), qty })),
	};
}

module.exports = {
	TRADE_TTL_MS,
	MAX_COIN_OFFER,
	createSession,
	getSession,
	sessionOfUser,
	addAnimal,
	setCoin,
	cancelSession,
	confirmTrade,
	validateOffer,
	offerSummary,
	isOfferEmpty,
	// Chỉ để test dọn trạng thái giữa các ca.
	_resetForTests() {
		for (const session of sessions.values()) if (session.timer) clearTimeout(session.timer);
		sessions.clear();
		sessionByUser.clear();
	},
};
