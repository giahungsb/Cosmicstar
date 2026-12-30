// Cosmicstar v3.4.0 (đợt C): nút bình chọn.
//   "B_poll:<pollId>:vote:<index>" → bỏ/đổi/rút phiếu
//   "B_poll:<pollId>:close"        → đóng (người tạo hoặc admin)
// Ghi phiếu qua mutex theo poll để hai phiếu cùng lúc không ghi đè nhau.
const { PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const { getPoll, savePoll, castVote, closePoll } = require("../../utils/pollCore.js");
const { pollPayload } = require("../../utils/serverUi.js");
const { withLocks } = require("../../utils/keyedMutex.js");

module.exports.data = { name: "B_poll", type: "button", cooldown: 0 };

function isPollAdmin(interaction) {
	const perms = interaction.member?.permissions;
	return Boolean(
		perms?.has?.(PermissionsBitField.Flags.ManageMessages) ||
			perms?.has?.(PermissionsBitField.Flags.ManageGuild) ||
			perms?.has?.(PermissionsBitField.Flags.Administrator),
	);
}

module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild) return interaction.reply({ content: "Nút này chỉ dùng trong server nha.", ephemeral: true });
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData) return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });

	const [, pollId, action, indexRaw] = String(interaction.customId || "").split(":");
	if (!pollId || !action) return interaction.reply({ content: "Nút bình chọn này bị lỗi dữ liệu nha.", ephemeral: true });

	return withLocks([`poll:${interaction.guild.id}:${pollId}`], async () => {
		const poll = await getPoll(DataBase, interaction.guild.id, pollId);
		if (!poll) {
			return interaction.reply({ content: "Bình chọn này không còn tồn tại nữa nha.", ephemeral: true });
		}

		if (action === "close") {
			const closed = closePoll(poll, interaction.user.id, { isAdmin: isPollAdmin(interaction) });
			if (!closed.ok) {
				return interaction.reply({
					content:
						closed.reason === "already_closed"
							? "Bình chọn này đã đóng rồi nha."
							: "Chỉ người tạo bình chọn hoặc admin mới đóng được nha.",
					ephemeral: true,
				});
			}
			await savePoll(DataBase, closed.poll);
			return interaction.update(pollPayload(closed.poll));
		}

		const voted = castVote(poll, interaction.user.id, Number(indexRaw));
		if (!voted.ok) {
			return interaction.reply({
				content: voted.reason === "closed" ? "Bình chọn đã đóng rồi, không bỏ phiếu được nữa nha." : "Lựa chọn không hợp lệ nha.",
				ephemeral: true,
			});
		}
		await savePoll(DataBase, voted.poll);
		await interaction.update(pollPayload(voted.poll));
		const label = voted.poll.options[Number(indexRaw)];
		const note =
			voted.action === "removed"
				? `Đã rút phiếu **${label}** của bạn.`
				: voted.action === "changed"
					? `Đã đổi phiếu của bạn sang **${label}**.`
					: `Đã ghi phiếu **${label}** của bạn.`;
		await interaction.followUp?.({ content: `📊 ${note}`, ephemeral: true }).catch(() => {});
	});
};
