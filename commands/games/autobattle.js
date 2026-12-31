// Cosmicstar v3.4.13: cs autobattle — tự đánh 1 phút/trận với đội hình
// cs doihinh, tối đa 2 giờ/phiên, phí 150 Star/trận. Prefix-only
// (slash global 99/100). Lõi ở utils/autoCore.js, giao diện autoUi.js.
const { makeAutoCommand } = require("../../utils/autoUi.js");

module.exports = makeAutoCommand("autobattle");
