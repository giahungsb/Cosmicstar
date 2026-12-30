// Cosmicstar v3.1 (nhóm A): Ngân hàng Star — học ý tưởng "bank" từ
// discord-js-bot (MIT), code viết mới nguyên bản.
//
// Thiết kế chống lạm phát: ngân hàng KHÔNG trả lãi. Gửi Star vào ngân
// hàng chỉ để cất giữ an toàn (không bị trừ bởi các lệnh tiêu Star từ ví)
// và chuyển khoản cho người khác; tổng Star trong nền kinh tế không đổi
// sau mọi giao dịch (gửi/rút/chuyển đều bảo toàn tổng).
//
// Chống nhân đôi/âm tiền: mọi bước trừ tiền đều là findOneAndUpdate có
// điều kiện số dư tại gốc ({ coin: { $gte: amount } } / bankCoin tương
// tự) + $inc hai chiều trong cùng một document cho gửi/rút. Chuyển
// khoản trừ ngân hàng người gửi có điều kiện trước, rồi mới cộng ngân
// hàng người nhận; cộng lỗi thì hoàn ngược cho người gửi. Mutex theo
// người dùng (keyedMutex) chỉ là lớp bổ sung trong một tiến trình.
const { ensureStarterGrant } = require("./starterGrant.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");

const MAX_TRANSACTION = 10_000_000; // trần mỗi giao dịch (Star)
const MAX_BANK_BALANCE = 100_000_000; // trần số dư ngân hàng một người

function validateAmount(amount) {
	const value = Number(amount);
	if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1) {
		return { ok: false, reason: "invalid_amount" };
	}
	if (value > MAX_TRANSACTION) return { ok: false, reason: "amount_too_large", max: MAX_TRANSACTION };
	return { ok: true, amount: value };
}

function balancesOf(userDB) {
	const wallet = Math.max(0, Math.floor(Number(userDB?.coin) || 0));
	const bank = Math.max(0, Math.floor(Number(userDB?.bankCoin) || 0));
	return { wallet, bank, total: wallet + bank };
}

async function getBalance(DataBase, userId) {
	if (!DataBase?.ZiUser || !userId) return { ok: false, reason: "no_db" };
	const userDB = await DataBase.ZiUser.findOne({ userID: String(userId) });
	return { ok: true, exists: Boolean(userDB), ...balancesOf(userDB) };
}

// Gửi Star từ ví vào ngân hàng. reason: invalid_amount | amount_too_large
// | insufficient_wallet | bank_full | no_db
async function deposit(DataBase, userId, amount) {
	const checked = validateAmount(amount);
	if (!checked.ok) return checked;
	if (!DataBase?.ZiUser || !userId) return { ok: false, reason: "no_db" };
	const id = String(userId);
	return withLocks([userLockKey(id)], async () => {
		await ensureStarterGrant(DataBase, id);
		const before = await DataBase.ZiUser.findOne({ userID: id });
		if (!before) return { ok: false, reason: "no_db" };
		if (balancesOf(before).bank + checked.amount > MAX_BANK_BALANCE) {
			return { ok: false, reason: "bank_full", max: MAX_BANK_BALANCE, ...balancesOf(before) };
		}
		const updated = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: id, coin: { $gte: checked.amount } },
			{ $inc: { coin: -checked.amount, bankCoin: checked.amount } },
			{ new: true },
		);
		if (!updated) {
			const current = await DataBase.ZiUser.findOne({ userID: id });
			if (!current) return { ok: false, reason: "no_db" };
			// Đủ tiền mà update trượt = race/lỗi backend, không báo thiếu.
			if (balancesOf(current).wallet >= checked.amount) {
				return { ok: false, reason: "race", ...balancesOf(current) };
			}
			return { ok: false, reason: "insufficient_wallet", ...balancesOf(current) };
		}
		return { ok: true, amount: checked.amount, ...balancesOf(updated) };
	});
}

// Rút Star từ ngân hàng về ví.
async function withdraw(DataBase, userId, amount) {
	const checked = validateAmount(amount);
	if (!checked.ok) return checked;
	if (!DataBase?.ZiUser || !userId) return { ok: false, reason: "no_db" };
	const id = String(userId);
	return withLocks([userLockKey(id)], async () => {
		await ensureStarterGrant(DataBase, id);
		const updated = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: id, bankCoin: { $gte: checked.amount } },
			{ $inc: { bankCoin: -checked.amount, coin: checked.amount } },
			{ new: true },
		);
		if (!updated) {
			const current = await DataBase.ZiUser.findOne({ userID: id });
			if (!current) return { ok: false, reason: "no_db" };
			if (balancesOf(current).bank >= checked.amount) {
				return { ok: false, reason: "race", ...balancesOf(current) };
			}
			return { ok: false, reason: "insufficient_bank", ...balancesOf(current) };
		}
		return { ok: true, amount: checked.amount, ...balancesOf(updated) };
	});
}

// Chuyển Star từ ngân hàng người gửi sang ngân hàng người nhận.
// reason thêm: self_transfer | insufficient_bank | bank_full | refunded
async function transfer(DataBase, fromId, toId, amount) {
	const checked = validateAmount(amount);
	if (!checked.ok) return checked;
	if (!DataBase?.ZiUser || !fromId || !toId) return { ok: false, reason: "no_db" };
	const from = String(fromId);
	const to = String(toId);
	if (from === to) return { ok: false, reason: "self_transfer" };
	return withLocks([userLockKey(from), userLockKey(to)], async () => {
		await ensureStarterGrant(DataBase, from);
		await ensureStarterGrant(DataBase, to);
		const recipientBefore = await DataBase.ZiUser.findOne({ userID: to });
		if (!recipientBefore) return { ok: false, reason: "no_db" };
		if (balancesOf(recipientBefore).bank + checked.amount > MAX_BANK_BALANCE) {
			return { ok: false, reason: "bank_full", max: MAX_BANK_BALANCE };
		}
		// 1) Trừ người gửi có điều kiện số dư ngân hàng.
		const debited = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: from, bankCoin: { $gte: checked.amount } },
			{ $inc: { bankCoin: -checked.amount } },
			{ new: true },
		);
		if (!debited) {
			const current = await DataBase.ZiUser.findOne({ userID: from });
			if (!current) return { ok: false, reason: "no_db" };
			if (balancesOf(current).bank >= checked.amount) {
				return { ok: false, reason: "race", ...balancesOf(current) };
			}
			return { ok: false, reason: "insufficient_bank", ...balancesOf(current) };
		}
		// 2) Cộng người nhận; lỗi thì hoàn ngược người gửi.
		try {
			const credited = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: to },
				{ $inc: { bankCoin: checked.amount } },
				{ new: true },
			);
			if (!credited) throw new Error("recipient update returned null");
			return {
				ok: true,
				amount: checked.amount,
				from: balancesOf(debited),
				to: balancesOf(credited),
			};
		} catch (error) {
			const refunded = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: from },
				{ $inc: { bankCoin: checked.amount } },
				{ new: true },
			).catch(() => null);
			return {
				ok: false,
				reason: refunded ? "refunded" : "refund_failed",
				error: error?.message || String(error),
				...(refunded ? balancesOf(refunded) : {}),
			};
		}
	});
}

module.exports = {
	MAX_TRANSACTION,
	MAX_BANK_BALANCE,
	validateAmount,
	balancesOf,
	getBalance,
	deposit,
	withdraw,
	transfer,
};
