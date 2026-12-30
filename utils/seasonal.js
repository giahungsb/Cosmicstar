// Cosmicstar v3.0 đợt 4: sự kiện mùa/Tết tự sáng tác (data/seasonal.json).
// Xác định sự kiện đang diễn ra theo ngày giờ Việt Nam. Thú mùa lưu trong
// huntStats với khóa "seasonal_<name>" (bậc riêng "seasonal", không nằm
// trong animals.json) nên zoo/sell/thongtin tra qua helper ở đây; các lệnh
// khác gặp khóa lạ thì bỏ qua như trước, không crash.
const seasonalData = require("../data/seasonal.json");
const animals = require("../data/animals.json");
const { vnDateKey } = require("./vnTime.js");

const SEASONAL_RARITY = "seasonal";
const EVENTS = Array.isArray(seasonalData.events) ? seasonalData.events : [];

// Cửa sổ {start,end} ngày cụ thể, hoặc {annualStart,annualEnd} MM-DD lặp
// hằng năm (vắt qua năm mới khi annualStart > annualEnd, vd 12-20 -> 01-05).
function windowMatches(window, dateKey) {
	if (!window || !dateKey) return false;
	if (window.start && window.end) return dateKey >= window.start && dateKey <= window.end;
	if (window.annualStart && window.annualEnd) {
		const md = dateKey.slice(5); // MM-DD
		if (window.annualStart <= window.annualEnd) return md >= window.annualStart && md <= window.annualEnd;
		return md >= window.annualStart || md <= window.annualEnd;
	}
	return false;
}

function eventOnDate(event, date = new Date()) {
	const dateKey = vnDateKey(date);
	if (!dateKey) return false;
	return (event.windows || []).some((window) => windowMatches(window, dateKey));
}

// Sự kiện đầu tiên đang diễn ra (config không nên xếp chồng cửa sổ).
function activeEvent(date = new Date()) {
	return EVENTS.find((event) => eventOnDate(event, date)) || null;
}

function allSeasonalAnimals() {
	const list = [];
	for (const event of EVENTS) {
		for (const animal of event.animals || []) list.push({ event, animal });
	}
	return list;
}

function seasonalAnimalByName(name) {
	return allSeasonalAnimals().find((entry) => entry.animal.name === name) || null;
}

// Tra thú theo khóa huntStats "rarity_name" cho cả thú thường lẫn thú mùa.
// Trả { rarity, animal, event? } hoặc null nếu khóa lạ.
function animalForKey(key) {
	const text = String(key || "");
	const cut = text.indexOf("_");
	if (cut <= 0) return null;
	const rarity = text.slice(0, cut);
	const name = text.slice(cut + 1);
	if (rarity === SEASONAL_RARITY) {
		const found = seasonalAnimalByName(name);
		return found ? { rarity, animal: found.animal, event: found.event } : null;
	}
	const animal = Array.isArray(animals[rarity]) ? animals[rarity].find((a) => a.name === name) : null;
	return animal ? { rarity, animal } : null;
}

function average(values) {
	return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;
}

// Kỳ vọng chênh lệch Star/hunt khi sự kiện bật: thú mùa thay một phần
// kết quả Thường (replaceCommonChance trong số lần ra Thường), nên
// delta = P(common) * q * (giá thú mùa TB + lì xì TB - giá Thường TB).
// Với config hiện tại: 0,499*0,08*(12+10-22,41) ≈ -0,02 Star/hunt —
// lì xì được bù gần hết bởi giá bán thú mùa thấp, không phá EV hunt.
function expectedSeasonalDelta(event, commonChance, commonAverageValue) {
	if (!event) return 0;
	const animalAverage = average((event.animals || []).map((a) => a.value || 0));
	const lixiAverage = ((event.lixi?.min || 0) + (event.lixi?.max || 0)) / 2;
	return commonChance * (event.replaceCommonChance || 0) * (animalAverage + lixiAverage - commonAverageValue);
}

// Quay thú mùa cho một lần hunt đã ra bậc Thường. Trả null nếu không trúng.
function rollSeasonal(event, rng = Math.random) {
	if (!event || !event.animals?.length) return null;
	if (rng() >= (event.replaceCommonChance || 0)) return null;
	const animal = event.animals[Math.floor(rng() * event.animals.length)];
	const min = event.lixi?.min || 0;
	const max = event.lixi?.max || 0;
	const lixi = max > min ? min + Math.floor(rng() * (max - min + 1)) : min;
	return { event, animal, lixi };
}

module.exports = {
	SEASONAL_RARITY,
	EVENTS,
	windowMatches,
	eventOnDate,
	activeEvent,
	allSeasonalAnimals,
	seasonalAnimalByName,
	animalForKey,
	expectedSeasonalDelta,
	rollSeasonal,
};
