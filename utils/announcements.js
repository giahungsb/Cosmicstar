// Cosmicstar v3.0: thông báo + quà sự kiện của chủ bot.
// Lưu ở ZiData: type = "announcement", key = id, value = JSON
// { title, message, giftCoin, giftLootbox, active, createdAt }.
// Người chơi nhận quà 1 lần duy nhất nhờ claimedEvents trên ZiUser.
const ANNOUNCEMENT_TYPE = "announcement";

function parseAnnouncement(row) {
	if (!row) return null;
	let value = row.value;
	if (typeof value === "string") {
		try {
			value = JSON.parse(value);
		} catch {
			value = {};
		}
	}
	if (!value || typeof value !== "object") value = {};
	return {
		id: row.key,
		title: value.title || "Thông báo",
		message: value.message || "",
		giftCoin: Math.max(0, Math.floor(value.giftCoin || 0)),
		giftLootbox: Math.max(0, Math.floor(value.giftLootbox || 0)),
		active: value.active !== false,
		createdAt: value.createdAt || row.createdAt || null,
	};
}

function hasGift(ann) {
	return ann && (ann.giftCoin > 0 || ann.giftLootbox > 0);
}

async function listAnnouncements(DataBase) {
	if (!DataBase?.ZiData) return [];
	const rows = await DataBase.ZiData.find({ type: ANNOUNCEMENT_TYPE });
	return (rows || [])
		.map(parseAnnouncement)
		.filter(Boolean)
		.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

// Thông báo đang bật, có quà, và người chơi chưa nhận.
async function listUnclaimedAnnouncements(DataBase, userDB) {
	const claimed = new Set((Array.isArray(userDB?.claimedEvents) ? userDB.claimedEvents : []).map(String));
	const all = await listAnnouncements(DataBase);
	return all.filter((ann) => ann.active && hasGift(ann) && !claimed.has(String(ann.id)));
}

// Thông báo đang bật mới nhất (kể cả không quà) để hiện dòng nhắc ở daily.
async function latestActiveAnnouncement(DataBase, userDB) {
	const claimed = new Set((Array.isArray(userDB?.claimedEvents) ? userDB.claimedEvents : []).map(String));
	const all = await listAnnouncements(DataBase);
	return all.find((ann) => ann.active && !(hasGift(ann) && claimed.has(String(ann.id)))) || null;
}

// Nhận quà sự kiện: update có điều kiện claimedEvents chưa chứa id.
// Bấm hai lần / hai thiết bị cùng lúc cũng chỉ cộng quà một lần vì
// lần ghi thứ hai không còn khớp điều kiện $ne.
async function claimAnnouncementGift(DataBase, userId, announcementId) {
	const row = await DataBase.ZiData.findOne({ type: ANNOUNCEMENT_TYPE, key: announcementId });
	const ann = parseAnnouncement(row);
	if (!ann) return { ok: false, reason: "not_found" };
	if (!ann.active) return { ok: false, reason: "inactive", announcement: ann };
	if (!hasGift(ann)) return { ok: false, reason: "no_gift", announcement: ann };

	// Đảm bảo hồ sơ tồn tại trước (upsert theo userID) để bước nhận có
	// điều kiện bên dưới không cần upsert — tránh tạo document trùng khi
	// điều kiện không khớp vì đã nhận rồi. coin 1000 khi tạo mới là quà
	// khởi đầu nên kèm starterGranted chống tặng đôi.
	await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId },
		{ $setOnInsert: { userID: userId, level: 1, xp: 1, coin: 1000, starterGranted: true, claimedEvents: [] } },
		{ new: true, upsert: true },
	);

	const inc = {};
	if (ann.giftCoin > 0) inc.coin = ann.giftCoin;
	if (ann.giftLootbox > 0) inc.lootboxes = ann.giftLootbox;

	let updated = null;
	try {
		updated = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId, claimedEvents: { $ne: String(ann.id) } },
			{ $inc: inc, $addToSet: { claimedEvents: String(ann.id) } },
			{ new: true },
		);
	} catch (error) {
		console.error("Announcement gift grant error:", error);
	}
	if (!updated) {
		// Chỉ báo already_claimed khi đọc lại thấy cờ; chưa có cờ là
		// lỗi ghi tạm thời, để người chơi bấm nhận lại được.
		const fresh = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
		const hasFlag =
			Array.isArray(fresh?.claimedEvents) && fresh.claimedEvents.map(String).includes(String(ann.id));
		return { ok: false, reason: hasFlag ? "already_claimed" : "grant_pending", announcement: ann };
	}
	return { ok: true, announcement: ann, user: updated };
}

module.exports = {
	ANNOUNCEMENT_TYPE,
	parseAnnouncement,
	hasGift,
	listAnnouncements,
	listUnclaimedAnnouncements,
	latestActiveAnnouncement,
	claimAnnouncementGift,
};
