const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { getPlayer } = require("ziplayer");

// Chuẩn hóa về số nguyên ("01", " 1 ", "+1" đều là 1) rồi mới khử trùng.
function normalizeIndices(array) {
	const seen = new Set();
	const result = [];
	for (const item of array) {
		const value = Number(String(item).trim());
		if (!Number.isInteger(value) || value < 1 || seen.has(value)) continue;
		seen.add(value);
		result.push(value);
	}
	return result;
}

module.exports.data = {
	name: "M_Queue_del",
	type: "modal",
};

/**
 * @param { object } modal - object modal
 * @param { import ("discord.js").ModalSubmitInteraction } modal.interaction - modal interaction
 * @param { import('../../lang/vi.js') } modal.lang - language
 */

module.exports.execute = async ({ interaction, lang }) => {
	const { guild, client, fields } = interaction;
	const voiceChannel = interaction.member?.voice?.channel;
	const player = getPlayer(`${interaction.guild.id}::${voiceChannel?.id}`);
	const input = fields.getTextInputValue("del-input");
	const trackIndices = normalizeIndices(input.split(/[\s,;.]+/));

	const tracks = player?.queue?.tracks ?? [];
	const validIndices = trackIndices.map((index) => index - 1).filter((index) => index >= 0 && index < tracks.length);
	if (
		!validIndices.length ||
		!player ||
		player.isEmpty ||
		(player.userdata?.LockStatus && (player.userdata.requestedBy?.id ?? player.userdata.requestedBy) !== interaction.user?.id)
	) {
		await interaction.reply({
			content:
				"❌ | Không thể xóa bài hát nào: số thứ tự không hợp lệ, ngoài hàng đợi, hoặc player đang bị khóa bởi người khác.",
			ephemeral: true,
		});
		return;
	}
	await interaction.deferReply();
	let tracldel = [];
	validIndices
		.sort((a, b) => b - a)
		.forEach((index) => {
			const title = player.queue.tracks?.[index]?.title;
			if (title) tracldel.push(title);
			player.queue.remove(index);
		});
	if (!tracldel.length) {
		return interaction.editReply({ content: "❌ | Không có bài hát nào được xóa." });
	}
	await interaction.editReply({
		content: "",
		embeds: [
			new EmbedBuilder()
				.setColor("Red")
				.setAuthor({
					name: "Deleted track:",
					iconURL: client.user.displayAvatarURL({ size: 1024 }),
				})
				.setDescription(`${tracldel.map((t) => `\n* ${t}`.slice(0, 50)).join("")}`.slice(0, 2000))
				.setTimestamp()
				.setFooter({
					text: `Đã thêm bởi: ${interaction.user.tag} `,
					iconURL: interaction.user.displayAvatarURL({ dynamic: true }),
				}),
		],
		components: [
			new ActionRowBuilder().addComponents(
				new ButtonBuilder().setCustomId("B_cancel").setLabel("❌").setStyle(ButtonStyle.Secondary),
			),
		],
	});
};
