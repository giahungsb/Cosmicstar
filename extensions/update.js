// Cosmicstar v3.2: tự cập nhật an toàn từ GitHub chính thức
// (giahungsb/Cosmicstar). Thay hẳn auto-update git-pull của bản gốc
// Zibot (vốn bị tắt mặc định từ v1 vì nguy hiểm).
//
// - Bật mặc định theo yêu cầu chị Đặng; tắt bằng AUTO_UPDATE=false
//   trong .env. Chu kỳ kiểm tra AUTO_UPDATE_INTERVAL_MINUTES
//   (mặc định 45 phút), kiểm tra lần đầu sau ~2 phút khởi động.
// - Có bản mới: báo vào kênh AUTO_UPDATE_CHANNEL_ID (hoặc kênh
//   ErrorLog trong config.js nếu có), tải zip, sao lưu, chép đè
//   giữ nguyên .env/config.js/jsons/node_modules, npm install
//   --ignore-scripts + prisma:generate, rồi tự khởi động lại.
// - Lỗi bất kỳ bước nào: khôi phục backup, bot chạy tiếp bản cũ.
// Chi tiết logic: utils/autoUpdateCore.js. Lệnh tay: /capnhat.
const { useHooks } = require("zihooks");
const { parseConfig, checkAndUpdate } = require("../utils/autoUpdateCore.js");

module.exports.data = {
	name: "autoUpdate",
	type: "extension",
	enable: true,
	priority: 9, // chạy sau các extension khởi tạo khác
};

function makeNotify(client) {
	return async (text) => {
		const config = parseConfig(process.env);
		const botConfig = useHooks.get("config")?.botConfig || {};
		const channelId = config.channelId || botConfig.ErrorLog || "";
		if (!channelId || !client?.channels?.fetch) return;
		const channel = await client.channels.fetch(channelId).catch(() => null);
		if (channel?.send) await channel.send(text);
	};
}

module.exports.execute = async (client) => {
	const config = parseConfig(process.env);
	const logger = useHooks.get("logger");
	if (!config.enabled) {
		logger?.info?.("[AutoUpdate] Đã tắt bằng AUTO_UPDATE=false, bot sẽ không tự cập nhật.");
		return;
	}
	const effectiveClient = client || useHooks.get("client");
	const run = () =>
		checkAndUpdate({ config, logger, notify: makeNotify(effectiveClient) }).catch((error) =>
			logger?.error?.("[AutoUpdate] Lỗi không mong đợi:", error?.message || error),
		);
	logger?.info?.(
		`[AutoUpdate] Bật tự cập nhật từ ${config.repo} (${config.branch}), kiểm tra mỗi ${config.intervalMinutes} phút.`,
	);
	const first = setTimeout(run, 2 * 60 * 1000);
	first.unref?.();
	const timer = setInterval(run, config.intervalMinutes * 60 * 1000);
	timer.unref?.();
};

module.exports.makeNotify = makeNotify;
