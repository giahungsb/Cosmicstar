const { EmbedBuilder } = require("discord.js");
const { searchMedia, getMediaById, statusVi } = require("../../utils/animeCore.js");

// Cosmicstar v3.1 (nhóm B): tra anime/manga qua Jikan (MyAnimeList, không
// key), xem utils/animeCore.js. Jikan lỗi thì anime còn fallback Kitsu như
// bản cũ; manga không có nguồn dự phòng nên báo lỗi rõ ràng.
// - /anime name [type: anime|manga]
// - cs anime <tên> · cs manga <tên> (alias "manga" đăng ký qua data.alias,
//   loader nạp vào Mcommands như mọi alias khác; run tự nhận diện alias từ
//   token thứ hai của tin nhắn giống commands/fun/tuongtac.js).

function removeVietnameseTones(str) {
	if (!str) return "";
	return str
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/đ/g, "d")
		.replace(/Đ/g, "D")
		.replace(/[^\p{L}\p{N} ]/gu, " ")
		.replace(/ +/g, " ")
		.trim();
}

function getKitsuTitle(attributes) {
	return (
		attributes?.titles?.en ||
		attributes?.titles?.en_jp ||
		attributes?.titles?.ja_jp ||
		attributes?.canonicalTitle ||
		"Không rõ tên"
	);
}

// Giữ export cũ: tra Kitsu, nay có timeout và không ném lỗi ra ngoài.
module.exports.Zisearch = async (params) => {
	try {
		const search = encodeURIComponent(removeVietnameseTones(params));
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 8000);
		try {
			const response = await fetch(`https://kitsu.io/api/edge/anime?filter[text]=${search}&page[limit]=5`, {
				signal: controller.signal,
			});
			if (!response.ok) return [];
			const body = await response.json().catch(() => null);
			return body?.data || [];
		} finally {
			clearTimeout(timer);
		}
	} catch {
		return [];
	}
};

