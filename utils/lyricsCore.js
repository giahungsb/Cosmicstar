// Cosmicstar v3.1 (nhóm B): lõi lời bài hát đồng bộ kiểu karaoke.
// Ý tưởng hiển thị dòng trước/hiện tại/dòng sau học từ iHorizon (CC BY-NC-SA)
// nhưng toàn bộ code và câu chữ ở đây tự viết, không sao chép.
// Nguồn lời: LRCLIB (https://lrclib.net) — API công khai, không cần key.
// File này thuần logic + fetch tiêm được (fetchImpl) để test bằng stub,
// không phụ thuộc discord.js/ziplayer.

const LRCLIB_BASE = "https://lrclib.net/api";
// LRCLIB yêu cầu client tự giới thiệu qua User-Agent để họ liên hệ khi cần.
const USER_AGENT = "Cosmicstar/3.1 (Discord bot; https://lrclib.net)";

const DEFAULT_TIMEOUT_MS = 8000;

// Cụm rác thường dính trong tiêu đề video nhạc. Chỉ gỡ khi nằm trong
// ngoặc ()/[]/ hoặc sau dấu gạch/pipe ở cuối tiêu đề, tránh cắt nhầm
// tên bài thật (ví dụ bài tên "Lyrics" đứng một mình thì giữ nguyên).
const JUNK_PHRASES = [
"official music video",
"official video",
"official audio",
"official lyric video",
"official lyrics video",
"official visualizer",
"music video",
"lyric video",
"lyrics video",
"official mv",
"mv official",
"official",
"lyrics",
"lyric",
"audio",
"visualizer",
"video",
"mv",
"hd",
"hq",
"4k",
"8k",
"full hd",
"remastered",
"color coded",
"vietsub",
"engsub",
"karaoke",
"beat",
"instrumental",
"sped up",
"slowed",
"nightcore",
];

function escapeRegExp(s) {
return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
* Làm sạch tiêu đề bài hát lấy từ YouTube/player để tra LRCLIB:
* bỏ "(Official Video)", "[Lyrics]", "【MV】", đuôi "| Official Audio",
* "- Official Music Video", emoji trang trí và khoảng trắng thừa.
* Không cắt "Remix"/"Live"/"Acoustic" vì đó là bản thu khác thật.
*/
function cleanTitle(raw) {
if (!raw || typeof raw!== "string") return "";
let title = raw.trim();

// Bỏ ngoặc chứa cụm rác: (Official Video), [Lyrics HD], 【MV】...
title = title.replace(/[([{【][^)\]}】]*[)\]}】]/g, (whole) => {
const inside = whole.slice(1, -1).trim().toLowerCase();
const isJunk = JUNK_PHRASES.some(
(p) => inside === p || inside.startsWith(`${p} `) || inside.endsWith(` ${p}`) || inside.includes(` ${p} `),
);
// Ngoặc chứa feat./ft. cũng gỡ để khớp tên gốc trên LRCLIB.
const isFeat = /^(feat\.?|ft\.?|with)\s/i.test(inside);
return isJunk || isFeat? " ": whole;
});

// Bỏ đuôi sau | hoặc - nếu phần đuôi là cụm rác: "Bài hát | Official Audio"
title = title.replace(/\s*[|]\s*[^|]*$/u, (tail) => {
const body = tail.replace(/^\s*\|\s*/, "").trim().toLowerCase();
return JUNK_PHRASES.some((p) => body === p || body.startsWith(p))? "": tail;
});
title = title.replace(/\s+[-–—]\s+([^-–—]*)$/u, (whole, tail) => {
const body = tail.trim().toLowerCase();
return JUNK_PHRASES.some((p) => body === p || body.startsWith(`${p} `))? "": whole;
});

// Bỏ "feat. X" / "ft. X" ở cuối (không nằm trong ngoặc).
title = title.replace(/\s+(feat\.?|ft\.?)\s+.+$/i, "");

