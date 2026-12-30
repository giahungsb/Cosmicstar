// Cosmicstar v3.0 đợt 4: đội battle tự chọn (tối đa 3 loài) + mô phỏng
// battle PvE dùng chung cho battle.js và cs doihinh.
//
// Cân bằng: phí 150 Star, thắng nhận floor(150*(1,1+0,25*min(tỉ lệ,1,6)))
// (tối đa 225), thua hoàn 30 — giữ nguyên như trước. Điểm mới là đối thủ
// được ghép xứng tầm: sức mạnh hiệu dụng của máy = sức mạnh đội người chơi
// (chưa tính vũ khí) x hệ số ngẫu nhiên 0,9-1,1, thay vì đội máy theo cấp
// như trước (đội mạnh thắng gần như 100% = farm lãi ~225/trận). Với dao
// động sức mạnh +-20% hai phía, EV theo vũ khí đang đeo:
//   không vũ khí ~119,6 · +2% ~127,5 · +4% ~135,1 · +6% ~142,5 (< phí 150)
// Đội máy hiển thị vẫn là 3-5 thú theo cấp cho có hình ảnh; con số sức
// mạnh máy là sức mạnh hiệu dụng sau ghép xứng tầm.
const animals = require("../data/animals.json");
const { equippedWeapon, equippedBonus } = require("./weapons.js");

const BATTLE_ENTRY_COST = 150;
const MAX_TEAM_SPECIES = 3;
const RARITY_POWER = { common: 1.0, uncommon: 1.5, rare: 2.5, epic: 4.0, legendary: 7.0, mythical: 12.0 };
const AUTO_RARITY_ORDER = ["mythical", "legendary", "epic", "rare", "uncommon", "common"];

function animalPower(animal, rarity, count = 1) {
	return (animal?.value || 0) * (RARITY_POWER[rarity] || 1) * count;
}

function teamPower(team) {
	return (team || []).reduce((sum, entry) => sum + animalPower(entry, entry.rarity, entry.count || 1), 0);
}

// Mọi loài thường đang sở hữu, mạnh trước. Thú mùa không vào đội battle.
function ownedSpecies(userDB) {
	const rows = [];
	for (const [key, data] of Object.entries(userDB?.huntStats || {})) {
		if (!data?.count || data.count <= 0) continue;
		const cut = key.indexOf("_");
		if (cut <= 0) continue;
		const rarity = key.slice(0, cut);
		const name = key.slice(cut + 1);
		const animal = Array.isArray(animals[rarity]) ? animals[rarity].find((a) => a.name === name) : null;
		if (!animal) continue;
		const count = Math.min(data.count, 3);
		rows.push({ key, rarity, animal, owned: data.count, count, power: animalPower(animal, rarity, count) });
	}
	return rows.sort((a, b) => b.power - a.power);
}

function teamEntry(row) {
	return { ...row.animal, rarity: row.rarity, count: row.count, key: row.key };
}

// Đội tự xếp mạnh nhất như bản cũ: tối đa 5 loài, mỗi loài tối đa 3 con,
// ưu tiên bậc hiếm trước.
function buildAutoTeam(userDB) {
	const owned = ownedSpecies(userDB);
	const team = [];
	for (const rarity of AUTO_RARITY_ORDER) {
		for (const row of owned.filter((r) => r.rarity === rarity)) {
			team.push(teamEntry(row));
			if (team.length >= 5) return team;
		}
	}
	return team;
}

// Đội đã chọn trong battleTeam (mảng khóa "rarity_name", tối đa 3 loài).
// Chỉ hợp lệ khi còn sở hữu đủ mọi loài đã chọn; thiếu một loài (đã bán/
// tặng/traodoi) thì trả null để battle tự xếp đội mạnh nhất.
function buildChosenTeam(userDB) {
	const keys = Array.isArray(userDB?.battleTeam) ? [...new Set(userDB.battleTeam.map(String))] : [];
	if (!keys.length || keys.length > MAX_TEAM_SPECIES) return null;
	const owned = new Map(ownedSpecies(userDB).map((row) => [row.key, row]));
	const team = [];
	for (const key of keys) {
		const row = owned.get(key);
		if (!row) return null;
		team.push(teamEntry(row));
	}
	return team;
}

function resolveTeam(userDB) {
	const chosen = buildChosenTeam(userDB);
	if (chosen) return { team: chosen, source: "chosen" };
	return { team: buildAutoTeam(userDB), source: "auto" };
}

function selectAIAnimalRarity(userLevel, rng) {
	const levelBonus = Math.min(userLevel * 0.01, 0.3);
	const adjustedChances = {
		common: Math.max(0.4 - levelBonus, 0.1),
		uncommon: Math.max(0.3 - levelBonus * 0.5, 0.2),
		rare: Math.min(0.2 + levelBonus * 0.5, 0.4),
		epic: Math.min(0.08 + levelBonus * 0.8, 0.2),
		legendary: Math.min(0.02 + levelBonus, 0.1),
	};
	const rand = rng();
	let cumulative = 0;
	for (const [rarity, chance] of Object.entries(adjustedChances)) {
		cumulative += chance;
		if (rand <= cumulative) return rarity;
	}
	return "common";
}

