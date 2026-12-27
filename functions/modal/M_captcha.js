// Cosmicstar v3.0 đợt 4: nộp đáp án captcha chống farm.
const antiFarm = require("../../utils/antiFarm.js");

module.exports.data = { name: "M_captcha", type: "modal", cooldown: 0 };

module.exports.execute = async ({ interaction }) => {
	const answer = interaction.fields?.getTextInputValue("answer");
	const result = antiFarm.solve(interaction.user.id, answer);
	if (result.ok) {
		return interaction.reply({ content: "✅ Đúng rồi! Lệnh game đã mở khóa, chơi tiếp vui vẻ nha ✨", ephemeral: true });
	}
	if (result.reason === "wrong") {
		return interaction.reply({
			content: `❌ Chưa đúng, còn ${result.attemptsLeft} lần thử. Bấm lại nút "Nhập đáp án" ở tin nhắn captcha nha!`,
			ephemeral: true,
		});
	}
	if (result.reason === "hard_lock") {
		return interaction.reply({ content: "🔒 Sai quá 3 lần nên lệnh game tạm khóa 10 phút. Lệnh thường và nhạc vẫn dùng được nha!", ephemeral: true });
	}
	return interaction.reply({ content: "✅ Captcha đã hết hạn hoặc đã giải xong — cứ dùng lệnh game lại bình thường nha!", ephemeral: true });
};
