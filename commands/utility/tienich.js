// Cosmicstar v3.4.9: gộp các tiện ích phụ dưới một slash cha để
// không vượt giới hạn 100 chat-input command global của Discord.
// Prefix cũ (cs encrypt, cs font...) vẫn đăng ký riêng như trước.
const handlers = {
	encrypt: require("./encrypt.js"),
	decrypt: require("./decrypt.js"),
	"mc-server": require("./mc-server.js"),
	font: require("../fun/font.js"),
	variable: require("./variable.js"),
	statistics: require("./Statistics.js"),
};

module.exports.data = {
	name: "tienich",
	description: "Các tiện ích phụ: mã hóa, Minecraft, font, biến và thống kê",
	type: 1,
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	options: [
		{
			name: "encrypt",
			description: "Mã hóa một đoạn text",
			type: 1,
			options: [
				{ name: "text", description: "Text cần mã hóa", type: 3, required: true },
				{ name: "key", description: "Khóa mã hóa", type: 3, required: false },
			],
		},
		{
			name: "decrypt",
			description: "Giải mã một đoạn text",
			type: 1,
			options: [
				{ name: "text", description: "Text cần giải mã", type: 3, required: true },
				{ name: "key", description: "Khóa giải mã", type: 3, required: false },
			],
		},
		{
			name: "mc-server",
			description: "Kiểm tra trạng thái máy chủ Minecraft",
			type: 1,
			options: [
				{ name: "ip", description: "IP máy chủ, gồm cổng nếu có", type: 3, required: true },
				{ name: "bedrock", description: "Máy chủ Bedrock?", type: 5, required: true },
				{ name: "name", description: "Tên hiển thị của máy chủ", type: 3, required: false },
			],
		},
		{
			name: "font",
			description: "Tạo kiểu chữ Unicode và ký tự đặc biệt",
			type: 1,
			options: [
				{ name: "text", description: "Nội dung muốn tạo kiểu chữ", type: 3, required: true, max_length: 100 },
			],
		},
		{ name: "variable", description: "Xem các biến dùng trong tin nhắn chào mừng", type: 1 },
		{ name: "statistics", description: "Xem thông tin hệ thống của bot", type: 1 },
	],
};

module.exports.execute = async ({ interaction, lang }) => {
	const subcommand = interaction.options?.getSubcommand?.(false);
	const handler = handlers[subcommand];
	if (!handler) {
		return interaction.reply({
			content: "Dùng `/tienich encrypt`, `/tienich decrypt`, `/tienich mc-server`, `/tienich font`, `/tienich variable` hoặc `/tienich statistics` nha.",
			ephemeral: true,
		});
	}
	return handler.execute({ interaction, lang });
};

module.exports.handlers = handlers;
