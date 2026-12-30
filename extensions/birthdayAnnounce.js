// Cosmicstar v3.1 (nhóm A): chúc sinh nhật tự động mỗi giờ (giờ VN).
// Chống chúc lặp: giành quyền bằng bản ghi ZiData
// type="birthday_announce", key="<guildId>:<userId>:<ngày VN>" TRƯỚC
// khi gửi; gửi lỗi thì xóa bản ghi để giờ sau thử lại. Role sinh nhật
// (nếu cấu hình) được tặng trong ngày và gỡ ở lượt kiểm tra đầu tiên
// của ngày hôm sau, theo dõi qua ZiData type="birthday_role".
// Giới hạn: nếu bot tắt trọn ngày sinh nhật của ai đó, lời chúc hôm đó
// bị bỏ qua (không chúc bù ngày hôm sau). Bản ghi claim cũ giữ lại làm
// dấu vết, mỗi người/server/năm một bản ghi nhỏ.
const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { parseStoredBirthday, isBirthdayToday, parseBirthdayConfig } = require("../utils/birthdayCore.js");
const { vnDateKey } = require("../utils/vnTime.js");

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const ANNOUNCE_TYPE = "birthday_announce";
const ROLE_TYPE = "birthday_role";

module.exports.data = {
	name: "birthdayAnnounce",
	type: "extension",
	enable: true,
	priority: 6, // sau initDatabase (priority 1)
};

async function claimAnnouncement(DataBase, guildId, userId, dateKey) {
	const key = `${guildId}:${userId}:${dateKey}`;
	const existing = await DataBase.ZiData.findOne({ type: ANNOUNCE_TYPE, key });
	if (existing) return null;
	await DataBase.ZiData.create({
		type: ANNOUNCE_TYPE,
		key,
		value: JSON.stringify({ guildId, userId, dateKey, at: new Date().toISOString() }),
	});
	return key;
}

async function removeExpiredBirthdayRoles(client, DataBase, todayKey) {
	const rows = await DataBase.ZiData.find({ type: ROLE_TYPE });
	for (const row of rows || []) {
		let record = null;
		try {
			record = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
		} catch {
			record = null;
		}
		if (!record?.guildId || !record?.userId || !record?.roleId || record.dateKey === todayKey) continue;
		// Đã sang ngày khác: chỉ xóa bản ghi theo dõi khi chắc chắn role
		// đã gỡ / member không còn đeo / member hoặc role không còn tồn
		// tại. Lỗi tạm thời (mạng, quyền, cache chưa đầy) phải giữ bản
		// ghi để lượt kiểm tra sau thử lại, không để role cũ dính mãi.
		let resolved = false;
		try {
			const guild = client.guilds?.cache?.get(record.guildId);
			if (guild) {
				let member = null;
				try {
					member = await guild.members.fetch(record.userId);
				} catch (error) {
					// 10007 = Unknown Member: chắc chắn không còn trong server.
					if (Number(error?.code) === 10007) resolved = true;
				}
				if (member) {
					if (!member.roles?.cache?.has(record.roleId)) {
						resolved = true;
					} else {
						try {
							await member.roles.remove(record.roleId, "Cosmicstar: hết ngày sinh nhật");
							resolved = true;
						} catch (error) {
							// 10011 = Unknown Role: role đã bị xóa khỏi server.
							if (Number(error?.code) === 10011) resolved = true;
						}
					}
				}
			}
		} catch {
			resolved = false;
		}
		if (resolved) {
			await DataBase.ZiData.deleteOne({ type: ROLE_TYPE, key: row.key }).catch(() => {});
		}
	}
}

async function runBirthdayCheck(client, DataBase, now = new Date()) {
	const summary = { announced: 0, skipped: 0 };
	if (!client?.guilds?.cache || !DataBase?.ZiUser || !DataBase?.ZiGuild || !DataBase?.ZiData) return summary;
	const todayKey = vnDateKey(now);
	if (!todayKey) return summary;

	await removeExpiredBirthdayRoles(client, DataBase, todayKey).catch(() => {});

	const rows = await DataBase.ZiUser.find({ birthday: { $ne: null } });
	const celebrants = (rows || []).filter(
		(row) => parseStoredBirthday(row.birthday) && isBirthdayToday(row.birthday, now),
	);
	if (!celebrants.length) return summary;

	for (const guild of client.guilds.cache.values()) {
		const guildDB = await DataBase.ZiGuild.findOne({ guildId: guild.id }).catch(() => null);
		const config = parseBirthdayConfig(guildDB?.birthdayChannel);
		if (!config.channelId) continue;
		const channel =
			guild.channels?.cache?.get(config.channelId) ||
			(await guild.channels?.fetch?.(config.channelId).catch(() => null));
		if (!channel?.send) continue;

		for (const row of celebrants) {
			const userId = String(row.userID);
			const member = await guild.members.fetch(userId).catch(() => null);
			if (!member || member.user?.bot) continue;
			const claimKey = await claimAnnouncement(DataBase, guild.id, userId, todayKey).catch(() => null);
			if (!claimKey) {
				summary.skipped += 1;
				continue;
			}
			try {
				const embed = new EmbedBuilder()
					.setTitle("🎂 Chúc mừng sinh nhật!")
					.setColor("#FF9EC6")
					.setDescription(
						`Hôm nay là sinh nhật của <@${userId}> nè cả nhà ơi! 🎉\n` +
							"Chúc bạn tuổi mới thật nhiều Star, săn thú toàn hàng hiếm và luôn vui vẻ nha ✨",
					)
					.setThumbnail(member.user?.displayAvatarURL?.() || null)
					.setTimestamp();
				await channel.send({ content: `🎉 <@${userId}>`, embeds: [embed] });
				summary.announced += 1;
			} catch (error) {
				// Gửi lỗi: nhả claim để lượt kiểm tra sau thử lại.
				await DataBase.ZiData.deleteOne({ type: ANNOUNCE_TYPE, key: claimKey }).catch(() => {});
				useHooks.get("logger")?.error?.("[Cosmicstar] Chúc sinh nhật lỗi:", error?.message || error);
				continue;
			}
			// v3.4.0: không tự tặng role sinh nhật nữa (role mua bằng Star qua
			// /muarole); removeExpiredBirthdayRoles vẫn gỡ role cũ còn sót.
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
			if (db && effectiveClient) await runBirthdayCheck(effectiveClient, db);
		} catch (error) {
			useHooks.get("logger")?.error?.("[Cosmicstar] Sinh nhật lỗi:", error?.message || error);
		} finally {
			running = false;
		}
	};
	check();
	// Guild cache có thể chưa đầy ngay lúc khởi động: kiểm tra lại sau 1 phút.
	const retry = setTimeout(check, 60 * 1000);
	retry.unref?.();
	const timer = setInterval(check, CHECK_INTERVAL_MS);
	timer.unref?.();
};

module.exports.runBirthdayCheck = runBirthdayCheck;
module.exports.removeExpiredBirthdayRoles = removeExpiredBirthdayRoles;
