// Cosmicstar v3.4.1: file cũ trùng tên lệnh "disconnect" với
// commands/music/disconnect.js (bản chuẩn có lock/ckeckVoice + alias
// "leave"). Auto-update chép đè không xóa file cũ trên máy đang chạy,
// nên giữ file này ở trạng thái tắt để loader không đăng ký trùng;
// nếu có đường nào gọi trực tiếp thì ủy quyền cho bản chuẩn.
const disconnect = require("./disconnect.js");

module.exports.data = {
	...disconnect.data,
	enable: false,
};

module.exports.execute = disconnect.execute;
