const { Routes } = require("discord.js");
const ZiIcons = require("../../utility/icon.js");
const { useHooks } = require("zihooks");
const {
	USER_ONLY_MESSAGE,
	buildCategoryPages,
	buildHelpView,
	isOwner,
} = require("../../utils/helpPages.js");

module.exports.data = {
	name: "S_Help",
	type: "SelectMenu",
	cooldown: 0, // điều hướng giao diện, không cooldown (v3.2.1)
};

// Cosmicstar v3.0.2: chọn danh mục -> hiện trang 1 kèm nút lật trang
// (trước đây chỉ cập nhật embed, không gắn nút nên không lật trang được).
// customId dạng "S_Help:<ownerId>" để chỉ người gọi /help điều khiển được;
// customId cũ "S_Help" (embed trước bản sửa) vẫn nhận, chủ embed là
// người đang bấm.
module.exports.execute = async ({ interaction, lang }) => {
	const config = useHooks.get("config");
	const ownerId = String(interaction.customId || "").split(":")[1];
	if (ownerId && !isOwner(ownerId, interaction.user.id)) {
		return await interaction.reply({ content: USER_ONLY_MESSAGE, ephemeral: true });
	}

	const selection = interaction.values?.at(0);
	const deps = await loadDeps(interaction, lang);
	const pages = buildCategoryPages(selection, { lang, config, deps });
	const view = buildHelpView({ interaction, lang, config, selection, page: 1, pages });
	await interaction.update({ embeds: view.embeds, components: view.components });
};

async function loadDeps(interaction, lang) {
	const { guildCommands, contextCommands, mCommandsf } = await module.exports.commands(interaction);
	return {
		guildCommands,
		contextCommands,
		mCommandsf,
		playerButtons: module.exports.playerButtons(lang),
		voiceCommands: module.exports.voiceCommands(lang),
	};
}
module.exports.loadDeps = loadDeps;

module.exports.commands = async (interaction) => {
	const commands = await interaction.client.rest.get(Routes.applicationCommands(interaction.client.user.id));
	const guildCommands = commands.filter((cmd) => cmd.type === 1 || cmd.type === 2);
	const contextCommands = commands.filter((cmd) => cmd.type === 3);
	const mCommandsf = useHooks.get("commands");
	return { guildCommands, contextCommands, mCommandsf };
};

module.exports.playerButtons = (lang) => [
	{
		name: lang?.playerButtons?.Refresh || "Làm mới",
		id: "B_player_refresh",
		description: lang?.playerFunc?.Fields?.Refresh || "Làm mới trình phát nhạc",
		icon: ZiIcons.refesh,
	},
	{
		name: lang?.playerButtons?.Previous || "Bài trước",
		id: "B_player_previous",
		description: lang?.playerFunc?.Fields?.Previous || "Phát bài hát trước đó",
		icon: ZiIcons.prev,
	},
	{
		name: lang?.playerButtons?.PausePlay || "Tạm dừng/Phát",
		id: "B_player_pause",
		description: lang?.playerFunc?.Fields?.PausePlay || "Tạm dừng hoặc tiếp tục phát nhạc",
		icon: ZiIcons.pause,
	},
	{
		name: lang?.playerButtons?.Next || "Bài tiếp",
		id: "B_player_next",
		description: lang?.playerFunc?.Fields?.Next || "Phát bài hát tiếp theo",
		icon: ZiIcons.next,
	},
	{
		name: lang?.playerButtons?.Stop || "Dừng",
		id: "B_player_stop",
		description: lang?.playerFunc?.Fields?.Stop || "Dừng phát nhạc và xóa hàng đợi",
		icon: ZiIcons.stop,
	},
	{
		name: lang?.playerButtons?.Search || "Tìm kiếm",
		id: "B_player_search",
		description: lang?.playerFunc?.Fields?.Search || "Tìm kiếm bài hát",
		icon: ZiIcons.search,
	},
	{
		name: lang?.playerButtons?.AutoPlay || "Tự động phát",
		id: "B_player_autoPlay",
		description: lang?.playerFunc?.Fields?.AutoPlay || "Bật/tắt chế độ tự động phát",
		icon: ZiIcons.loopA,
	},
	{
		name: lang?.playerButtons?.SelectTrack || "Chọn bài hát",
		id: "S_player_Track",
		description: lang?.playerFunc?.RowRel || "Chọn bài hát từ danh sách đề xuất",
		icon: ZiIcons.Playbutton,
	},
	{
		name: lang?.playerButtons?.SelectFunc || "Chức năng",
		id: "S_playerGui",
		description: lang?.playerFunc?.RowFunc || "Chọn các chức năng khác của trình phát",
		icon: ZiIcons.fillter,
	},
];

module.exports.voiceCommands = (lang) => [
	{
		name: lang?.voiceCommands?.Play || "Phát nhạc",
		description: lang?.voiceFunc?.Play || "Phát một bài hát hoặc thêm vào hàng đợi",
		example: '"play Sơn Tùng MTP Chúng ta của hiện tại"',
	},
	{
		name: lang?.voiceCommands?.Skip || "Bỏ qua",
		description: lang?.voiceFunc?.Skip || "Bỏ qua bài hát hiện tại",
		example: '"skip" hoặc "bỏ qua" hoặc "next"',
	},
	{
		name: lang?.voiceCommands?.Volume || "Âm lượng",
		description: lang?.voiceFunc?.Volume || "Điều chỉnh âm lượng (0-100)",
		example: '"volume 50" hoặc "âm lượng 75"',
	},
	{
		name: lang?.voiceCommands?.Pause || "Tạm dừng",
		description: lang?.voiceFunc?.Pause || "Tạm dừng phát nhạc",
		example: '"pause" hoặc "tạm dừng"',
	},
	{
		name: lang?.voiceCommands?.Resume || "Tiếp tục",
		description: lang?.voiceFunc?.Resume || "Tiếp tục phát nhạc",
		example: '"resume" hoặc "tiếp tục"',
	},
	{
		name: lang?.voiceCommands?.AutoPlay || "Tự động phát",
		description: lang?.voiceFunc?.AutoPlay || "Bật/tắt chế độ tự động phát",
		example: '"auto play" hoặc "tự động phát"',
	},
	{
		name: lang?.voiceCommands?.Disconnect || "Ngắt kết nối",
		description: lang?.voiceFunc?.Disconnect || "Ngắt kết nối từ kênh thoại",
		example: '"disconnect" hoặc "ngắt kết nối"',
	},
];

