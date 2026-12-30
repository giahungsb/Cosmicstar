const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { ANNOUNCEMENT_TYPE, listAnnouncements, parseAnnouncement, hasGift } = require("../../utils/announcements.js");
const { fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");

// Cosmicstar v3.0: chủ bot tạo thông báo kèm quà sự kiện.
// Người chơi thấy thông báo ở `cs homnay` (nút Nhận quà, 1 lần/người)
// và dòng nhắc ở daily. Chỉ OwnerID trong config dùng được.
module.exports.data = {
	name: "thongbao",
	description: "Quản lý thông báo + quà sự kiện (chỉ chủ bot)",
	type: 1,
	options: [
		{
			type: 1,
			name: "tao",
			description: "Tạo thông báo mới, có thể kèm quà Star/hộp",
			options: [
				{ type: 3, name: "tieude", description: "Tiêu đề thông báo", required: true, max_length: 100 },
				{ type: 3, name: "noidung", description: "Nội dung thông báo", required: true, max_length: 1000 },
				{ type: 4, name: "star", description: "Quà Star mỗi người (0 = không quà)", required: false, min_value: 0, max_value: 100000 },
				{ type: 4, name: "hop", description: "Quà hộp lootbox mỗi người", required: false, min_value: 0, max_value: 100 },
			],
		},
		{
			type: 1,
			name: "tat",
			description: "Tắt một thông báo theo id",
			options: [{ type: 3, name: "id", description: "Id thông báo (xem ở danhsach)", required: true }],
		},
		{
			type: 1,
			name: "bat",
			description: "Bật lại một thông báo theo id",
			options: [{ type: 3, name: "id", description: "Id thông báo (xem ở danhsach)", required: true }],
		},
		{
			type: 1,
			name: "danhsach",
			description: "Liệt kê mọi thông báo đã tạo",
			options: [],
		},
	],
	integration_types: [0],
	contexts: [0, 1],
	owner: true,
	ephemeral: true,
};

function giftText(ann) {
	if (!hasGift(ann)) return "không quà";
	const parts = [];
	if (ann.giftCoin > 0) parts.push(`${fmt(ann.giftCoin)} Star`);
	if (ann.giftLootbox > 0) parts.push(`${fmt(ann.giftLootbox)} hộp`);
	return parts.join(" + ");
}

module.exports.execute = async ({ interaction }) => {
	const config = useHooks.get("config");
	if (!config?.OwnerID?.length || !config.OwnerID.includes(interaction.user.id)) {
		return interaction.reply({ content: "❌ Chỉ chủ bot mới dùng được lệnh này!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData) {
		return interaction.reply({ content: "❌ Database chưa sẵn sàng, thử lại sau nha!", ephemeral: true });
	}

	const sub = interaction.options?.getSubcommand?.(false);

	if (sub === "tao") {
		const title = interaction.options.getString("tieude")?.trim();
		const message = interaction.options.getString("noidung")?.trim();
		const giftCoin = interaction.options.getInteger("star") || 0;
		const giftLootbox = interaction.options.getInteger("hop") || 0;
		if (!title || !message) {
			return interaction.reply({ content: "❌ Cần đủ tiêu đề và nội dung nha!", ephemeral: true });
		}
		const id = `ann_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
		const value = { title, message, giftCoin, giftLootbox, active: true, createdAt: new Date().toISOString() };
		await DataBase.ZiData.create({ type: ANNOUNCEMENT_TYPE, key: id, value: JSON.stringify(value) });
		const embed = new EmbedBuilder()
			.setTitle("📣 Đã tạo thông báo")
			.setColor("#FFD166")
			.setDescription(
				`**${title}**\n${message}\n\n🎁 Quà mỗi người: ${giftText(value)}\n🆔 Id: \`${id}\`\n\nNgười chơi nhận quà ở \`cs homnay\`${hasGift(value) ? "" : " (thông báo không quà chỉ hiện dòng nhắc ở daily)"}.`,
			)
			.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
			.setTimestamp();
		return interaction.reply({ embeds: [embed], ephemeral: true });
	}

	if (sub === "tat" || sub === "bat") {
		const id = interaction.options.getString("id")?.trim();
		const row = await DataBase.ZiData.findOne({ type: ANNOUNCEMENT_TYPE, key: id });
		const ann = parseAnnouncement(row);
		if (!ann) return interaction.reply({ content: `❌ Không tìm thấy thông báo id \`${id}\`.`, ephemeral: true });
		const value = {
			title: ann.title,
			message: ann.message,
			giftCoin: ann.giftCoin,
			giftLootbox: ann.giftLootbox,
			active: sub === "bat",
			createdAt: ann.createdAt,
		};
		await DataBase.ZiData.findOneAndUpdate(
			{ type: ANNOUNCEMENT_TYPE, key: id },
			{ $set: { value: JSON.stringify(value) } },
			{ new: true },
		);
		return interaction.reply({
			content: `${sub === "bat" ? "✅ Đã bật lại" : "🔕 Đã tắt"} thông báo **${ann.title}** (\`${id}\`).`,
			ephemeral: true,
		});
	}

	// danhsach (mặc định)
	const all = await listAnnouncements(DataBase);
	if (!all.length) {
		return interaction.reply({ content: "📣 Chưa có thông báo nào. Tạo bằng `/thongbao tao` nha!", ephemeral: true });
	}
	const lines = all
		.slice(0, 20)
		.map((ann) => `${ann.active ? "🟢" : "⚪"} **${ann.title}** — quà: ${giftText(ann)} — \`${ann.id}\``);
	const embed = new EmbedBuilder()
		.setTitle("📣 Danh sách thông báo")
		.setColor("#FFD166")
		.setDescription(lines.join("\n").slice(0, 4000))
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();
	return interaction.reply({ embeds: [embed], ephemeral: true });
};
