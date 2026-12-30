// Cosmicstar v3.0 đợt 4: vũ khí battle tự sáng tác, chỉ mở từ hộp quà
// hoặc đổi mảnh — cố ý không bán bằng Star để tránh pay-to-win.
// Trần cộng sức mạnh +6% (bậc 2/4/6%): với phí battle 150, thưởng thắng
// giữ nguyên (tối đa 225, thua hoàn 30) và đối thủ ghép xứng tầm sức đội
// (xem utils/battleTeam.js), EV battle ở trần vũ khí ≈ 142,5 < 150.
// Trần +10% sẽ đẩy EV lên ~156 > phí nên không dùng.
// Mở hộp: mỗi hộp 5% ra vũ khí (bậc theo trọng số 70/25/5), không ra vũ
// khí thì 15% ra 1 mảnh; 10 mảnh đổi 1 vũ khí ngẫu nhiên trong cs doihinh.
// Vũ khí đã sở hữu mà quay trùng thì quy thành +3 mảnh, không nhân đôi.
const { normalizeName } = require("./speciesInfo.js");
const { ensureUser } = require("./shopCore.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");

const WEAPON_TIERS = {
	thuong: { label: "Thường", bonus: 0.02, weight: 70 },
	hiem: { label: "Hiếm", bonus: 0.04, weight: 25 },
	huyen_thoai: { label: "Huyền thoại", bonus: 0.06, weight: 5 },
};

const WEAPONS = [
	{ code: "kiem_sao_bang", name: "Kiếm Sao Băng", emoji: "☄️", tier: "thuong" },
	{ code: "khien_trang", name: "Khiên Trăng", emoji: "🌙", tier: "thuong" },
	{ code: "cung_ngan_ha", name: "Cung Ngân Hà", emoji: "🏹", tier: "thuong" },
	{ code: "bua_thien_thach", name: "Búa Thiên Thạch", emoji: "🔨", tier: "hiem" },
	{ code: "truong_anh_sao", name: "Trượng Ánh Sao", emoji: "🪄", tier: "hiem" },
	{ code: "kiem_orion", name: "Kiếm Orion", emoji: "⚔️", tier: "huyen_thoai" },
	{ code: "thuong_cuc_quang", name: "Thương Cực Quang", emoji: "🌠", tier: "huyen_thoai" },
];

const MAX_WEAPON_BONUS = 0.06;
const WEAPON_DROP_CHANCE = 0.05;
const SHARD_DROP_CHANCE = 0.15;
const SHARDS_PER_WEAPON = 10;
const DUPLICATE_SHARDS = 3;

function getWeapon(code) {
	return WEAPONS.find((w) => w.code === code) || null;
}

function weaponBonusOf(weapon) {
	if (!weapon) return 0;
	return Math.min(WEAPON_TIERS[weapon.tier]?.bonus || 0, MAX_WEAPON_BONUS);
}

function ownedWeapons(userDB) {
	const list = userDB?.inventory?.weapons;
	return Array.isArray(list) ? list.filter((code) => getWeapon(code)) : [];
}

// Vũ khí đang đeo chỉ tính khi thật sự sở hữu; trần MAX_WEAPON_BONUS.
function equippedWeapon(userDB) {
	const weapon = getWeapon(userDB?.equippedWeapon);
	if (!weapon || !ownedWeapons(userDB).includes(weapon.code)) return null;
	return weapon;
}

function equippedBonus(userDB) {
	return weaponBonusOf(equippedWeapon(userDB));
}

function findWeapon(query) {
	const q = normalizeName(query);
	if (!q) return null;
	return (
		WEAPONS.find((w) => normalizeName(w.code) === q || normalizeName(w.name) === q) ||
		WEAPONS.find((w) => normalizeName(w.name).includes(q)) ||
		null
	);
}

// Quay 1 vũ khí ngẫu nhiên theo trọng số bậc, đều trong bậc.
function rollWeapon(rng = Math.random) {
	const totalWeight = Object.values(WEAPON_TIERS).reduce((sum, t) => sum + t.weight, 0);
	let roll = rng() * totalWeight;
	let tier = "thuong";
	for (const [name, meta] of Object.entries(WEAPON_TIERS)) {
		roll -= meta.weight;
		if (roll < 0) {
			tier = name;
			break;
		}
	}
	const pool = WEAPONS.filter((w) => w.tier === tier);
	return pool[Math.floor(rng() * pool.length)];
}

