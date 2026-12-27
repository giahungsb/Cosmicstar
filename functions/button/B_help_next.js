const { useHooks } = require("zihooks");
const SHelpModule = require("../SelectMenu/S_Help.js");
const {
	USER_ONLY_MESSAGE,
	buildCategoryPages,
	buildHelpView,
	clampPage,
	isOwner,
	parsePageCustomId,
} = require("../../utils/helpPages.js");

module.exports.data = {
	name: "B_help_next",
	type: "button",
	cooldown: 0, // điều hướng giao diện, không cooldown (v3.2.1)
};

// Cosmicstar v3.0.2: lật sang trang sau. Trạng thái nằm trong customId
// "B_help_next:<ownerId>:<danhMuc>:<trangHiệnTại>" (bản cũ chờ footer
// "SHELP|..." không bao giờ được tạo nên nút không hoạt động).
module.exports.execute = async ({ interaction, lang }) => {
	const state = parsePageCustomId(interaction.customId);
	if (!state || !isOwner(state.ownerId, interaction.user.id)) {
		return await interaction.reply({ content: USER_ONLY_MESSAGE, ephemeral: true });
	}

	const config = useHooks.get("config");
	const deps = await SHelpModule.loadDeps(interaction, lang);
	const pages = buildCategoryPages(state.category, { lang, config, deps });
	const page = clampPage(state.page + 1, pages.length);
	const view = buildHelpView({ interaction, lang, config, selection: state.category, page, pages });
	await interaction.update({ embeds: view.embeds, components: view.components });
};
