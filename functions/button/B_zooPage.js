const { useHooks } = require("zihooks");

// Nút lọc/phân trang vườn thú. customId: B_zooPage:<targetUserId>:<rarity|all>:<page>
// Giữ đúng người đang xem khi lọc/lật trang.
module.exports.data = {
	name: "B_zooPage",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const [, targetId, rarity, page] = interaction.customId.split(":");
	const zoo = useHooks.get("commands").get("zoo");
	if (!zoo?.renderZoo) return;
	const targetUser = (await interaction.client.users.fetch(targetId).catch(() => null)) || interaction.user;
	await zoo.renderZoo(interaction, targetUser, rarity === "all" ? null : rarity, parseInt(page, 10) || 0, true);
};
