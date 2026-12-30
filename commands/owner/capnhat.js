// Cosmicstar v3.2: kiểm tra / cập nhật bot ngay từ GitHub chính
// thức, không chờ lịch tự động. Chỉ chủ bot (OwnerID trong
// config.js) hoặc admin server (quyền Administrator) dùng được.
// Slash: /capnhat · /capnhat action:capnhat · /capnhat action:trangthai
// Prefix: cs capnhat · cs capnhat now · cs capnhat trangthai
const { PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const core = require("../../utils/autoUpdateCore.js");

module.exports.data = {
	name: "capnhat",
	alias: ["update", "autoupdate"],
	description: "Kiểm tra/cập nhật bot từ GitHub (chỉ chủ bot/admin)",
	type: 1,
	options: [
		{
			type: 3,
			name: "action",
			description: "Mặc định kiểm tra bản mới",
			required: false,
			choices: [
				{ name: "Kiểm tra bản mới", value: "kiemtra" },
				{ name: "Cập nhật ngay", value: "capnhat" },
				{ name: "Xem trạng thái", value: "trangthai" },
			],
		},
	],
	integration_types: [0],
	contexts: [0, 1],
	owner: false,
	ephemeral: true,
	cooldown: 0,
};

function isAllowed(interaction) {
	const config = useHooks.get("config");
	const userId = interaction.user?.id || interaction.author?.id;
	if (config?.OwnerID?.length && config.OwnerID.includes(userId)) return true;
	const perms = interaction.member?.permissions;
	return Boolean(perms?.has?.(PermissionsBitField.Flags.Administrator));
}

function statusText() {
	const config = core.parseConfig(process.env);
	const rootDir = require("node:path").join(__dirname, "..", "..");
	const state = core.readState(rootDir);
	const version = core.localVersion(rootDir);
	return [
		`🔄 **Tự cập nhật Cosmicstar**`,
		`• Trạng thái: ${config.enabled ? `đang bật, kiểm tra mỗi ${config.intervalMinutes} phút` : "đang tắt (AUTO_UPDATE=false)"}`,
		`• Nguồn: \`${config.repo}\` nhánh \`${config.branch}\``,
		`• Bản đang chạy: v${version || "?"}${state.sha ? ` (\`${state.sha.slice(0, 7)}\`)` : " (chưa ghi mốc SHA)"}`,
		state.updatedAt ? `• Cập nhật gần nhất: ${state.updatedAt}` : null,
		`• Dùng \`/capnhat\` để kiểm tra, \`/capnhat action:capnhat\` để cập nhật ngay.`,
	]
		.filter(Boolean)
		.join("\n");
}

module.exports.execute = async ({ interaction }) => {
	if (!isAllowed(interaction)) {
		return interaction.reply({ content: "❌ Chỉ chủ bot hoặc admin server mới dùng được lệnh này!", ephemeral: true });
	}
	const action = interaction._updateAction || interaction.options?.getString?.("action") || "kiemtra";
	if (action === "trangthai") {
		return interaction.reply({ content: statusText(), ephemeral: true });
	}

	const logger = useHooks.get("logger");
	const client = useHooks.get("client");
	const { makeNotify } = require("../../extensions/update.js");
	await interaction.reply({
		content:
			action === "capnhat"
				? "🔄 Đang kiểm tra và cập nhật nếu có bản mới... Bot có thể khởi động lại trong ít phút."
				: "🔍 Đang kiểm tra bản mới trên GitHub...",
		ephemeral: true,
	});

	const result = await core
		.checkAndUpdate({
			logger,
			notify: makeNotify(client),
			checkOnly: action === "kiemtra",
			force: action === "capnhat" && Boolean(interaction._updateForce),
		})
		.catch((error) => ({ status: "error", error: error.message }));

	const messages = {
		up_to_date: `✅ Bot đang ở bản mới nhất (\`${result.latest?.sha?.slice(0, 7) || "?"}\`), không cần cập nhật.`,
		baseline: "✅ Đã ghi mốc phiên bản hiện tại. Từ nay có bản mới trên GitHub bot sẽ tự cập nhật.",
		check_only: `🆕 Có bản mới \`${result.latest?.sha?.slice(0, 7)}\`${result.latest?.message ? ` — ${result.latest.message}` : ""}. Chạy \`/capnhat action:capnhat\` để cập nhật ngay, hoặc chờ bot tự cập nhật theo lịch.`,
		updated: `✅ Đã cập nhật lên \`${result.latest?.sha?.slice(0, 7)}\` (v${result.version}). ${result.restarted ? "Bot đang khởi động lại..." : "Chị chạy `bot2-start` trong Termux để dùng bản mới nha!"}`,
		busy: "⏳ Bot đang cập nhật dở một lượt khác, chờ chút rồi thử lại nha.",
		disabled:
			action === "capnhat"
				? "⚠️ Tự cập nhật đang tắt (AUTO_UPDATE=false). Đổi thành true trong .env rồi khởi động lại bot nha."
				: "⚠️ Tự cập nhật đang tắt (AUTO_UPDATE=false) nên em không kiểm tra được.",
		error: `❌ Cập nhật thất bại: ${result.error || "lỗi không rõ"}. Bot vẫn chạy bản cũ bình thường.`,
	};
	const text = messages[result.status] || `Kết quả: ${result.status}`;
	// Slash đã defer ephemeral: followUp giữ riêng tư. Prefix message
	// không có followUp nên reply kết quả như tin thường. Bot có thể
	// đã khởi động lại; gửi lỗi thì bỏ qua.
	if (typeof interaction.followUp === "function") {
		await interaction.followUp({ content: text, ephemeral: true }).catch(() => {});
	} else {
		await interaction.reply({ content: text }).catch(() => {});
	}
	return result;
};

module.exports.run = async ({ message, args }) => {
	const tokens = (args || []).map((t) => String(t).toLowerCase());
	let action = "kiemtra";
	if (["now", "capnhat", "update", "ngay"].includes(tokens[0])) action = "capnhat";
	if (["trangthai", "status", "xem"].includes(tokens[0])) action = "trangthai";
	message._updateAction = action;
	message._updateForce = tokens.includes("force") || tokens.includes("batbuoc");
	message.user = message.author;
	message.options = { getString: () => action };
	return module.exports.execute({ interaction: message });
};

module.exports.isAllowed = isAllowed;
module.exports.statusText = statusText;