function generateAIOpponent(userLevel, rng = Math.random) {
	const team = [];
	const teamSize = Math.min(3 + Math.floor(userLevel / 20), 5);
	for (let i = 0; i < teamSize; i++) {
		const rarity = selectAIAnimalRarity(userLevel, rng);
		const pool = animals[rarity];
		const selected = pool[Math.floor(rng() * pool.length)];
		team.push({ ...selected, rarity, count: 1 });
	}
	return team;
}

// EV thưởng battle theo % vũ khí, tính bằng tích phân số trên đúng công
// thức simulateBattle (hệ số ghép 0,9-1,1, dao động 0,8-1,2 hai phía).
function battleExpectedValue(weaponBonus = 0) {
	const steps = 120;
	const matchSteps = 20;
	let sum = 0;
	for (let i = 0; i < steps; i++) {
		const userRoll = 0.8 + (0.4 * (i + 0.5)) / steps;
		for (let j = 0; j < steps; j++) {
			const aiRoll = 0.8 + (0.4 * (j + 0.5)) / steps;
			for (let k = 0; k < matchSteps; k++) {
				const matchFactor = 0.9 + (0.2 * (k + 0.5)) / matchSteps;
				const ratio = ((1 + weaponBonus) * userRoll) / (matchFactor * aiRoll);
				sum += ratio > 1 ? Math.floor(BATTLE_ENTRY_COST * (1.1 + 0.25 * Math.min(ratio, 1.6))) : 30;
			}
		}
	}
	return sum / (steps * steps * matchSteps);
}

function simulateBattle(userDB, rng = Math.random) {
	const { team: userTeam, source } = resolveTeam(userDB);
	const aiTeam = generateAIOpponent(userDB?.level || 1, rng);
	const rawPower = teamPower(userTeam);
	const weapon = equippedWeapon(userDB);
	const bonus = equippedBonus(userDB);
	const userPower = rawPower * (1 + bonus);
	// Ghép xứng tầm theo sức mạnh gốc (chưa vũ khí) để vũ khí vẫn có giá
	// trị nhưng đội mạnh không thắng chắc chắn.
	const aiPower = rawPower * (0.9 + rng() * 0.2);

	const userRoll = userPower * (0.8 + rng() * 0.4);
	const aiRoll = aiPower * (0.8 + rng() * 0.4);
	const victory = userRoll > aiRoll;
	const powerRatio = aiRoll > 0 ? userRoll / aiRoll : 1;
	const baseXP = 50;

	if (victory) {
		const winMultiplier = Math.min(powerRatio, 1.6);
		return {
			victory: true,
			zigoldReward: Math.floor(BATTLE_ENTRY_COST * (1.1 + winMultiplier * 0.25)),
			xpReward: Math.floor(baseXP * (1.2 + winMultiplier * 0.3)),
			userTeam,
			aiTeam,
			teamSource: source,
			weapon,
			weaponBonus: bonus,
			userPower: Math.floor(userRoll),
			aiPower: Math.floor(aiRoll),
			battleCost: BATTLE_ENTRY_COST,
		};
	}
	return {
		victory: false,
		zigoldReward: Math.floor(BATTLE_ENTRY_COST * 0.2),
		xpReward: Math.floor(baseXP * 0.5),
		userTeam,
		aiTeam,
		teamSource: source,
		weapon,
		weaponBonus: bonus,
		userPower: Math.floor(userRoll),
		aiPower: Math.floor(aiRoll),
		battleCost: BATTLE_ENTRY_COST,
	};
}

// Lưu đội đã chọn: kiểm tra sở hữu ngay trước khi ghi; ghi $set battleTeam.
// Quá 3 loài thì từ chối rõ ràng (không cắt im lặng), hồ sơ chưa tồn tại
// thì báo no_user (không upsert hồ sơ trống), update trượt báo thất bại.
async function saveTeam(DataBase, userId, keys) {
	const unique = [...new Set((keys || []).map(String))];
	if (unique.length > MAX_TEAM_SPECIES) return { ok: false, reason: "too_many", max: MAX_TEAM_SPECIES };
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) return { ok: false, reason: "no_user" };
	const owned = new Set(ownedSpecies(userDB).map((row) => row.key));
	const invalid = unique.filter((key) => !owned.has(key));
	if (invalid.length) return { ok: false, reason: "not_owned", invalid };
	const updated = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId },
		{ $set: { battleTeam: unique } },
		{ new: true },
	);
	if (!updated) return { ok: false, reason: "update_failed" };
	return { ok: true, keys: unique, user: updated };
}

module.exports = {
	BATTLE_ENTRY_COST,
	MAX_TEAM_SPECIES,
	RARITY_POWER,
	animalPower,
	teamPower,
	ownedSpecies,
	buildAutoTeam,
	buildChosenTeam,
	resolveTeam,
	generateAIOpponent,
	battleExpectedValue,
	simulateBattle,
	saveTeam,
};
