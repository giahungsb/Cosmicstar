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


// Chủ nút: suffix ":<ownerId>" trong customId (nút mới). Nút cũ trần
// không owner thì suy từ metadata tương tác gốc của message
// (interactionMetadata/interaction của slash, hoặc tin nhắn lệnh gốc mà
// bot reply cho prefix). Không suy được thì từ chối an toàn, hướng gõ
// lệnh trực tiếp — không chạy lệnh thay người khác.
async function resolveButtonOwner(interaction) {
	const suffix = String(interaction.customId || "").split(":")[1];
	if (suffix) return suffix;
	const meta = interaction.message?.interactionMetadata || interaction.message?.interaction;
	if (meta?.user?.id) return meta.user.id;
	try {
		const ref = await interaction.message?.fetchReference?.();
		if (ref?.author?.id) return ref.author.id;
	} catch {
		// Tin gốc đã bị xóa/không đọc được: coi như không có metadata.
	}
	return null;
}

async function checkButtonOwner(interaction) {
	const ownerId = await resolveButtonOwner(interaction);
	if (ownerId && String(ownerId) === String(interaction.user.id)) return true;
	await interaction
		.reply({
			content: ownerId ?
				"⚔️ Nút này của người khác nè — gõ lệnh của mình để chơi nha!"
			:	"⚔️ Nút này đã cũ và không xác định được chủ — gõ lệnh trực tiếp để chơi nha!",
			ephemeral: true,
		})
		.catch(() => {});
	return false;
}

module.exports.execute = async ({ interaction, lang }) => {
	if (!(await checkButtonOwner(interaction))) return;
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
