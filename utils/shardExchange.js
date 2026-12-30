// Cosmicstar v3.0 đợt 2: đổi thú thừa lấy mảnh Tinh Tú (`cs doithu`).
// Mảnh chỉ mua đồ trang trí trong shop, KHÔNG đổi ngược ra Star.
//
// Cân bằng (giá bán thú trong data/animals.json so với tỉ lệ đổi):
//   bậc        giá bán/con     tỉ lệ đổi          mảnh/con
//   Thường     15–35 Star       1 mảnh / 10 con    0,1
//   Khá hiếm   65–110 Star      1 mảnh / 4 con     0,25
//   Hiếm       260–325 Star     1 mảnh / con       1
//   Sử thi     810–1.080 Star   3 mảnh / con       3
//   Huyền thoại 2.650–3.710    10 mảnh / con      10
//   Thần thoại 12.000 Star      40 mảnh / con      40
// Món mua bằng mảnh trong shop (40–80 mảnh) tương đương món Star cùng loại
// khoảng 1.500–50.000 Star, tức 1 mảnh "đáng" chừng 40–600 Star tùy món —
// ở mọi bậc, đổi thú đều kém hơn bán lấy Star (vd 10 thú Thường bán được
// 150–350 Star, đổi chỉ được 1 mảnh; 1 Thần thoại bán 12.000 Star, đổi
// 40 mảnh mua được món màu 40 mảnh ~ món Star 1.500–8.000). Đổi thú là
// đường lấy đồ độc quyền bằng mảnh, không phải đường kiếm Star.
const animals = require("../data/animals.json");
const { RARITY_ORDER, rarityMeta } = require("./gameEmbed.js");
const { findSpecies, normalizeName } = require("./speciesInfo.js");
const { allSeasonalAnimals } = require("./seasonal.js");
const crypto = require("node:crypto");

// Tỉ lệ dạng phân số num/den mảnh trên mỗi con.
const SHARD_RATES = {
	common: { num: 1, den: 10 },
	uncommon: { num: 1, den: 4 },
	rare: { num: 1, den: 1 },
	epic: { num: 3, den: 1 },
	legendary: { num: 10, den: 1 },
	mythical: { num: 40, den: 1 },
	// Thú mùa lễ giá bán ngang Thường nên tỉ lệ như Thường.
	seasonal: { num: 1, den: 10 },
};

// Đổi từ ngưỡng này trở lên phải bấm nút xác nhận trước.
const CONFIRM_THRESHOLD_ANIMALS = 50;
const CONFIRM_THRESHOLD_SHARDS = 20;

const RARITY_ALIASES = {
	common: "common",
	thuong: "common",
	uncommon: "uncommon",
	khahiem: "uncommon",
	rare: "rare",
	hiem: "rare",
	epic: "epic",
	suthi: "epic",
	legendary: "legendary",
	huyenthoai: "legendary",
	mythical: "mythical",
	thanthoai: "mythical",
	seasonal: "seasonal",
	muale: "seasonal",
	thumuale: "seasonal",
};

function parseRarity(text) {
	const key = normalizeName(text).replace(/\s+/g, "");
	return RARITY_ALIASES[key] || null;
}


function rateLabel(rarity) {
	const rate = SHARD_RATES[rarity];
	if (!rate) return "chưa có tỉ lệ đổi";
	return rate.den === 1 ? `${rate.num} mảnh/con` : `1 mảnh/${rate.den} con`;
}

// Số mảnh nhận được và số con thực tế bị trừ khi đổi `amount` con:
// bậc tỉ lệ lẻ thì chỉ trừ đúng bội số, phần dư giữ lại trong vườn.

function shardsFor(rarity, amount) {
	const rate = SHARD_RATES[rarity];
	if (!rate || !Number.isFinite(amount) || amount < 0) return { shards: 0, consumed: 0, kept: Math.max(0, amount || 0) };
	const shards = Math.floor((amount * rate.num) / rate.den);
	const consumed = rate.den === 1 ? amount : shards * rate.den;
	return { shards, consumed, kept: amount - consumed };
}

