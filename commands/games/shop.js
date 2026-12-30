const { useHooks } = require("zihooks");
const { getItem } = require("../../utils/shopCatalog.js");
const { ensureUser, buyItem } = require("../../utils/shopCore.js");
const { shopEmbed, shopSelectRow, buyResultEmbed } = require("../../utils/dot2Ui.js");

// Cosmicstar v3.0 đợt 2: cửa hàng trang trí — danh hiệu, màu, khung,
// huy hiệu thú Việt, nhẫn kết duyên; mua bằng Star hoặc mảnh Tinh Tú.
module.exports.data = {
	name: "shop",
	alias: ["cuahang"],
	description: "Cửa hàng trang trí: danh hiệu, màu, khung, huy hiệu, nhẫn (mua bằng Star/mảnh Tinh Tú)",
	type: 1,
	options: [
		{
			type: 3,
			name: "mua",
			description: "Mã món muốn mua, vd: tho-san-sao-bang (để trống = xem cửa hàng)",
			required: false,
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
	const code = interaction.options?.getString("mua")?.trim();

	if (code) {
		const result = await buyItem(DataBase, userId, code);
		return interaction.reply({ embeds: [buyResultEmbed(interaction, result)], ephemeral: !result.ok });
	}

	const userDB = await ensureUser(DataBase, userId);
	return interaction.reply({ embeds: [shopEmbed(interaction, userDB)], components: [shopSelectRow(userId, userDB)] });
};

// Prefix: `cs shop` xem hàng · `cs shop mua <mã>` hoặc `cs shop <mã>` mua luôn.
module.exports.run = async ({ message, args }) => {
	const tokens = (args || []).map((a) => String(a).toLowerCase());
	let code = null;
	if (tokens[0] === "mua" || tokens[0] === "buy") code = tokens[1] || null;
	else if (tokens[0] && getItem(tokens[0])) code = tokens[0];
	message.options = { getString: (name) => (name === "mua" ? code : null) };
	return module.exports.execute({ interaction: message });
};
