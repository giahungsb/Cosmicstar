const { useHooks } = require("zihooks");
const { ensureUser } = require("../../utils/shopCore.js");
const { ensureStarterGrant } = require("../../utils/starterGrant.js");
const { chooseCompanion, renameCompanion, releaseCompanion, feedCompanion, playCompanion } = require("../../utils/companionCore.js");
const { findSpecies } = require("../../utils/speciesInfo.js");
const { companionEmbed, companionRows, companionResultEmbed, companionChangeConfirm } = require("../../utils/dot3Ui.js");

// Cosmicstar v3.0 đợt 3: thú cưng đồng hành có tên riêng.
// Prefix: cs thucung · cs thucung chon meo Mit · cs thucung choan ·
// cs thucung choi · cs thucung doiten Bông · cs thucung tha
// Slash: /thucung xem|chon|choan|choi|doiten|tha
module.exports.data = {
	name: "thucung",
	alias: ["companion", "bandonghanh"],
	description: "Thú cưng đồng hành: chọn loài, đặt tên, cho ăn, chơi cùng, tăng thân thiết",
	type: 1,
	options: [
		{ type: 1, name: "xem", description: "Xem thẻ thú cưng đồng hành" },
		{
			type: 1,
			name: "chon",
			description: "Chọn loài trong vườn làm bạn đồng hành",
			options: [
				{ type: 3, name: "loai", description: "Tên loài, vd: meo, chuot dong, lion", required: true },
				{ type: 3, name: "ten", description: "Tên riêng cho bạn đồng hành (tối đa 24 ký tự)", required: false },
			],
		},
		{ type: 1, name: "choan", description: "Cho bạn đồng hành ăn (50 Star, hồi 1 giờ)" },
		{ type: 1, name: "choi", description: "Chơi cùng bạn đồng hành (miễn phí, hồi 1 giờ)" },
		{
			type: 1,
			name: "doiten",
			description: "Đổi tên bạn đồng hành",
			options: [{ type: 3, name: "ten", description: "Tên mới (tối đa 24 ký tự)", required: true }],
		},
		{ type: 1, name: "tha", description: "Thả bạn đồng hành về vườn" },
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	cooldown: 0,
};

const ACTION_ALIASES = {
	xem: "xem",
	view: "xem",
	chon: "chon",
	choose: "chon",
	adopt: "chon",
	choan: "choan",
	an: "choan",
	feed: "choan",
	choi: "choi",
	play: "choi",
	doiten: "doiten",
	rename: "doiten",
	tha: "tha",
	release: "tha",
};

async function showCard(interaction, DataBase, userId, userName) {
	const userDB = await ensureUser(DataBase, userId);
	return interaction.reply({ embeds: [companionEmbed(interaction, userDB, userName)], components: companionRows(interaction, userDB, userId) });
}

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const action = interaction._dot3Action || interaction.options?.getSubcommand?.(false) || "xem";

	if (action === "chon") {
		const loai = interaction.options?.getString("loai")?.trim();
		const ten = interaction.options?.getString("ten")?.trim();
		if (!loai) return showCard(interaction, DataBase, userId, userName);
		// Lần đầu chưa có hồ sơ: tạo hồ sơ + quà khởi đầu trước, tránh no_user.
		await ensureStarterGrant(DataBase, userId);
		const result = await chooseCompanion(DataBase, userId, loai, ten);
		if (!result.ok && result.reason === "needs_confirm_reset") {
			return interaction.reply(companionChangeConfirm(interaction, result, userId));
		}
		if (!result.ok) return interaction.reply({ embeds: [companionResultEmbed(interaction, result)], ephemeral: true });
		const userDB = result.user;
		return interaction.reply({
			content: result.renamedOnly ? undefined : `🎉 **${result.companion.name}** chính thức thành bạn đồng hành của bạn!`,
			embeds: [companionEmbed(interaction, userDB, userName)],
			components: companionRows(interaction, userDB, userId),
		});
	}

	if (action === "choan" || action === "choi") {
		const result = action === "choan" ? await feedCompanion(DataBase, userId) : await playCompanion(DataBase, userId);
		return interaction.reply({ embeds: [companionResultEmbed(interaction, result)], ephemeral: !result.ok });
	}

	if (action === "doiten") {
		const ten = interaction.options?.getString("ten")?.trim();
		if (!ten) return interaction.reply({ content: "Đặt tên mới là gì nè? `cs thucung doiten Bông`", ephemeral: true });
		const result = await renameCompanion(DataBase, userId, ten);
		if (!result.ok) return interaction.reply({ embeds: [companionResultEmbed(interaction, result)], ephemeral: true });
		return interaction.reply({
			embeds: [companionEmbed(interaction, result.user, userName)],
			components: companionRows(interaction, result.user, userId),
		});
	}

	if (action === "tha") {
		const result = await releaseCompanion(DataBase, userId);
		return interaction.reply({ embeds: [companionResultEmbed(interaction, result)], ephemeral: !result.ok });
	}

	return showCard(interaction, DataBase, userId, userName);
};

// Tách "chuot dong Mit" thành loài "chuot dong" + tên "Mit": thử các
// cách cắt, ưu tiên loài khớp khít dài nhất; dấu "|" thì cắt thẳng.
function splitSpeciesAndName(tokens) {
	const joined = tokens.join(" ");
	if (joined.includes("|")) {
		const [loai, ...rest] = joined.split("|");
		return { loai: loai.trim(), ten: rest.join("|").trim() || null };
	}
	let best = null;
	for (let i = 1; i <= tokens.length; i++) {
		const candidate = tokens.slice(0, i).join(" ");
		const { found } = findSpecies(candidate);
		if (found && found.score === 0) best = { loai: candidate, ten: tokens.slice(i).join(" ") || null };
	}
	if (best) return best;
	return { loai: tokens[0] || null, ten: tokens.slice(1).join(" ") || null };
}

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const action = ACTION_ALIASES[String(tokens[0] || "").toLowerCase()] || "xem";
	const rest = ACTION_ALIASES[String(tokens[0] || "").toLowerCase()] ? tokens.slice(1) : tokens;
	let loai = null;
	let ten = null;
	if (action === "chon") ({ loai, ten } = splitSpeciesAndName(rest));
	if (action === "doiten") ten = rest.join(" ") || null;
	message._dot3Action = action;
	message.options = {
		getSubcommand: () => action,
		getString: (name) => (name === "loai" ? loai : name === "ten" ? ten : null),
	};
	return module.exports.execute({ interaction: message });
};