function speciesEntry(userDB, rarity, animalName) {
	const entry = userDB?.huntStats?.[`${rarity}_${animalName}`] || {};
	const count = Math.max(0, Math.floor(entry.count || 0));
	const shinyCount = Math.min(count, Math.max(0, Math.floor(entry.shinyCount || 0)));
	return { count, shinyCount, nonShiny: count - shinyCount };
}

// Lập kế hoạch đổi: { ok, plan } — plan gồm từng loài bị trừ bao nhiêu,
// trong đó bao nhiêu con shiny (chỉ trừ shiny khi hết thú thường).
// mode: { speciesQuery, amount } hoặc { rarity, amount? } (không amount = đổi hết bậc).
function planExchange(userDB, mode) {
	let rarity;
	let picks = []; // { rarity, animal, take }

	if (mode.rarity) {
		rarity = mode.rarity;
		if (!SHARD_RATES[rarity]) return { ok: false, reason: "invalid_rarity", rarity };
		// amount nhập vào phải nguyên dương: 0/âm trước đây bị coi như
		// "đổi hết bậc". Chỉ null/undefined mới là đổi hết.
		if (mode.amount !== null && mode.amount !== undefined && (!Number.isInteger(mode.amount) || mode.amount < 1)) {
			return { ok: false, reason: "invalid_amount", rarity, wanted: mode.amount };
		}
		const speciesList = rarity === "seasonal" ? allSeasonalAnimals().map((e) => e.animal) : animals[rarity] || [];
		const owned = speciesList
			.map((animal) => ({ animal, ...speciesEntry(userDB, rarity, animal.name) }))
			.filter((row) => row.count > 0);
		const total = owned.reduce((sum, row) => sum + row.count, 0);
		if (total === 0) return { ok: false, reason: "none_owned", rarity };
		// Xin quá số đang có thì báo not_enough, không lặng lẽ đổi hết.
		if (mode.amount && mode.amount > total) {
			return { ok: false, reason: "not_enough", rarity, have: total, wanted: mode.amount };
		}
		const wanted = mode.amount ? mode.amount : total;
		const { shards, consumed, kept } = shardsFor(rarity, wanted);
		if (shards < 1) {
			return { ok: false, reason: "too_few", rarity, have: total, need: SHARD_RATES[rarity].den };
		}
		// Trừ thú thường trước, loài nhiều thú thường nhất trước.
		let remaining = consumed;
		for (const row of [...owned].sort((a, b) => b.nonShiny - a.nonShiny)) {
			if (remaining <= 0) break;
			const take = Math.min(row.nonShiny, remaining);
			if (take > 0) picks.push({ rarity, animal: row.animal, take, shinyTake: 0, shinyRemaining: row.shinyCount });
			remaining -= take;
		}
		if (remaining > 0) {
			for (const row of owned) {
				if (remaining <= 0) break;
				const take = Math.min(row.shinyCount, remaining);
				if (take <= 0) continue;
				const existing = picks.find((p) => p.animal.name === row.animal.name);
				if (existing) {
					existing.take += take;
					existing.shinyTake += take;
					existing.shinyRemaining = row.shinyCount - existing.shinyTake;
				} else {
					picks.push({ rarity, animal: row.animal, take, shinyTake: take, shinyRemaining: row.shinyCount - take });
				}
				remaining -= take;
			}
		}
		return { ok: true, plan: buildPlan(rarity, picks, shards, kept, mode, userDB?.userID) };
	}

	const { found } = findSpecies(mode.speciesQuery || "");
	if (!found) return { ok: false, reason: "species_not_found" };
	rarity = found.rarity;
	if (!SHARD_RATES[rarity]) return { ok: false, reason: "invalid_rarity", rarity, animal: found.animal };
	const owned = speciesEntry(userDB, rarity, found.animal.name);
	if (owned.count === 0) return { ok: false, reason: "none_owned", rarity, animal: found.animal };
	if (mode.amount === null || mode.amount === undefined) {
		return { ok: false, reason: "need_amount", rarity, animal: found.animal, have: owned.count };
	}
	if (!Number.isInteger(mode.amount) || mode.amount < 1) {
		return { ok: false, reason: "invalid_amount", rarity, animal: found.animal, have: owned.count, wanted: mode.amount };
	}
	if (mode.amount > owned.count) {
		return { ok: false, reason: "not_enough", rarity, animal: found.animal, have: owned.count, wanted: mode.amount };
	}
	const { shards, consumed, kept } = shardsFor(rarity, mode.amount);
	if (shards < 1) {
		return { ok: false, reason: "too_few", rarity, animal: found.animal, have: owned.count, need: SHARD_RATES[rarity].den };
	}
	const shinyTake = Math.max(0, consumed - owned.nonShiny);
	picks = [{ rarity, animal: found.animal, take: consumed, shinyTake, shinyRemaining: owned.shinyCount - shinyTake }];
	return { ok: true, plan: buildPlan(rarity, picks, shards, kept, mode, userDB?.userID) };
}