// Emoji/ký tự trang trí ở đầu-cuối và dấu ngoặc kép bao quanh.
title = title.replace(/^[\s"'“”‘’♪♫🎵🎶🔥⭐✨|/\\-]+/u, "").replace(/[\s"'“”‘’♪♫🎵🎶🔥⭐✨|/\\-]+$/u, "");
return title.replace(/\s{2,}/g, " ").trim();
}

/** Làm sạch tên nghệ sĩ: bỏ " - Topic", "VEVO", đuôi Official. */
function cleanArtist(raw) {
if (!raw || typeof raw!== "string") return "";
return raw
.replace(/\s*[-–—]\s*Topic$/i, "")
.replace(/VEVO$/i, "")
.replace(/\s+Official$/i, "")
.replace(/\s{2,}/g, " ")
.trim();
}

/**
* Tách "Nghệ sĩ - Tên bài" (dạng tiêu đề YouTube phổ biến).
* Trả { artist, title}; không có dấu gạch thì artist = "".
* Chỉ tách ở dấu gạch đầu tiên và khi cả hai vế đủ dài để tránh tách nhầm
* tên bài có gạch nối.
*/
function splitArtistTitle(raw) {
const cleaned = cleanTitle(raw);
const match = cleaned.match(/^(.{2,}?)\s+[-–—]\s+(.{2,})$/u);
if (!match) return { artist: "", title: cleaned};
return { artist: cleanArtist(match[1]), title: match[2].trim()};
}

/**
* Parse lời đồng bộ dạng LRC thành [{ timeMs, text}] đã sắp xếp.
* Hỗ trợ nhiều mốc thời gian trên một dòng ([00:10.00][00:20.00]text),
* phần lẻ giây 1-3 chữ số, bỏ thẻ metadata [ti:...] [ar:...].
* Dòng text rỗng được giữ (đánh dấu đoạn nhạc không lời) để karaoke
* biết lúc nào không có câu hát.
*/
function parseLrc(synced) {
if (!synced || typeof synced!== "string") return [];
const lines = [];
for (const rawLine of synced.split(/\r?\n/)) {
const stamps = [...rawLine.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
if (stamps.length === 0) continue;
const text = rawLine.replace(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g, "").trim();
for (const [, min, sec, frac] of stamps) {
const fracMs = frac? Number(frac.padEnd(3, "0")): 0;
lines.push({ timeMs: Number(min) * 60000 + Number(sec) * 1000 + fracMs, text});
}
}
lines.sort((a, b) => a.timeMs - b.timeMs);
return lines;
}

/**
* Chỉ số dòng đang hát tại positionMs: dòng cuối cùng có timeMs <= position.
* Trả -1 khi chưa tới dòng đầu (nhạc dạo) hoặc không có dòng nào.
*/
function lineIndexAt(lines, positionMs) {
if (!Array.isArray(lines) || lines.length === 0) return -1;
if (!Number.isFinite(positionMs) || positionMs < lines[0].timeMs) return -1;
let lo = 0;
let hi = lines.length - 1;
while (lo < hi) {
const mid = Math.ceil((lo + hi) / 2);
if (lines[mid].timeMs <= positionMs) lo = mid;
else hi = mid - 1;
}
return lo;
}

/**
* Lấy các dòng quanh vị trí hiện tại để hiển thị karaoke.
* index = -1 (nhạc dạo): trả các dòng đầu tiên sắp tới, không dòng nào current.
* Mỗi phần tử: { timeMs, text, current, offset} (offset 0 = dòng hiện tại).
*/
function contextLines(lines, index, radius = 2) {
if (!Array.isArray(lines) || lines.length === 0) return [];
const r = Math.max(0, Math.floor(radius) || 0);
if (index < 0) {
return lines.slice(0, r + 1).map((line, i) => ({...line, current: false, offset: i + 1}));
}
const start = Math.max(0, index - r);
const end = Math.min(lines.length, index + r + 1);
const out = [];
for (let i = start; i < end; i++) out.push({...lines[i], current: i === index, offset: i - index});
return out;
}

function normalizeForMatch(s) {
return String(s || "")
.toLowerCase()
.normalize("NFD")
.replace(/[̀-ͯ]/g, "")
.replace(/đ/g, "d")
.replace(/[^a-z0-9]+/g, " ")
.trim();
}

/**
* Chọn bản khớp nhất trong kết quả LRCLIB search.
* Ưu tiên: có lời (đồng bộ > thường), lệch thời lượng nhỏ (nếu biết
* durationSec của bài đang phát), tên bài/nghệ sĩ giống truy vấn.
* Bản instrumental bị loại trừ khi không còn lựa chọn nào khác.
*/
function pickBestMatch(results, { title = "", artist = "", durationSec = null} = {}) {
if (!Array.isArray(results) || results.length === 0) return null;
const wantTitle = normalizeForMatch(title);
const wantArtist = normalizeForMatch(artist);
let best = null;
let bestScore = -Infinity;
for (const item of results) {
if (!item || typeof item!== "object") continue;
const hasSynced = typeof item.syncedLyrics === "string" && item.syncedLyrics.trim().length > 0;
const hasPlain = typeof item.plainLyrics === "string" && item.plainLyrics.trim().length > 0;
if (!hasSynced &&!hasPlain &&!item.instrumental) continue;
let score = 0;
if (hasSynced) score += 40;
if (hasPlain) score += 20;
if (item.instrumental) score -= 100;
const gotTitle = normalizeForMatch(item.trackName);
const gotArtist = normalizeForMatch(item.artistName);
if (wantTitle && gotTitle === wantTitle) score += 30;
else if (wantTitle && (gotTitle.includes(wantTitle) || wantTitle.includes(gotTitle))) score += 15;
if (wantArtist && gotArtist === wantArtist) score += 20;
else if (wantArtist && gotArtist && (gotArtist.includes(wantArtist) || wantArtist.includes(gotArtist))) score += 10;
if (Number.isFinite(durationSec) && durationSec > 0 && Number.isFinite(item.duration)) {
const diff = Math.abs(item.duration - durationSec);
// Lệch <=2s gần như chắc đúng bản; lệch càng lớn càng trừ nặng.
score += diff <= 2? 25: diff <= 5? 10: diff <= 15? 0: -Math.min(40, diff);
}
if (score > bestScore) {
bestScore = score;
best = item;
}
}
return best;
}

function normalizeLrclib(item) {
if (!item) return null;
const lines = parseLrc(item.syncedLyrics);
return {
source: "lrclib",
trackName: item.trackName || "",
artistName: item.artistName || "",
albumName: item.albumName || "",
durationSec: Number.isFinite(item.duration)? item.duration: null,
plainLyrics: typeof item.plainLyrics === "string"? item.plainLyrics.trim(): "",
syncedLyrics: typeof item.syncedLyrics === "string"? item.syncedLyrics: "",
lines,
instrumental: Boolean(item.instrumental),
};
}

async function fetchJson(url, { fetchImpl, timeoutMs}) {
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), timeoutMs);
try {
const res = await fetchImpl(url, {
headers: { "User-Agent": USER_AGENT, Accept: "application/json"},
signal: controller.signal,
});
if (res.status === 404) return { status: 404, body: null};
if (!res.ok) return { status: res.status, body: null};
return { status: res.status, body: await res.json()};
} finally {
clearTimeout(timer);
}
}

