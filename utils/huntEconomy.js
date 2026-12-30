// Cosmicstar v3.0 đợt 4: kinh tế hunt — một nguồn sự thật cho bonus hiếm
// theo level, giá hunt theo level và kỳ vọng (EV) Star/hunt.
//
// Bịt lỗ level (bản cũ: bonus min(level*0,001, 0,05) chuyển từ Thường sang
// Hiếm/Sử thi/Huyền thoại + giảm giá tới 0,92): mỗi 1% bonus cộng
// ~14,5 Star EV (giá TB Hiếm/Sử thi/Huyền thoại 290,8/945/3.180 so với
// Thường 22,4) nên từ ~cấp 10 hunt -> bán hết đã tự lãi. Thông số mới:
//   bonus = min(level * 0,00008, 0,004)  (trần +0,4%, mỗi bậc cao +0,133%)
//   giảm giá: cấp 10/25/50/100 = 0,995/0,99/0,985/0,98 (199/198/197/196)
// Level cao vẫn thấy ưu đãi: Huyền thoại 0,9% -> 1,033% (+15% tương đối)
// và giá rẻ hơn 1-4 Star, nhưng EV luôn dưới giá với biên >= 3%.
//
// EV gồm: giá bán thú TB theo bậc + lootbox (8%: thưởng ngay 50-400 TB 225
// và 1 hộp mở ra TB ~85,9 Star theo utils/lootboxUtil.js) + chênh lệch sự
// kiện mùa (~-0,02, xem utils/seasonal.js). Không gồm thưởng lên cấp của
// ZiRank (nguồn Star chung cho mọi hoạt động nhận XP, có từ trước).
// Bảng EV (chạy `node utils/huntEconomy.js` để in lại):
//   cấp | giá | EV thú | EV lootbox | EV tổng | biên (đã gồm mùa lễ -0,02)
//     1 | 200 | 159,00 |      24,88 |  183,86 | 8,1%
//    10 | 199 | 160,05 |      24,88 |  184,91 | 7,1%
//    25 | 198 | 161,79 |      24,88 |  186,65 | 5,7%
//    50 | 197 | 164,69 |      24,88 |  189,55 | 3,8%
//   100 | 196 | 164,69 |      24,88 |  189,55 | 3,3%
const animals = require("../data/animals.json");
const { EVENTS, expectedSeasonalDelta } = require("./seasonal.js");

const RARITY_ORDER = ["common", "uncommon", "rare", "epic", "legendary", "mythical"];
const LEVEL_BONUS_PER_LEVEL = 0.00008;
const LEVEL_BONUS_CAP = 0.004;

function levelBonus(level) {
	return Math.min(Math.max(1, Math.floor(level || 1)) * LEVEL_BONUS_PER_LEVEL, LEVEL_BONUS_CAP);
}

function huntCost(level) {
	const userLevel = Math.max(1, Math.floor(level || 1));
	let cost = animals.hunt_costs.base;
	if (userLevel >= 100) cost *= animals.hunt_costs.discounts.level_100;
	else if (userLevel >= 50) cost *= animals.hunt_costs.discounts.level_50;
	else if (userLevel >= 25) cost *= animals.hunt_costs.discounts.level_25;
	else if (userLevel >= 10) cost *= animals.hunt_costs.discounts.level_10;
	return Math.floor(cost);
}

// Tỉ lệ bậc hiếm sau bonus level: chuyển bonus từ Thường, chia đều cho
// Hiếm/Sử thi/Huyền thoại; Thần thoại giữ nguyên.
function adjustedProbabilities(level) {
	const bonus = levelBonus(level);
	const perRare = bonus / 3;
	const base = animals.rarities;
	const adjusted = {
		common: Math.max(0.05, base.common.chance - bonus),
		uncommon: base.uncommon.chance,
		rare: base.rare.chance + perRare,
		epic: base.epic.chance + perRare,
		legendary: base.legendary.chance + perRare,
		mythical: base.mythical.chance,
	};
	const total = Object.values(adjusted).reduce((sum, p) => sum + p, 0);
	for (const rarity of RARITY_ORDER) adjusted[rarity] /= total;
	return adjusted;
}

function averageValue(rarity) {
	const list = animals[rarity] || [];
	return list.length ? list.reduce((sum, a) => sum + a.value, 0) / list.length : 0;
}

function animalExpectedValue(level) {
	const probabilities = adjustedProbabilities(level);
	return RARITY_ORDER.reduce((sum, rarity) => sum + probabilities[rarity] * averageValue(rarity), 0);
}