// Token xác nhận một lần cho kế hoạch cần confirm: spec trong customId
// kèm token, registry giữ đúng picks/shards/shiny đã cảnh báo + chủ +
// hạn 5 phút. Nút cũ (không token), bấm đúp (token đã tiêu) hoặc thú
// hunt thêm sau preview đều không đổi thêm được.
const CONFIRM_TTL_MS = 5 * 60 * 1000;
const confirmPlans = new Map();

function buildPlan(rarity, picks, shards, kept, mode, ownerId = null) {
	const totalAnimals = picks.reduce((sum, p) => sum + p.take, 0);
	const shinyAnimals = picks.reduce((sum, p) => sum + p.shinyTake, 0);
	const needsConfirm = totalAnimals >= CONFIRM_THRESHOLD_ANIMALS || shards >= CONFIRM_THRESHOLD_SHARDS || shinyAnimals > 0;
	const baseSpec = mode.rarity ? `ra:${mode.rarity}:${mode.amount || "all"}` : `sp:${picks[0].rarity}_${picks[0].animal.name}:${mode.amount}`;
	let spec = baseSpec;
	if (needsConfirm) {
		const now = Date.now();
		for (const [token, entry] of confirmPlans) {
			if (entry.expiresAt <= now) confirmPlans.delete(token);
		}
		const token = crypto.randomBytes(8).toString("hex");
		confirmPlans.set(token, {
			ownerId: ownerId ? String(ownerId) : null,
			baseSpec,
			expiresAt: now + CONFIRM_TTL_MS,
			plan: {
				rarity,
				rarityLabel: rarityMeta(rarity).label,
				picks: picks.map((pick) => ({ ...pick })),
				shards,
				kept,
				totalAnimals,
				shinyAnimals,
				needsConfirm,
				spec: `${baseSpec}:${token}`,
			},
		});
		spec = `${baseSpec}:${token}`;
	}
	return {
		rarity,
		rarityLabel: rarityMeta(rarity).label,
		picks,
		shards,
		kept,
		totalAnimals,
		shinyAnimals,
		needsConfirm,
		spec,
	};
}

function consumeConfirmPlan(token, ownerId, baseSpec) {
	const entry = confirmPlans.get(String(token || ""));
	if (!entry) return null;
	if (entry.expiresAt <= Date.now()) {
		confirmPlans.delete(String(token));
		return null;
	}
	if (entry.ownerId && entry.ownerId !== String(ownerId)) return null;
	if (baseSpec && entry.baseSpec !== baseSpec) return null;
	confirmPlans.delete(String(token));
	return entry.plan;
}

