const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { updateQuestProgress } = require("./quests.js");

const maxBet = 250000;
const starCoinEmoji = "✨"; // Star emoji
const slotEmojis = ["🍇", "🍊", "🍋", "🍌", "🍎", "🍓", "🥝", "🥥"];
const spinEmoji = "🎰";

// Winning combinations and multipliers (total payout, bet already deducted)
// 8 symbols uniform: P(triple)=8/512, P(pair)=168/512
// RTP = (8*20 + 168*2)/512 = 96.875%
const winningCombos = {
	// Three of a kind
	triple: { multiplier: 20, description: "Triple!" },
	// Two matching + different third
	double: { multiplier: 2, description: "Double!" },
	// All different
	lose: { multiplier: 0, description: "Better luck next time!" },
};

module.exports.data = {
	name: "slots",
	description: "Trò chơi slots với hệ thống cược Star",
	type: 1,
	options: [
		{
			name: "bet",
			description: "Số Star muốn cược (mặc định: 100)",
			type: 4,
			required: false,
			min_value: 1,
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
	let bet = interaction.options.getInteger("bet") || 100;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;

	// Validate bet amount
	if (bet <= 0) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Lỗi")
			.setColor("#FF0000")
			.setDescription("Bạn không thể cược số tiền <= 0!");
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

		if (userBalance < bet) {
			const errorEmbed = new EmbedBuilder()
				.setTitle("❌ Không đủ Star")
				.setColor("#FF0000")
				.setDescription(
					`Bạn không có đủ Star để cược! Bạn có **${userBalance.toLocaleString()} Star** nhưng cần **${bet.toLocaleString()} Star**.`,
				)
				.addFields({
					name: "💡 Gợi ý",
					value: "Sử dụng `/star xem` để kiểm tra số dư hoặc `/daily` để nhận Star miễn phí!",
				});
			return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
		}

		// Initial spinning embed
		const spinningEmbed = new EmbedBuilder()
			.setTitle(`${spinEmoji} Star Slots`)
			.setColor("#FFD700")
			.setDescription(
				`**${userName}** đã cược **${starCoinEmoji} ${bet.toLocaleString()} Star**\n\n` +
					`${spinEmoji} ${spinEmoji} ${spinEmoji}\n` +
					`🎰 Máy slots đang quay...`,
			)
			.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }));

		const message = await interaction.reply({ embeds: [spinningEmbed], fetchReply: true });

		// Simulate slot machine delay
		setTimeout(async () => {
			let committed = false;
			try {
				const slot1 = slotEmojis[Math.floor(Math.random() * slotEmojis.length)];
				const slot2 = slotEmojis[Math.floor(Math.random() * slotEmojis.length)];
				const slot3 = slotEmojis[Math.floor(Math.random() * slotEmojis.length)];

				let winType, multiplier, resultText, embedColor;
				let winAmount = 0;
				if (slot1 === slot2 && slot2 === slot3) {
					winType = "triple";
					multiplier = winningCombos.triple.multiplier;
					winAmount = bet * multiplier;
					resultText = `🎉 ${winningCombos.triple.description} Bạn thắng **${starCoinEmoji} ${(winAmount - bet).toLocaleString()} Star** (${multiplier}x)!`;
					embedColor = "#00FF00";
				} else if (slot1 === slot2 || slot2 === slot3 || slot1 === slot3) {
					winType = "double";
					multiplier = winningCombos.double.multiplier;
					winAmount = bet * multiplier;
					resultText = `🎊 ${winningCombos.double.description} Bạn thắng **${starCoinEmoji} ${(winAmount - bet).toLocaleString()} Star** (${multiplier}x)!`;
					embedColor = "#FFA500";
				} else {
					winType = "lose";
					multiplier = 0;
					winAmount = 0;
					resultText = `😢 ${winningCombos.lose.description} Bạn thua **${starCoinEmoji} ${bet.toLocaleString()} Star**`;
					embedColor = "#FF0000";
				}

				// MỘT update ròng có điều kiện số dư (như dice/wheel):
				// hai update trừ-rồi-cộng trước đây làm mất tiền thắng
				// khi bước cộng thưởng trượt/ném lỗi.
				const updateResult = await DataBase.ZiUser.findOneAndUpdate(
					{ userID: interaction.user.id, coin: { $gte: bet } },
					{ $inc: { coin: winAmount - bet, xp: 1 } },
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

				if (winAmount > bet) {
					await updateQuestProgress(DataBase, interaction.user.id, "gamble", 1).catch((error) =>
						console.error("Slots quest error:", error),
					);
				}

				let calculationText = "";
				if (winAmount > 0) {
					calculationText =
						`📊 **Cách tính tiền:**\n` +
						`• Tiền cược: -${bet.toLocaleString()} Star\n` +
						`• Payout (${multiplier}x): +${winAmount.toLocaleString()} Star\n` +
						`• Lợi nhuận: +${(winAmount - bet).toLocaleString()} Star\n\n`;
				} else {
					calculationText =
						`📊 **Cách tính tiền:**\n` +
						`• Tiền cược: -${bet.toLocaleString()} Star\n` +
						`• Không có combo nào → Thua toàn bộ\n\n`;
				}

				const resultEmbed = new EmbedBuilder()
					.setTitle(`${spinEmoji} Star Slots - Kết quả`)
					.setColor(embedColor)
					.setDescription(
						`**${userName}** đã cược **${starCoinEmoji} ${bet.toLocaleString()} Star**\n\n` +
							`${slot1} ${slot2} ${slot3}\n\n` +
							`🎯 ${resultText}\n\n` +
							`${calculationText}` +
							`💰 **Số dư mới: ${newBalance.toLocaleString()} Star**`,
					)
					.addFields(
						{
							name: "🎰 Tỷ lệ thắng",
							value: `🍇🍇🍇 = ${winningCombos.triple.multiplier}x cược\n🍊🍊🍋 = ${winningCombos.double.multiplier}x cược\n🍇🍊🍋 = Thua`,
							inline: true,
						},
						{
							name: "🎮 Thống kê",
							value: `Cược: ${bet.toLocaleString()}\nKết quả: ${winAmount > 0 ? `+${(winAmount - bet).toLocaleString()}` : `-${bet.toLocaleString()}`}`,
							inline: true,
						},
					)
					.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }));

				await message.edit({ embeds: [resultEmbed] });
			} catch (error) {
				console.error("Slots error:", error);
				if (committed) return;
				const errorEmbed = new EmbedBuilder()
					.setTitle("❌ Lỗi")
					.setColor("#FF0000")
					.setDescription("Có lỗi xảy ra khi thực hiện lệnh. Vui lòng thử lại!");
				await message.edit({ embeds: [errorEmbed] }).catch(() => {});
			}
		}, 2500); // 2.5 second delay for suspense
	} catch (error) {
		console.error("Slots error:", error);
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Lỗi")
			.setColor("#FF0000")
			.setDescription("Có lỗi xảy ra khi thực hiện lệnh. Vui lòng thử lại!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
};
