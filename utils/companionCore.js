// Cosmicstar v3.0 đợt 3: thú cưng đồng hành có tên riêng (nguyên bản).
// Chọn 1 loài đang có trong vườn làm bạn đồng hành, đặt tên, cho ăn/chơi
// để tăng điểm thân thiết và mở câu thoại theo mốc. Thuần xã hội/trang trí:
// KHÔNG cộng sức mạnh battle, KHÔNG tăng tỉ lệ hunt.
//
// Lưu ở ZiUser.companion (json): { speciesKey, name, affection, adoptedAt,
// lastFedAt, lastPlayedAt }. speciesKey = khóa vườn thú "rarity_name"
// (vd "common_cat") khớp huntStats nên kiểm tra sở hữu rất thẳng.
const animals = require("../data/animals.json");
const { RARITY_ORDER } = require("./gameEmbed.js");
const { findSpecies, speciesOwnership } = require("./speciesInfo.js");

const FEED_COST = 50; // Star mỗi lần cho ăn (hố tiêu tiền nhỏ)
const FEED_COOLDOWN_MS = 60 * 60 * 1000; // 1 giờ
const PLAY_COOLDOWN_MS = 60 * 60 * 1000; // 1 giờ, miễn phí
const FEED_AFFECTION = 3;
const PLAY_AFFECTION = 2;
const MAX_NAME_LENGTH = 24;

// Mốc thân thiết + câu thoại tự viết (không lấy từ bot nào khác).
const AFFECTION_TIERS = [
	{ at: 0, label: "Mới quen", line: "Còn hơi lạ nhà, thỉnh thoảng vẫn ngó quanh vườn sao." },
	{ at: 10, label: "Thân quen", line: "Nghe tiếng bước chân là chạy ra đón rồi." },
	{ at: 30, label: "Bạn thân", line: "Hay dụi đầu vào tay, đòi vuốt ve mỗi tối." },
	{ at: 60, label: "Tri kỷ", line: "Chỉ cần nhìn nhau là hiểu ý, khỏi cần nói." },
	{ at: 100, label: "Không rời nửa bước", line: "Đi đâu cũng lẽo đẽo theo sau, như một ngôi sao nhỏ hộ mệnh." },
];

function parseCompanion(raw) {
	if (!raw) return null;
	let value = raw;
	if (typeof value === "string") {
		try {
			value = JSON.parse(value);
		} catch {
			return null;
		}
	}
	if (!value || typeof value !== "object" || !value.speciesKey) return null;
	return {
		speciesKey: String(value.speciesKey),
		name: String(value.name || ""),
		affection: Math.max(0, Math.floor(value.affection || 0)),
		adoptedAt: value.adoptedAt || null,
		lastFedAt: value.lastFedAt || null,
		lastPlayedAt: value.lastPlayedAt || null,
	};
}

// "common_chuot_dong" -> { rarity, animal } hoặc null nếu loài không còn
// trong danh mục (dữ liệu cũ).
function speciesFromKey(speciesKey) {
	const key = String(speciesKey || "");
	const idx = key.indexOf("_");
	if (idx <= 0) return null;
	const rarity = key.slice(0, idx);
	const name = key.slice(idx + 1);
	if (!RARITY_ORDER.includes(rarity) || !Array.isArray(animals[rarity])) return null;
	const animal = animals[rarity].find((a) => a.name === name);
	return animal ? { rarity, animal, speciesKey: key } : null;
}

function speciesKeyOf(rarity, animalName) {
	return `${rarity}_${animalName}`;
}

