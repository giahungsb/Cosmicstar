const { useHooks } = require("zihooks");
const { parseRarity, planExchange, exchangeAnimals } = require("../../utils/shardExchange.js");
const { exchangeHelpEmbed, exchangeConfirmEmbed, exchangeConfirmRow, exchangeResultEmbed } = require("../../utils/dot2Ui.js");

// Cosmicstar v3.0 đợt 2: đổi thú thừa lấy mảnh Tinh Tú mua đồ trang trí.
// Đổi số lượng lớn (hoặc dính thú shiny) phải bấm nút xác nhận trước.
module.exports.data = {
	name: "doithu",
	alias: ["sacrifice", "doimanh"],
	description: "Đổi thú thừa lấy mảnh Tinh Tú (mua đồ trang trí trong shop)",
	type: 1,
	options: [
		{
			type: 3,
			name: "loai",
			description: "Tên loài (vd: meo) hoặc bậc hiếm (vd: common, thuong, rare)",
			required: false,
		},
		{
			type: 4,
			name: "soluong",
			description: "Số con muốn đổi (theo bậc mà để trống = đổi hết bậc đó)",
			required: false,
			min_value: 1,
			max_value: 100000,
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	cooldown: 0,
};


function modeFromInput(loai, soluong) {
	const rarity = parseRarity(loai);
	// Giữ nguyên 0 để báo lỗi, không biến thành null (= đổi hết bậc).
	const amount = soluong === null || soluong === undefined ? null : soluong;
	if (rarity) return { rarity, amount };
	return { speciesQuery: loai, amount };
}

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userId = interaction.user.id;
	const loai = interaction.options?.getString("loai")?.trim();
	const soluong = interaction.options?.getInteger("soluong");

	if (!loai) {
		const userDB = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
		return interaction.reply({ embeds: [exchangeHelpEmbed(interaction, userDB)] });
	}

	const mode = modeFromInput(loai, soluong);
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) {
		return interaction.reply({ embeds: [exchangeResultEmbed(interaction, { ok: false, reason: "no_user" })], ephemeral: true });
	}

	const planned = planExchange(userDB, mode);
	if (!planned.ok) {
		if (planned.reason === "invalid_amount") {
			return interaction.reply({ content: "💠 Số con muốn đổi phải là số nguyên dương nha (bỏ trống theo bậc = đổi hết bậc đó).", ephemeral: true });
		}
		return interaction.reply({ embeds: [exchangeResultEmbed(interaction, planned)], ephemeral: true });
	}
	if (planned.plan.needsConfirm) {
		return interaction.reply({
			embeds: [exchangeConfirmEmbed(interaction, planned.plan)],
			components: [exchangeConfirmRow(userId, planned.plan)],
		});
	}

	const result = await exchangeAnimals(DataBase, userId, {
		...mode,
		expectedShinyAnimals: planned.plan.shinyAnimals,
		expectedTotalAnimals: planned.plan.totalAnimals,
	});
	if (!result.ok && result.reason === "needs_confirm" && result.plan) {
		return interaction.reply({
			embeds: [exchangeConfirmEmbed(interaction, result.plan)],
			components: [exchangeConfirmRow(userId, result.plan)],
		});
	}
	return interaction.reply({ embeds: [exchangeResultEmbed(interaction, result)], ephemeral: !result.ok });
};

// Prefix: `cs doithu` · `cs doithu meo 20` · `cs doithu chuot dong 20`
// · `cs doithu common 50` · `cs doithu thuong` (đổi hết bậc Thường)
module.exports.run = async ({ message, args }) => {
	const tokens = [...(args || [])];
	let soluong = null;
	if (tokens.length > 1 && /^-?\d+$/.test(tokens[tokens.length - 1])) {
		soluong = parseInt(tokens.pop(), 10);
	}
	const loai = tokens.join(" ") || null;
	message.options = {
		getString: (name) => (name === "loai" ? loai : null),
		getInteger: (name) => (name === "soluong" ? soluong : null),
	};
	return module.exports.execute({ interaction: message });
};
