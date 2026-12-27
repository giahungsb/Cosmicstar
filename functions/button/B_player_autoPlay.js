module.exports.data = {
	name: "B_player_autoPlay",
	type: "button",
	category: "musix",
	lock: true,
	ckeckVoice: true,
};

/**
 * @param { object } button - object button
 * @param { import ("discord.js").ButtonInteraction } button.interaction - button interaction
 * @param { import('../../lang/vi.js') } button.lang - language
 * @param {import("ziplayer").Player} button.player - player
 * @returns
 */

module.exports.execute = async ({ interaction, lang, player }) => {
	await interaction.deferUpdate().catch(() => {});
	if (!player?.connection) return interaction.followUp({ content: lang.music.NoPlaying, ephemeral: true });
	const enabling = !player.autoPlay();
	player.autoPlay(enabling);
	// Chỉ skip để kích autoplay khi vừa bật và đang idle (không phát, không pause);
	// tắt autoplay hoặc đang pause thì không được skip bài hiện tại.
	if (enabling && !player.isPlaying && !player.isPaused) player.skip();
	return;
};
