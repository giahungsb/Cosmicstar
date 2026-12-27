// Cosmicstar v3.1 (nhóm A): gửi nhắc việc đến hạn, quét mỗi phút.
// Chống gửi đôi: claimReminder xóa bản ghi trước khi gửi, chỉ lượt
// xóa được mới gửi. Gửi vào kênh đã đặt; kênh không còn/không gửi
// được thì DM người dùng; cả hai đều lỗi thì hẹn lại +5 phút
// (tối đa 3 lần, xem utils/reminderCore.js).
const { useHooks } = require("zihooks");
const { dueReminders, claimReminder, requeueReminder } = require("../utils/reminderCore.js");

const CHECK_INTERVAL_MS = 60 * 1000;

module.exports.data = {
	name: "reminderDispatch",
	type: "extension",
	enable: true,
	priority: 6, // sau initDatabase (priority 1)
};

async function deliverReminder(client, reminder) {
	const text = `⏰ <@${reminder.userId}> Nhắc việc nè: **${reminder.content}**`;
	if (reminder.channelId && client?.channels?.fetch) {
		const channel = await client.channels.fetch(reminder.channelId).catch(() => null);
		if (channel?.send) {
			await channel.send(text);
			return true;
		}
	}
	const user = await client?.users?.fetch?.(reminder.userId).catch(() => null);
	if (user?.send) {
		await user.send(`⏰ Nhắc việc nè: **${reminder.content}**`);
		return true;
	}
	return false;
}

async function runReminderDispatch(client, DataBase, now = new Date()) {
	const summary = { sent: 0, requeued: 0, dropped: 0 };
	if (!client || !DataBase?.ZiData) return summary;
	const due = await dueReminders(DataBase, now);
	for (const reminder of due) {
		const claimed = await claimReminder(DataBase, reminder.key);
		if (!claimed) continue; // lượt/tiến trình khác đã giành gửi
		let delivered = false;
		try {
			delivered = await deliverReminder(client, reminder);
		} catch {
			delivered = false;
		}
		if (delivered) {
			summary.sent += 1;
		} else if (await requeueReminder(DataBase, reminder, now).catch(() => false)) {
			summary.requeued += 1;
		} else {
			summary.dropped += 1;
			useHooks
				.get("logger")
				?.warn?.(`[Cosmicstar] Nhắc việc ${reminder.key} gửi thất bại sau các lần thử lại, đã bỏ.`);
		}
	}
	return summary;
}

module.exports.execute = async (client) => {
	let running = false;
	const check = async () => {
		if (running) return;
		running = true;
		try {
			const db = useHooks.get("db");
			const effectiveClient = client || useHooks.get("client");
			if (db && effectiveClient) await runReminderDispatch(effectiveClient, db);
		} catch (error) {
			useHooks.get("logger")?.error?.("[Cosmicstar] Nhắc việc lỗi:", error?.message || error);
		} finally {
			running = false;
		}
	};
	check();
	const timer = setInterval(check, CHECK_INTERVAL_MS);
	timer.unref?.();
};

module.exports.runReminderDispatch = runReminderDispatch;
