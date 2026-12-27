// Cosmicstar v3.0 đợt 4: đổi 10 mảnh lấy vũ khí ngẫu nhiên.
const { useHooks } = require("zihooks");
const { exchangeShards, weaponLabel } = require("../../utils/weapons.js");
const { teamPayload } = require("../../utils/dot4Ui.js");

module.exports.data = { name: "B_shard_exchange", type: "button", cooldown: 0 };

module.exports.execute = async ({ interaction }) => {
	const ownerId = String(interaction.customId || "").split(":")[1];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "🧩 Đây là mảnh của người khác nè — gõ `cs doihinh` để xem của mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) return interaction.reply({ content: "⚠️ Hệ thống đang khởi tạo, đợi vài giây nha!", ephemeral: true });
	const result = await exchangeShards(DataBase, interaction.user.id);
	if (!result.ok) {
		return interaction.reply({ content: `🧩 Chưa đủ mảnh (bạn có ${result.shards}, cần 10). Mở hộp quà bằng \`cs lootbox\` để kiếm thêm nha!`, ephemeral: true });
	}
	const userDB = await DataBase.ZiUser.findOne({ userID: interaction.user.id });
	const payload = teamPayload(userDB, interaction.user.id);
	payload.content = result.duplicate
		? `🧩 Đổi mảnh ra trùng ${result.weapon.name} nên được hoàn +${result.refundedShards} mảnh.`
		: `🎉 Đổi mảnh thành công: nhận ${weaponLabel(result.weapon)}!`;
	return interaction.update(payload);
};
