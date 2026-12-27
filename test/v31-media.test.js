// Cosmicstar v3.1 nhóm B: test stub cho lyricsCore/translateCore/animeCore.
// Toàn bộ dùng fetch giả tiêm vào, không gọi mạng thật, không cần discord.js.
const assert = require("node:assert");
const { test } = require("node:test");

const {
	cleanTitle,
	cleanArtist,
	splitArtistTitle,
	parseLrc,
	lineIndexAt,
	contextLines,
	pickBestMatch,
	fetchLyrics,
	chunkLyrics,
} = require("../utils/lyricsCore.js");
const { detectLangHeuristic, parseMyMemory, splitChunks, translateText } = require("../utils/translateCore.js");
const { normalizeJikan, statusVi, searchMedia, getMediaById, AnimeApiError } = require("../utils/animeCore.js");

// ---------- Lyrics: parse LRC + lineIndexAt ----------

const SAMPLE_LRC = [
	"[ti:Bài Hát Mẫu]",
	"[ar:Ca Sĩ Mẫu]",
	"[00:05.50]Dòng đầu tiên",
	"[00:10.00]Dòng thứ hai",
	"[00:15.123]Dòng thứ ba",
	"[00:20.00]",
	"[00:25.00][00:40.00]Điệp khúc lặp lại",
	"dòng không có mốc thời gian bị bỏ qua",
].join("\n");

test("parseLrc: bỏ metadata, nhiều mốc một dòng, giữ dòng rỗng, sắp xếp theo thời gian", () => {
	const lines = parseLrc(SAMPLE_LRC);
	assert.deepStrictEqual(
		lines.map((l) => [l.timeMs, l.text]),
		[
			[5500, "Dòng đầu tiên"],
			[10000, "Dòng thứ hai"],
			[15123, "Dòng thứ ba"],
			[20000, ""],
			[25000, "Điệp khúc lặp lại"],
			[40000, "Điệp khúc lặp lại"],
		],
	);
	assert.deepStrictEqual(parseLrc(""), []);
	assert.deepStrictEqual(parseLrc(null), []);
	assert.deepStrictEqual(parseLrc("không có mốc nào"), []);
});

test("lineIndexAt: biên trước dòng đầu, đúng mốc, giữa hai dòng, sau dòng cuối", () => {
	const lines = parseLrc(SAMPLE_LRC);
	assert.strictEqual(lineIndexAt(lines, 0), -1);
	assert.strictEqual(lineIndexAt(lines, 5499), -1);
	assert.strictEqual(lineIndexAt(lines, 5500), 0);
	assert.strictEqual(lineIndexAt(lines, 9999), 0);
	assert.strictEqual(lineIndexAt(lines, 10000), 1);
	assert.strictEqual(lineIndexAt(lines, 39999), 4);
	assert.strictEqual(lineIndexAt(lines, 40000), 5);
	assert.strictEqual(lineIndexAt(lines, 999999), 5);
	assert.strictEqual(lineIndexAt([], 1000), -1);
	assert.strictEqual(lineIndexAt(lines, NaN), -1);
});

test("contextLines: quanh dòng hiện tại và lúc nhạc dạo", () => {
	const lines = parseLrc(SAMPLE_LRC);
	const around = contextLines(lines, 2, 2);
	assert.deepStrictEqual(
		around.map((l) => l.offset),
		[-2, -1, 0, 1, 2],
	);
	assert.strictEqual(around.find((l) => l.current).text, "Dòng thứ ba");
	const intro = contextLines(lines, -1, 2);
	assert.strictEqual(intro.length, 3);
	assert.ok(intro.every((l) => !l.current));
	const tail = contextLines(lines, 5, 2);
	assert.deepStrictEqual(
		tail.map((l) => l.offset),
		[-2, -1, 0],
	);
});

// ---------- Lyrics: cleanTitle / splitArtistTitle ----------

