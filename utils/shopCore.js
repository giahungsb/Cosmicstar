// Cosmicstar v3.0 đợt 2: lõi mua hàng + đeo/tháo đồ trang trí.
// Mọi thao tác tiền bạc là MỘT findOneAndUpdate có điều kiện tại gốc
// (số dư $gte + chưa sở hữu $ne trên mảng inventory), dựa vào khóa ghi
// theo model của startup/prismaDB.js: bấm đôi / hai thiết bị cùng lúc
// cũng chỉ trừ tiền một lần cho món độc nhất.
const { CATEGORIES, getItem, isUnique, normalizeInventory, ownsItem, titleDisplayName } = require("./shopCatalog.js");
const { normalizeName } = require("./speciesInfo.js");
const crypto = require("node:crypto");

const EMPTY_INVENTORY = { titles: [], colors: [], frames: [], badges: [], rings: 0, ringTiers: {} };

// Đảm bảo hồ sơ tồn tại trước khi mua có điều kiện (tránh upsert ở bước
// mua tạo document trùng khi điều kiện số dư không khớp). coin 1000 ở
// đây LÀ quà khởi đầu nên phải kèm starterGranted, nếu không
// ensureStarterGrant sẽ bù thêm 1000 Star nữa (double starter).
async function ensureUser(DataBase, userId) {
	return DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId },
		{ $setOnInsert: { userID: userId, level: 1, xp: 1, coin: 1000, starterGranted: true, starShards: 0, inventory: { ...EMPTY_INVENTORY } } },
		{ new: true, upsert: true },
	);
}

// Trường đeo tương ứng khi mua xong tự đeo luôn.
function equipFieldFor(item) {
	if (item.category === "title") return { equippedTitle: item.name };
	if (item.category === "color") return { equippedColor: item.hex };
	if (item.category === "frame") return { equippedFrame: item.code };
	return {};
}

// Mua một món theo mã. Trả { ok, item, user } hoặc { ok:false, reason, ... }
// reason: not_found | already_owned | insufficient_coin | insufficient_shards
async function buyItem(DataBase, userId, code) {
	const item = getItem(code);
	if (!item) return { ok: false, reason: "not_found" };

	await ensureUser(DataBase, userId);

	const filter = { userID: userId };
	const inc = {};
	if (item.shardPrice) {
		filter.starShards = { $gte: item.shardPrice };
		inc.starShards = -item.shardPrice;
	} else {
		filter.coin = { $gte: item.price };
		inc.coin = -item.price;
	}

	const update = { $inc: inc };
	if (item.category === "ring") {
		// Nhẫn mua được nhiều chiếc: đếm tổng + đếm theo mức.
		inc["inventory.rings"] = 1;
		inc[`inventory.ringTiers.${item.code}`] = 1;
	} else {
		const bucket = CATEGORIES[item.category].bucket;
		if (isUnique(item)) {
			// Chống mua trùng ngay tại gốc: mảng đã chứa mã thì không khớp.
			filter[`inventory.${bucket}`] = { $ne: item.code };
			if (item.category === "title") {
				// Danh hiệu có thể đã nhận dạng nguyên văn tên (mốc/sự kiện).
				// $ne trên cùng trường chỉ giữ được một điều kiện, nên kiểm
				// thêm ở đây trước khi ghi; điều kiện mã ở trên vẫn chặn
				// bấm đôi cho đường mua thường.
				const current = await DataBase.ZiUser.findOne({ userID: userId });
				if (current && normalizeInventory(current).titles.includes(item.name)) {
					return { ok: false, reason: "already_owned", item, user: current };
				}
			}
		}
		update.$addToSet = { [`inventory.${bucket}`]: item.code };
		const equip = equipFieldFor(item);
		if (Object.keys(equip).length) update.$set = equip;
	}

	const updated = await DataBase.ZiUser.findOneAndUpdate(filter, update, { new: true });
	if (updated) return { ok: true, item, user: updated };

	// Không khớp điều kiện: đọc lại để nói đúng lý do.
	const current = await DataBase.ZiUser.findOne({ userID: userId });
	if (isUnique(item) && current && ownsItem(current, item)) {
		return { ok: false, reason: "already_owned", item, user: current };
	}
	const need = item.shardPrice || item.price;
	const have = item.shardPrice ? current?.starShards || 0 : current?.coin || 0;
	// Update trượt nhưng số dư đọc lại vẫn đủ: đây là race/lỗi backend,
	// không được báo "không đủ" kèm have >= need gây khó hiểu.
	if (current && have >= need) {
		return { ok: false, reason: "race", item, user: current, need, have };
	}
	return {
		ok: false,
		reason: item.shardPrice ? "insufficient_shards" : "insufficient_coin",
		item,
		user: current,
		need,
		have,
	};
}