// Trao thưởng vũ khí/mảnh cho `count` hộp vừa mở (hộp đã trừ có điều kiện
// ở lootbox.js trước khi gọi, nên mỗi hộp chỉ trao đúng một lần).
// Trả { weapons: [weapon...] mới nhận, shards: số mảnh cộng thêm,
//       duplicates: [weapon...] quay trùng đã quy thành mảnh }.
async function grantWeaponDrops(DataBase, userId, count, rng = Math.random) {
	const result = { weapons: [], shards: 0, duplicates: [] };
	const boxes = Math.max(0, Math.floor(count || 0));
	if (!boxes || !DataBase?.ZiUser) return result;

	// Khóa theo user để đọc-sở-hữu + ghi gom một update không chen với
	// lần mở hộp/đổi mảnh khác trong cùng tiến trình.
	return withLocks([userLockKey(userId)], async () => {
		// Ensure hồ sơ đầy đủ (kèm quà khởi đầu) trước, không upsert
		// hồ sơ trống ở bước trao thưởng.
		const ensured = await ensureUser(DataBase, userId).catch(() => null);
		const userDB = ensured || (await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null));
		if (!userDB) return { ...result, failed: true };

		const owned = new Set(ownedWeapons(userDB));
		const rawWeapons = Array.isArray(userDB.inventory?.weapons) ? userDB.inventory.weapons.map(String) : [];
		const newWeapons = [];
		const duplicates = [];
		let shards = 0;

		for (let i = 0; i < boxes; i++) {
			if (rng() < WEAPON_DROP_CHANCE) {
				const weapon = rollWeapon(rng);
				if (owned.has(weapon.code)) {
					duplicates.push(weapon);
					shards += DUPLICATE_SHARDS;
				} else {
					owned.add(weapon.code);
					newWeapons.push(weapon);
				}
			} else if (rng() < SHARD_DROP_CHANCE) {
				shards += 1;
			}
		}

		if (!newWeapons.length && !shards) return result;

		// Gom vũ khí mới + mảnh vào MỘT update và kiểm kết quả: trước
		// đây $addToSet từng món + $inc mảnh riêng, update trượt vẫn
		// báo nhận vũ khí/mảnh như đã ghi.
		const update = {};
		if (newWeapons.length) {
			update.$set = { "inventory.weapons": [...rawWeapons, ...newWeapons.map((w) => w.code)] };
		}
		if (shards > 0) update.$inc = { weaponShards: shards };
		let updated = null;
		try {
			updated = await DataBase.ZiUser.findOneAndUpdate({ userID: userId }, update, { new: true });
		} catch (error) {
			console.error("grantWeaponDrops update error:", error);
		}
		if (!updated) return { weapons: [], shards: 0, duplicates: [], failed: true };
		return { weapons: newWeapons, shards, duplicates };
	});
}

// Đổi 10 mảnh lấy 1 vũ khí ngẫu nhiên, nguyên tử theo điều kiện DB:
// - Chưa sở hữu: trừ 10 mảnh + $addToSet trong một update có điều kiện
//   weaponShards >= 10 và inventory.weapons chưa chứa mã.
// - Đã sở hữu (quay trùng): trừ ròng 10-3=7 mảnh với điều kiện đã chứa mã.
// Bấm đôi/đổi song song không nhân đôi vũ khí và không mất phần hoàn mảnh.
async function exchangeShards(DataBase, userId, rng = Math.random) {
	const weapon = rollWeapon(rng);
	const fresh = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, weaponShards: { $gte: SHARDS_PER_WEAPON }, "inventory.weapons": { $ne: weapon.code } },
		{ $inc: { weaponShards: -SHARDS_PER_WEAPON }, $addToSet: { "inventory.weapons": weapon.code } },
		{ new: true },
	);
	if (fresh) return { ok: true, weapon, duplicate: false, user: fresh };

	const duplicate = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, weaponShards: { $gte: SHARDS_PER_WEAPON }, "inventory.weapons": weapon.code },
		{ $inc: { weaponShards: -(SHARDS_PER_WEAPON - DUPLICATE_SHARDS) } },
		{ new: true },
	);
	if (duplicate) {
		return { ok: true, weapon, duplicate: true, refundedShards: DUPLICATE_SHARDS, user: duplicate };
	}

	const current = await DataBase.ZiUser.findOne({ userID: userId });
	return { ok: false, reason: "insufficient_shards", shards: current?.weaponShards || 0 };
}

async function equipWeapon(DataBase, userId, code) {
	const weapon = getWeapon(code);
	if (!weapon) return { ok: false, reason: "not_found" };
	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, "inventory.weapons": weapon.code },
		{ $set: { equippedWeapon: weapon.code } },
		{ new: true },
	);
	if (!updated) return { ok: false, reason: "not_owned", weapon };
	return { ok: true, weapon, user: updated };
}

function weaponLabel(weapon) {
	if (!weapon) return "—";
	const tier = WEAPON_TIERS[weapon.tier];
	return `${weapon.emoji} **${weapon.name}** (${tier.label}, +${Math.round(weaponBonusOf(weapon) * 100)}% sức mạnh đội)`;
}

module.exports = {
	WEAPON_TIERS,
	WEAPONS,
	MAX_WEAPON_BONUS,
	WEAPON_DROP_CHANCE,
	SHARD_DROP_CHANCE,
	SHARDS_PER_WEAPON,
	DUPLICATE_SHARDS,
	getWeapon,
	weaponBonusOf,
	ownedWeapons,
	equippedWeapon,
	equippedBonus,
	findWeapon,
	rollWeapon,
	grantWeaponDrops,
	exchangeShards,
	equipWeapon,
	weaponLabel,
};
