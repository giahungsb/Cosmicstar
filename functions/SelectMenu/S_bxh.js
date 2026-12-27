// Cosmicstar v3.0 đợt 2: menu chuyển hạng mục bảng xếp hạng.
const { useHooks } = require("zihooks");

module.exports.data = {
	name: "S_bxh",
	type: "selectmenu",
	cooldown: 0,
};

module.exports.execute = async ({ interaction, lang }) => {
	const command = useHooks.get("commands")?.get("leaderboard");
	if (!command) {
		return interaction.reply({ content: "Bảng xếp hạng đang tạm nghỉ, thử lại sau nha!", ephemeral: true });
	}
	return command.execute({ interaction, lang, category: interaction.values?.[0] });
};
