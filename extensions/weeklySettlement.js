// Cosmicstar v3.0 đợt 2: chốt đua tuần mỗi giờ.
// settleWeekly tự kiểm tra ZiData nên chạy thừa cũng không trao lặp;
// DB chưa sẵn (kể cả LocalDB không có ZiData) thì bỏ qua, không crash.
const { useHooks } = require("zihooks");
const { settleWeekly } = require("../utils/weekly.js");

const CHECK_INTERVAL_MS = 60 * 60 * 1000;

module.exports.data = {
	name: "weeklySettlement",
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
			const result = await settleWeekly(db);
			if (result?.ok && !result.alreadySettled && result.winners?.length) {
				useHooks
					.get("logger")
					?.info?.(
						`[Cosmicstar] Đã chốt đua tuần ${result.weekKey}: ` +
							result.grants.map((g) => `#${g.rank} ${g.userID} +${g.lootboxes} hộp${g.title ? ` + danh hiệu "${g.title}"` : ""}`).join(", "),
					);
			}
		} catch (error) {
			useHooks.get("logger")?.error?.("[Cosmicstar] Chốt đua tuần lỗi:", error?.message || error);
		} finally {
			running = false;
		}
	};

	// Chạy ngay lúc khởi động (phòng bot tắt qua đêm Chủ nhật) rồi mỗi giờ.
	check();
	const timer = setInterval(check, CHECK_INTERVAL_MS);
	timer.unref?.();
};