test("cleanTitle: gỡ Official Video/Lyrics/MV/feat, giữ Remix và tên thật", () => {
	assert.strictEqual(cleanTitle("Hoa Dại (Official Video)"), "Hoa Dại");
	assert.strictEqual(cleanTitle("Hoa Dại [Lyrics]"), "Hoa Dại");
	assert.strictEqual(cleanTitle("Hoa Dại 【MV】"), "Hoa Dại");
	assert.strictEqual(cleanTitle("Hoa Dại | Official Audio"), "Hoa Dại");
	assert.strictEqual(cleanTitle("Hoa Dại - Official Music Video"), "Hoa Dại");
	assert.strictEqual(cleanTitle("Hoa Dại (feat. Ai Đó)"), "Hoa Dại");
	assert.strictEqual(cleanTitle("Hoa Dại ft. Ai Đó"), "Hoa Dại");
	assert.strictEqual(cleanTitle("🎵 Hoa Dại 🎵"), "Hoa Dại");
	assert.strictEqual(cleanTitle("Hoa Dại (Remix)"), "Hoa Dại (Remix)");
	assert.strictEqual(cleanTitle("Lyrics"), "Lyrics");
	assert.strictEqual(cleanTitle(""), "");
	assert.strictEqual(cleanTitle(null), "");
});

test("splitArtistTitle + cleanArtist: tách nghệ sĩ, bỏ - Topic/VEVO", () => {
	assert.deepStrictEqual(splitArtistTitle("Ca Sĩ Mẫu - Hoa Dại (Official Video)"), {
		artist: "Ca Sĩ Mẫu",
		title: "Hoa Dại",
	});
	assert.deepStrictEqual(splitArtistTitle("Hoa Dại"), { artist: "", title: "Hoa Dại" });
	assert.strictEqual(cleanArtist("Ca Sĩ Mẫu - Topic"), "Ca Sĩ Mẫu");
	assert.strictEqual(cleanArtist("CaSiMauVEVO"), "CaSiMau");
});

// ---------- Lyrics: chọn bản khớp + fetch LRCLIB giả ----------

test("pickBestMatch: ưu tiên synced + lệch duration nhỏ, loại instrumental", () => {
	const results = [
		{ trackName: "Hoa Dại", artistName: "Ca Sĩ Mẫu", duration: 300, plainLyrics: "lời thường", syncedLyrics: null },
		{ trackName: "Hoa Dại", artistName: "Ca Sĩ Mẫu", duration: 214, plainLyrics: "lời", syncedLyrics: "[00:01.00]lời" },
		{ trackName: "Hoa Dại", artistName: "Ca Sĩ Mẫu", duration: 213, instrumental: true },
		{ trackName: "Bài Khác", artistName: "Ai Đó", duration: 213, syncedLyrics: "[00:01.00]x" },
	];
	const best = pickBestMatch(results, { title: "Hoa Dại", artist: "Ca Sĩ Mẫu", durationSec: 213 });
	assert.strictEqual(best.duration, 214);
	assert.ok(best.syncedLyrics);
	assert.strictEqual(pickBestMatch([], {}), null);
	assert.strictEqual(pickBestMatch([{ trackName: "X" }], {}), null);
});

test("fetchLyrics: /api/get khớp thì dùng luôn, 404 thì sang /api/search", async () => {
	const calls = [];
	const fetchOk = async (url, opts) => {
		calls.push(url);
		assert.match(opts.headers["User-Agent"], /Cosmicstar/);
		return {
			ok: true,
			status: 200,
			json: async () => ({
				trackName: "Hoa Dại",
				artistName: "Ca Sĩ Mẫu",
				duration: 213,
				plainLyrics: "lời đầy đủ",
				syncedLyrics: SAMPLE_LRC,
			}),
		};
	};
	const got = await fetchLyrics({ title: "Hoa Dại (Official Video)", artist: "Ca Sĩ Mẫu", durationSec: 213.4, fetchImpl: fetchOk });
	assert.strictEqual(got.source, "lrclib");
	assert.strictEqual(got.lines.length, 6);
	assert.match(calls[0], /lrclib\.net\/api\/get\?/);
	assert.match(calls[0], /duration=213/);

	const fetch404ThenSearch = async (url) => {
		if (url.includes("/api/get")) return { ok: false, status: 404, json: async () => ({}) };
		return {
			ok: true,
			status: 200,
			json: async () => [
				{ trackName: "Hoa Dại", artistName: "Ca Sĩ Mẫu", duration: 214, plainLyrics: "lời", syncedLyrics: SAMPLE_LRC },
			],
		};
	};
	const searched = await fetchLyrics({ title: "Hoa Dại", artist: "Ca Sĩ Mẫu", fetchImpl: fetch404ThenSearch });
	assert.strictEqual(searched.trackName, "Hoa Dại");

	const fetchBoom = async () => {
		throw new Error("network down");
	};
	assert.strictEqual(await fetchLyrics({ title: "Hoa Dại", fetchImpl: fetchBoom }), null);
});

