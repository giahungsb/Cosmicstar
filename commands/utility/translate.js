const { EmbedBuilder } = require("discord.js");
const { LANGUAGES, languageName, isSupported, detectLangHeuristic, translateText } = require("../../utils/translateCore.js");

// Cosmicstar v3.1 (nhóm B): dịch thuật qua MyMemory (chính, không key) +
// @iamtraction/google-translate (dự phòng), xem utils/translateCore.js.
// - /translate text [to] [from]: không chọn "to" thì Anh -> Việt, Việt -> Anh.
// - cs dich <nội dung> (hoặc cs dich en <nội dung> để chỉ định ngôn ngữ đích).
// Bản cũ dùng option "lang" và không có try/catch (lỗi là sập lệnh), nay đổi
// thành "to"/"from" theo đặc tả v3.1 và bọc lỗi đầy đủ.

const CHOICES = [
	{ name: "Tiếng Việt", value: "vi" },
	{ name: "English", value: "en" },
	{ name: "Tiếng Trung (giản thể)", value: "zh-cn" },
	{ name: "Tiếng Nhật", value: "ja" },
	{ name: "Tiếng Hàn", value: "ko" },
	{ name: "Tiếng Thái", value: "th" },
	{ name: "Tiếng Pháp", value: "fr" },
	{ name: "Tiếng Đức", value: "de" },
	{ name: "Tiếng Tây Ban Nha", value: "es" },
];

module.exports.data = {
	name: "translate",
	alias: ["dich"],
	description: "Dịch văn bản giữa các ngôn ngữ",
	type: 1, // slash command
	options: [
		{
			name: "text",
			description: "Nội dung cần dịch",
			type: 3, // string
			required: true,
			autocomplete: true,
		},
		{
			name: "to",
			description: "Dịch sang ngôn ngữ (trống = Việt <-> Anh tự động)",
			type: 3,
			required: false,
			choices: CHOICES,
		},
		{
			name: "from",
			description: "Ngôn ngữ gốc (trống = tự nhận diện Việt/Anh)",
			type: 3,
			required: false,
			choices: [{ name: "Tự nhận diện", value: "auto" }, ...CHOICES],
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
};

function errorEmbed(text) {
	return new EmbedBuilder().setColor("Red").setDescription(text);
}

function clip(text, max) {
	const clean = String(text || "");
	return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

async function handleTranslate({ text, to, from, user, send }) {
	const original = String(text || "").trim();
	if (!original) {
		return send({
			embeds: [errorEmbed("❌ Bạn chưa nhập nội dung cần dịch. Ví dụ: `cs dich hello world` hoặc `/translate text: xin chào`.")],
		});
	}
	// Không chọn ngôn ngữ đích: gốc Việt -> Anh, còn lại -> Việt.
	const target = to || (detectLangHeuristic(original) === "vi" ? "en" : "vi");
	try {
		const result = await translateText({ text: original, from: from || "auto", to: target });
		const sourceLabel = result.source === "mymemory" ? "MyMemory" : result.source === "google" ? "Google Translate" : "—";
		const embed = new EmbedBuilder()
			.setColor("Random")
			.setTitle(`🌐 ${languageName(result.from)} → ${languageName(result.to)}`)
			.addFields(
				{ name: `Bản gốc (${languageName(result.from)})`, value: clip(original, 1024) },
				{ name: `Bản dịch (${languageName(result.to)})`, value: clip(result.text, 1024) },
			)
			.setFooter({
				text: [
					`Nguồn dịch: ${sourceLabel}`,
					result.truncated ? "Nội dung dài nên chỉ dịch phần đầu" : null,
					`Yêu cầu bởi ${user?.username || "bạn"}`,
				]
					.filter(Boolean)
					.join(" · ")
					.slice(0, 2048),
				iconURL: user?.displayAvatarURL?.({ size: 1024 }) ?? null,
			})
			.setTimestamp();
		return send({ embeds: [embed] });
	} catch (err) {
		return send({ embeds: [errorEmbed(`❌ ${err?.message || "Dịch không thành công, bạn thử lại sau nhé."}`)] });
	}
}

/**
 * @param { object } command - object command
 * @param { import ("discord.js").CommandInteraction } command.interaction - interaction
 * @param { import('../../lang/vi.js') } command.lang - language
 */
module.exports.execute = async ({ interaction }) => {
	try {
		await handleTranslate({
			text: interaction.options?.getString?.("text", true) || "",
			to: interaction.options?.getString?.("to") || null,
			from: interaction.options?.getString?.("from") || "auto",
			user: interaction.user,
			send: (payload) => interaction.editReply(payload),
		});
	} catch (err) {
		console.error("[translate]", err);
		await interaction.editReply({ embeds: [errorEmbed("❌ Có lỗi khi dịch. Bạn thử lại sau ít phút nhé.")] }).catch(() => {});
	}
};

/** Prefix: cs dich <nội dung> · cs dich <mã ngôn ngữ> <nội dung> (vd: cs dich ja xin chào) */
module.exports.run = async ({ message, args }) => {
	try {
		const tokens = [...(args || [])];
		let to = null;
		if (tokens.length > 1 && isSupported(tokens[0].toLowerCase())) {
			to = tokens.shift().toLowerCase();
		}
		await handleTranslate({
			text: tokens.join(" ").trim(),
			to,
			from: "auto",
			user: message.author,
			send: (payload) => message.reply(payload),
		});
	} catch (err) {
		console.error("[translate]", err);
		await message.reply({ embeds: [errorEmbed("❌ Có lỗi khi dịch. Bạn thử lại sau ít phút nhé.")] }).catch(() => {});
	}
};

/**
 * Autocomplete an toàn: không gọi API dịch theo từng phím gõ (bản cũ làm vậy
 * nên dễ chậm/hết hạn mức), chỉ gợi lại chính nội dung đang gõ nếu đủ ngắn.
 * Mọi lỗi đều nuốt và trả danh sách rỗng, không bao giờ crash.
 */
module.exports.autocomplete = async ({ interaction }) => {
	try {
		const focused = interaction.options?.getFocused?.() ?? interaction.options?.getString?.("text") ?? "";
		const text = String(focused || "").trim();
		if (!text || text.length > 100) return interaction.respond([]);
		return interaction.respond([{ name: `Dịch: ${text}`.slice(0, 100), value: text }]);
	} catch {
		try {
			return interaction.respond([]);
		} catch {
			return null;
		}
	}
};

// Giữ export cũ cho tương thích nếu nơi khác còn đọc bảng ngôn ngữ.
module.exports.language = { auto: "Tự nhận diện", ...LANGUAGES };