// Tìm món/danh hiệu đã sở hữu theo mã hoặc tên gõ không dấu
// (vd "ngoi sao ben bi" -> danh hiệu mốc điểm danh đợt 1).
function resolveOwned(userDB, query) {
	const q = String(query || "").trim();
	if (!q) return null;
	const inv = normalizeInventory(userDB);

	const item = getItem(q);
	if (item && ownsItem(userDB, item)) return { kind: "item", item };

	const nq = normalizeName(q);
	for (const entry of inv.titles) {
		if (normalizeName(titleDisplayName(entry)) === nq || normalizeName(entry) === nq) {
			return { kind: "earnedTitle", entry, name: titleDisplayName(entry) };
		}
	}
	// Gõ tên món trong catalog (không dấu) cũng được.
	const { SHOP_ITEMS } = require("./shopCatalog.js");
	for (const candidate of SHOP_ITEMS) {
		if (normalizeName(candidate.name) === nq && ownsItem(userDB, candidate)) {
			return { kind: "item", item: candidate };
		}
	}
	return null;
}

// Đeo một món đã sở hữu. Điều kiện chứa-trong-mảng ở filter đảm bảo
// không đeo được món vừa bị gỡ/không thuộc về mình.
async function equipItem(DataBase, userId, query) {
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) return { ok: false, reason: "no_user" };
	const resolved = resolveOwned(userDB, query);
	if (!resolved) return { ok: false, reason: "not_owned" };

	if (resolved.kind === "earnedTitle") {
		const updated = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId, "inventory.titles": resolved.entry },
			{ $set: { equippedTitle: resolved.name } },
			{ new: true },
		);
		return updated ? { ok: true, name: resolved.name, category: "title", user: updated } : { ok: false, reason: "not_owned" };
	}

	const { item } = resolved;
	if (item.category === "badge" || item.category === "ring") {
		// Huy hiệu tự hiện trong hồ sơ; nhẫn chờ đợt kết duyên.
		return { ok: false, reason: "not_equippable", item };
	}
	const bucket = CATEGORIES[item.category].bucket;
	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, [`inventory.${bucket}`]: item.code },
		{ $set: equipFieldFor(item) },
		{ new: true },
	);
	return updated ? { ok: true, item, name: item.name, category: item.category, user: updated } : { ok: false, reason: "not_owned", item };
}

const UNEQUIP_FIELDS = {
	title: "equippedTitle",
	danhhieu: "equippedTitle",
	color: "equippedColor",
	mau: "equippedColor",
	frame: "equippedFrame",
	khung: "equippedFrame",
};

async function unequipItem(DataBase, userId, slot) {
	const field = UNEQUIP_FIELDS[normalizeName(slot).replace(/\s+/g, "")] || UNEQUIP_FIELDS[String(slot || "").toLowerCase()];
	if (!field) return { ok: false, reason: "bad_slot" };
	const updated = await DataBase.ZiUser.findOneAndUpdate({ userID: userId }, { $set: { [field]: null } }, { new: true });
	return updated ? { ok: true, field, user: updated } : { ok: false, reason: "no_user" };
}

// Snapshot bán thú một lần (sell menu -> nút confirm): chốt đúng số
// thú thường từng loài lúc người chơi xem preview, để thú hunt thêm
// sau đó không bị bán kèm và nút cũ/bấm đúp không bán lần hai.
// Token gắn chủ sở hữu + hạn 5 phút, nằm trong bộ nhớ tiến trình
// (bot khởi động lại thì nút hết hạn, mở lại `cs sell` là được).
const SELL_SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const sellSnapshots = new Map();

function createSellSnapshot(ownerId, snapshot) {
	const now = Date.now();
	for (const [token, entry] of sellSnapshots) {
		if (entry.expiresAt <= now) sellSnapshots.delete(token);
	}
	const token = crypto.randomBytes(8).toString("hex");
	sellSnapshots.set(token, {
		ownerId: String(ownerId),
		kind: snapshot.kind,
		rarity: snapshot.rarity || null,
		entries: (snapshot.entries || []).map((e) => ({ huntKey: e.huntKey, count: e.count })),
		totalAnimals: snapshot.totalAnimals || 0,
		totalValue: snapshot.totalValue || 0,
		expiresAt: now + SELL_SNAPSHOT_TTL_MS,
	});
	return token;
}

// Tiêu thụ token đúng một lần. Sai chủ thì KHÔNG đốt token của chủ thật.
function consumeSellSnapshot(token, ownerId) {
	const entry = sellSnapshots.get(String(token || ""));
	if (!entry) return null;
	if (entry.expiresAt <= Date.now()) {
		sellSnapshots.delete(String(token));
		return null;
	}
	if (entry.ownerId !== String(ownerId)) return { mismatch: true };
	sellSnapshots.delete(String(token));
	return entry;
}

module.exports = {
	ensureUser,
	buyItem,
	equipItem,
	unequipItem,
	resolveOwned,
	EMPTY_INVENTORY,
	createSellSnapshot,
	consumeSellSnapshot,
	SELL_SNAPSHOT_TTL_MS,
};
