const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { createImageStudioAttachment } = require("../../utility/imageStudio");
const { fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { CATEGORIES, CATEGORY_KEYS, normalizeCategory, rankUsers, rankInGuild } = require("../../utils/leaderboardCore.js");
const { settleWeekly } = require("../../utils/weekly.js");

// Cosmicstar v3.0 đợt 2: bảng xếp hạng nhiều hạng mục — cấp độ (ảnh như cũ),
// Tinh Tú, may mắn, chuỗi săn, giàu Star, sưu tập loài, đua tuần.
// Mở bảng cũng tiện tay chốt thưởng tuần trước nếu đã qua Chủ nhật
// (settleWeekly tự chống trao lặp; extension chạy mỗi giờ là đường chính).

const MEDALS = ["🥇", "🥈", "🥉"];

module.exports.data = {
	name: "leaderboard",
	alias: ["xephang", "bxh", "top"],
	description: "Bảng xếp hạng: cấp độ, Tinh Tú, may mắn, chuỗi săn, giàu Star, sưu tập, đua tuần",
	type: 1,
	options: [
		{
			type: 3,
			name: "hangmuc",
			description: "Hạng mục muốn xem (để trống = cấp độ)",
			required: false,
			choices: CATEGORY_KEYS.map((key) => ({ name: `${CATEGORIES[key].icon} ${CATEGORIES[key].label}`, value: key })),
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	cooldown: 0,
};

function categorySelectRow(current) {
	const menu = new StringSelectMenuBuilder()
		.setCustomId("S_bxh")
		.setPlaceholder("🏆 Chọn hạng mục xếp hạng...")
		.setMinValues(1)
		.setMaxValues(1)
		.addOptions(
			CATEGORY_KEYS.map((key) => ({
				label: CATEGORIES[key].label,
				value: key,
				emoji: CATEGORIES[key].icon,
				default: key === current,
			})),
		);
	return new ActionRowBuilder().addComponents(menu);
}

function rankLine(label, ranked, totalLabel) {
	if (!ranked) return null;
	if (!ranked.self) return `${label}: bạn chưa có hạng ở bảng này — cố lên nha!`;
	return `${label}: bạn hạng **#${fmt(ranked.self.rank)}**/${fmt(ranked.total)} ${totalLabel} · ${ranked.self.display}`;
}

async function guildMemberIds(interaction) {
	if (!interaction.guild) return null;
	try {
		const cache = interaction.guild.members?.cache;
		if (cache && cache.size > 1) return [...cache.keys()];
		const fetched = await interaction.guild.members.fetch().catch(() => null);
		if (fetched && fetched.size) return [...fetched.keys()];
		return cache ? [...cache.keys()] : null;
	} catch {
		return null;
	}
}

// Ảnh cấp độ như bản cũ, nhưng có trần thời gian + bắt lỗi: dịch vụ ảnh
// chậm/lỗi thì rơi về embed chữ thay vì treo lệnh.
async function levelImage(interaction, ranked) {
	const entries = [];
	for (const row of ranked.top) {
		const member = await interaction.client.users.fetch(row.userID).catch(() => null);
		if (!member) continue;
		entries.push({
			rank: row.rank,
			username: member.displayName || member.username,
			handle: `@${member.username}`,
			avatar: member.displayAvatarURL({ size: 1024, forceStatic: true, extension: "png" }),
			level: row.user.level ?? 0,
			xp: row.user.xp ?? 0,
		});
	}
	if (!entries.length) return null;
	const attachmentPromise = createImageStudioAttachment(
		{
			type: "leaderboard",
			data: {
				guildIcon:
					interaction.guild?.iconURL({ size: 1024, extension: "png" }) ||
					interaction.client.user.displayAvatarURL({ size: 1024, forceStatic: true, extension: "png" }),
				items: entries.slice(0, 10),
			},
		},
		"leaderboard.png",
	);
	const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 20000).unref?.());
	return Promise.race([attachmentPromise.catch(() => null), timeout]);
}

function boardEmbed(interaction, ranked, guildRanked) {
	const lines = ranked.top.length
		? ranked.top.map((row) => `${MEDALS[row.rank - 1] || `**#${row.rank}**`} <@${row.userID}> — ${row.display}`)
		: ["Chưa có ai ghi điểm ở bảng này. Người đầu tiên là bạn chăng? ✨"];
	const selfLines = [rankLine("🌍 Toàn cục", ranked, "người chơi"), guildRanked ? rankLine("🏠 Trong server này", guildRanked, "thành viên") : null].filter(Boolean);
	const weekNote = ranked.category === "tuan" ? `\nTuần bắt đầu thứ Hai ${ranked.weekLabel} (giờ VN) — chốt thưởng top 3 sau Chủ nhật: hộp quà + danh hiệu quán quân.` : "";
	return new EmbedBuilder()
		.setTitle(`${ranked.icon} Bảng xếp hạng ${ranked.label}`)
		.setColor("#FFD166")
		.setDescription(`${lines.join("\n")}\n\n${selfLines.join("\n")}${weekNote}`)
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client?.user?.displayAvatarURL?.() })
		.setTimestamp();
}

