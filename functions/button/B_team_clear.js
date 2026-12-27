// Cosmicstar v3.0 đợt 4: xóa đội tự chọn, battle về tự xếp mạnh nhất.
const { useHooks } = require("zihooks");
const { teamPayload } = require("../../utils/dot4Ui.js");

module.exports.data = { name: "B_team_clear", type: "button", cooldown: 0 };

module.exports.execute = async ({ interaction }) => {
	const ownerId = String(interaction.customId || "").split(":")[1];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "⚔️ Đây là đội hình của người khác nè — gõ `cs doihinh` để xếp đội của mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) return interaction.reply({ content: "⚠️ Hệ thống đang khởi tạo, đợi vài giây nha!", ephemeral: true });
	await DataBase.ZiUser.findOneAndUpdate({ userID: interaction.user.id }, { $set: { battleTeam: [] } }, { new: true });
	const userDB = await DataBase.ZiUser.findOne({ userID: interaction.user.id });
	const payload = teamPayload(userDB, interaction.user.id);
	payload.content = "↩️ Đã xóa đội tự chọn, battle sẽ tự xếp đội mạnh nhất.";
	return interaction.update(payload);
};
