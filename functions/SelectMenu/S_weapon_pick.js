// Cosmicstar v3.0 đợt 4: menu đeo vũ khí battle.
const { useHooks } = require("zihooks");
const { equipWeapon, weaponLabel } = require("../../utils/weapons.js");
const { teamPayload } = require("../../utils/dot4Ui.js");

module.exports.data = { name: "S_weapon_pick", type: "selectmenu", cooldown: 0 };

module.exports.execute = async ({ interaction }) => {
	const ownerId = String(interaction.customId || "").split(":")[1];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "🗡️ Đây là túi vũ khí của người khác nè — gõ `cs doihinh` để xem của mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) return interaction.reply({ content: "⚠️ Hệ thống đang khởi tạo, đợi vài giây nha!", ephemeral: true });
	const result = await equipWeapon(DataBase, interaction.user.id, interaction.values?.[0]);
	if (!result.ok) return interaction.reply({ content: "🗡️ Bạn chưa sở hữu vũ khí này.", ephemeral: true });
	const userDB = await DataBase.ZiUser.findOne({ userID: interaction.user.id });
	const payload = teamPayload(userDB, interaction.user.id);
	payload.content = `🗡️ Đã đeo ${weaponLabel(result.weapon)}.`;
	return interaction.update(payload);
};