// Lọc tên riêng: bỏ ký tự điều khiển, vô hiệu mention (@everyone, <@id>),
// bỏ backtick để không phá embed, gộp khoảng trắng, tối đa 24 ký tự.
function sanitizeCompanionName(raw) {
	const cleaned = String(raw || "")
		.replace(/<@[!&]?\d+>/g, "")
		.replace(/[\u0000-\u001f\u007f]/g, " ")
		.replace(/@/g, "＠")
		.replace(/`/g, "")
		.replace(/\s+/g, " ")
		.trim();
	const chars = [...cleaned].slice(0, MAX_NAME_LENGTH).join("").trim();
	return chars || null;
}

function affectionTier(affection) {
	const value = Math.max(0, Math.floor(affection || 0));
	let current = AFFECTION_TIERS[0];
	let next = null;
	for (const tier of AFFECTION_TIERS) {
		if (value >= tier.at) current = tier;
		else if (!next) next = tier;
	}
	return { current, next, affection: value };
}

// Trạng thái bạn đồng hành của một hồ sơ:
// - none: chưa chọn
// - active: loài vẫn còn trong vườn (count >= 1)
// - left: loài đã bán/đổi/tặng hết (count = 0) — thú "rời vườn", chọn lại được
function companionStatus(userDB) {
	const companion = parseCompanion(userDB?.companion);
	if (!companion) return { state: "none", companion: null, species: null, count: 0 };
	const species = speciesFromKey(companion.speciesKey);
	if (!species) return { state: "left", companion, species: null, count: 0 };
	const { count, shinyCount } = speciesOwnership(userDB, species.rarity, species.animal.name);
	return {
		state: count >= 1 ? "active" : "left",
		companion,
		species,
		count,
		shinyCount,
		tier: affectionTier(companion.affection),
	};
}

// Các loài đang sở hữu, bậc cao trước, để dựng menu chọn (tối đa 25 mục).
function ownedSpecies(userDB, limit = 25) {
	const rows = [];
	for (const [key, data] of Object.entries(userDB?.huntStats || {})) {
		if (!data || !(data.count > 0)) continue;
		const species = speciesFromKey(key);
		if (!species) continue;
		rows.push({ ...species, count: data.count, shinyCount: Math.min(data.count, data.shinyCount || 0) });
	}
	rows.sort(
		(a, b) =>
			RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity) || b.count - a.count || a.animal.name.localeCompare(b.animal.name),
	);
	return rows.slice(0, limit);
}

// Điều kiện "companion hiện tại vẫn là cái mình vừa đọc" để hai lệnh chọn
// thú song song không ghi đè nhau âm thầm.
function currentCompanionFilter(existing) {
	if (existing) return { "companion.speciesKey": existing.speciesKey };
	return { $or: [{ companion: null }, { companion: { $exists: false } }] };
}

// Chọn/đổi bạn đồng hành. Đổi sang loài khác khi đã có thân thiết > 0 thì
// phải xác nhận trước (forceReset) vì thân thiết sẽ về 0 — chọn reset cho
// rõ ràng, tránh "cày" thân thiết rồi chuyển sang loài hiếm để khoe.
// options.expectedExisting = { speciesKey, affection } snapshot lúc bấm
// nút xác nhận: hiện tại lệch snapshot thì confirm_stale, không reset.
// reason: no_user | species_not_found | not_owned | bad_name |
//         needs_confirm_reset | confirm_stale | race
async function chooseCompanion(DataBase, userId, speciesQuery, rawName, now = new Date(), options = {}) {
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) return { ok: false, reason: "no_user" };

	const byKey = speciesFromKey(speciesQuery);
	const found = byKey || findSpecies(speciesQuery).found;
	if (!found) {
		return { ok: false, reason: "species_not_found", suggestions: findSpecies(speciesQuery).suggestions };
	}
	const speciesKey = speciesKeyOf(found.rarity, found.animal.name);
	const { count } = speciesOwnership(userDB, found.rarity, found.animal.name);
	if (count < 1) return { ok: false, reason: "not_owned", species: found, speciesKey };

	const existing = parseCompanion(userDB.companion);
	const name = sanitizeCompanionName(rawName) || sanitizeCompanionName(found.animal.displayName || found.animal.name);
	if (!name) return { ok: false, reason: "bad_name" };

	// Snapshot xác nhận đổi loài: bạn đồng hành hiện tại phải đúng loài
	// cũ + thân thiết cũ đã xác nhận, lệch là nút cũ -> xác nhận lại.
	const expected = options.expectedExisting;
	if (
		expected &&
		(!existing || existing.speciesKey !== expected.speciesKey || existing.affection !== Math.floor(expected.affection || 0))
	) {
		return { ok: false, reason: "confirm_stale", existing, species: found, speciesKey, name };
	}

	// Chọn lại đúng loài đang đồng hành = chỉ đổi tên, giữ thân thiết.
	// Vẫn kèm điều kiện còn sở hữu loài (count >= 1) ngay tại gốc: loài
	// đã rời vườn thì không đổi tên qua đường này được.
	if (existing && existing.speciesKey === speciesKey) {
		const updated = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId, "companion.speciesKey": speciesKey, [`huntStats.${speciesKey}.count`]: { $gte: 1 } },
			{ $set: { "companion.name": name } },
			{ new: true },
		);
		if (!updated) return { ok: false, reason: "race" };
		return { ok: true, renamedOnly: true, species: found, speciesKey, companion: parseCompanion(updated.companion), user: updated };
	}

	if (existing && existing.affection > 0 && !options.forceReset) {
		return { ok: false, reason: "needs_confirm_reset", existing, species: found, speciesKey, name };
	}

	const companion = {
		speciesKey,
		name,
		affection: 0,
		adoptedAt: now.toISOString(),
		lastFedAt: null,
		lastPlayedAt: null,
	};
	// Điều kiện count >= 1 ngay tại gốc: loài vừa bị bán hết giữa chừng
	// thì không nhận nuôi được con thú không còn trong vườn.
	const updateFilter = {
		userID: userId,
		[`huntStats.${speciesKey}.count`]: { $gte: 1 },
		...currentCompanionFilter(existing),
	};
	// Khóa luôn thân thiết snapshot vào filter để race giữa lúc đọc và
	// lúc ghi cũng không reset nhầm mức thân thiết mới.
	if (expected) updateFilter["companion.affection"] = Math.floor(expected.affection || 0);
	const updated = await DataBase.ZiUser.findOneAndUpdate(updateFilter, { $set: { companion } }, { new: true });
	if (!updated) return { ok: false, reason: expected ? "confirm_stale" : "race", existing, species: found, speciesKey, name };
	return { ok: true, renamedOnly: false, species: found, speciesKey, companion, user: updated };
}

async function renameCompanion(DataBase, userId, rawName) {
	const name = sanitizeCompanionName(rawName);
	if (!name) return { ok: false, reason: "bad_name" };
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	const status = companionStatus(userDB);
	if (status.state === "none") return { ok: false, reason: "no_companion" };
	// Thú đã rời vườn (count = 0) thì không đổi tên được nữa.
	if (status.state === "left") return { ok: false, reason: "left_garden", status };
	const speciesKey = status.companion.speciesKey;
	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, "companion.speciesKey": speciesKey, [`huntStats.${speciesKey}.count`]: { $gte: 1 } },
		{ $set: { "companion.name": name } },
		{ new: true },
	);
	if (!updated) {
		const freshStatus = companionStatus(await DataBase.ZiUser.findOne({ userID: userId }));
		if (freshStatus.state === "left") return { ok: false, reason: "left_garden", status: freshStatus };
		if (freshStatus.state === "none") return { ok: false, reason: "no_companion" };
		return { ok: false, reason: "race" };
	}
	return { ok: true, name, companion: parseCompanion(updated.companion), user: updated };
}

async function releaseCompanion(DataBase, userId) {
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	const status = companionStatus(userDB);
	if (status.state === "none") return { ok: false, reason: "no_companion" };
	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, "companion.speciesKey": status.companion.speciesKey },
		{ $set: { companion: null } },
		{ new: true },
	);
	if (!updated) return { ok: false, reason: "race" };
	return { ok: true, released: status.companion, species: status.species, user: updated };
}

// Cho ăn / chơi cùng dùng chung một đường ghi có điều kiện:
// số dư (nếu tốn Star) + loài còn trong vườn + đúng loài đồng hành +
// cooldown đã qua — tất cả trong MỘT findOneAndUpdate nên bấm đôi hay
// hai thiết bị cùng lúc cũng chỉ tính một lần.
async function careCompanion(DataBase, userId, kind, now = new Date()) {
	const isFeed = kind === "feed";
	const cost = isFeed ? FEED_COST : 0;
	const cooldownMs = isFeed ? FEED_COOLDOWN_MS : PLAY_COOLDOWN_MS;
	const gain = isFeed ? FEED_AFFECTION : PLAY_AFFECTION;
	const timeField = isFeed ? "lastFedAt" : "lastPlayedAt";

	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) return { ok: false, reason: "no_user" };
	const status = companionStatus(userDB);
	if (status.state === "none") return { ok: false, reason: "no_companion" };
	if (status.state === "left") return { ok: false, reason: "left_garden", status };

	const lastAt = status.companion[timeField] ? new Date(status.companion[timeField]).getTime() : 0;
	if (lastAt && now.getTime() - lastAt < cooldownMs) {
		// Clamp: mốc thời gian ở tương lai (lệch đồng hồ) không báo chờ quá cooldown.
		return { ok: false, reason: "cooldown", waitMs: Math.min(cooldownMs, cooldownMs - (now.getTime() - lastAt)), status };
	}
	if (cost && (userDB.coin || 0) < cost) {
		return { ok: false, reason: "insufficient_coin", need: cost, have: userDB.coin || 0, status };
	}

	const speciesKey = status.companion.speciesKey;
	const filter = {
		userID: userId,
		"companion.speciesKey": speciesKey,
		[`huntStats.${speciesKey}.count`]: { $gte: 1 },
		$or: [
			{ [`companion.${timeField}`]: { $lte: new Date(now.getTime() - cooldownMs).toISOString() } },
			{ [`companion.${timeField}`]: null },
			{ [`companion.${timeField}`]: { $exists: false } },
		],
	};
	if (cost) filter.coin = { $gte: cost };

	const inc = { "companion.affection": gain };
	if (cost) inc.coin = -cost;
	const updated = await DataBase.ZiUser.findOneAndUpdate(
		filter,
		{ $inc: inc, $set: { [`companion.${timeField}`]: now.toISOString() } },
		{ new: true },
	);
	if (!updated) {
		// Đọc lại để báo đúng lý do (vừa bấm ở thiết bị khác / hết Star...).
		const fresh = await DataBase.ZiUser.findOne({ userID: userId });
		const freshStatus = companionStatus(fresh);
		if (freshStatus.state !== "active") return { ok: false, reason: freshStatus.state === "left" ? "left_garden" : "no_companion", status: freshStatus };
		// Bạn đồng hành vừa bị đổi sang loài khác: cooldown/số dư của thú
		// mới không phải nguyên nhân nút này trượt — báo dữ liệu đã đổi.
		if (freshStatus.companion.speciesKey !== speciesKey) return { ok: false, reason: "race", status: freshStatus };
		const freshLast = freshStatus.companion[timeField] ? new Date(freshStatus.companion[timeField]).getTime() : 0;
		if (freshLast && now.getTime() - freshLast < cooldownMs) {
			return {
				ok: false,
				reason: "cooldown",
				waitMs: Math.min(cooldownMs, cooldownMs - (now.getTime() - freshLast)),
				status: freshStatus,
			};
		}
		if (cost && (fresh.coin || 0) < cost) return { ok: false, reason: "insufficient_coin", need: cost, have: fresh.coin || 0, status: freshStatus };
		return { ok: false, reason: "race", status: freshStatus };
	}

	const companion = parseCompanion(updated.companion);
	const before = affectionTier(status.companion.affection);
	const after = affectionTier(companion.affection);
	return {
		ok: true,
		kind,
		cost,
		gain,
		companion,
		species: status.species,
		tier: after,
		tierUp: after.current.at > before.current.at ? after.current : null,
		coin: updated.coin,
		user: updated,
	};
}

const feedCompanion = (DataBase, userId, now) => careCompanion(DataBase, userId, "feed", now);
const playCompanion = (DataBase, userId, now) => careCompanion(DataBase, userId, "play", now);

// Dòng hiện trong hồ sơ: "Mít · 🐱 Mèo (Thường) · thân thiết 42 (Bạn thân)".
function companionProfileLine(userDB) {
	const status = companionStatus(userDB);
	if (status.state === "none") return null;
	const { companion, species } = status;
	const speciesLabel = species ? `${species.animal.emoji || "🐾"} ${species.animal.displayName || species.animal.name}` : "loài lạ";
	if (status.state === "left") return `**${companion.name}** · ${speciesLabel} · đã rời vườn 🌙`;
	const tier = affectionTier(companion.affection);
	return `**${companion.name}** · ${speciesLabel} · thân thiết **${tier.affection}** (${tier.current.label})`;
}

module.exports = {
	FEED_COST,
	FEED_COOLDOWN_MS,
	PLAY_COOLDOWN_MS,
	FEED_AFFECTION,
	PLAY_AFFECTION,
	MAX_NAME_LENGTH,
	AFFECTION_TIERS,
	parseCompanion,
	speciesFromKey,
	speciesKeyOf,
	sanitizeCompanionName,
	affectionTier,
	companionStatus,
	ownedSpecies,
	chooseCompanion,
	renameCompanion,
	releaseCompanion,
	feedCompanion,
	playCompanion,
	companionProfileLine,
};
