const { getPlayer } = require("ziplayer");
const { useHooks } = require("zihooks");

module.exports.data = {
	name: "B_queue_refresh",
	type: "button",
	category: "musix",
};

/**
 * @param { object } button - object button
 * @param { import ("discord.js").ButtonInteraction } button.interaction - button interaction
 * @param { import('../../lang/vi.js') } button.lang - language
 * @returns
 */

module.exports.execute = async ({ interaction, lang, player: injectedPlayer }) => {
	// Check if useHooks is available
	if (!useHooks) {
		console.error("useHooks is not available");
		return (
			interaction?.reply?.({ content: "System is under maintenance, please try again later.", ephemeral: true }) ||
			console.error("No interaction available")
		);
	}
	const voiceChannel = interaction.member?.voice?.channel;
	const player = injectedPlayer ?? getPlayer(`${interaction.guild.id}::${voiceChannel?.id}`);
	if (!player) return interaction.reply({ content: lang.music.NoPlaying, ephemeral: true });

	const QueueTrack = useHooks.get("functions").get("Queue");
	await QueueTrack.execute({ interaction, player, pageDelta: 0 });
	return;
};
