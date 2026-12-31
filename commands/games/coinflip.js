const { AttachmentBuilder, EmbedBuilder } = require("discord.js");
const fs = require("fs");
const path = require("path");
const { useHooks } = require("zihooks");
const { updateQuestProgress } = require("./quests.js");

const maxBet = 1000000;
const minBet = 20; // floor(bet*1.95): bet < 20 loses too much to rounding (bet=1 -> RTP 50%)
const payoutMultiplier = 1.95; // total payout on win, RTP 97.5% before flooring
const starCoinEmoji = "✨"; // Star emoji
const spinFrames = ["🪙", "✨🪙", "🌙", "⭐", "🪙✨", "🌕", "🪙"];
let spinGif = null;
try {
	spinGif = Buffer.from(
		fs.readFileSync(path.join(__dirname, "../../assets/coinflip-spin.gif.b64"), "utf8"),
		"base64",
	);
} catch {}
const spinAttachment = () =>
	spinGif ? [new AttachmentBuilder(spinGif, { name: "coinflip-spin.gif" })] : [];
const heads = "🌕"; // Mặt ngửa
const tails = "🌙"; // Mặt sấp

module.exports.data = {
	name: "coinflip",
	alias: ["cf", "tungxu"],
	description: "Trò chơi tung đồng xu với hệ thống cược",
	type: 1,
	options: [
		{
			name: "side",
			description: "Chọn mặt đồng xu",
			type: 3,
			required: true,
			choices: [
				{ name: "Ngửa (Heads)", value: "heads" },
				{ name: "Sấp (Tails)", value: "tails" },
			],
		},
		{
			name: "bet",
			description: "Số tiền cược (mặc định: 100, tối thiểu: 20, thắng nhận về 1,95x)",
			type: 4,
			required: false,
			min_value: minBet,
			max_value: maxBet,
		},
	],
	integration_types: [0],
	contexts: [0, 1],
};

/**
 * @param { object } command - object command
 * @param { import("discord.js").CommandInteraction } command.interaction - interaction
 * @param { import("../../lang/vi.js") } command.lang - language
 */