/**
* Tra lời trên LRCLIB. Thử /api/get (khớp chính xác tên + nghệ sĩ +
* thời lượng) trước khi biết đủ thông tin, rồi /api/search và chọn bản
* khớp nhất. Không ném lỗi mạng ra ngoài: trả null để lệnh gọi fallback
* sang nguồn cũ (@ziplayer/extension) rồi mới báo lỗi cho người dùng.
*/
async function fetchLyrics({ title, artist = "", durationSec = null, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS} = {}) {
const cleanT = cleanTitle(title || "");
const cleanA = cleanArtist(artist || "");
if (!cleanT) return null;
try {
if (cleanA) {
const params = new URLSearchParams({ track_name: cleanT, artist_name: cleanA});
if (Number.isFinite(durationSec) && durationSec > 0) params.set("duration", String(Math.round(durationSec)));
const got = await fetchJson(`${LRCLIB_BASE}/get?${params}`, { fetchImpl, timeoutMs});
const normalized = normalizeLrclib(got.body);
if (normalized && (normalized.plainLyrics || normalized.lines.length > 0)) return normalized;
}
const params = cleanA
? new URLSearchParams({ track_name: cleanT, artist_name: cleanA})
: new URLSearchParams({ q: cleanT});
const searched = await fetchJson(`${LRCLIB_BASE}/search?${params}`, { fetchImpl, timeoutMs});
const best = pickBestMatch(searched.body, { title: cleanT, artist: cleanA, durationSec});
const normalized = normalizeLrclib(best);
if (normalized && (normalized.plainLyrics || normalized.lines.length > 0)) return normalized;
return null;
} catch {
return null;
}
}

