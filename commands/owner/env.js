// Cosmicstar v3.4.12: chủ bot cập nhật .env ngay trong Discord,
// không cần mở file trên server/Termux. Chỉ OwnerID, trả lời ephemeral,
// secret chỉ hiện trạng thái đã đặt chứ không hiện giá trị.
const { useHooks } = require("zihooks");
const core = require("../../utils/envConfigCore.js");
const autoUpdate = require("../../utils/autoUpdateCore.js");

module.exports.data = {
	name: "env",
	alias: ["envconfig", "cauhinh-env"],
	description: "Xem/cập nhật biến .env (chỉ chủ bot)",
	type: 1,
	options: [
		{
			type: 3,
			name: "action",
			description: "Xem, đặt hoặc xóa biến",
			required: false,
			choices: [
				{ name: "Xem trạng thái", value: "xem" },
				{ name: "Đặt giá trị", value: "dat" },
				{ name: "Xóa biến", value: "xoa" },
			],
		},
		{
			type: 3,
			name: "key",
			description: "Tên biến .env cần sửa",
			required: false,
			choices: core.ENV_KEYS.map((key) => ({ name: key, value: key })),
		},
		{
			type: 3,
			name: "value",
			description: "Giá trị mới khi action là Đặt giá trị",
			required: false,
			max_length: 4000,
		},
		{
			type: 5,
			name: "khoi_dong_lai",
			description: "Khởi động lại bot sau khi lưu để áp dụng ngay",
			required: false,
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	owner: false,
	ephemeral: true,
	cooldown: 0,
};

function isOwner(interaction) {
	const config = useHooks.get("config");
	const userId = interaction.user?.id || interaction.author?.id;
	return Boolean(config?.OwnerID?.length && config.OwnerID.includes(userId));
}

function statusText(rows, onlyKey) {
	const shown = onlyKey ? rows.filter((row) => row.key === onlyKey) : rows;
	const lines = shown.map((row) => `• \`${row.key}\`: ${row.display}${row.inFile ? "" : " (chưa có trong .env)"}`);
	return [
		"🔐 **Cấu hình .env của Cosmicstar**",
		...lines,
		"",
		"Đặt biến: `/env action:dat key:AUTO_UPDATE value:true`",
		"Xóa biến: `/env action:xoa key:WEATHER_API_KEY`",
		"Thêm `khoi_dong_lai:true` nếu muốn bot tự khởi động lại sau khi lưu. Secret không bao giờ hiện giá trị ở đây.",
	].join("\n").slice(0, 1900);
}

async function maybeRestart(interaction, shouldRestart) {
	if (!shouldRestart) return "";
	const logger = useHooks.get("logger");
	const config = autoUpdate.parseConfig(process.env);
	const result = await autoUpdate.defaultRestart(config, logger).catch((error) => ({ restarted: false, error: error.message }));
	if (result.restarted) return "\n🔄 Bot đang khởi động lại để áp dụng cấu hình mới.";
	return "\n⚠️ Đã lưu .env nhưng chưa tự khởi động lại được (không thấy pm2). Chị khởi động lại bot một lần để áp dụng đầy đủ nha.";
}

module.exports.execute = async ({ interaction }) => {
	if (!isOwner(interaction)) {
		return interaction.reply({ content: "❌ Chỉ chủ bot mới được xem hoặc sửa .env!", ephemeral: true });
	}
	const action = interaction._envAction || interaction.options?.getString?.("action") || "xem";
	const key = interaction._envKey || interaction.options?.getString?.("key") || null;
	const value = interaction._envValue ?? interaction.options?.getString?.("value");
	const restart = interaction._envRestart ?? interaction.options?.getBoolean?.("khoi_dong_lai") ?? false;

	try {
		if (action === "xem") {
			const rows = await core.envStatus();
			return interaction.reply({ content: statusText(rows, key), ephemeral: true });
		}
		if (!key) {
			return interaction.reply({ content: "❌ Chị chọn `key` là biến cần sửa trước nha.", ephemeral: true });
		}
		if (action === "dat" && (value === null || value === undefined)) {
			return interaction.reply({ content: "❌ Chị nhập thêm `value` là giá trị mới nha. Muốn xóa biến thì dùng `action:xoa`.", ephemeral: true });
		}
		if (!["dat", "xoa"].includes(action)) {
			return interaction.reply({ content: "❌ Action chỉ nhận xem, dat hoặc xoa.", ephemeral: true });
		}

		const result = await core.mutateEnv({ key, value: action === "xoa" ? null : value });
		const shownValue = result.deleted
			? "đã xóa khỏi .env"
			: core.isSecretKey(key)
				? `đã đặt ••• (${String(result.value).length} ký tự)`
				: `đã đặt thành \`${String(result.value).slice(0, 200) || "(trống)"}\``;
		let text = `✅ \`${key}\` ${shownValue}. Đã sao lưu bản cũ ở \`.env.bak\` và cập nhật luôn cho tiến trình đang chạy.`;
		if (result.needsRestart && !restart) {
			text += "\nℹ️ Biến này thường chỉ nạp đầy đủ khi bot khởi động lại. Chị thêm `khoi_dong_lai:true` ở lần sửa sau, hoặc khởi động lại bot khi tiện.";
		}
		await interaction.reply({ content: text, ephemeral: true });
		const restartText = await maybeRestart(interaction, restart);
		if (restartText && typeof interaction.followUp === "function") {
			await interaction.followUp({ content: restartText.trim(), ephemeral: true }).catch(() => {});
		}
		return result;
	} catch (error) {
		return interaction.reply({ content: `❌ Không sửa được .env: ${error.message}`, ephemeral: true });
	}
};

module.exports.run = async ({ message, args }) => {
	// Prefix sẽ lộ giá trị trong kênh nên chỉ cho xem trạng thái đã che;
	// đặt/xóa secret bắt buộc dùng slash ephemeral.
	const action = String(args?.[0] || "xem").toLowerCase();
	if (action !== "xem" && action !== "status") {
		return message.reply("🔐 Để tránh lộ token/secret trong kênh, chị dùng slash `/env action:dat` hoặc `/env action:xoa` nha. Prefix chỉ xem được trạng thái đã che: `cs env xem`.");
	}
	message._envAction = "xem";
	message._envKey = args?.[1] || null;
	message.user = message.author;
	message.options = { getString: () => null, getBoolean: () => false };
	return module.exports.execute({ interaction: message });
};

module.exports.isOwner = isOwner;
module.exports.statusText = statusText;
