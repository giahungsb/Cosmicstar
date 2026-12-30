// Cosmicstar v3.0 đợt 3: nút trên thẻ thú cưng đồng hành.
// customId: B_companion:<action>:<ownerId>[:<speciesKey>:<tên base64url>
//   [:<loài cũ>:<thân thiết cũ>:<expiresAt>]]  (change kèm snapshot)
// Chỉ chủ thẻ bấm được. Nút change đối chiếu snapshot với DB: lệch, hết
// hạn, hoặc nút cũ thiếu snapshot thì xác nhận lại từ trạng thái tươi,
// không forceReset thẳng.
const { useHooks } = require("zihooks");
const { chooseCompanion, feedCompanion, playCompanion, releaseCompanion } = require("../../utils/companionCore.js");
const { companionEmbed, companionRows, companionResultEmbed, companionNameModal, companionChangeConfirm } = require("../../utils/dot3Ui.js");

module.exports.data = {
	name: "B_companion",
	type: "button",
	cooldown: 0,
};

module.exports.execute = async ({ interaction }) => {
	const parts = String(interaction.customId || "").split(":");
	const action = parts[1];
	const ownerId = parts[2];
	if (ownerId && interaction.user.id !== ownerId) {
		return interaction.reply({ content: "🐾 Đây là bạn đồng hành của người khác nè — gõ `cs thucung` để xem của mình nha!", ephemeral: true });
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;

	if (action === "rename") {
		return interaction.showModal(companionNameModal(userId, null));
	}

	if (action === "cancel") {
		const userDB = await DataBase.ZiUser.findOne({ userID: userId });
		return interaction.update({ embeds: [companionEmbed(interaction, userDB, userName)], components: companionRows(interaction, userDB, userId) });
	}

	if (action === "change") {
		const speciesKey = parts[3];
		const name = parts[4] ? Buffer.from(parts[4], "base64url").toString("utf8") : null;
		const oldSpeciesKey = parts[5] || null;
		const oldAffection = parts[6] !== undefined ? Number(parts[6]) : null;
		const expiresAt = parts[7] !== undefined ? Number(parts[7]) : null;
		const hasSnapshot = Boolean(oldSpeciesKey) && Number.isFinite(oldAffection) && Number.isFinite(expiresAt);

		// Xác nhận lại từ trạng thái tươi: còn thân thiết phải reset thì
		// hiện nút xác nhận mới (kèm snapshot mới), không reset ngay.
		const reconfirm = async () => {
			const fresh = await chooseCompanion(DataBase, userId, speciesKey, name);
			if (!fresh.ok && fresh.reason === "needs_confirm_reset") {
				return interaction.reply({ ...companionChangeConfirm(interaction, fresh, userId), ephemeral: true });
			}
			if (!fresh.ok) return interaction.reply({ embeds: [companionResultEmbed(interaction, fresh)], ephemeral: true });
			return interaction.update({
				content: fresh.renamedOnly ? "" : `🎉 **${fresh.companion.name}** chính thức thành bạn đồng hành mới của bạn!`,
				embeds: [companionEmbed(interaction, fresh.user, userName)],
				components: companionRows(interaction, fresh.user, userId),
			});
		};

		if (!hasSnapshot || Date.now() > expiresAt) return reconfirm();

		const result = await chooseCompanion(DataBase, userId, speciesKey, name, new Date(), {
			forceReset: true,
			expectedExisting: { speciesKey: oldSpeciesKey, affection: oldAffection },
		});
		if (!result.ok && result.reason === "confirm_stale") return reconfirm();
		if (!result.ok) return interaction.reply({ embeds: [companionResultEmbed(interaction, result)], ephemeral: true });
		return interaction.update({
			content: `🎉 **${result.companion.name}** chính thức thành bạn đồng hành mới của bạn!`,
			embeds: [companionEmbed(interaction, result.user, userName)],
			components: companionRows(interaction, result.user, userId),
		});
	}

	if (action === "feed" || action === "play") {
		const result = action === "feed" ? await feedCompanion(DataBase, userId) : await playCompanion(DataBase, userId);
		if (!result.ok) return interaction.reply({ embeds: [companionResultEmbed(interaction, result)], ephemeral: true });
		// Cập nhật thẻ tại chỗ kèm dòng kết quả.
		return interaction.update({
			content: "",
			embeds: [companionResultEmbed(interaction, result), companionEmbed(interaction, result.user, userName)],
			components: companionRows(interaction, result.user, userId),
		});
	}

	if (action === "release") {
		const result = await releaseCompanion(DataBase, userId);
		if (!result.ok) return interaction.reply({ embeds: [companionResultEmbed(interaction, result)], ephemeral: true });
		return interaction.update({ embeds: [companionResultEmbed(interaction, result)], components: companionRows(interaction, result.user, userId) });
	}

	return interaction.reply({ content: "Nút này đã cũ rồi — gõ lại `cs thucung` nha!", ephemeral: true });
};
