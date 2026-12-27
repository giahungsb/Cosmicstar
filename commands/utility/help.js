const { EmbedBuilder } = require("discord.js");
const config = require("zihooks").useHooks.get("config");
const { buildSelectMenuRow, buildSupportRow } = require("../../utils/helpPages.js");

function buildHelpMenu({ user, bot, lang }) {
	const embed = new EmbedBuilder()
		.setAuthor({
			name: `${bot.user.username} Help:`,
			iconURL: bot.user.displayAvatarURL({ size: 1024 }),
		})
		.setDescription(lang.Help.Placeholder)
		.setColor(lang?.color || "Random")
		.setImage(config.botConfig?.Banner || null)
		.setFooter({
			text: `${lang.until.requestBy} ${user?.username}`,
			iconURL: user.displayAvatarURL({ size: 1024 }),
		})
		.setTimestamp();

	// Cosmicstar v3.0.2: customId menu kèm ownerId để chỉ người gọi
	// /help điều khiển được embed; nút lật trang gắn khi chọn danh mục.
	return {
		embeds: [embed],
		components: [
			buildSelectMenuRow({ lang, ownerId: user.id }),
			buildSupportRow({ config, botUserId: bot.user.id }),
		],
		fetchReply: true,
	};
}

module.exports.data = {
	name: "help",
	description: "Help",
	type: 1, // slash command
	options: [],
	integration_types: [0],
	contexts: [0, 1],
	alias: ["h"],
};

/**
 * @param { object } command - object command
 * @param { import ("discord.js").CommandInteraction } command.interaction - interaction
 * @param { import('../../lang/vi.js') } lang
 */

module.exports.execute = async ({ interaction, lang }) => {
	await interaction.deferReply();

	const menu = buildHelpMenu({ user: interaction.user, bot: interaction.client, lang });
	await interaction.editReply(menu);
	return;
};

/**
 * @param { object } command - object command
 * @param { import ("discord.js").Message } command.message - interaction
 * @param { import('../../lang/vi.js') } lang
 */

module.exports.run = async ({ message, lang }) => {
	const menu = buildHelpMenu({ user: message.author, bot: message.client, lang });
	await message.reply(menu);
	return;
};
