// Cosmicstar v3.0 đợt 4: menu chọn tối đa 3 loài vào đội battle.
const { useHooks } = require("zihooks");
const { saveTeam } = require("../../utils/battleTeam.js");
const { teamPayload } = require("../../utils/dot4Ui.js");

module.exports.data = { name: "S_team_pick", type: "selectmenu", cooldown: 0 };

module.exports.execute = async ({ interaction }) => {
	const ownerId = String(interaction.customId || "").split(":")[1];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "⚔️ Đây là đội hình của người khác nè — gõ `cs doihinh` để xếp đội của mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) return interaction.reply({ content: "⚠️ Hệ thống đang khởi tạo, đợi vài giây nha!", ephemeral: true });
	const result = await saveTeam(DataBase, interaction.user.id, interaction.values || []);
	if (!result.ok) {
		return interaction.reply({ content: "🐾 Có loài bạn không còn sở hữu nữa, mở lại `cs doihinh` để chọn lại nha!", ephemeral: true });
	}
	const userDB = await DataBase.ZiUser.findOne({ userID: interaction.user.id });
	const payload = teamPayload(userDB, interaction.user.id);
	payload.content = "⚔️ Đã lưu đội tự chọn cho battle!";
	return interaction.update(payload);
};
