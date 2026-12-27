// Cosmicstar v3.0 đợt 4: nút mở modal nhập đáp án captcha chống farm.
const antiFarm = require("../../utils/antiFarm.js");
const { captchaModal } = require("../../utils/dot4Ui.js");

module.exports.data = { name: "B_captcha_open", type: "button", cooldown: 0 };

module.exports.execute = async ({ interaction }) => {
	const challenge = antiFarm.currentChallenge(interaction.user.id);
	if (!challenge) {
		return interaction.reply({ content: "✅ Không có captcha nào đang chờ — bạn cứ chơi tiếp bình thường nha!", ephemeral: true });
	}
	return interaction.showModal(captchaModal(challenge));
};
