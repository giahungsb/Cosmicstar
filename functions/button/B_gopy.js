// Cosmicstar v3.4.0 (đợt C): nút góp ý.
//   "B_gopy:<id>:up" / ":down"     → vote 👍/👎 (đổi/rút được)
//   "B_gopy:<id>:approve"          → admin duyệt (embed xanh)
//   "B_gopy:<id>:reject"           → admin từ chối (embed đỏ)
// Ghi qua mutex theo góp ý để vote/đổi quyết định không ghi đè nhau.
const { PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const { getSuggestion, saveSuggestion, castSuggestionVote, decideSuggestion } = require("../../utils/suggestionCore.js");
const { suggestionPayload } = require("../../utils/serverUi.js");
const { withLocks } = require("../../utils/keyedMutex.js");

module.exports.data = { name: "B_gopy", type: "button", cooldown: 0 };

function isAdmin(interaction) {
	const perms = interaction.member?.permissions;
	return Boolean(
		perms?.has?.(PermissionsBitField.Flags.ManageGuild) || perms?.has?.(PermissionsBitField.Flags.Administrator),
	);
}

module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild) return interaction.reply({ content: "Nút này chỉ dùng trong server nha.", ephemeral: true });
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData) return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });

	const [, suggestionId, action] = String(interaction.customId || "").split(":");
	if (!suggestionId || !action) return interaction.reply({ content: "Nút góp ý này bị lỗi dữ liệu nha.", ephemeral: true });

	return withLocks([`suggestion:${interaction.guild.id}:${suggestionId}`], async () => {
		const suggestion = await getSuggestion(DataBase, interaction.guild.id, suggestionId);
		if (!suggestion) return interaction.reply({ content: "Góp ý này không còn tồn tại nữa nha.", ephemeral: true });

		if (action === "approve" || action === "reject") {
			const decided = decideSuggestion(
				suggestion,
				interaction.user.id,
				action === "approve" ? "approved" : "rejected",
				{ isAdmin: isAdmin(interaction) },
			);
			if (!decided.ok) {
				return interaction.reply({
					content:
						decided.reason === "not_allowed"
							? "Chỉ admin (Quản lý server/Administrator) mới duyệt/từ chối góp ý được nha."
							: "Góp ý này đã ở trạng thái đó rồi nha.",
					ephemeral: true,
				});
			}
			await saveSuggestion(DataBase, decided.suggestion);
			return interaction.update(suggestionPayload(decided.suggestion));
		}

		const voted = castSuggestionVote(suggestion, interaction.user.id, action);
		if (!voted.ok) {
			return interaction.reply({
				content: voted.reason === "decided" ? "Góp ý này đã được chốt rồi, vote đã đóng nha." : "Vote không hợp lệ nha.",
				ephemeral: true,
			});
		}
		await saveSuggestion(DataBase, voted.suggestion);
		await interaction.update(suggestionPayload(voted.suggestion));
		const note =
			voted.action === "removed"
				? "Đã rút vote của bạn."
				: voted.action === "changed"
					? `Đã đổi vote của bạn thành ${action === "up" ? "👍" : "👎"}.`
					: `Đã ghi vote ${action === "up" ? "👍" : "👎"} của bạn.`;
		await interaction.followUp?.({ content: `💡 ${note}`, ephemeral: true }).catch(() => {});
	});
};
