// Cosmicstar v3.1 (nhóm A): Ngân hàng Star.
// Slash: /nganhang gui|rut|chuyen|sodu
// Prefix: cs nganhang gui 500 · cs nganhang rut tatca ·
//         cs nganhang chuyen @user 500 · cs nganhang sodu (alias: bank)
// Ngân hàng không trả lãi (chống lạm phát) — chỉ cất giữ + chuyển khoản.
const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const bank = require("../../utils/bankCore.js");
const { fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports.data = {
	name: "nganhang",
	alias: ["bank"],
	description: "Ngân hàng Star: gửi/rút/chuyển Star, xem số dư (không lãi, cất giữ an toàn)",
	type: 1,
	options: [
		{
			type: 1,
			name: "gui",
			description: "Gửi Star từ ví vào ngân hàng (vd: /nganhang gui 500)",
			options: [
				{
					type: 4,
					name: "sotien",
					description: "Số Star muốn gửi (tối đa 10.000.000 mỗi lần)",
					required: true,
					min_value: 1,
					max_value: bank.MAX_TRANSACTION,
				},
			],
		},
		{
			type: 1,
			name: "rut",
			description: "Rút Star từ ngân hàng về ví để tiêu",
			options: [
				{
					type: 4,
					name: "sotien",
					description: "Số Star muốn rút (tối đa 10.000.000 mỗi lần)",
					required: true,
					min_value: 1,
					max_value: bank.MAX_TRANSACTION,
				},
			],
		},
		{
			type: 1,
			name: "chuyen",
			description: "Chuyển Star từ ngân hàng của bạn sang ngân hàng người nhận",
			options: [
				{ type: 6, name: "nguoinhan", description: "Người nhận Star", required: true },
				{
					type: 4,
					name: "sotien",
					description: "Số Star muốn chuyển (tối đa 10.000.000 mỗi lần)",
					required: true,
					min_value: 1,
					max_value: bank.MAX_TRANSACTION,
				},
			],
		},
		{ type: 1, name: "sodu", description: "Xem số dư ví + ngân hàng của bạn" },
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	cooldown: 0,
};

function balanceEmbed(interaction, title, balances, extraLines = []) {
	return new EmbedBuilder()
		.setTitle(title)
		.setColor("#FFD700")
		.setDescription(
			[
				...extraLines,
				`👛 Ví: **${fmt(balances.wallet)} Star**`,
				`🏦 Ngân hàng: **${fmt(balances.bank)} Star**`,
				`✨ Tổng: **${fmt(balances.total)} Star**`,
			].join("\n"),
		)
		.setFooter({ text: `${BRAND_FOOTER} · Ngân hàng không lãi`, iconURL: interaction.client?.user?.displayAvatarURL?.() })
		.setTimestamp();
}

const REASON_TEXT = {
	invalid_amount: "Số Star không hợp lệ nè. Nhập số nguyên dương, vd `cs nganhang gui 500` hoặc `cs nganhang gui tatca`.",
	amount_too_large: `Mỗi lần giao dịch tối đa **${fmt(bank.MAX_TRANSACTION)} Star** thôi nha.`,
	insufficient_wallet: "Ví không đủ Star để gửi. Xem số dư bằng `/nganhang sodu` nha.",
	insufficient_bank: "Ngân hàng không đủ Star. Gửi thêm từ ví bằng `/nganhang gui` trước nha.",
	bank_full: `Ngân hàng người nhận đã chạm trần **${fmt(bank.MAX_BANK_BALANCE)} Star**.`,
	self_transfer: "Tự chuyển cho chính mình thì Star vẫn ở nguyên chỗ cũ thôi nè 😄",
	refunded: "Chuyển khoản gặp lỗi nên Star đã được hoàn lại ngân hàng của bạn, yên tâm nha.",
	refund_failed: "Chuyển khoản gặp lỗi và hoàn tiền cũng lỗi — báo admin server giúp mình với!",
	no_db: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!",
};

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) return interaction.reply({ content: REASON_TEXT.no_db, ephemeral: true });
	const userId = interaction.user.id;
	const action = interaction._bankAction || interaction.options?.getSubcommand?.(false) || "sodu";

	if (action === "sodu") {
		const result = await bank.getBalance(DataBase, userId);
		if (!result.ok) return interaction.reply({ content: REASON_TEXT.no_db, ephemeral: true });
		return interaction.reply({
			embeds: [
				balanceEmbed(interaction, "🏦 Ngân hàng Star", result, [
					"Gửi Star vào đây để cất giữ an toàn, rút về ví khi cần tiêu.",
					"`cs nganhang gui 500` · `cs nganhang rut 500` · `cs nganhang chuyen @bạn 500`",
					"",
				]),
			],
		});
	}

	// Số tiền: slash lấy option; prefix có thể là "tatca"/"all".
	let amount = interaction.options?.getInteger?.("sotien");
	if (interaction._bankAmountText) {
		const text = String(interaction._bankAmountText).toLowerCase();
		if (["tatca", "all", "het"].includes(text)) {
			const current = await bank.getBalance(DataBase, userId);
			amount = action === "gui" ? current.wallet : current.bank;
			if (!amount) {
				return interaction.reply({
					content: action === "gui" ? REASON_TEXT.insufficient_wallet : REASON_TEXT.insufficient_bank,
					ephemeral: true,
				});
			}
			// Trần mỗi giao dịch vẫn áp dụng: gửi/rút "tatca" quá trần thì
			// lấy đúng trần, phần còn lại để lần sau.
			amount = Math.min(amount, bank.MAX_TRANSACTION);
		} else {
			amount = Number(text.replace(/[.,]/g, ""));
		}
	}

	if (action === "gui" || action === "rut") {
		const result = action === "gui" ? await bank.deposit(DataBase, userId, amount) : await bank.withdraw(DataBase, userId, amount);
		if (!result.ok) return interaction.reply({ content: REASON_TEXT[result.reason] || REASON_TEXT.no_db, ephemeral: true });
		const title = action === "gui" ? "🏦 Đã gửi vào ngân hàng" : "👛 Đã rút về ví";
		const line =
			action === "gui"
				? `Đã gửi **${fmt(result.amount)} Star** vào ngân hàng.`
				: `Đã rút **${fmt(result.amount)} Star** về ví, tiêu thoải mái!`;
		return interaction.reply({ embeds: [balanceEmbed(interaction, title, result, [line, ""])] });
	}

	if (action === "chuyen") {
		const target = interaction.options?.getUser?.("nguoinhan");
		if (!target) return interaction.reply({ content: "Chuyển cho ai nè? `cs nganhang chuyen @bạn 500`", ephemeral: true });
		if (target.bot) return interaction.reply({ content: "Bot không có ngân hàng đâu, chuyển cho người thật nha 😄", ephemeral: true });
		const result = await bank.transfer(DataBase, userId, target.id, amount);
		if (!result.ok) return interaction.reply({ content: REASON_TEXT[result.reason] || REASON_TEXT.no_db, ephemeral: true });
		return interaction.reply({
			embeds: [
				balanceEmbed(interaction, "💸 Đã chuyển khoản", result.from, [
					`Đã chuyển **${fmt(result.amount)} Star** từ ngân hàng của bạn sang ngân hàng của <@${target.id}>.`,
					"Người nhận rút về ví bằng `/nganhang rut` khi muốn tiêu.",
					"",
				]),
			],
		});
	}

	return interaction.reply({ content: "Dùng `/nganhang sodu` để xem hướng dẫn nha.", ephemeral: true });
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const first = String(tokens[0] || "").toLowerCase();
	const aliases = { gui: "gui", deposit: "gui", rut: "rut", withdraw: "rut", chuyen: "chuyen", transfer: "chuyen", sodu: "sodu", balance: "sodu", xem: "sodu" };
	const action = aliases[first] || "sodu";
	message._bankAction = action;
	// chuyen: @user đứng trước hoặc sau số tiền đều được.
	const mention = message.mentions?.users?.first?.() || null;
	const rest = (aliases[first] ? tokens.slice(1) : tokens).filter((t) => !/^<@!?\d+>$/.test(t));
	message._bankAmountText = rest[0] || null;
	message.options = {
		getSubcommand: () => action,
		getInteger: () => null,
		getUser: (name) => (name === "nguoinhan" ? mention : null),
	};
	return module.exports.execute({ interaction: message });
};
