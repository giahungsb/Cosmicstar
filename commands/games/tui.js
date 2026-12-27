const { useHooks } = require("zihooks");
const { ensureUser, equipItem, unequipItem } = require("../../utils/shopCore.js");
const { tuiEmbed, tuiSelectRow } = require("../../utils/dot2Ui.js");

// Cosmicstar v3.0 đợt 2: túi đồ — xem đồ trang trí đã sở hữu, đeo/tháo
// danh hiệu, màu, khung (kể cả danh hiệu mốc điểm danh "Ngôi Sao Bền Bỉ"
// và danh hiệu quán quân tuần).
module.exports.data = {
	name: "tui",
	alias: ["inventory", "balo"],
	description: "Xem túi đồ trang trí, đeo/tháo danh hiệu, màu, khung",
	type: 1,
	options: [
		{
			type: 3,
			name: "deo",
			description: "Mã/tên món muốn đeo, vd: tho-san-sao-bang hoặc ngoi sao ben bi",
			required: false,
		},
		{
			type: 3,
			name: "thao",
			description: "Tháo đồ đang đeo",
			required: false,
			choices: [
				{ name: "Danh hiệu", value: "danhhieu" },
				{ name: "Màu hồ sơ", value: "mau" },
				{ name: "Khung hồ sơ", value: "khung" },
			],
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const deo = interaction.options?.getString("deo")?.trim();
	const thao = interaction.options?.getString("thao")?.trim();

	if (deo) {
		const result = await equipItem(DataBase, userId, deo);
		if (!result.ok) {
			const text =
				result.reason === "not_equippable" ?
					`**${result.item.name}** không cần đeo — huy hiệu tự hiện trong hồ sơ, nhẫn để dành cho đợt kết duyên 💍`
				:	`Bạn chưa sở hữu món "**${deo}**" trong túi. Xem túi bằng \`cs tui\`, mua thêm ở \`cs shop\` nha!`;
			return interaction.reply({ content: text, ephemeral: true });
		}
		const userDB = result.user;
		const row = tuiSelectRow(userId, userDB);
		return interaction.reply({
			content: `👑 Đã đeo **${result.name}**! Xem hồ sơ bằng \`cs profile\` nè.`,
			embeds: [tuiEmbed(interaction, userDB, userName)],
			components: row ? [row] : [],
		});
	}

	if (thao) {
		const result = await unequipItem(DataBase, userId, thao);
		if (!result.ok) {
			return interaction.reply({ content: "Tháo gì nè? `cs tui thao danhhieu` · `cs tui thao mau` · `cs tui thao khung`", ephemeral: true });
		}
		const row = tuiSelectRow(userId, result.user);
		return interaction.reply({
			content: "Đã tháo đồ đang đeo, trở về vẻ mộc mạc ban đầu 🌙",
			embeds: [tuiEmbed(interaction, result.user, userName)],
			components: row ? [row] : [],
		});
	}

	const userDB = await ensureUser(DataBase, userId);
	const row = tuiSelectRow(userId, userDB);
	return interaction.reply({ embeds: [tuiEmbed(interaction, userDB, userName)], components: row ? [row] : [] });
};

// Prefix: `cs tui` · `cs tui deo <mã/tên>` · `cs tui thao danhhieu|mau|khung`
module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const action = String(tokens[0] || "").toLowerCase();
	const rest = tokens.slice(1).join(" ");
	message.options = {
		getString: (name) => {
			if (name === "deo") return action === "deo" ? rest : null;
			if (name === "thao") return action === "thao" ? rest : null;
			return null;
		},
	};
	return module.exports.execute({ interaction: message });
};
