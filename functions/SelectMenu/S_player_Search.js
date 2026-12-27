const { useHooks } = require("zihooks");

module.exports.data = {
	name: "S_player_Search",
	type: "SelectMenu",
	category: "musix",
	ckeckVoice: true,
};

/**
 * @param { object } selectmenu - object selectmenu
 * @param { import ("discord.js").StringSelectMenuInteraction } selectmenu.interaction - selectmenu interaction
 * @param { import('../../lang/vi.js') } selectmenu.lang - language
 */

module.exports.execute = async ({ interaction, lang, player }) => {
	// Check if useHooks is available
	if (!useHooks) {
		console.error("useHooks is not available");
		return (
			interaction?.reply?.({ content: "System is under maintenance, please try again later.", ephemeral: true }) ||
			console.error("No interaction available")
		);
	}
	const query = interaction.values?.at(0);
	if (query === "B_cancel") return interaction.message.delete().catch((e) => {});
	const lockOwnerId = player?.userdata?.requestedBy?.id ?? player?.userdata?.requestedBy;
	if (player?.connection && player.userdata?.LockStatus && lockOwnerId !== interaction.user?.id) {
		return interaction.reply({
			content: lang.until?.noPermission || "❌ | Player đang bị khóa bởi người khác.",
			ephemeral: true,
		});
	}
	const command = useHooks.get("functions").get("playerController");
	await command.execute(interaction, query, lang);
	return;
};
