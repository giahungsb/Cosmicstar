const { EmbedBuilder } = require("discord.js");
const {
	cleanTitle,
	cleanArtist,
	splitArtistTitle,
	parseLrc,
	lineIndexAt,
	contextLines,
	fetchLyrics,
	chunkLyrics,
	escapeMarkdown,
	formatTimeMs,
} = require("../../utils/lyricsCore.js");

// Cosmicstar v3.1 (nhóm B): lời bài hát qua LRCLIB + karaoke đồng bộ.
// - /lyrics [query] [karaoke]: trống query = bài đang phát.
// - cs lyrics [tên] / cs loibaihat [tên]; thêm chữ "karaoke" để hát theo
//   dòng đang phát (cập nhật ~4 giây), "cs lyrics stop" để tắt.
// Không đặt category "musix": checkMusicstat chặn lệnh ngoài guild, trong
// khi tra lời theo tên phải dùng được cả ở DM. Player được tự tra bằng
// getPlayer(guild::voice) như commands/fun/ai.js vẫn làm.

module.exports.data = {
	name: "lyrics",
	alias: ["loibaihat"],
	description: "Lời bài hát, có chế độ karaoke đồng bộ theo bài đang phát",
	type: 1, // slash command
	options: [
		{
			name: "query",
			description: "Tên bài hát (để trống = bài đang phát)",
			type: 3,
			required: false,
		},
		{
			name: "karaoke",
			description: "Hiển thị dòng đang hát, cập nhật theo nhạc",
			type: 5, // boolean
			required: false,
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
};

const KARAOKE_INTERVAL_MS = 4000;
const KARAOKE_MAX_MS = 10 * 60 * 1000;
// Một phiên karaoke cho mỗi kênh; phiên mới thay phiên cũ.
const karaokeSessions = new Map();

function resolvePlayer(guild, member) {
	if (!guild?.id) return null;
	try {
		const { getPlayer } = require("ziplayer");
		const voiceChannelId = member?.voice?.channel?.id;
		return getPlayer(`${guild.id}::${voiceChannelId}`) || null;
	} catch {
		return null;
	}
}

function currentTrackOf(player) {
	return player?.queue?.currentTrack || player?.currentTrack || null;
}

function trackIdentity(track) {
	return track ? track.url || track.title || "" : "";
}

/**
 * Vị trí phát hiện tại (ms). ziplayer dùng player.getTime().current làm
 * positionMs (xem extensions/routes/stream.js: seek(positionMs) và
 * timestamp: getTime().current), track.duration cũng tính bằng ms.
 * Trả null khi player không cho biết vị trí để nơi gọi ước lượng.
 */
function readPositionMs(player) {
	try {
		const candidates = [
			player?.getTime?.()?.current,
			player?.position,
			player?.timestamp,
			player?.queue?.position,
			player?.currentTime,
		];
		for (const value of candidates) {
			if (Number.isFinite(value) && value >= 0) return value;
		}
	} catch {
		// Player đang bị hủy giữa chừng: coi như không có vị trí.
	}
	return null;
}

function errorEmbed(text) {
	return new EmbedBuilder().setColor("Red").setDescription(text);
}

const KARAOKE_HINT =
	"🎤 Muốn dòng hát chạy highlight theo nhạc? Dùng `/lyrics karaoke:true` khi bot đang phát bài này, " +
	"hoặc `cs lyrics karaoke`. Tắt bằng `cs lyrics stop`.";

function plainEmbeds(result, user) {
	const { pages, truncated } = chunkLyrics(result.plainLyrics || result.lines.map((l) => l.text).join("\n"));
	const title = `🎵 Lời bài hát: ${result.trackName || "Không rõ tên"}${result.artistName ? ` — ${result.artistName}` : ""}`;
	return pages.map((page, i) => {
		// v3.3.1: ghi chú cách bật highlight + lý do karaoke không chạy
		// phải nằm ngay đầu trang đầu; để ở footer trang cuối thì người
		// dùng tưởng highlight hỏng.
		const header = i === 0 ? `${result.note ? `⚠️ ${result.note}\n\n` : ""}${KARAOKE_HINT}\n\n` : "";
		const embed = new EmbedBuilder().setColor("Random").setDescription(`${header}${page}`);
		if (i === 0) embed.setTitle(title.slice(0, 256));
		const notes = [`Nguồn: ${result.sourceLabel}`, `Trang ${i + 1}/${pages.length}`];
		if (truncated && i === pages.length - 1) notes.push("Lời quá dài nên đã cắt gọn phần cuối");
		embed.setFooter({
			text: `${notes.join(" · ")} · Yêu cầu bởi ${user?.username || "bạn"}`.slice(0, 2048),
			iconURL: user?.displayAvatarURL?.({ size: 1024 }) ?? null,
		});
		return embed;
	});
}

function progressBar(positionMs, durationMs) {
	if (!Number.isFinite(durationMs) || durationMs <= 0) return formatTimeMs(positionMs);
	const ratio = Math.min(1, Math.max(0, positionMs / durationMs));
	const filled = Math.round(ratio * 12);
	return `${"▬".repeat(filled)}🔘${"▬".repeat(12 - filled)} ${formatTimeMs(positionMs)} / ${formatTimeMs(durationMs)}`;
}

function karaokeEmbed({ result, lines, positionMs, durationMs, estimated, ended }) {
	const index = lineIndexAt(lines, positionMs);
	const context = contextLines(lines, index, 2);
	const body = [];
	if (index < 0) body.push("🎵 *Nhạc dạo…*");
	for (const line of context) {
		const text = line.text ? escapeMarkdown(line.text) : "♪";
		body.push(line.current ? `▶ **${text}**` : text);
	}
	if (lines.length > 0 && index >= lines.length - 1 && positionMs > lines[lines.length - 1].timeMs) {
		body.push("🎶 *Hết lời rồi nè.*");
	}
	const footerNotes = [
		`Nguồn: ${result.sourceLabel}`,
		ended ? "Karaoke đã dừng" : "Cập nhật mỗi 4 giây · gõ cs lyrics stop để tắt",
	];
	if (estimated) footerNotes.push("Vị trí phát là ước lượng nên có thể lệch vài giây");
	return new EmbedBuilder()
		.setColor("Random")
		.setTitle(
			`🎤 Karaoke: ${result.trackName || "Bài đang phát"}${result.artistName ? ` — ${result.artistName}` : ""}`.slice(0, 256),
		)
		.setDescription(`${body.join("\n")}\n\n${progressBar(positionMs, durationMs)}`)
		.setFooter({ text: footerNotes.join(" · ").slice(0, 2048) });
}

function stopKaraoke(channelId, { silent = false } = {}) {
	const session = karaokeSessions.get(channelId);
	if (!session) return false;
	karaokeSessions.delete(channelId);
	session.stop(silent);
	return true;
}

function startKaraoke({ msg, player, track, result, lines }) {
	const channelId = msg.channelId || msg.channel?.id;
	stopKaraoke(channelId, { silent: true });
	const durationMs = Number.isFinite(track?.duration) && track.duration > 0 ? track.duration : null;
	const initialPosition = readPositionMs(player);
	const estimated = initialPosition === null;
	// Không đọc được vị trí thật: ước lượng từ 0 tại lúc bắt đầu karaoke
	// (lệch nếu bài đã phát một đoạn trước đó; embed có ghi chú rõ).
	let basePosition = initialPosition ?? 0;
	let baseTime = Date.now();
	const startedAt = Date.now();
	const identity = trackIdentity(track);
	let stopped = false;

	const positionNow = () => {
		const real = readPositionMs(player);
		if (real !== null) {
			basePosition = real;
			baseTime = Date.now();
			return real;
		}
		if (player?.isPaused) baseTime = Date.now(); // tạm dừng thì đóng băng ước lượng
		return basePosition + (Date.now() - baseTime);
	};

	const render = async (ended = false) => {
		const positionMs = positionNow();
		await msg.edit({ embeds: [karaokeEmbed({ result, lines, positionMs, durationMs, estimated, ended })] });
	};

	const timer = setInterval(async () => {
		if (stopped) return;
		try {
			const nowTrack = currentTrackOf(player);
			const elapsed = Date.now() - startedAt;
			const positionMs = positionNow();
			const lastLine = lines[lines.length - 1];
			const songEnded =
				!nowTrack ||
				trackIdentity(nowTrack) !== identity ||
				(durationMs && positionMs > durationMs + 3000) ||
				(lastLine && positionMs > lastLine.timeMs + 15000);
			if (songEnded || elapsed > KARAOKE_MAX_MS) {
				stopKaraoke(channelId);
				return;
			}
			if (!player?.isPaused) await render(false);
		} catch {
			// Tin nhắn bị xóa hoặc mất quyền sửa: dừng lặng lẽ.
			stopKaraoke(channelId, { silent: true });
		}
	}, KARAOKE_INTERVAL_MS);
	timer.unref?.();

	karaokeSessions.set(channelId, {
		stop: (silent) => {
			if (stopped) return;
			stopped = true;
			clearInterval(timer);
			if (!silent) render(true).catch(() => {});
		},
	});
	return render(false).catch(() => {});
}

/** Fallback nguồn cũ @ziplayer/extension khi LRCLIB không có lời. */
async function fetchFallbackLyrics({ title, artist, track }) {
	try {
		const { lyricsExt } = require("@ziplayer/extension");
		const res = await new lyricsExt().fetch({
			title,
			metadata: artist ? { author: artist } : {},
			...(Number.isFinite(track?.duration) ? { duration: track.duration } : {}),
		});
		if (!res?.text && !res?.synced) return null;
		const lines = parseLrc(res.synced || "");
		return {
			sourceLabel: "ziplayer",
			trackName: res.trackName || title,
			artistName: artist || "",
			plainLyrics: (res.text || lines.map((l) => l.text).join("\n")).trim(),
			lines,
		};
	} catch {
		return null;
	}
}

async function handleLyrics({ query, karaoke, player, user, channelId, send }) {
	if (query && /^(stop|tat|tắt|off)$/i.test(query.trim())) {
		const stopped = stopKaraoke(channelId);
		return send({
			embeds: [errorEmbed(stopped ? "🎤 Đã tắt karaoke trong kênh này." : "Kênh này đang không chạy karaoke nào.")],
		});
	}
	// Yêu cầu lời mới trong kênh sẽ thay phiên karaoke cũ.
	stopKaraoke(channelId, { silent: true });

	const track = currentTrackOf(player);
	let title = "";
	let artist = "";
	let durationSec = null;
	let usingCurrentTrack = false;

	if (query) {
		const split = splitArtistTitle(query);
		title = split.title;
		artist = split.artist;
		// Karaoke theo tên chỉ đồng bộ được nếu đó chính là bài đang phát.
		if (track && title && cleanTitle(track.title || "").toLowerCase().includes(title.toLowerCase())) {
			usingCurrentTrack = true;
			durationSec = Number.isFinite(track.duration) ? track.duration / 1000 : null;
			if (!artist) artist = cleanArtist(track.metadata?.author || track.author || "");
		}
	} else if (track) {
		usingCurrentTrack = true;
		const split = splitArtistTitle(track.title || "");
		title = split.title;
		artist = cleanArtist(track.metadata?.author || track.author || "") || split.artist;
		durationSec = Number.isFinite(track.duration) ? track.duration / 1000 : null;
	} else {
		return send({
			embeds: [
				errorEmbed(
					"❌ Chưa có bài nào đang phát để lấy lời. Bạn nhập tên bài nhé, ví dụ: `/lyrics query: Hoa Dại` hoặc `cs lyrics Hoa Dại`.",
				),
			],
		});
	}

	let result = await fetchLyrics({ title, artist, durationSec });
	if (result) result = { ...result, sourceLabel: "LRCLIB" };
	if (!result) result = await fetchFallbackLyrics({ title, artist, track: usingCurrentTrack ? track : null });
	if (!result || (!result.plainLyrics && result.lines.length === 0)) {
		return send({
			embeds: [
				errorEmbed(
					`❌ Không tìm thấy lời cho **${escapeMarkdown(title)}**${artist ? ` của ${escapeMarkdown(artist)}` : ""}. ` +
						"Bạn thử ghi tên bài kèm ca sĩ, hoặc bỏ bớt chữ trong ngoặc (Official Video, MV...) nhé.",
				),
			],
		});
	}

	if (karaoke && usingCurrentTrack && result.lines.length > 0) {
		const positionMs = readPositionMs(player);
		const msg = await send({
			embeds: [
				karaokeEmbed({
					result,
					lines: result.lines,
					positionMs: positionMs ?? 0,
					durationMs: Number.isFinite(track.duration) ? track.duration : null,
					estimated: positionMs === null,
					ended: false,
				}),
			],
		});
		if (msg?.edit) await startKaraoke({ msg, player, track, result, lines: result.lines });
		return msg;
	}

	if (karaoke) {
		result.note = !usingCurrentTrack
			? "Highlight chưa chạy vì bài tra cứu không phải bài bot đang phát, nên mình hiện lời thường."
			: "Highlight chưa chạy vì bài này chưa có lời đồng bộ theo thời gian (synced lines), nên mình hiện lời thường.";
	}
	return send({ embeds: plainEmbeds(result, user) });
}

/**
 * @param { object } command - object command
 * @param { import ("discord.js").CommandInteraction } command.interaction - interaction
 * @param { import('../../lang/vi.js') } command.lang
 */
module.exports.execute = async ({ interaction, player: injectedPlayer }) => {
	try {
		const query = interaction.options?.getString?.("query") || "";
		const karaoke = interaction.options?.getBoolean?.("karaoke") || false;
		const player = injectedPlayer || resolvePlayer(interaction.guild, interaction.member);
		const send = async (payload) => {
			await interaction.editReply(payload);
			return interaction.fetchReply?.().catch(() => null);
		};
		await handleLyrics({
			query,
			karaoke,
			player,
			user: interaction.user,
			channelId: interaction.channelId,
			send,
		});
	} catch (err) {
		console.error("[lyrics]", err);
		await interaction
			.editReply({ embeds: [errorEmbed("❌ Có lỗi khi tra lời bài hát. Bạn thử lại sau ít phút nhé.")] })
			.catch(() => {});
	}
};

/** Prefix: cs lyrics [karaoke] [tên bài] · cs loibaihat [tên] · cs lyrics stop */
module.exports.run = async ({ message, args, player: injectedPlayer }) => {
	try {
		const tokens = [...(args || [])];
		let karaoke = false;
		const karaokeAt = tokens.findIndex((t) => /^karaoke$/i.test(t));
		if (karaokeAt >= 0) {
			karaoke = true;
			tokens.splice(karaokeAt, 1);
		}
		const player = injectedPlayer || resolvePlayer(message.guild, message.member);
		await handleLyrics({
			query: tokens.join(" ").trim(),
			karaoke,
			player,
			user: message.author,
			channelId: message.channelId || message.channel?.id,
			send: (payload) => message.reply(payload),
		});
	} catch (err) {
		console.error("[lyrics]", err);
		await message
			.reply({ embeds: [errorEmbed("❌ Có lỗi khi tra lời bài hát. Bạn thử lại sau ít phút nhé.")] })
			.catch(() => {});
	}
};

// Cho test stub kiểm tra ghi chú highlight mà không cần Discord thật.
module.exports._test = { plainEmbeds, KARAOKE_HINT };