test("chunkLyrics: chia trang, báo cắt gọn khi quá dài", () => {
	const short = chunkLyrics("một\nhai");
	assert.deepStrictEqual(short, { pages: ["một\nhai"], truncated: false });
	const long = chunkLyrics(Array.from({ length: 300 }, (_, i) => `dòng số ${i} với nội dung khá dài để lấp trang`).join("\n"));
	assert.strictEqual(long.pages.length, 3);
	assert.strictEqual(long.truncated, true);
	assert.ok(long.pages.every((p) => p.length <= 1900));
});

// ---------- Translate ----------

test("detectLangHeuristic: có dấu tiếng Việt -> vi, còn lại -> en", () => {
	assert.strictEqual(detectLangHeuristic("xin chào bạn"), "vi");
	assert.strictEqual(detectLangHeuristic("Đặng Ngọc Quỳnh Ánh"), "vi");
	assert.strictEqual(detectLangHeuristic("hello world"), "en");
	assert.strictEqual(detectLangHeuristic("xin chao ban"), "en"); // giới hạn đã ghi rõ: không dấu bị coi là Anh
	assert.strictEqual(detectLangHeuristic(""), "en");
});

test("parseMyMemory: đọc bản dịch, chặn lỗi/hết hạn mức", () => {
	assert.strictEqual(
		parseMyMemory({ responseStatus: 200, responseData: { translatedText: "xin chào" } }),
		"xin chào",
	);
	assert.strictEqual(parseMyMemory({ responseStatus: 403, responseData: { translatedText: "x" } }), null);
	assert.strictEqual(
		parseMyMemory({ responseStatus: 200, responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY" } }),
		null,
	);
	assert.strictEqual(parseMyMemory(null), null);
	assert.strictEqual(parseMyMemory({}), null);
});

test("splitChunks: cắt khúc <= giới hạn, không mất chữ", () => {
	const text = Array.from({ length: 40 }, (_, i) => `câu số ${i} này dài vừa phải.`).join(" ");
	const chunks = splitChunks(text, 100);
	assert.ok(chunks.length > 1);
	assert.ok(chunks.every((c) => c.length <= 100));
	assert.strictEqual(chunks.join(" ").replace(/\s+/g, " "), text);
});

test("translateText: MyMemory chính, đúng langpair, nhận diện auto", async () => {
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(url);
		return {
			ok: true,
			status: 200,
			json: async () => ({ responseStatus: 200, responseData: { translatedText: "xin chào thế giới" } }),
		};
	};
	const result = await translateText({ text: "hello world", to: "vi", fetchImpl });
	assert.strictEqual(result.text, "xin chào thế giới");
	assert.strictEqual(result.from, "en");
	assert.strictEqual(result.source, "mymemory");
	assert.match(urls[0], /api\.mymemory\.translated\.net\/get\?q=hello%20world&langpair=en%7Cvi/);
});

test("translateText: MyMemory lỗi thì fallback Google, cả hai lỗi thì báo tiếng Việt", async () => {
	const fetchImpl = async () => ({ ok: false, status: 500, json: async () => ({}) });
	const googleTranslateImpl = async (text, { from, to }) => ({
		text: "hello",
		from: { language: { iso: "vi" } },
	});
	const result = await translateText({ text: "xin chào", to: "en", fetchImpl, googleTranslateImpl });
	assert.strictEqual(result.source, "google");
	assert.strictEqual(result.from, "vi");

	await assert.rejects(
		translateText({
			text: "hello",
			to: "vi",
			fetchImpl,
			googleTranslateImpl: async () => {
				throw new Error("boom");
			},
		}),
		/Dịch không thành công/,
	);
	await assert.rejects(translateText({ text: "  ", to: "vi", fetchImpl }), /Chưa có nội dung/);
	await assert.rejects(translateText({ text: "hello", to: "xx", fetchImpl }), /chưa được hỗ trợ/);
});

// ---------- Anime/manga: fixture Jikan ----------

const JIKAN_ANIME = {
	mal_id: 21,
	url: "https://myanimelist.net/anime/21/One_Piece",
	images: { jpg: { image_url: "https://cdn.example/small.jpg", large_image_url: "https://cdn.example/large.jpg" } },
	title: "One Piece",
	title_english: "One Piece",
	title_japanese: "ONE PIECE",
	score: 8.73,
	episodes: 1100,
	status: "Currently Airing",
	synopsis: "Gol D. Roger was known as the Pirate King. [Written by MAL Rewrite]",
	genres: [{ name: "Action" }, { name: "Adventure" }],
	year: 1999,
	rank: 60,
	duration: "24 min per ep",
	studios: [{ name: "Toei Animation" }],
};

const JIKAN_MANGA = {
	mal_id: 13,
	url: "https://myanimelist.net/manga/13/One_Piece",
	images: { jpg: { image_url: "https://cdn.example/manga.jpg" } },
	title: "One Piece",
	title_english: null,
	title_japanese: "ONE PIECE",
	score: 9.22,
	chapters: null,
	volumes: null,
	status: "Publishing",
	synopsis: "As a child, Monkey D. Luffy was inspired to become a pirate.",
	genres: [{ name: "Action" }],
	published: { from: "1997-07-22T00:00:00+00:00" },
	authors: [{ name: "Oda, Eiichiro" }],
};

test("normalizeJikan: anime và manga về cùng dạng hiển thị", () => {
	const anime = normalizeJikan(JIKAN_ANIME, "anime");
	assert.strictEqual(anime.title, "One Piece");
	assert.strictEqual(anime.score, 8.73);
	assert.strictEqual(anime.episodes, 1100);
	assert.strictEqual(anime.chapters, null);
	assert.strictEqual(anime.image, "https://cdn.example/large.jpg");
	assert.deepStrictEqual(anime.genres, ["Action", "Adventure"]);
	assert.strictEqual(anime.year, 1999);
	assert.ok(!anime.synopsis.includes("MAL Rewrite"));
	assert.deepStrictEqual(anime.studios, ["Toei Animation"]);

	const manga = normalizeJikan(JIKAN_MANGA, "manga");
	assert.strictEqual(manga.type, "manga");
	assert.strictEqual(manga.episodes, null);
	assert.strictEqual(manga.year, 1997);
	assert.deepStrictEqual(manga.authors, ["Oda, Eiichiro"]);
	assert.strictEqual(statusVi("Currently Airing"), "Đang chiếu");
	assert.strictEqual(statusVi("Publishing"), "Đang phát hành");
	assert.strictEqual(normalizeJikan(null), null);
});

test("searchMedia/getMediaById: đúng endpoint, parse data", async () => {
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(url);
		if (url.includes("/manga?")) return { ok: true, status: 200, json: async () => ({ data: [JIKAN_MANGA] }) };
		if (url.includes("/anime/21")) return { ok: true, status: 200, json: async () => ({ data: JIKAN_ANIME }) };
		return { ok: true, status: 200, json: async () => ({ data: [JIKAN_ANIME] }) };
	};
	const found = await searchMedia({ query: "one piece", type: "anime", limit: 5, fetchImpl });
	assert.strictEqual(found[0].id, 21);
	assert.match(urls[0], /api\.jikan\.moe\/v4\/anime\?q=one\+piece&limit=5/);
	const manga = await searchMedia({ query: "one piece", type: "manga", fetchImpl });
	assert.strictEqual(manga[0].type, "manga");
	const byId = await getMediaById({ id: 21, type: "anime", fetchImpl });
	assert.strictEqual(byId.title, "One Piece");
	assert.deepStrictEqual(await searchMedia({ query: "  ", fetchImpl }), []);
});

test("searchMedia: 429 thử lại một lần, vẫn 429 thì ném RATE_LIMIT", async () => {
	let calls = 0;
	const flaky = async () => {
		calls += 1;
		if (calls === 1) return { ok: false, status: 429, headers: { get: () => "1" }, json: async () => ({}) };
		return { ok: true, status: 200, json: async () => ({ data: [JIKAN_ANIME] }) };
	};
	const recovered = await searchMedia({ query: "one piece", fetchImpl: flaky, sleepImpl: async () => {} });
	assert.strictEqual(recovered.length, 1);
	assert.strictEqual(calls, 2);

	const alwaysLimited = async () => ({ ok: false, status: 429, headers: { get: () => null }, json: async () => ({}) });
	await assert.rejects(
		searchMedia({ query: "one piece", fetchImpl: alwaysLimited, sleepImpl: async () => {} }),
		(err) => err instanceof AnimeApiError && err.code === "RATE_LIMIT",
	);
});
