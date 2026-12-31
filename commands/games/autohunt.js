// Cosmicstar v3.4.14: cs autohunt — tự săn 30 giây/lượt, mỗi lượt bằng 3 hunt tay, tối đa
// 2 giờ/phiên, phí như hunt tay. Prefix-only (slash global 99/100).
// Lõi phiên/cân bằng ở utils/autoCore.js, giao diện ở utils/autoUi.js.
const { makeAutoCommand } = require("../../utils/autoUi.js");

module.exports = makeAutoCommand("autohunt");
