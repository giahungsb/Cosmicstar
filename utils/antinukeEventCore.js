// Cosmicstar v3.4.0 (đợt C): cầu nối sự kiện Discord → antinukeCore.
// Bốn file events/client/antinuke*.js chỉ khai báo tên sự kiện và cách
// lấy (guild, targetId); toàn bộ xử lý + thông báo kênh log nằm ở đây.

const { useHooks } = require("zihooks");
const { handleDestructiveEvent } = require("./antinukeCore.js");
const { antinukeAlertPayload } = require("./serverUi.js");

async function notifyAntinuke(guild, config, report) {
	let channel = null;
	if (config?.logChannelId) {
		channel =
			guild.channels?.cache?.get?.(config.logChannelId) ||
			(await guild.channels?.fetch?.(config.logChannelId).catch(() => null));
	}
	if (!channel?.send) channel = guild.systemChannel || null;
	if (!channel?.send) return;
	await channel.send(antinukeAlertPayload(report));
}

// extract(args) → { guild, targetId } | null
function makeAntinukeHandler(action, extract) {
	return async (...args) => {
		try {
			const extracted = extract(...args);
			if (!extracted?.guild?.id) return;
			const DataBase = useHooks.get("db");
			if (!DataBase?.ZiData) return;
			await handleDestructiveEvent({
				guild: extracted.guild,
				action,
				targetId: extracted.targetId,
				DataBase,
				notify: notifyAntinuke,
			});
		} catch (error) {
			useHooks.get("logger")?.error?.("[Cosmicstar] Antinuke lỗi:", error?.message || error);
		}
	};
}

module.exports = { makeAntinukeHandler, notifyAntinuke };
