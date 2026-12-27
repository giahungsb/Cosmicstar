const cron = require("node-cron");
const { useHooks } = require("zihooks");
const { claimGenshinDaily, encryptHoyoCookie, isEncryptedHoyoCookie, hasHoyoCookieSecret, HOYO_SECRET_REQUIRED_MESSAGE } = require("../utils/hoyolab");

class HoyoAutoClaimer {
	constructor() {
		this.job = null;
		this.running = false;
	}

	start(client) {
		if (this.job) return;
		const log = useHooks.get("logger");
		log?.debug?.("Starting HoyoAutoClaimer...");
		// Run daily at 04:05 local time
		this.job = cron.schedule("5 4 * * *", async () => {
			if (this.running) return;
			this.running = true;
			try {
				const db = useHooks.get("db");
				if (!db?.ZiUser) return;

				const allUsers = (await db.ZiUser.find()) || [];
				const targets = allUsers.filter((u) => u?.genshinAutoClaim && u?.hoyoCookie);
				for (const u of targets) {
					try {
						// Legacy plaintext without a secret: do not claim, do not delete;
						// warn admin in log and notify the user via the DM below.
						let res;
						if (!isEncryptedHoyoCookie(u.hoyoCookie) && !hasHoyoCookieSecret()) {
							log?.warn?.("HoYoLAB auto-claim skipped for user", u.userID, "- plaintext cookie and no HOYO_COOKIE_SECRET/JWT_SECRET configured.");
							res = { status: "error", message: HOYO_SECRET_REQUIRED_MESSAGE };
						} else {
							// Migrate legacy plaintext cookies to encrypted storage.
							let cookieToClaim = u.hoyoCookie;
							if (!isEncryptedHoyoCookie(u.hoyoCookie)) {
								const migrated = encryptHoyoCookie(u.hoyoCookie);
								if (migrated.encrypted) {
									cookieToClaim = migrated.value;
									await db.ZiUser.findOneAndUpdate(
										{ userID: u.userID },
										{ $set: { hoyoCookie: migrated.value } },
										{ upsert: true },
									).catch(() => {});
								}
							}
							res = await claimGenshinDaily(cookieToClaim);
						}
						if (res.status === "claimed") {
							await db.ZiUser.findOneAndUpdate(
								{ userID: u.userID },
								{ $set: { lastGenshinClaim: new Date() } },
								{ upsert: true },
							);
						}

						// Notify via DM (best-effort)
						if (client && u.userID) {
							try {
								const user = await client.users.fetch(u.userID).catch(() => null);
								if (user) {
									const statusText =
										res.status === "claimed" ? `✅ Đã nhận daily thành công${res.rewardName ? `: ${res.rewardName}` : ""}.`
										: res.status === "already" ? `ℹ️ Hôm nay bạn đã nhận rồi.`
										: `⚠️ Nhận daily thất bại: ${res.message || "Unknown"}`;
									await user.send(`Genshin Daily • ${statusText}`).catch(() => {});
								}
							} catch {}
						}
					} catch (e) {
						log?.error?.("AutoClaim error for user", u?.userID, e?.message);
					}
				}
			} catch (err) {
				useHooks.get("logger")?.error?.("HoyoAutoClaimer job error:", err);
			} finally {
				this.running = false;
			}
		});

		this.job.start();
		log?.info?.("HoyoAutoClaimer scheduled (00:05 daily)");
	}
}

module.exports.data = {
	name: "hoyolabAutoClaim",
	type: "extension",
	enable: true,
};

module.exports.execute = async (client) => {
	new HoyoAutoClaimer().start(client);
};