module.exports.data = {
	name: "anime",
	alias: ["manga"],
	description: "Tra thông tin anime hoặc manga (MyAnimeList)",
	type: 1,
	options: [
		{
			name: "name",
			description: "Tên anime/manga bạn muốn tìm",
			type: 3,
			required: true,
			autocomplete: true,
		},
		{
			name: "type",
			description: "Tìm anime hay manga (mặc định anime)",
			type: 3,
			required: false,
			choices: [
				{ name: "Anime", value: "anime" },
				{ name: "Manga", value: "manga" },
			],
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
};

function errorEmbed(text) {
	return new EmbedBuilder().setColor("Red").setDescription(text);
}

function mediaEmbed(media, user) {
	const isManga = media.type === "manga";
	const fields = [
		{ name: "⭐ Điểm", value: media.score ? `${media.score}/10` : "Chưa có", inline: true },
		{
			name: isManga ? "📖 Chương" : "🎞️ Số tập",
			value: String((isManga ? media.chapters : media.episodes) ?? "Chưa rõ"),
			inline: true,
		},
		{ name: "📌 Trạng thái", value: statusVi(media.status), inline: true },
	];
	if (isManga && media.volumes) fields.push({ name: "📚 Số tập truyện", value: String(media.volumes), inline: true });
	if (media.year) fields.push({ name: "🗓️ Năm", value: String(media.year), inline: true });
	if (media.rank) fields.push({ name: "🏆 Hạng MAL", value: `#${media.rank}`, inline: true });
	if (!isManga && media.duration) fields.push({ name: "⏱️ Thời lượng/tập", value: media.duration, inline: true });
	if (media.genres.length) fields.push({ name: "🏷️ Thể loại", value: media.genres.join(", ").slice(0, 1024), inline: false });
	const creators = isManga ? media.authors : media.studios;
	if (creators.length) {
		fields.push({ name: isManga ? "✍️ Tác giả" : "🎬 Studio", value: creators.join(", ").slice(0, 1024), inline: false });
	}

	const embed = new EmbedBuilder()
		.setColor(isManga ? "#FF9FB2" : "#4ECDC4")
		.setTitle(`${isManga ? "📚" : "🍥"} ${media.title}`.slice(0, 256))
		.setDescription(media.synopsis ? `**Tóm tắt** (tiếng Anh, từ MyAnimeList):\n${media.synopsis}` : "Chưa có tóm tắt cho mục này.")
		.addFields(fields)
		.setFooter({
			text: `Nguồn: Jikan/MyAnimeList · Yêu cầu bởi ${user?.username || "bạn"}`.slice(0, 2048),
			iconURL: user?.displayAvatarURL?.({ size: 1024 }) ?? null,
		})
		.setTimestamp();
	if (media.url) embed.setURL(media.url);
	if (media.image) embed.setImage(media.image);
	return embed;
}

function kitsuEmbed(entry, user) {
	const anime = entry.attributes || {};
	const title = getKitsuTitle(anime);
	const embed = new EmbedBuilder()
		.setColor("#4ECDC4")
		.setTitle(`🍥 ${title}`.slice(0, 256))
		.setURL(`https://kitsu.io/anime/${entry.id}`)
		.setDescription(
			anime.synopsis
				? `**Tóm tắt** (tiếng Anh, từ Kitsu):\n${anime.synopsis.replace(/<[^>]*>/g, "").split("\n")[0].slice(0, 700)}`
				: "Chưa có tóm tắt cho anime này.",
		)
		.addFields([
			{ name: "⭐ Điểm", value: anime.averageRating ? `${anime.averageRating}%` : "Chưa có", inline: true },
			{ name: "🎞️ Số tập", value: String(anime.episodeCount ?? "Chưa rõ"), inline: true },
			{ name: "🗓️ Phát sóng", value: `${anime.startDate || "??"} → ${anime.endDate || "??"}`, inline: true },
		])
		.setFooter({
			text: `Nguồn dự phòng: Kitsu (Jikan đang lỗi) · Yêu cầu bởi ${user?.username || "bạn"}`.slice(0, 2048),
			iconURL: user?.displayAvatarURL?.({ size: 1024 }) ?? null,
		})
		.setTimestamp();
	const image = anime.posterImage?.original || anime.coverImage?.large;
	if (image) embed.setImage(image);
	return embed;
}

async function handleMedia({ rawQuery, type, user, send }) {
	// Value từ autocomplete có dạng "Tên:::mal_id:::anime|manga".
	const [namePart, idPart, typePart] = String(rawQuery || "").split(":::");
	const name = (namePart || "").trim();
	const kind = typePart === "manga" || type === "manga" ? "manga" : "anime";
	const label = kind === "manga" ? "manga" : "anime";
	if (!name && !idPart) {
		return send({
			embeds: [errorEmbed(`❌ Bạn nhập tên ${label} muốn tìm nhé, ví dụ: \`cs ${label} One Piece\`.`)],
		});
	}

	let media = null;
	let jikanError = null;
	try {
		if (idPart) media = await getMediaById({ id: idPart, type: kind }).catch(() => null);
		if (!media) {
			const results = await searchMedia({ query: name, type: kind, limit: 5 });
			media = results[0] || null;
		}
	} catch (err) {
		jikanError = err;
	}

	if (media) return send({ embeds: [mediaEmbed(media, user)] });

	// Jikan lỗi/không có kết quả: anime còn nguồn dự phòng Kitsu như bản cũ.
	if (kind === "anime" && name) {
		const kitsu = await module.exports.Zisearch(name);
		if (kitsu.length > 0) return send({ embeds: [kitsuEmbed(kitsu[0], user)] });
	}

	if (jikanError?.code === "RATE_LIMIT") {
		return send({
			embeds: [
				errorEmbed("❌ Nguồn tra cứu (Jikan) đang giới hạn tốc độ vì nhiều người tra cùng lúc. Bạn chờ vài giây rồi thử lại nhé."),
			],
		});
	}
	if (jikanError) {
		return send({
			embeds: [errorEmbed(`❌ Không tra được ${label} lúc này (nguồn Jikan đang lỗi). Bạn thử lại sau ít phút nhé.`)],
		});
	}
	return send({
		embeds: [errorEmbed(`❌ Không tìm thấy ${label} nào khớp với **${name}**. Bạn thử ghi tên tiếng Anh/Nhật gốc nhé.`)],
	});
}

/**
 * @param { object } command - object command
 * @param { import ("discord.js").CommandInteraction } command.interaction - interaction
 */
module.exports.execute = async ({ interaction }) => {
	try {
		await handleMedia({
			rawQuery: interaction.options?.getString?.("name", true) || "",
			type: interaction.options?.getString?.("type") || "anime",
			user: interaction.user,
			send: (payload) => interaction.editReply(payload),
		});
	} catch (err) {
		console.error("[anime]", err);
		await interaction.editReply({ embeds: [errorEmbed("❌ Có lỗi khi tra cứu. Bạn thử lại sau ít phút nhé.")] }).catch(() => {});
	}
};

/** Prefix: cs anime <tên> · cs manga <tên> (alias quyết định loại) */
module.exports.run = async ({ message, args }) => {
	try {
		const tokens = [...(args || [])];
		// Token thứ hai của tin nhắn là alias đã gõ ("cs manga ...").
		const invoked = String(message.content || "")
			.trim()
			.split(/\s+/)[1]
			?.toLowerCase();
		let type = invoked === "manga" ? "manga" : "anime";
		if (/^(anime|manga)$/i.test(tokens[0] || "")) type = tokens.shift().toLowerCase();
		await handleMedia({
			rawQuery: tokens.join(" ").trim(),
			type,
			user: message.author,
			send: (payload) => message.reply(payload),
		});
	} catch (err) {
		console.error("[anime]", err);
		await message.reply({ embeds: [errorEmbed("❌ Có lỗi khi tra cứu. Bạn thử lại sau ít phút nhé.")] }).catch(() => {});
	}
};

/**
 * Autocomplete qua Jikan (limit 5). Lưu ý: option "name" bắt buộc đứng
 * trước "type" theo luật Discord nên khi đang gõ tên, type có thể chưa
 * được chọn — lúc đó gợi ý mặc định là anime; value vẫn ghi rõ loại để
 * execute tra đúng mục đã chọn. Mọi lỗi (kể cả 429) đều trả rỗng.
 */
module.exports.autocomplete = async ({ interaction }) => {
	try {
		const focused = String(interaction.options?.getFocused?.() || "").trim();
		if (focused.length < 2) return interaction.respond([]);
		const type = interaction.options?.getString?.("type") === "manga" ? "manga" : "anime";
		const results = await searchMedia({ query: focused, type, limit: 5 });
		const choices = results.slice(0, 5).map((media) => ({
			name: `${media.title}${media.year ? ` (${media.year})` : ""}`.slice(0, 100),
			value: `${media.title.slice(0, 60)}:::${media.id}:::${media.type}`.slice(0, 100),
		}));
		return interaction.respond(choices);
	} catch {
		try {
			return interaction.respond([]);
		} catch {
			return null;
		}
	}
};