// E[conv(floor(base * (0,75 + 0,5*U)))] tính chính xác theo khoảng:
// floor nhận giá trị k với xác suất bằng độ dài giao của [k, k+1) với
// [0,75*base, 1,25*base) chia cho 0,5*base.
function expectedFloored(base, convert) {
	const lo = base * 0.75;
	const hi = base * 1.25;
	let sum = 0;
	for (let k = Math.floor(lo); k < hi; k++) {
		const overlap = Math.min(hi, k + 1) - Math.max(lo, k);
		if (overlap > 0) sum += (overlap / (hi - lo)) * convert(k);
	}
	return sum;
}

// EV mở 1 hộp thường theo đúng công thức utils/lootboxUtil.js: chọn rank
// theo trọng số rarity (rank rarity=0 lấy trọng số 0,01), chọn đều 1 trong
// 4 loại thưởng, nhân ngẫu nhiên 0,75-1,25 rồi quy đổi ra Star
// (essence x0,8, points x1,2, Star x1, xp x10), tối thiểu 1 Star.
let cachedBoxEV = null;
function lootboxOpenExpectedValue() {
	if (cachedBoxEV !== null) return cachedBoxEV;
	let totalWeight = 0;
	let weighted = 0;
	for (const rank of Object.values(animals.ranks)) {
		const weight = rank.rarity > 0 ? rank.rarity : 0.01;
		const ev =
			(expectedFloored(rank.essence || 1, (b) => Math.max(Math.floor(b * 0.8), 1)) +
				expectedFloored(rank.points || 1, (b) => Math.max(Math.floor(b * 1.2), 1)) +
				expectedFloored(rank.price || 1, (b) => Math.max(b, 1)) +
				expectedFloored(rank.xp || 1, (b) => Math.max(b * 10, 1))) /
			4;
		totalWeight += weight;
		weighted += weight * ev;
	}
	cachedBoxEV = weighted / totalWeight;
	return cachedBoxEV;
}

// EV lootbox mỗi hunt: 8% trúng -> thưởng ngay TB + 1 hộp để mở sau.
function lootboxExpectedValue() {
	const rewards = animals.lootbox.rewards.zigold;
	const immediate = (rewards.min + rewards.max) / 2;
	return animals.lootbox.chance * (immediate + lootboxOpenExpectedValue());
}

// Chênh lệch EV khi sự kiện mùa bật (lấy sự kiện bất lợi nhất trong config).
function seasonalExpectedDelta(level) {
	const probabilities = adjustedProbabilities(level);
	const deltas = EVENTS.map((event) =>
		expectedSeasonalDelta(event, probabilities.common, averageValue("common")),
	);
	return deltas.length ? Math.max(...deltas) : 0;
}

function huntExpectedValue(level, { seasonal = false } = {}) {
	const animal = animalExpectedValue(level);
	const lootbox = lootboxExpectedValue();
	const seasonalDelta = seasonal ? seasonalExpectedDelta(level) : 0;
	const total = animal + lootbox + seasonalDelta;
	const cost = huntCost(level);
	return { level, cost, animal, lootbox, seasonalDelta, total, margin: (cost - total) / cost };
}

if (require.main === module) {
	console.log("EV hunt theo level (Star/lần hunt, gồm thú + lootbox; mùa lễ tính riêng):");
	console.log("cấp | giá | EV thú | EV lootbox | EV mùa | EV tổng | biên an toàn");
	for (const level of [1, 10, 25, 50, 100]) {
		const row = huntExpectedValue(level, { seasonal: true });
		console.log(
			`${String(level).padStart(3)} | ${row.cost} | ${row.animal.toFixed(2)} | ${row.lootbox.toFixed(2)} | ` +
				`${row.seasonalDelta.toFixed(2)} | ${row.total.toFixed(2)} | ${(row.margin * 100).toFixed(1)}%`,
		);
	}
	console.log(`EV mở 1 hộp thường: ${lootboxOpenExpectedValue().toFixed(2)} Star`);
}

module.exports = {
	RARITY_ORDER,
	LEVEL_BONUS_PER_LEVEL,
	LEVEL_BONUS_CAP,
	levelBonus,
	huntCost,
	adjustedProbabilities,
	averageValue,
	animalExpectedValue,
	lootboxOpenExpectedValue,
	lootboxExpectedValue,
	seasonalExpectedDelta,
	huntExpectedValue,
};
