// Cosmicstar v3.0: tra cứu loài thú theo tên khóa hoặc tên tiếng Việt,
// gõ không dấu cũng tìm được (vd "chuot dong" -> Chuột đồng).
const animals = require("../data/animals.json");
const { RARITY_ORDER } = require("./gameEmbed.js");

// Bỏ dấu tiếng Việt + chuẩn hóa khoảng trắng/gạch dưới để so khớp.
function normalizeName(text) {
	return String(text || "")
		.toLowerCase()
		.replace(/đ/g, "d")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[_-]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function allSpecies() {
	const list = [];
	for (const rarity of RARITY_ORDER) {
		for (const animal of animals[rarity] || []) list.push({ rarity, animal });
	}
	// Thú mùa lễ (đợt 4) tra được trong thongtin như loài thường.
	const { allSeasonalAnimals } = require("./seasonal.js");
	for (const { animal } of allSeasonalAnimals()) list.push({ rarity: "seasonal", animal });
	return list;
}

// Điểm khớp càng thấp càng giống: 0 trùng khít, 1 bắt đầu bằng,
// 2 chứa nguyên cụm, 3 chứa từng từ.
function matchScore(query, candidate) {
	if (!query || !candidate) return Infinity;
	if (candidate === query) return 0;
	if (candidate.startsWith(query)) return 1;
	if (candidate.includes(query)) return 2;
	const words = query.split(" ");
	if (words.every((w) => candidate.includes(w))) return 3;
	return Infinity;
}

function findSpecies(query) {
	const q = normalizeName(query);
	if (!q) return { found: null, suggestions: [] };
	const scored = [];
	for (const entry of allSpecies()) {
		const score = Math.min(
			matchScore(q, normalizeName(entry.animal.name)),
			matchScore(q, normalizeName(entry.animal.displayName || "")),
		);
		if (score !== Infinity) scored.push({ ...entry, score });
	}
	scored.sort((a, b) => a.score - b.score);
	if (!scored.length) return { found: null, suggestions: [] };
	const [best, ...rest] = scored;
	return { found: best, suggestions: rest.slice(0, 3) };
}

// Số con đang có trong vườn: huntStats khóa "rarity_name".
function speciesOwnership(userDB, rarity, animalName) {
	const entry = userDB?.huntStats?.[`${rarity}_${animalName}`];
	const count = Math.max(0, entry?.count || 0);
	return { count, shinyCount: Math.min(count, Math.max(0, entry?.shinyCount || 0)) };
}

module.exports = { normalizeName, allSpecies, findSpecies, speciesOwnership };
