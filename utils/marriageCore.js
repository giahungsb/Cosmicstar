// Cosmicstar v3.0 đợt 3: kết duyên bằng nhẫn + ly hôn (nguyên bản).
// Nhẫn mua ở shop (đợt 2): inventory.rings = tổng số nhẫn,
// inventory.ringTiers = { <mã nhẫn>: số lượng } — mã thật trong catalog:
// "nhan-bac-anh-sao" (10.000 Star) và "nhan-vang-thien-ha" (50.000 Star).
// Cầu hôn dùng chiếc nhẫn mức cao nhất đang có; chấp nhận mới trừ nhẫn.
//
// An toàn khi ghi hai hồ sơ (không có transaction đa document):
// 1. Mutex trong tiến trình theo cặp userID (cùng khóa với trade) để
//    kết duyên/ly hôn/trade của cùng một người không chen nhau.
// 2. Mỗi bước ghi đều có điều kiện partnerID đang trống ngay tại gốc,
//    bước trừ nhẫn kèm điều kiện rings/ringTiers >= 1 trong cùng update.
// 3. Thứ tự: ghi người cầu hôn (trừ nhẫn + partnerID) trước, rồi người
//    được cầu. Bước hai thất bại/lỗi thì hoàn nhẫn + xóa partnerID cho
//    người cầu hôn (rollback), không để lại cặp một phía hay mất nhẫn.
// Giới hạn còn lại: chạy nhiều tiến trình bot cùng DB thì mutex mất tác
// dụng, nhưng điều kiện partnerID trống vẫn chặn kết đôi chồng chéo;
// trường hợp xấu nhất là một phía đã ghi, phía kia bị chặn và rollback.
const { itemsByCategory, getItem, normalizeInventory } = require("./shopCatalog.js");
const { ensureUser } = require("./shopCore.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");

// Mức nhẫn từ cao xuống thấp theo giá catalog.
const RING_CODES_DESC = itemsByCategory("ring")
	.slice()
	.sort((a, b) => (b.price || 0) - (a.price || 0))
	.map((item) => item.code);

// Chiếc nhẫn sẽ dùng để cầu hôn: mức cao nhất còn trong túi.
// rings > 0 mà ringTiers trống (dữ liệu cũ) thì code = null (nhẫn bất kỳ).
function bestRing(userDB) {
	const inv = normalizeInventory(userDB);
	for (const code of RING_CODES_DESC) {
		if ((inv.ringTiers[code] || 0) > 0) return { code, item: getItem(code), rings: inv.rings };
	}
	if (inv.rings > 0) return { code: null, item: null, rings: inv.rings };
	return null;
}

function hasPartner(userDB) {
	return Boolean(userDB?.partnerID);
}

// Điều kiện partnerID trống: trường này không có default trong DB nên
// có thể là null hoặc chưa tồn tại.
function emptyPartnerFilter() {
	return { $or: [{ partnerID: null }, { partnerID: { $exists: false } }] };
}

// Kiểm tra trước khi gửi lời cầu hôn (chưa trừ gì).
// reason: self | proposer_has_partner | target_has_partner | no_ring
async function validateProposal(DataBase, proposerId, targetId) {
	if (String(proposerId) === String(targetId)) return { ok: false, reason: "self" };
	const [proposer, target] = await Promise.all([ensureUser(DataBase, proposerId), ensureUser(DataBase, targetId)]);
	if (hasPartner(proposer)) return { ok: false, reason: "proposer_has_partner", partnerID: proposer.partnerID };
	if (hasPartner(target)) return { ok: false, reason: "target_has_partner", partnerID: target.partnerID };
	const ring = bestRing(proposer);
	if (!ring) return { ok: false, reason: "no_ring" };
	return { ok: true, ring, proposer, target };
}

