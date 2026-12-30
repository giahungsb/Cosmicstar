// Cosmicstar v3.4.0 (đợt C): góp ý cho server.
// Slash: /gopy gui noidung:"..." · /gopy dat kenh:#gop-y (admin)
//        /gopy tat (admin) · /gopy xem
// Prefix: cs gopy Nội dung góp ý... · cs gopy dat #gop-y · cs gopy tat
// Góp ý đăng vào kênh admin đặt, kèm nút 👍/👎 và Duyệt/Từ chối.
const { PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const {
	getSuggestionConfig,
	saveSuggestionConfig,
	validateSuggestionContent,
	createSuggestion,
	getSuggestion,
	saveSuggestion,
} = require("../../utils/suggestionCore.js");
const { suggestionPayload } = require("../../utils/serverUi.js");
const { withLocks } = require("../../utils/keyedMutex.js");

module.exports.data = {
	name: "gopy",
	alias: ["suggestion", "suggest"],
	description: "Gửi góp ý cho server, mọi người vote 👍/👎, admin duyệt/từ chối",
	type: 1,
	options: [
		{
			type: 1,
			name: "gui",
			description: "Gửi một góp ý vào kênh góp ý của server",
			options: [{ type: 3, name: "noidung", description: "Nội dung góp ý của bạn", required: true }],
		},
		{
			type: 1,
			name: "dat",
			description: "Admin: đặt kênh nhận góp ý",
			options: [{ type: 7, name: "kenh", description: "Kênh đăng góp ý", required: true, channel_types: [0] }],
		},
		{ type: 1, name: "tat", description: "Admin: tắt nhận góp ý" },
		{ type: 1, name: "xem", description: "Xem kênh góp ý hiện tại" },
	],
	integration_types: [0],
	contexts: [0],
	ephemeral: true, // xác nhận gửi/cấu hình không hiện công khai; bài góp ý đăng riêng vào kênh góp ý
	cooldown: 15000,
};

function canManageGuild(interaction) {
	const perms = interaction.member?.permissions;
	return Boolean(
		perms?.has?.(PermissionsBitField.Flags.ManageGuild) || perms?.has?.(PermissionsBitField.Flags.Administrator),
	);
}

module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild) return interaction.reply({ content: "Lệnh này chỉ dùng trong server nha.", ephemeral: true });
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData) return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });

	const action = interaction._gopyAction || interaction.options?.getSubcommand?.(false) || "xem";
	const config = await getSuggestionConfig(DataBase, interaction.guild.id);

	if (action === "xem") {
		return interaction.reply({
			content: config.enabled
				? `💡 Góp ý đang đăng tại <#${config.channelId}>. Gửi góp ý bằng \`/gopy gui noidung:"..."\` nha!`
				: "💡 Server chưa bật góp ý. Admin đặt kênh bằng `/gopy dat kenh:#gop-y` nha.",
			ephemeral: true,
		});
	}

	if (action === "dat" || action === "tat") {
		// Khóa cấu hình theo server + đọc lại bên trong khóa để hai
		// admin đặt/tắt cùng lúc không ghi đè nhau bằng bản cũ.
		return withLocks([`suggestion-config:${interaction.guild.id}`], async () => {
		const currentConfig = await getSuggestionConfig(DataBase, interaction.guild.id);
		if (!canManageGuild(interaction)) {
			return interaction.reply({
				content: "Bạn cần quyền **Quản lý server** (Manage Server) hoặc Admin để cấu hình góp ý nha.",
				ephemeral: true,
			});
		}
		if (action === "tat") {
			await saveSuggestionConfig(DataBase, interaction.guild.id, { enabled: false, channelId: currentConfig.channelId });
			return interaction.reply({ content: "Đã tắt nhận góp ý. Các góp ý cũ vẫn giữ nguyên trong kênh.", ephemeral: true });
		}
		const channel = interaction.options?.getChannel?.("kenh");
		if (!channel) return interaction.reply({ content: "Chọn kênh góp ý nè: `cs gopy dat #gop-y`", ephemeral: true });
		await saveSuggestionConfig(DataBase, interaction.guild.id, { enabled: true, channelId: channel.id });
		return interaction.reply({
			content: `💡 Đã đặt kênh góp ý là <#${channel.id}>. Thành viên gửi bằng \`/gopy gui\`, admin duyệt/từ chối ngay trên bài góp ý nha!`,
			ephemeral: true,
		});
		});
	}

	if (action === "gui") {
		if (!config.enabled || !config.channelId) {
			return interaction.reply({
				content: "Server chưa bật góp ý. Admin đặt kênh bằng `/gopy dat kenh:#gop-y` trước nha!",
				ephemeral: true,
			});
		}
		const checked = validateSuggestionContent(
			interaction._gopyContent ?? interaction.options?.getString?.("noidung"),
		);
		if (!checked.ok) {
			return interaction.reply({ content: "Góp ý hơi ngắn nè, viết rõ hơn một chút nha (ít nhất 3 ký tự).", ephemeral: true });
		}
		const channel =
			interaction.guild.channels?.cache?.get?.(config.channelId) ||
			(await interaction.guild.channels?.fetch?.(config.channelId).catch(() => null));
		if (!channel?.send) {
			return interaction.reply({
				content: "Kênh góp ý không còn tồn tại hoặc bot không vào được. Báo admin đặt lại bằng `/gopy dat` nha!",
				ephemeral: true,
			});
		}
		const suggestion = await createSuggestion(DataBase, {
			guildId: interaction.guild.id,
			authorId: interaction.user.id,
			content: checked.content,
			channelId: config.channelId,
		});
		if (!suggestion) return interaction.reply({ content: "Gửi góp ý bị lỗi, thử lại sau vài giây nha!", ephemeral: true });
		let posted;
		try {
			posted = await channel.send(suggestionPayload(suggestion));
		} catch {
			return interaction.reply({
				content: `Bot không đăng được vào <#${config.channelId}> (thiếu quyền Xem kênh/Gửi tin nhắn). Báo admin kiểm tra nha!`,
				ephemeral: true,
			});
		}
		if (posted?.id) {
			// Vote/duyệt có thể chen vào ngay khi bài hiện: đọc lại bản
			// mới nhất trong cùng khóa với nút bấm, chỉ gắn messageId.
			await withLocks([`suggestion:${suggestion.guildId}:${suggestion.suggestionId}`], async () => {
				const fresh = await getSuggestion(DataBase, suggestion.guildId, suggestion.suggestionId);
				if (fresh) await saveSuggestion(DataBase, { ...fresh, messageId: posted.id });
			}).catch(() => {});
		}
		return interaction.reply({
			content: `💡 Đã gửi góp ý của bạn vào <#${config.channelId}> rồi nè. Cảm ơn bạn đã đóng góp cho server ✨`,
			ephemeral: true,
		});
	}

	return interaction.reply({ content: "Dùng `/gopy xem` để xem hướng dẫn nha.", ephemeral: true });
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const first = String(tokens[0] || "").toLowerCase();
	const adminActions = { dat: "dat", set: "dat", tat: "tat", off: "tat", xem: "xem" };
	let action;
	let content = null;
	if (adminActions[first]) {
		action = adminActions[first];
	} else if (first === "gui" || first === "send") {
		action = "gui";
		content = tokens.slice(1).join(" ");
	} else if (tokens.length) {
		// cs gopy <nội dung...> = gửi luôn cho nhanh.
		action = "gui";
		content = tokens.join(" ");
	} else {
		action = "xem";
	}
	const channel = message.mentions?.channels?.first?.() || null;
	message._gopyAction = action;
	message._gopyContent = content;
	message.options = {
		getSubcommand: () => action,
		getChannel: (name) => (name === "kenh" ? channel : null),
		getString: (name) => (name === "noidung" ? content : null),
	};
	return module.exports.execute({ interaction: message });
};
