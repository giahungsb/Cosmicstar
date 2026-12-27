const { useHooks } = require("zihooks");

module.exports.data = {
	name: "B_huntMore",
	type: "button",
	cooldown: 0,
};

/**
 * @param { object } button - object button
 * @param { import ("discord.js").ButtonInteraction } button.interaction - button interaction
 * @param { import('../../lang/vi.js') } button.lang - language
 * @returns
 */

module.exports.execute = async ({ interaction, lang }) => {
	if (!useHooks) {
		console.error("useHooks is not available");
		return (
			interaction?.reply?.({ content: "System is under maintenance, please try again later.", ephemeral: true }) ||
			console.error("No interaction available")
		);
	}
	const Command = useHooks.get("commands");
	const target = Command?.get("hunt");
	if (!target) {
		return interaction.reply({ content: "Lệnh không khả dụng lúc này.", ephemeral: true }).catch(() => {});
	}
	return target.execute({ interaction, lang });
};
