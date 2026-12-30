const { useHooks } = require("zihooks");
const { buyTickets, getLotteryView, MAX_TICKETS_PER_DAY } = require("../../utils/lotteryCore.js");
const { lotteryEmbed, lotteryRow, lotteryBuyResultText } = require("../../utils/dot3Ui.js");

// Cosmicstar v3.0 đợt 3: xổ số quỹ chung hằng ngày.
// Prefix: cs xoso · cs xoso mua 5
// Slash: /xoso xem|mua — vé 100 Star, tối đa 20 vé/người/ngày, xổ 20:00 VN.
module.exports.data = {
	name: "xoso",
	alias: ["lottery"],
	description: "Xổ số quỹ chung: vé 100 Star, xổ 20:00 giờ VN, trúng 95% quỹ",
	type: 1,
	options: [
		{ type: 1, name: "xem", description: "Xem quỹ, vé của mình và kết quả kỳ trước" },
		{
			type: 1,
			name: "mua",
			description: "Mua vé xổ số kỳ đang mở",
			options: [
				{
					type: 4,
					name: "soluong",
					description: `Số vé muốn mua (tối đa ${MAX_TICKETS_PER_DAY} vé/ngày)`,
					required: true,
					min_value: 1,
					max_value: MAX_TICKETS_PER_DAY,
				},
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
	if (!DataBase?.ZiUser || !DataBase?.ZiData) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const action = interaction._dot3Action || interaction.options?.getSubcommand?.(false) || "xem";

	if (action === "mua") {
		const soluong = interaction.options?.getInteger?.("soluong");
		if (!soluong) return interaction.reply({ content: "Mua mấy vé nè? `cs xoso mua 5`", ephemeral: true });
		const result = await buyTickets(DataBase, userId, soluong);
		if (!result.ok) return interaction.reply({ content: lotteryBuyResultText(result), ephemeral: true });
		const view = await getLotteryView(DataBase, userId);
		return interaction.reply({
			content: lotteryBuyResultText(result),
			embeds: [lotteryEmbed(interaction, view, userName)],
			components: [lotteryRow(userId)],
		});
	}

	const view = await getLotteryView(DataBase, userId);
	return interaction.reply({ embeds: [lotteryEmbed(interaction, view, userName)], components: [lotteryRow(userId)] });
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	let action = "xem";
	let soluong = null;
	const first = String(tokens[0] || "").toLowerCase();
	if (first === "mua" || first === "buy") {
		action = "mua";
		soluong = parseInt(tokens[1], 10) || null;
	} else if (/^\d+$/.test(first)) {
		action = "mua";
		soluong = parseInt(first, 10);
	}
	message._dot3Action = action;
	message.options = {
		getSubcommand: () => action,
		getInteger: (name) => (name === "soluong" ? soluong : null),
	};
	return module.exports.execute({ interaction: message });
};
