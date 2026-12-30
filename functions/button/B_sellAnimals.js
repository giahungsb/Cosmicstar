const sellCommand = require("../../commands/games/sell.js");

module.exports.data = {
	name: "B_sellAnimals",
	type: "button",
};

/**
 * Nút Bán thú ở zoo mở thẳng menu sell của người bấm, dùng lại đúng
 * logic /sell không tham số. Menu ephemeral để chỉ người bấm thấy và
 * select vẫn gắn owner trong customId như menu mở bằng lệnh.
 *
 * @param { object } button - object button
 * @param { import ("discord.js").ButtonInteraction } button.interaction - button interaction
 * @param { import('../../lang/vi.js') } button.lang - language
 * @returns
 */
module.exports.execute = async ({ interaction, lang }) => {
	return sellCommand.execute({ interaction, lang, forceMenu: true, ephemeral: true });
};
