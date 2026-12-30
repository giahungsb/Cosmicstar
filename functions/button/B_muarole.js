// Cosmicstar v3.4.0 (đợt C): nút mua role trong gian hàng Star ✨.
// customId "B_muarole:<roleId>" — dispatcher định tuyến theo phần trước
// dấu ":". Mua xong: nếu tin nhắn gian hàng là ephemeral (slash /muarole
// xem) thì cập nhật tại chỗ kèm kết quả + gian hàng mới; nếu là tin công
// khai (prefix) thì trả lời ephemeral riêng để không phá gian hàng chung.
const { useHooks } = require("zihooks");
const { buyRole } = require("../../utils/roleShopCore.js");
const { buyResultText, shopView } = require("../../commands/moderation/muarole.js");

module.exports.data = { name: "B_muarole", type: "button", cooldown: 0 };

module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild || !interaction.member) {
		return interaction.reply({ content: "Nút này chỉ dùng trong server nha.", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData || !DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const roleId = String(interaction.customId || "").split(":")[1];
	if (!roleId) return interaction.reply({ content: "Nút mua này bị lỗi dữ liệu, mở lại `/muarole xem` nha.", ephemeral: true });

	const result = await buyRole(DataBase, interaction.member, roleId);
	const text = buyResultText(result, roleId);

	const isEphemeralMessage = Boolean(Number(interaction.message?.flags?.bitfield ?? interaction.message?.flags ?? 0) & 64);
	if (isEphemeralMessage && typeof interaction.update === "function") {
		const view = await shopView(DataBase, interaction).catch(() => null);
		if (view) return interaction.update({ content: text, ...view });
	}
	return interaction.reply({ content: text, ephemeral: true });
};
