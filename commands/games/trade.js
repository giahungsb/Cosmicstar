const { useHooks } = require("zihooks");
const { ensureUser } = require("../../utils/shopCore.js");
const { createSession } = require("../../utils/tradeCore.js");
const { tradeEmbed, tradeRow, tradeErrorText } = require("../../utils/dot3Ui.js");

// Cosmicstar v3.0 đợt 3: trao đổi hai chiều thú thường + Star.
// Prefix: cs trade @bạn · Slash: /trade user
// Phiên 5 phút trong bộ nhớ; cả hai đặt bàn + cùng xác nhận mới chốt
// (xem utils/tradeCore.js). Shiny không trao đổi được.
module.exports.data = {
	name: "trade",
	alias: ["traodoi", "traođổi"],
	description: "Trao đổi thú thường và Star với người chơi khác (cả hai xác nhận mới chốt)",
	type: 1,
	options: [{ type: 6, name: "user", description: "Người bạn muốn trao đổi cùng", required: true }],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	cooldown: 0,
};

function mentionedUser(interaction) {
	const users = interaction.mentions?.users;
	if (!users) return null;
	if (typeof users.first === "function") return users.first() || null;
	if (typeof users.values === "function") return [...users.values()][0] || null;
	return Array.isArray(users) ? users[0] || null : null;
}

function displayName(user) {
	return user?.globalName || user?.username || "bạn";
}

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const me = interaction.user;
	const target = interaction.options?.getUser?.("user") || mentionedUser(interaction);
	if (!target) return interaction.reply({ content: "Trade với ai nè? `cs trade @bạn`", ephemeral: true });
	if (target.bot) return interaction.reply({ content: "Bot không có vườn thú để trade đâu, chọn người thật nha 😄", ephemeral: true });
	if (target.id === me.id) return interaction.reply({ content: tradeErrorText({ reason: "self" }), ephemeral: true });

	await Promise.all([ensureUser(DataBase, me.id), ensureUser(DataBase, target.id)]);

	const names = { [me.id]: displayName(me), [target.id]: displayName(target) };
	const result = createSession(me.id, target.id, Date.now(), {
		onExpire: (session) => {
			// Hết hạn thì gỡ nút khỏi tin nhắn phiên để khỏi bấm nhầm.
			session.message?.edit?.({ embeds: [tradeEmbed(interaction, session, names)], components: [] }).catch(() => {});
		},
	});
	if (!result.ok) return interaction.reply({ content: tradeErrorText(result), ephemeral: true });

	const { session } = result;
	session.names = names;
	const sent = await interaction.reply({
		content: `${target} ơi, ${me} mời bạn trao đổi nè!`,
		embeds: [tradeEmbed(interaction, session, names)],
		components: tradeRow(session),
	});
	// interaction.reply của slash đã qua bindMessenger (trả message),
	// prefix trả message trực tiếp; lấy message để sửa khi hết hạn.
	session.message = sent?.edit ? sent : await interaction.fetchReply?.().catch(() => null);
	return sent;
};

module.exports.run = async ({ message }) => {
	const target = mentionedUser(message);
	message.options = { getUser: () => target };
	return module.exports.execute({ interaction: message });
};
