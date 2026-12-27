// Cosmicstar v3.0.2: phân trang help dùng chung cho menu chọn danh mục
// (S_Help) và nút lật trang (B_help_prev/B_help_next).
// Trước đây S_Help chỉ cập nhật embed, không gắn nút lật trang; hai
// handler nút lại chờ footer "SHELP|..." không bao giờ được tạo và gọi
// hàm paginateCommands/buildOriginalComponents không tồn tại, nên help
// hiện "Page: 1/3" mà không lật sang trang 2/3 được.
// Trạng thái trang/danh mục/chủ embed mã hóa trong customId dạng
// "Tên:ownerId:danhMuc:trang" (dispatcher định tuyến theo tên trước ":").
const { gameHelpText } = require("./gameHelp.js");

const EMBED_LIMIT = 4095;
const CATEGORIES = [
	"guild_commands",
	"msg_commands",
	"context_commands",
	"player_buttons",
	"game_commands",
	"voice_commands",
];

function paginateLines(lines, limit = EMBED_LIMIT) {
	const pages = [];
	let current = "";
	for (const line of lines) {
		if (current && (current + line).length > limit) {
			pages.push(current);
			current = "";
		}
		current += line;
	}
	if (current.length) pages.push(current);
	return pages.length ? pages : [""];
}

function clampPage(page, totalPages) {
	const total = Math.max(1, totalPages || 1);
	const wanted = Number.parseInt(page, 10);
	if (!Number.isFinite(wanted)) return 1;
	return Math.min(total, Math.max(1, wanted));
}

// customId nút: B_help_next:<ownerId>:<category>:<trangHiệnTại>
function buildPageCustomId(action, ownerId, category, page) {
	return `${action}:${ownerId}:${category}:${page}`;
}

function parsePageCustomId(customId) {
	const [action, ownerId, category, page] = String(customId || "").split(":");
	if (!ownerId || !CATEGORIES.includes(category)) return null;
	return { action, ownerId, category, page: Number.parseInt(page, 10) || 1 };
}

function isOwner(ownerId, userId) {
	return Boolean(ownerId) && String(ownerId) === String(userId);
}

// Dựng nội dung từng trang cho một danh mục. deps tiêm vào để test stub:
// { guildCommands, contextCommands, mCommandsf, playerButtons, voiceCommands }
function buildCategoryPages(selection, { lang, config, deps }) {
	switch (selection) {
		case "game_commands":
			return paginateLines([gameHelpText()]);
		case "guild_commands": {
			const lines = [`# ${lang.Help.GuildCommands}:\n\n`];
			for (const cmd of deps.guildCommands || []) {
				if (cmd.options?.at(0)?.type === 1) {
					for (const option of cmd.options) {
						if (option.type === 1) {
							lines.push(`</${cmd.name} ${option.name}:${cmd.id}>: ${option.description}\n`);
						}
					}
				} else {
					lines.push(`</${cmd.name}:${cmd.id}>: ${cmd.description}\n`);
				}
			}
			return paginateLines(lines);
		}
		case "msg_commands": {
			const lines = [`# ${lang.Help.MessCommands}:\n\n`];
			for (const [, cmds] of deps.mCommandsf || []) {
				if (!("run" in cmds)) continue;
				const cmd = cmds.data;
				if (!cmd) continue;
				let row = `\`${config.prefix}${cmd.name}`;
				if (cmd.alias) for (const alias of cmd.alias) row += ` | ${config.prefix}${alias}`;
				row += `\`: ${cmd.description}\n`;
				lines.push(row);
				if (cmd.Moptions) {
					for (const option of cmd.Moptions) {
						lines.push(`\t\t\t\t‣ \`${config.Moptions || "--"}${option.name}\`: ${option.description}\n`);
					}
				}
			}
			return paginateLines(lines);
		}
		case "context_commands": {
			const lines = [`# ${lang.Help.ContextCommands}:\n\n`];
			for (const cmd of deps.contextCommands || []) lines.push(`### ${cmd.name}\n\n`);
			return paginateLines(lines);
		}
		case "player_buttons": {
			const lines = [`# ${lang.Help.PlayerButtons}:\n\n`];
			for (const btn of deps.playerButtons || []) {
				lines.push(`** ${btn.icon} ${btn.name}**\n* ${btn.description}\n\n`);
			}
			return paginateLines(lines);
		}
		case "voice_commands": {
			const lines = [`# ${lang.Help.VoiceCommands}:\n\n`];
			for (const cmd of deps.voiceCommands || []) {
				lines.push(`- **${cmd.name}**\n - ${cmd.description}\n - **Ví dụ:** \`${cmd.example}\`\n\n`);
			}
			lines.push(
				`\n## ❗ ${lang.Help.Attention}\n- ${lang?.voiceCommands?.Note}\n\n## 💡 ${lang.Help.Note}\n- ${lang?.voiceCommands?.LanguageNote}`,
			);
			return paginateLines(lines);
		}
		default:
			return [lang.Help.Placeholder];
	}
}