module.exports.execute = async ({ interaction, lang }) => {
	// Check if useHooks is available
	if (!useHooks) {
		console.error("useHooks is not available");
		return (
			interaction?.reply?.({ content: "System is under maintenance, please try again later.", ephemeral: true }) ||
			console.error("No interaction available")
		);
	}
	const DataBase = useHooks.get("db");
	const rawChoice = String(interaction._coinflipChoice || interaction.options.getString("side") || "").toLowerCase();
	const choice = ["h", "head", "heads", "ngua", "ngửa"].includes(rawChoice)
		? "heads"
		: ["t", "tail", "tails", "sap", "sấp"].includes(rawChoice)
			? "tails"
			: rawChoice;
	const betText = String(interaction._coinflipBetText || "").toLowerCase();
	const betAll = ["all", "tatca", "het", "hết"].includes(betText);
	let bet = betAll ? maxBet : Number(betText.replace(/[.,]/g, "")) || interaction.options.getInteger("bet") || 100;
	const words = lang?.Coinflip ?? {};
	const userName = `<@${interaction.user.id}>`;

	// Mặt đồng xu lạ (ngoài choices) báo lỗi, không tự tính thua.
	if (choice !== "heads" && choice !== "tails") {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Lỗi")
			.setColor("#FF0000")
			.setDescription("Bạn chỉ chọn được **Ngửa (heads)** hoặc **Sấp (tails)** thôi nha!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}

	// Validate bet amount
	if (bet < minBet) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Lỗi")
			.setColor("#FF0000")
			.setDescription(`Cược tối thiểu là ${minBet} Star!`);
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}

	if (bet > maxBet) {
		bet = maxBet;
	}

	// Check database availability
	if (!DataBase) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Lỗi Database")
			.setColor("#FF0000")
			.setDescription("Không thể kết nối đến database. Vui lòng thử lại sau!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}

	try {
		// Check if user has enough Star
		const userDB = await DataBase.ZiUser.findOne({ userID: interaction.user.id });
		const userBalance = userDB?.coin || 0;
		if (betAll) bet = Math.min(userBalance, maxBet);

		if (userBalance < bet) {
			const errorEmbed = new EmbedBuilder()
				.setTitle("❌ Không đủ Star")
				.setColor("#FF0000")
				.setDescription(
					`Bạn không có đủ Star để cược! Bạn có **${userBalance.toLocaleString()} Star** nhưng cần **${bet.toLocaleString()} Star**.`,
				)
				.addFields({
					name: "💡 Gợi ý",
					value: "Sử dụng `/star` để kiểm tra số dư hoặc chơi các trò chơi khác để kiếm Star!",
				});
			return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
		}

		const displayChoice = choice === "heads" ? (words.head ?? "Ngửa") : (words.tail ?? "Sấp");

		// Initial embed with spinning animation
		const spinningEmbed = new EmbedBuilder()
			.setTitle(`${starCoinEmoji} Star Coinflip`)
			.setColor("#FFD700")
			.setDescription(
				`**${userName}** đã đặt **${bet.toLocaleString()} Star** vào mặt **${displayChoice.toLowerCase()}**\n\n${spinFrames[0]} Đồng xu đang xoay...`,
			)
			.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
			.setImage(spinGif ? "attachment://coinflip-spin.gif" : null);

		const sent = await interaction.reply({ embeds: [spinningEmbed], files: spinAttachment(), fetchReply: true });
		const message = sent?.edit ? sent : await interaction.fetchReply?.().catch(() => null);
		if (!message?.edit) return sent;

		(async () => {
			let committed = false;
			try {
				const result = Math.random() < 0.5 ? "heads" : "tails";
				const win = choice === result;
				const displayResult = result === "heads" ? (words.head ?? "Ngửa") : (words.tail ?? "Sấp");
				const resultEmoji = result === "heads" ? heads : tails;
				const payout = win ? Math.floor(bet * payoutMultiplier) : 0;
				const netGain = payout - bet;

				// MỘT update ròng có điều kiện số dư (như dice/wheel):
				// trước đây trừ cược rồi cộng thưởng là hai update, bước
				// cộng thưởng trượt/ném lỗi là mất tiền thắng mà vẫn báo thắng.
				const updateResult = await DataBase.ZiUser.findOneAndUpdate(
					{ userID: interaction.user.id, coin: { $gte: bet } },
					{ $inc: { coin: netGain, xp: 1 } },
					{ new: true, upsert: false },
				);

				if (!updateResult) {
					const fresh = await DataBase.ZiUser.findOne({ userID: interaction.user.id }).catch(() => null);
					const stillEnough = fresh && Number(fresh.coin || 0) >= bet;
					const errorEmbed = new EmbedBuilder()
						.setTitle(stillEnough ? "❌ Lỗi giao dịch" : "❌ Không đủ Star")
						.setColor("#FF0000")
						.setDescription(
							stillEnough
								? "Số dư vẫn đủ nhưng giao dịch chưa ghi được. Bạn thử lại sau vài giây nha!"
								: "Bạn không còn đủ Star để thực hiện cược này!",
						);
					return await message.edit({ embeds: [errorEmbed] });
				}
				committed = true;
				const newBalance = Number(updateResult.coin || 0);
				const resultText = win
					? `${resultEmoji} Đồng xu dừng ở mặt **${displayResult.toLowerCase()}**, và bạn đã thắng **${(payout - bet).toLocaleString()} Star** (nhận về ${payout.toLocaleString()} Star)!`
					: `${resultEmoji} Đồng xu dừng ở mặt **${displayResult.toLowerCase()}**, và bạn đã mất hết **${bet.toLocaleString()} Star**.`;
				const embedColor = win ? "#00FF00" : "#FF0000";

				if (win) {
					await updateQuestProgress(DataBase, interaction.user.id, "gamble", 1).catch((error) =>
						console.error("Coinflip quest error:", error),
					);
				}

				const finalEmbed = new EmbedBuilder()
					.setTitle(`${starCoinEmoji} Star Coinflip - Kết quả`)
					.setColor(embedColor)
					.setDescription(
						`**${userName}** đã đặt **${bet.toLocaleString()} Star** vào mặt **${displayChoice.toLowerCase()}**\n\n` +
							`${resultText}\n\n` +
							`💰 Số dư mới: **${newBalance.toLocaleString()} Star**`,
					)
					.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }));

				for (let i = 1; i < spinFrames.length; i += 1) {
					await new Promise((resolve) => setTimeout(resolve, 220 + i * 45));
					await message.edit({
						embeds: [
							new EmbedBuilder()
								.setTitle(`${starCoinEmoji} Star Coinflip`)
								.setColor("#FFD700")
								.setDescription(
									`**${userName}** đã đặt **${bet.toLocaleString()} Star** vào mặt **${displayChoice.toLowerCase()}**\n\n` +
									`${spinFrames[i]} Đồng xu đang xoay${".".repeat((i % 3) + 1)}`,
								)
								.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
								.setImage(spinGif ? "attachment://coinflip-spin.gif" : null),
						],
					}).catch(() => null);
				}
				await new Promise((resolve) => setTimeout(resolve, 300));
				await message.edit({ embeds: [finalEmbed], attachments: [] });
			} catch (error) {
				console.error("Coinflip error:", error);
				// Tiền đã chốt thì không ghi đè kết quả bằng embed lỗi.
				if (committed) return;
				const errorEmbed = new EmbedBuilder()
					.setTitle("❌ Lỗi")
					.setColor("#FF0000")
					.setDescription("Có lỗi xảy ra khi thực hiện lệnh. Vui lòng thử lại!");
				await message.edit({ embeds: [errorEmbed] }).catch(() => {});
			}
		})();
	} catch (error) {
		console.error("Coinflip error:", error);
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Lỗi")
			.setColor("#FF0000")
			.setDescription("Có lỗi xảy ra khi thực hiện lệnh. Vui lòng thử lại!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
};


module.exports.run = async ({ message, args, lang }) => {
	const tokens = (args || []).map((token) => String(token).toLowerCase());
	const sideTokens = ["h", "head", "heads", "ngua", "ngửa", "t", "tail", "tails", "sap", "sấp"];
	message._coinflipChoice = tokens.find((token) => sideTokens.includes(token)) || null;
	message._coinflipBetText = tokens.find((token) => !sideTokens.includes(token)) || null;
	message.options = {
		getString: () => null,
		getInteger: () => null,
	};
	return module.exports.execute({ interaction: message, lang });
};
