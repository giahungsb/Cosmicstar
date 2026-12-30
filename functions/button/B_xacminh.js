// Cosmicstar v3.4.0 (đợt C): nút xác minh thành viên mới.
//   "B_xacminh"                  → bắt đầu, trả captcha ephemeral
//   "B_xacminh:<token>:<index>"  → trả lời một lựa chọn
// NGOẠI LỆ VẬN HÀNH: role xác minh cấp khi đúng captcha là đường vào
// server duy nhất không qua mua Star ✨ (xem utils/verifyCore.js); vẫn
// kiểm tra lại chốt an toàn role ngay trước khi cấp, phòng admin sửa
// quyền role sau khi đã bật xác minh.
const { useHooks } = require("zihooks");
const { getVerifyConfig, sessions, MAX_ATTEMPTS } = require("../../utils/verifyCore.js");
const { validateAssignableRole, reasonText } = require("../../utils/roleSafetyCore.js");
const { captchaPayload } = require("../../utils/serverUi.js");

module.exports.data = { name: "B_xacminh", type: "button", cooldown: 0 };

module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild || !interaction.member) {
		return interaction.reply({ content: "Nút này chỉ dùng trong server nha.", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const config = await getVerifyConfig(DataBase, interaction.guild.id);
	if (!config.enabled || !config.roleId) {
		return interaction.reply({ content: "Xác minh đang tắt. Liên hệ admin server nha!", ephemeral: true });
	}
	if (interaction.member.roles?.cache?.has?.(config.roleId)) {
		return interaction.reply({ content: `✅ Bạn đã có role <@&${config.roleId}> rồi, vào server chơi thôi nè ✨`, ephemeral: true });
	}

	const parts = String(interaction.customId || "").split(":");
	const isAnswer = parts.length >= 3;

	if (!isAnswer) {
		const started = sessions.start(interaction.guild.id, interaction.user.id);
		if (!started.ok) {
			const minutes = Math.max(1, Math.ceil((started.retryAfterMs || 0) / 60000));
			return interaction.reply({
				content: `🔒 Bạn trả lời sai ${MAX_ATTEMPTS} lần nên tạm khóa xác minh khoảng **${minutes} phút**. Đợi chút rồi bấm lại nha!`,
				ephemeral: true,
			});
		}
		return interaction.reply({
			...captchaPayload(started.session, "🛡️ Xác minh nhanh nè — trả lời đúng để nhận role vào server:"),
			ephemeral: true,
		});
	}

	const result = sessions.answer(interaction.guild.id, interaction.user.id, parts[1], Number(parts[2]));
	if (!result.ok) {
		if (result.reason === "wrong") {
			return interaction.update(
				captchaPayload(result.session, `❌ Chưa đúng, còn **${result.attemptsLeft} lần** thử. Câu mới nè:`),
			);
		}
		if (result.reason === "locked") {
			const minutes = Math.max(1, Math.ceil((result.retryAfterMs || 0) / 60000));
			return interaction.update({
				content: `🔒 Sai ${MAX_ATTEMPTS} lần rồi nên tạm khóa xác minh khoảng **${minutes} phút**. Đợi chút rồi bấm lại nút Xác minh nha!`,
				embeds: [],
				components: [],
			});
		}
		return interaction.update({
			content: "⏰ Phiên xác minh đã hết hạn. Bấm lại nút **Xác minh** ở tin nhắn ghim để thử lại nha!",
			embeds: [],
			components: [],
		});
	}

	// Đúng captcha: kiểm tra lại role + cấp.
	const role = interaction.guild.roles?.cache?.get?.(config.roleId) || null;
	const safety = validateAssignableRole(role, {
		guildId: interaction.guild.id,
		botHighestPosition: interaction.guild.members?.me?.roles?.highest?.position,
	});
	if (!safety.ok) {
		return interaction.update({
			content: `😢 Bạn trả lời đúng rồi nhưng bot chưa cấp được role: ${reasonText(safety.reason)} Báo admin kiểm tra cấu hình xác minh nha!`,
			embeds: [],
			components: [],
		});
	}
	try {
		await interaction.member.roles.add(config.roleId, "Cosmicstar: xác minh thành viên mới");
	} catch {
		return interaction.update({
			content:
				"😢 Bạn trả lời đúng rồi nhưng bot cấp role bị lỗi (thiếu quyền Quản lý role hoặc role của bot nằm dưới role xác minh). Báo admin kéo role bot lên + cấp quyền rồi bấm xác minh lại nha!",
			embeds: [],
			components: [],
		});
	}
	return interaction.update({
		content: `🎉 Xác minh thành công! Bạn đã nhận <@&${config.roleId}>, chào mừng vào server ✨ Role trang trí/đặc quyền thì ghé \`/muarole xem\` mua bằng Star ✨ nha!`,
		embeds: [],
		components: [],
	});
};
