// Cosmicstar v3.0 đợt 3: xổ số quỹ chung lúc 20:00 giờ VN.
// Kiểm tra mỗi phút; chạy ngay khi khởi động để xổ bù nếu bot tắt qua
// giờ xổ (drawDueLotteries tự bỏ qua kỳ chưa tới giờ/đã xổ, chống trao
// đôi bằng claimedEvents — xem utils/lotteryCore.js).
// Chưa có kênh thông báo cấu hình sẵn nên kết quả ghi log + hiện trong
// `cs xoso` (kỳ gần nhất). DB chưa sẵn thì bỏ qua, không crash.
const { useHooks } = require("zihooks");
const { drawDueLotteries } = require("../utils/lotteryCore.js");

const CHECK_INTERVAL_MS = 60 * 1000;

module.exports.data = {
	name: "lotteryDraw",
	type: "extension",
	enable: true,
	priority: 6, // sau initDatabase (priority 1)
};

module.exports.execute = async () => {
	let running = false;
	const check = async () => {
		if (running) return;
		running = true;
		try {
			const db = useHooks.get("db");
			if (!db?.ZiUser || !db?.ZiData) return;
			const { results } = await drawDueLotteries(db);
			for (const result of results || []) {
				if (result?.ok && result.winnerID) {
					useHooks
						.get("logger")
						?.info?.(`[Cosmicstar] Xổ số kỳ ${result.date}: ${result.winnerID} trúng ${result.prize} Star (quỹ ${result.state?.pot} Star).`);
				}
			}
		} catch (error) {
			useHooks.get("logger")?.error?.("[Cosmicstar] Xổ số lỗi:", error?.message || error);
		} finally {
			running = false;
		}
	};

	check();
	const timer = setInterval(check, CHECK_INTERVAL_MS);
	timer.unref?.();
};
