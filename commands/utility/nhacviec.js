// Cosmicstar v3.1 (nhóm A): nhắc việc.
// Slash: /nhacviec dat|danhsach|huy
// Prefix: cs nhacviec 10 uống nước · cs nhacviec 1h họp nhóm ·
//         cs nhacviec list · cs nhacviec huy 1
// Bot nhắc ngay tại kênh đã đặt (hoặc DM nếu kênh không còn), tối đa
// 10 nhắc đang chờ/người, hẹn tối đa 7 ngày.
const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const reminder = require("../../utils/reminderCore.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports.data = {
	name: "nhacviec",
	alias: ["remind", "reminder"],
	description: "Nhắc việc: hẹn bot nhắc bạn sau X phút (vd: cs nhacviec 10 uống nước)",
	type: 1,
	options: [
		{
			type: 1,
			name: "dat",
			description: "Đặt nhắc việc sau số phút (tối đa 7 ngày)",
			options: [
				{
					type: 4,
					name: "phut",
					description: "Số phút nữa bot nhắc (1 - 10080)",
					required: true,
					min_value: reminder.MIN_MINUTES,
					max_value: reminder.MAX_MINUTES,
				},
				{ type: 3, name: "noidung", description: "Nội dung cần nhắc", required: true, max_length: reminder.MAX_CONTENT_LENGTH },
			],
		},
		{ type: 1, name: "danhsach", description: "Xem các nhắc việc đang chờ của bạn" },
		{
			type: 1,
			name: "huy",
			description: "Hủy một nhắc việc theo số thứ tự trong danh sách",
			options: [{ type: 4, name: "sothutu", description: "Số thứ tự (xem ở /nhacviec danhsach)", required: true, min_value: 1 }],
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	cooldown: 0,
};

const REASON_TEXT = {
	invalid_minutes: "Thời gian chưa hợp lệ nè. Hẹn từ 1 phút tới 7 ngày, vd `cs nhacviec 10 uống nước` hoặc `cs nhacviec 1h họp`.",
	invalid_content: `Nội dung nhắc cần từ 1 tới ${reminder.MAX_CONTENT_LENGTH} ký tự nha.`,
	limit_reached: `Bạn đang có tối đa ${reminder.MAX_PER_USER} nhắc việc đang chờ rồi. Hủy bớt bằng \`/nhacviec huy\` nha.`,
	no_db: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!",
};

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData) return interaction.reply({ content: REASON_TEXT.no_db, ephemeral: true });
	const action = interaction._reminderAction || interaction.options?.getSubcommand?.(false) || "danhsach";
	const userId = interaction.user.id;

	if (action === "dat") {
		const minutes = interaction._reminderMinutes ?? interaction.options?.getInteger?.("phut");
		const content = interaction._reminderContent ?? interaction.options?.getString?.("noidung");
		const result = await reminder.createReminder(DataBase, {
			userId,
			guildId: interaction.guild?.id || interaction.guildId || null,
			channelId: interaction.channel?.id || interaction.channelId || null,
			content,
			minutes,
		});
		if (!result.ok) return interaction.reply({ content: REASON_TEXT[result.reason] || REASON_TEXT.no_db, ephemeral: true });
		const dueUnix = Math.floor(new Date(result.reminder.dueAt).getTime() / 1000);
		return interaction.reply({
			content: `⏰ Đã hẹn! <t:${dueUnix}:R> (<t:${dueUnix}:t>) mình sẽ nhắc bạn: **${result.reminder.content}**`,
		});
	}

	if (action === "danhsach") {
		const list = await reminder.listReminders(DataBase, userId);
		const lines = list.map((entry, index) => {
			const dueUnix = Math.floor(new Date(entry.dueAt).getTime() / 1000);
			return `**${index + 1}.** <t:${dueUnix}:R> — ${entry.content}`;
		});
		const embed = new EmbedBuilder()
			.setTitle("⏰ Nhắc việc của bạn")
			.setColor("#7FD4FF")
			.setDescription(lines.length ? lines.join("\n") : "Chưa có nhắc việc nào. Đặt bằng `cs nhacviec 10 uống nước` nha!")
			.setFooter({ text: `${BRAND_FOOTER} · Hủy: /nhacviec huy sothutu:<số>` })
			.setTimestamp();
		return interaction.reply({ embeds: [embed], ephemeral: true });
	}

	if (action === "huy") {
		const index = interaction.options?.getInteger?.("sothutu");
		const list = await reminder.listReminders(DataBase, userId);
		const target = Number.isInteger(index) ? list[index - 1] : null;
		if (!target) {
			return interaction.reply({ content: "Không thấy nhắc việc số đó. Xem lại `/nhacviec danhsach` nha.", ephemeral: true });
		}
		const result = await reminder.cancelReminder(DataBase, userId, target.key);
		if (!result.ok) return interaction.reply({ content: "Nhắc việc đó vừa được gửi/hủy rồi nè.", ephemeral: true });
		return interaction.reply({ content: `Đã hủy nhắc: **${target.content}**`, ephemeral: true });
	}

	return interaction.reply({ content: "Dùng `/nhacviec danhsach` để xem hướng dẫn nha.", ephemeral: true });
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const first = String(tokens[0] || "").toLowerCase();
	if (["list", "danhsach", "xem"].includes(first)) {
		message._reminderAction = "danhsach";
	} else if (["huy", "cancel", "xoa"].includes(first)) {
		message._reminderAction = "huy";
		message.options = {
			getSubcommand: () => "huy",
			getInteger: (name) => (name === "sothutu" ? Number.parseInt(tokens[1], 10) || null : null),
		};
		return module.exports.execute({ interaction: message });
	} else if (first === "dat" || reminder.parseDurationMinutes(first) !== null) {
		const rest = first === "dat" ? tokens.slice(1) : tokens;
		message._reminderAction = "dat";
		message._reminderMinutes = rest[0];
		message._reminderContent = rest.slice(1).join(" ");
	} else {
		message._reminderAction = "danhsach";
	}
	message.options = message.options || { getSubcommand: () => message._reminderAction, getInteger: () => null, getString: () => null };
	return module.exports.execute({ interaction: message });
};