module.exports.execute = async ({ interaction, lang, category }) => {
	const isButton = typeof interaction.isButton === "function" && interaction.isButton();
	const isSelect = typeof interaction.isStringSelectMenu === "function" && interaction.isStringSelectMenu();
	if (!isButton && !isSelect && typeof interaction.deferReply === "function" && !interaction.deferred && !interaction.replied) {
		await interaction.deferReply().catch(() => {});
	}

	const db = useHooks.get("db");
	if (!db?.ZiUser) {
		const payload = { content: lang?.until?.noDB || "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true };
		if (isButton || isSelect) return interaction.reply(payload).catch(() => {});
		return interaction.editReply(payload).catch(() => {});
	}

	// Chốt tuần trước nếu đến hạn (không chặn bảng nếu DB phụ lỗi).
	await settleWeekly(db).catch(() => null);

	const categoryKey = normalizeCategory(category || interaction.options?.getString?.("hangmuc"));
	const projection = CATEGORIES[categoryKey].projection;
	const users = (await db.ZiUser.find({}, projection)) || [];
	const selfId = interaction.user.id;
	const ranked = rankUsers(users, categoryKey, { selfId, limit: 10 });
	const memberIds = await guildMemberIds(interaction);
	const guildRanked = memberIds ? rankInGuild(users, categoryKey, memberIds, { selfId, limit: 10 }) : null;

	let response;
	if (categoryKey === "capdo") {
		const attachment = await levelImage(interaction, ranked).catch(() => null);
		if (attachment) {
			const selfLines = [rankLine("🌍 Toàn cục", ranked, "người chơi"), guildRanked ? rankLine("🏠 Trong server này", guildRanked, "thành viên") : null].filter(Boolean);
			response = { content: `📈 **Bảng xếp hạng Cấp độ**\n${selfLines.join("\n")}`, files: [attachment], embeds: [], components: [categorySelectRow(categoryKey)] };
		}
	}
	if (!response) {
		response = { content: "", files: [], embeds: [boardEmbed(interaction, ranked, guildRanked)], components: [categorySelectRow(categoryKey)] };
	}

	if (isButton || isSelect) {
		// Nút/menu trên tin nhắn bảng cũ: sửa tại chỗ.
		if (interaction.message?.edit) {
			await interaction.deferUpdate?.().catch(() => {});
			return interaction.message.edit(response).catch(() => interaction.reply({ ...response, ephemeral: true }).catch(() => {}));
		}
		return interaction.reply(response).catch(() => {});
	}
	return interaction.editReply(response).catch(() => interaction.channel?.send(response).catch(() => {}));
};