function buildSelectMenuRow({ lang, ownerId }) {
	const { ActionRowBuilder, StringSelectMenuBuilder } = require("discord.js");
	const selectMenu = new StringSelectMenuBuilder()
		.setCustomId(`S_Help:${ownerId}`)
		.setPlaceholder(lang.Help.Placeholder)
		.setMinValues(1)
		.setMaxValues(1)
		.addOptions([
			{
				emoji: "<:section:1254203682686373938>",
				label: lang.Help.GuildCommands,
				value: "guild_commands",
				description: lang.Help.GuildCommandsDescription || "Xem danh sách các lệnh có thể sử dụng trong server",
			},
			{
				emoji: "<:section:1254203682686373938>",
				label: lang.Help.MessCommands,
				value: "msg_commands",
				description: lang.Help.MessCommandsDescription || "Xem danh sách các lệnh có thể sử dụng trong server",
			},
			{
				emoji: "<:zi_user:1253090627923611709>",
				label: lang.Help.ContextCommands,
				value: "context_commands",
				description: lang.Help.ContextCommandsDescription || "Xem danh sách các lệnh có thể sử dụng trong context menu",
			},
			{
				emoji: "<:zi_music:1253090631668994132>",
				label: lang.Help.PlayerButtons,
				value: "player_buttons",
				description: lang.Help.PlayerButtonsDescription || "Xem danh sách các button có thể sử dụng trong music player",
			},
			{
				emoji: "🦁",
				label: lang.Help.GameCommands || "Săn thú & xã hội",
				value: "game_commands",
				description: lang.Help.GameCommandsDescription || "Hunt, battle, đội hình, shop, kết duyên, trade và các lệnh game v3.0",
			},
			{
				emoji: "<:zi_voice:1253090469328453733>",
				label: lang.Help.VoiceCommands,
				value: "voice_commands",
				description: lang.Help.VoiceCommandsDescription || "Xem danh sách các lệnh có thể sử dụng bằng giọng nói",
			},
		]);
	return new ActionRowBuilder().addComponents(selectMenu);
}

function buildSupportRow({ config, botUserId }) {
	const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
	const ZiIcons = require("../utility/icon.js");
	return new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setLabel("Support Server")
			.setStyle(ButtonStyle.Link)
			.setEmoji(ZiIcons.fillter)
			.setURL(config?.botConfig?.SupportServer || "https://discord.gg/THAY-BANG-LINK-SERVER-CUA-BAN"),
		new ButtonBuilder()
			.setLabel("Invite Bot")
			.setStyle(ButtonStyle.Link)
			.setEmoji(ZiIcons.fillter)
			.setURL(
				config?.botConfig?.InviteBot ||
					`https://discord.com/oauth2/authorize?client_id=${botUserId}`,
			),
	);
}

function buildPageRow({ ownerId, category, page, totalPages }) {
	const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
	return new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId(buildPageCustomId("B_help_prev", ownerId, category, page))
			.setLabel("◀ Trang trước")
			.setStyle(ButtonStyle.Secondary)
			.setDisabled(page <= 1),
		new ButtonBuilder()
			.setCustomId(buildPageCustomId("B_help_next", ownerId, category, page))
			.setLabel("Trang sau ▶")
			.setStyle(ButtonStyle.Secondary)
			.setDisabled(page >= totalPages),
	);
}

// View hoàn chỉnh cho một trang danh mục: embed + menu + nút lật trang
// (nếu hơn 1 trang) + hàng Support/Invite.
function buildHelpView({ interaction, lang, config, selection, page, pages }) {
	const { EmbedBuilder } = require("discord.js");
	const totalPages = pages.length;
	const current = clampPage(page, totalPages);
	const ownerId = interaction.user.id;

	const footerText =
		totalPages > 1
			? `Trang ${current}/${totalPages} • ${lang.until.requestBy} ${interaction.user?.username}`
			: `${lang.until.requestBy} ${interaction.user?.username}`;

	const embed = new EmbedBuilder()
		.setAuthor({
			name: `${interaction.client.user.username} Help:`,
			iconURL: interaction.client.user.displayAvatarURL({ size: 1024 }),
		})
		.setDescription(pages[current - 1])
		.setColor(lang?.color || "Random")
		.setFooter({
			text: footerText,
			iconURL: interaction.user.displayAvatarURL({ size: 1024 }),
		})
		.setTimestamp();

	const components = [buildSelectMenuRow({ lang, ownerId })];
	if (totalPages > 1) {
		components.push(buildPageRow({ ownerId, category: selection, page: current, totalPages }));
	}
	components.push(buildSupportRow({ config, botUserId: interaction.client.user.id }));

	return { embeds: [embed], components, page: current, totalPages };
}

const USER_ONLY_MESSAGE = "Menu trợ giúp này chỉ người gọi lệnh mới điều khiển được thôi nha.";

module.exports = {
	EMBED_LIMIT,
	CATEGORIES,
	USER_ONLY_MESSAGE,
	paginateLines,
	clampPage,
	buildPageCustomId,
	parsePageCustomId,
	isOwner,
	buildCategoryPages,
	buildSelectMenuRow,
	buildSupportRow,
	buildPageRow,
	buildHelpView,
};
