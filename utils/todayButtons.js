// Cosmicstar v3.0: nút bấm đi thẳng từ checklist "homnay".
// customId dạng "B_today_daily:<userId>" — chỉ người gọi lệnh bấm được,
// người khác bấm sẽ bị từ chối nhẹ nhàng (tránh bấm hộ nhận thưởng).
const { useHooks } = require("zihooks");

function parseOwnerId(interaction) {
	return String(interaction.customId || "").split(":")[1] || null;
}

async function rejectIfNotOwner(interaction) {
	const ownerId = parseOwnerId(interaction);
	// Nút homnay hợp lệ luôn có :<userId>. Nút không owner thường là
	// customId bị gắn vào layout guild command với nhãn tùy ý; cho qua
	// sẽ biến nút "Nhận quà" bất kỳ thành nút điểm danh trá hình.
	if (!ownerId || interaction.user.id !== ownerId) {
		await interaction.reply({
			content: "🌙 Đây là danh sách việc của người khác nè — gõ `cs homnay` để xem việc của mình nha!",
			ephemeral: true,
		});
		return true;
	}
	return false;
}

// Một số lệnh (lootbox) đọc interaction.options trực tiếp; khi gọi từ nút
// bấm thì không có options nên shim rỗng để lệnh chạy như gọi không tham số.
function ensureOptionsShim(interaction) {
	if (!interaction.options) {
		interaction.options = {
			getString: () => null,
			getUser: () => null,
			getInteger: () => null,
			getBoolean: () => null,
			getSubcommand: () => null,
		};
	}
}

function makeTodayButton(name, commandName) {
	return {
		data: { name, type: "button", cooldown: 0 },
		execute: async ({ interaction, lang }) => {
			if (await rejectIfNotOwner(interaction)) return;
			const command = useHooks.get("commands")?.get(commandName);
			if (!command) {
				return interaction.reply({ content: "Lệnh này đang tạm nghỉ, thử lại sau nha!", ephemeral: true });
			}
			ensureOptionsShim(interaction);
			return command.execute({ interaction, lang });
		},
	};
}

module.exports = { parseOwnerId, rejectIfNotOwner, ensureOptionsShim, makeTodayButton };