/**
* Chia lời dài thành các trang cho embed. Discord giới hạn mô tả embed
* 4096 ký tự và tổng embed trong một tin nhắn 6000 ký tự, nên mặc định
* tối đa 3 trang ~1900 ký tự; phần thừa bị cắt và báo truncated = true.
*/
function chunkLyrics(text, { pageSize = 1900, maxPages = 3} = {}) {
const clean = String(text || "").trim();
if (!clean) return { pages: [], truncated: false};
const pages = [];
let current = "";
for (const line of clean.split("\n")) {
const piece = line.length > pageSize? `${line.slice(0, pageSize - 1)}…`: line;
if (current && current.length + 1 + piece.length > pageSize) {
pages.push(current);
current = piece;
if (pages.length >= maxPages) break;
} else {
current = current? `${current}\n${piece}`: piece;
}
}
let truncated = false;
if (pages.length < maxPages && current) pages.push(current);
else if (current && pages.length >= maxPages) truncated = true;
// Còn nội dung chưa vào trang nào (vòng lặp dừng sớm) cũng là bị cắt.
const joinedLength = pages.join("\n").length;
if (joinedLength < clean.length - 1 && pages.length >= maxPages) truncated = true;
return { pages, truncated};
}

/** Thoát ký tự markdown để lời hát không phá định dạng embed. */
function escapeMarkdown(text) {
return String(text || "").replace(/([\\`*_~|>])/g, "\\$1");
}

/** 75400 -> "1:15" */
function formatTimeMs(ms) {
if (!Number.isFinite(ms) || ms < 0) return "0:00";
const totalSec = Math.floor(ms / 1000);
const min = Math.floor(totalSec / 60);
const sec = totalSec % 60;
return `${min}:${String(sec).padStart(2, "0")}`;
}

/**
* Ghi chú đầu embed lời thường (v3.3.1): giải thích cách bật highlight
* karaoke, hoặc lý do karaoke không chạy được. Highlight chỉ chạy khi
* đủ 3 điều kiện: bật karaoke, bài tra là bài bot đang phát, và nguồn
* lời có synced lines có timestamp.
*/
function karaokeNote({ karaoke = false, usingCurrentTrack = false, hasSynced = false } = {}) {
const howTo = "gõ `/lyrics karaoke:true` (để trống tên bài) hoặc `cs lyrics karaoke`";
if (karaoke && !usingCurrentTrack) {
return `⚠️ Chưa bật được highlight: karaoke chỉ đồng bộ với bài bot đang phát, bài bạn tra không phải bài đang phát nên mình hiện lời thường. Khi bot đang phát bài muốn hát theo, ${howTo} nhé.`;
}
if (karaoke && !hasSynced) {
return "⚠️ Chưa bật được highlight: bài đang phát chưa có lời đồng bộ theo thời gian (synced lines) ở nguồn lời nên mình hiện lời thường.";
}
if (!karaoke && usingCurrentTrack && hasSynced) {
return `🎤 Bài này có lời đồng bộ nè. Muốn highlight dòng đang hát, ${howTo} nhé.`;
}
if (!karaoke && usingCurrentTrack && !hasSynced) {
return "🎤 Bài đang phát chưa có lời đồng bộ theo thời gian nên chưa highlight dòng đang hát được.";
}
return `🎤 Muốn highlight dòng đang hát? Highlight chỉ chạy với bài bot đang phát và có lời đồng bộ; lúc đó ${howTo} nhé.`;
}

module.exports = {
LRCLIB_BASE,
karaokeNote,
USER_AGENT,
cleanTitle,
cleanArtist,
splitArtistTitle,
parseLrc,
lineIndexAt,
contextLines,
pickBestMatch,
fetchLyrics,
chunkLyrics,
escapeMarkdown,
formatTimeMs,
};