// Chấp nhận lời cầu hôn. options.ringCode: mức nhẫn đã chốt lúc cầu hôn
// ("any"/null = nhẫn bất kỳ cho dữ liệu cũ); để trống = mức cao nhất hiện có.
async function acceptMarriage(DataBase, proposerId, targetId, now = new Date(), options = {}) {
	if (String(proposerId) === String(targetId)) return { ok: false, reason: "self" };
	return withLocks([userLockKey(proposerId), userLockKey(targetId)], async () => {
		const [proposer, target] = await Promise.all([ensureUser(DataBase, proposerId), ensureUser(DataBase, targetId)]);
		if (hasPartner(proposer)) return { ok: false, reason: "proposer_has_partner", partnerID: proposer.partnerID };
		if (hasPartner(target)) return { ok: false, reason: "target_has_partner", partnerID: target.partnerID };

		let ringCode = options.ringCode === "any" ? null : options.ringCode;
		if (ringCode === undefined) {
			const ring = bestRing(proposer);
			if (!ring) return { ok: false, reason: "no_ring" };
			ringCode = ring.code;
		} else if (ringCode && !RING_CODES_DESC.includes(ringCode)) {
			return { ok: false, reason: "no_ring" };
		}

		// Bước 1: trừ nhẫn + ghi partner cho người cầu hôn, một update
		// có điều kiện (partner trống + còn nhẫn đúng mức).
		const proposerFilter = {
			userID: proposerId,
			"inventory.rings": { $gte: 1 },
			...emptyPartnerFilter(),
		};
		const proposerInc = { "inventory.rings": -1 };
		if (ringCode) {
			proposerFilter[`inventory.ringTiers.${ringCode}`] = { $gte: 1 };
			proposerInc[`inventory.ringTiers.${ringCode}`] = -1;
		}
		const proposerUpdated = await DataBase.ZiUser.findOneAndUpdate(
			proposerFilter,
			{ $inc: proposerInc, $set: { partnerID: String(targetId), partnerSince: now } },
			{ new: true },
		);
		if (!proposerUpdated) {
			const fresh = await DataBase.ZiUser.findOne({ userID: proposerId });
			if (hasPartner(fresh)) return { ok: false, reason: "proposer_has_partner", partnerID: fresh.partnerID };
			return { ok: false, reason: "no_ring" };
		}

		// Hoàn bước 1 nếu bước 2 không xong: trả nhẫn, xóa partner.
		const rollback = async () => {
			const inc = { "inventory.rings": 1 };
			if (ringCode) inc[`inventory.ringTiers.${ringCode}`] = 1;
			try {
				const restored = await DataBase.ZiUser.findOneAndUpdate(
					{ userID: proposerId, partnerID: String(targetId) },
					{ $inc: inc, $set: { partnerID: null, partnerSince: null } },
					{ new: true },
				);
				// Chỉ coi là đã hoàn nhẫn khi update thật sự khớp một hồ sơ;
				// null (không khớp) hoặc throw đều là chưa hoàn.
				return Boolean(restored);
			} catch {
				return false;
			}
		};

		// Bước 2: ghi partner cho người được cầu, vẫn điều kiện trống.
		let targetUpdated = null;
		try {
			targetUpdated = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: targetId, ...emptyPartnerFilter() },
				{ $set: { partnerID: String(proposerId), partnerSince: now } },
				{ new: true },
			);
		} catch (error) {
			const rolledBack = await rollback();
			return { ok: false, reason: "db_error", error: error?.message || String(error), rolledBack, refund: rolledBack };
		}
		if (!targetUpdated) {
			const rolledBack = await rollback();
			const fresh = await DataBase.ZiUser.findOne({ userID: targetId }).catch(() => null);
			return { ok: false, reason: "target_has_partner", partnerID: fresh?.partnerID || null, rolledBack, refund: rolledBack };
		}

		return {
			ok: true,
			ringCode,
			ringItem: ringCode ? getItem(ringCode) : null,
			partnerSince: now,
			proposer: proposerUpdated,
			target: targetUpdated,
		};
	});
}

// Ly hôn: một phía xác nhận là đủ, không hoàn nhẫn.
// expectedPartnerId (snapshot lúc bấm nút xác nhận): bạn đời hiện tại
// không còn đúng người đó thì từ chối partner_changed, tránh nút ly hôn
// cũ ly hôn nhầm bạn đời mới. Bỏ trống = ly hôn bạn đời hiện tại.
// Xóa phía mình trước (điều kiện partnerID đúng người kia), rồi phía kia;
// phía kia đã không còn trỏ về mình (dữ liệu lệch từ trước) vẫn coi là
// xong. Lỗi DB ở bước hai thì khôi phục phía mình để cặp còn nguyên.
async function divorce(DataBase, userId, expectedPartnerId) {
	const me = await DataBase.ZiUser.findOne({ userID: userId });
	if (!me || !hasPartner(me)) return { ok: false, reason: "no_partner" };
	if (expectedPartnerId && String(me.partnerID) !== String(expectedPartnerId)) {
		return { ok: false, reason: "partner_changed", partnerID: me.partnerID };
	}
	const partnerId = String(me.partnerID);

	return withLocks([userLockKey(userId), userLockKey(partnerId)], async () => {
		const freshMe = await DataBase.ZiUser.findOne({ userID: userId });
		if (!freshMe || !hasPartner(freshMe)) return { ok: false, reason: "no_partner" };
		if (String(freshMe.partnerID) !== partnerId) return { ok: false, reason: "partner_changed", partnerID: freshMe.partnerID };
		const since = freshMe.partnerSince || null;

		const clearedMe = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId, partnerID: partnerId },
			{ $set: { partnerID: null, partnerSince: null } },
			{ new: true },
		);
		if (!clearedMe) return { ok: false, reason: "partner_changed" };

		try {
			const clearedPartner = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: partnerId, partnerID: String(userId) },
				{ $set: { partnerID: null, partnerSince: null } },
				{ new: true },
			);
			return { ok: true, partnerID: partnerId, partnerSince: since, partnerCleared: Boolean(clearedPartner) };
		} catch (error) {
			// Khôi phục phía mình để không thành cặp một phía vì lỗi DB.
			const restored = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: userId, ...emptyPartnerFilter() },
				{ $set: { partnerID: partnerId, partnerSince: since } },
				{ new: true },
			).catch(() => null);
			return { ok: false, reason: "db_error", error: error?.message || String(error), restored: Boolean(restored) };
		}
	});
}

module.exports = { RING_CODES_DESC, bestRing, hasPartner, validateProposal, acceptMarriage, divorce };