function parseSpec(spec) {
	const parts = String(spec || "").split(":");
	const amountOf = (raw) => {
		if (raw === "all") return null;
		// Giữ nguyên 0/số âm/chữ để planExchange báo invalid_amount,
		// không biến thành null (= đổi hết) như trước.
		return /^\d+$/.test(raw || "") ? parseInt(raw, 10) : NaN;
	};
	if (parts[0] === "ra" && [...RARITY_ORDER, "seasonal"].includes(parts[1])) {
		return { rarity: parts[1], amount: amountOf(parts[2]) };
	}
	if (parts[0] === "sp" && parts[1]) {
		const animalName = parts[1].split("_").slice(1).join("_");
		return { speciesQuery: animalName, amount: amountOf(parts[2]) };
	}
	return null;
}

// Tách token xác nhận ở cuối spec (ra:common:all:<token> /
// sp:common_cat:25:<token>). Spec cũ không có token -> token null.
function parseConfirmSpec(spec) {
	const parts = String(spec || "").split(":");
	if (parts.length < 4) return { mode: parseSpec(spec), token: null, baseSpec: String(spec || "") };
	const token = parts[3];
	const baseSpec = parts.slice(0, 3).join(":");
	return { mode: parseSpec(baseSpec), token, baseSpec };
}

// Thực thi đổi nguyên tử: một update có điều kiện số lượng từng loài
// (như sell.js) + cộng mảnh trong cùng update.
async function exchangeAnimals(DataBase, userId, mode) {
	// Token confirm tiêu thụ đồng bộ trước mọi await: bấm đúp hai luồng
	// chỉ một luồng lấy được kế hoạch snapshot.
	let snapshotPlan = null;
	if (mode?.confirmToken) {
		snapshotPlan = consumeConfirmPlan(mode.confirmToken, userId, mode.confirmBaseSpec);
		if (!snapshotPlan) return { ok: false, reason: "stale_confirm" };
	}
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) return { ok: false, reason: "no_user" };

	let plan = snapshotPlan;
	if (!plan) {
		const planned = planExchange(userDB, mode);
		if (!planned.ok) return planned;
		plan = planned.plan;
		// Đường lệnh trực tiếp (chưa qua confirm): kế hoạch lập lại lúc
		// ghi mà vượt mức đã preview (dính shiny/thêm thú) thì bắt
		// confirm lại thay vì lặng lẽ đổi phần chưa được cảnh báo.
		if (
			(mode.expectedShinyAnimals !== undefined && plan.shinyAnimals > mode.expectedShinyAnimals) ||
			(mode.expectedTotalAnimals !== undefined && plan.totalAnimals > mode.expectedTotalAnimals)
		) {
			return { ok: false, reason: "needs_confirm", plan };
		}
	}

	const filter = { userID: userId, totalAnimals: { $gte: plan.totalAnimals } };
	const inc = { starShards: plan.shards, totalAnimals: -plan.totalAnimals };
	for (const pick of plan.picks) {
		const key = `${pick.rarity}_${pick.animal.name}`;
		// Giữ shiny còn lại: count phải đủ take + shinyRemaining. Thú
		// thường bị rút ở nơi khác sau preview sẽ chặn update thay vì
		// ăn vào shiny; không cần clamp ghi đè shinyCount sau đó nữa
		// (clamp cũ có thể xóa shiny mới hunt được giữa chừng).
		const shinyRemaining = Math.max(0, pick.shinyRemaining || 0);
		filter[`huntStats.${key}.count`] = { $gte: pick.take + shinyRemaining };
		inc[`huntStats.${key}.count`] = -pick.take;
		if (pick.shinyTake > 0) {
			filter[`huntStats.${key}.shinyCount`] = { $gte: pick.shinyTake };
			inc[`huntStats.${key}.shinyCount`] = -pick.shinyTake;
		}
	}

	const updated = await DataBase.ZiUser.findOneAndUpdate(filter, { $inc: inc }, { new: true });
	if (!updated) return { ok: false, reason: "race", plan };
	return { ok: true, plan, user: updated };
}

module.exports = {
	SHARD_RATES,
	CONFIRM_THRESHOLD_ANIMALS,
	CONFIRM_THRESHOLD_SHARDS,
	parseRarity,
	rateLabel,
	shardsFor,
	speciesEntry,
	planExchange,
	parseSpec,
	parseConfirmSpec,
	exchangeAnimals,
};
