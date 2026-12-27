// Cosmicstar v3.1 (nhóm A): sinh nhật thành viên.
// Slash: /sinhnhat dat|xoa|danhsach|kenh
// Prefix: cs sinhnhat dat 15/08 · cs sinhnhat xoa · cs sinhnhat list ·
//         cs sinhnhat kenh #kenh [@role] (admin)
// Chỉ lưu ngày/tháng (không lưu năm sinh). Bot chúc mỗi ngày một lần
// vào kênh đã đặt (giờ VN), tặng role sinh nhật trong ngày nếu có cấu hình.
const { EmbedBuilder, PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const { parseBirthdayInput, parseStoredBirthday, formatBirthday, nextBirthday, parseBirthdayConfig } = require("../../utils/birthdayCore.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports.data = {
	name: "sinhnhat",
	alias: ["birthday"],
	description: "Sinh nhật: đặt ngày sinh, xem sinh nhật sắp tới trong server",
	type: 1,
	options: [
		{
			type: 1,
			name: "dat",
			description: "Đặt sinh nhật của bạn (ngày/tháng, vd: 15/08)",
			options: [{ type: 3, name: "ngay", description: "Ngày/tháng sinh, vd: 15/08", required: true }],
		},
		{ type: 1, name: "xoa", description: "Xóa sinh nhật đã đặt" },
		{ type: 1, name: "danhsach", description: "Xem sinh nhật sắp tới của thành viên server" },
		{
			type: 1,
			name: "kenh",
			description: "Admin: đặt kênh chúc sinh nhật (+ role sinh nhật tùy chọn)",
			options: [
				{ type: 7, name: "kenh", description: "Kênh bot gửi lời chúc", required: true, channel_types: [0] },
				{ type: 8, name: "role", description: "Role tặng trong ngày sinh nhật (gỡ hôm sau)", required: false },
			],
		},
		{ type: 1, name: "tatkenh", description: "Admin: tắt chúc sinh nhật tự động" },
	],
	integration_types: [0],
	contexts: [0],
	cooldown: 0,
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
	if (!DataBase?.ZiUser || !DataBase?.ZiGuild) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const action = interaction._birthdayAction || interaction.options?.getSubcommand?.(false) || "danhsach";
	const userId = interaction.user.id;

	if (action === "dat") {
		const input = interaction.options?.getString?.("ngay");
		const parsed = parseBirthdayInput(input);
		if (!parsed.ok) {
			return interaction.reply({ content: "Ngày sinh chưa đúng định dạng nè. Nhập ngày/tháng, vd `15/08` nha.", ephemeral: true });
		}
		await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId },
			{ $set: { userID: userId, birthday: parsed.stored } },
			{ new: true, upsert: true },
		);
		const next = nextBirthday(parsed.stored);
		const when = next?.isToday ? "Hôm nay luôn nè, chúc mừng sinh nhật! 🎂" : `Còn **${next?.daysUntil} ngày** nữa tới sinh nhật của bạn.`;
		return interaction.reply({ content: `🎂 Đã lưu sinh nhật **${formatBirthday(parsed.stored)}**. ${when}` });
	}

	if (action === "xoa") {
		const current = await DataBase.ZiUser.findOne({ userID: userId });
		if (!parseStoredBirthday(current?.birthday)) {
			return interaction.reply({ content: "Bạn chưa đặt sinh nhật nào để xóa.", ephemeral: true });
		}
		await DataBase.ZiUser.updateOne({ userID: userId }, { $set: { birthday: null } });
		return interaction.reply({ content: "Đã xóa sinh nhật của bạn. Muốn đặt lại: `/sinhnhat dat ngay:15/08`." });
	}

	if (action === "danhsach") {
		const rows = await DataBase.ZiUser.find({ birthday: { $ne: null } });
		const withBirthday = (rows || []).filter((row) => parseStoredBirthday(row.birthday));
		// Chỉ hiện thành viên còn trong server này.
		let memberIds = new Set(interaction.guild.members.cache.keys());
		try {
			const fetched = await interaction.guild.members.fetch();
			if (fetched?.size) memberIds = new Set(fetched.keys());
		} catch {
			// Không fetch được (thiếu quyền/intent) thì dùng cache hiện có.
		}
		const upcoming = withBirthday
			.filter((row) => memberIds.has(String(row.userID)))
			.map((row) => ({ userID: String(row.userID), birthday: row.birthday, next: nextBirthday(row.birthday) }))
			.filter((entry) => entry.next)
			.sort((a, b) => a.next.daysUntil - b.next.daysUntil)
			.slice(0, 15);
		const lines = upcoming.map((entry) => {
			const when = entry.next.isToday ? "**Hôm nay! 🎉**" : `còn ${entry.next.daysUntil} ngày`;
			return `🎂 <@${entry.userID}> — **${formatBirthday(entry.birthday)}** (${when})`;
		});
		const guildDB = await DataBase.ZiGuild.findOne({ guildId: interaction.guild.id });
		const config = parseBirthdayConfig(guildDB?.birthdayChannel);
		const embed = new EmbedBuilder()
			.setTitle("🎂 Sinh nhật sắp tới")
			.setColor("#FF9EC6")
			.setDescription(
				lines.length
					? lines.join("\n")
					: "Chưa ai đặt sinh nhật. Đặt của bạn bằng `/sinhnhat dat ngay:15/08` nha!",
			)
			.setFooter({
				text: config.channelId
					? `${BRAND_FOOTER} · Chúc tự động tại kênh đã đặt`
					: `${BRAND_FOOTER} · Admin đặt kênh chúc: /sinhnhat kenh`,
			})
			.setTimestamp();
		return interaction.reply({ embeds: [embed] });
	}

	if (action === "kenh" || action === "tatkenh") {
		if (!canManageGuild(interaction)) {
			return interaction.reply({ content: "Bạn cần quyền **Quản lý server** (Manage Server) hoặc Admin để đặt kênh chúc.", ephemeral: true });
		}
		if (action === "tatkenh") {
			await DataBase.ZiGuild.findOneAndUpdate(
				{ guildId: interaction.guild.id },
				{ $set: { guildId: interaction.guild.id, birthdayChannel: { channelId: null, roleId: null } } },
				{ new: true, upsert: true },
			);
			return interaction.reply({ content: "Đã tắt chúc sinh nhật tự động cho server này." });
		}
		const channel = interaction.options?.getChannel?.("kenh");
		const role = interaction.options?.getRole?.("role");
		if (!channel) return interaction.reply({ content: "Chọn kênh nè: `cs sinhnhat kenh #chung`", ephemeral: true });
		if (role && (role.id === interaction.guild.id || role.managed)) {
			return interaction.reply({ content: "Role sinh nhật không thể là @everyone hoặc role của bot khác.", ephemeral: true });
		}
		const botHighest = interaction.guild.members?.me?.roles?.highest?.position;
		if (role && typeof botHighest === "number" && role.position >= botHighest) {
			return interaction.reply({
				content: `Role <@&${role.id}> cao hơn hoặc bằng role của bot nên bot không tặng được. Kéo role bot lên trên, hoặc đặt kênh không kèm role.`,
				ephemeral: true,
			});
		}
		await DataBase.ZiGuild.findOneAndUpdate(
			{ guildId: interaction.guild.id },
			{
				$set: {
					guildId: interaction.guild.id,
					birthdayChannel: { channelId: channel.id, roleId: role?.id || null },
				},
			},
			{ new: true, upsert: true },
		);
		return interaction.reply({
			content:
				`🎂 Đã đặt kênh chúc sinh nhật: <#${channel.id}>` +
				(role ? `, tặng <@&${role.id}> trong ngày sinh nhật (gỡ vào hôm sau).` : ".") +
				" Bot kiểm tra mỗi giờ theo giờ Việt Nam.",
		});
	}

	return interaction.reply({ content: "Dùng `/sinhnhat danhsach` để xem hướng dẫn nha.", ephemeral: true });
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const first = String(tokens[0] || "").toLowerCase();
	const aliases = {
		dat: "dat",
		set: "dat",
		xoa: "xoa",
		remove: "xoa",
		danhsach: "danhsach",
		list: "danhsach",
		xem: "danhsach",
		kenh: "kenh",
		channel: "kenh",
		tatkenh: "tatkenh",
		tat: "tatkenh",
	};
	const action = aliases[first] || (parseBirthdayInput(first).ok ? "dat" : "danhsach");
	const rest = aliases[first] ? tokens.slice(1) : tokens;
	const channel = message.mentions?.channels?.first?.() || null;
	const role = message.mentions?.roles?.first?.() || null;
	message._birthdayAction = action;
	message.options = {
		getSubcommand: () => action,
		getString: (name) => (name === "ngay" ? rest[0] || first : null),
		getChannel: (name) => (name === "kenh" ? channel : null),
		getRole: (name) => (name === "role" ? role : null),
	};
	return module.exports.execute({ interaction: message });
};
