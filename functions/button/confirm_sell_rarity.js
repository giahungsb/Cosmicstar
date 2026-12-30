const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const animals = require("../../data/animals.json");
const { animalForKey } = require("../../utils/seasonal.js"); // đợt 4: gồm thú mùa lễ
const { consumeSellSnapshot } = require("../../utils/shopCore.js");

const sellEmoji = "💰"; // Sell emoji
const starCoinEmoji = "✨"; // Star emoji
const sparkleEmoji = "✨"; // Sparkle emoji
const gemEmoji = "💎"; // Gem emoji
const starEmoji = "⭐"; // Star emoji

module.exports.data = {
	name: "confirm_sell_rarity",
	type: "button",
};

/**
 * @param { object } button - object button
 * @param { import("discord.js").ButtonInteraction } button.interaction - button interaction
 * @param { import("../../lang/vi.js") } button.lang - language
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
	try {
		const ZiRank = useHooks.get("functions").get("ZiRank");
		const DataBase = useHooks.get("db");

		// Check if database and functions are properly initialized
		if (!DataBase || !DataBase.ZiUser || !ZiRank) {
			return await handleInitializationError(interaction, !DataBase);
		}

		// Nút mới: confirm_sell_rarity:<ownerId>:<rarity>:<token snapshot>.
		// Nút cũ không có owner/token thì đọc rarity từ tiêu đề embed
		// (gồm mythical/seasonal — trước đây hai bậc này bấm là lỗi).
		const parts = String(interaction.customId || "").split(":");
		let snapshot = null;
		let rarity = null;
		if (parts[1]) {
			if (parts[1] !== interaction.user.id) {
				return await interaction.reply({ content: "💰 Đây là nút bán thú của người khác nè — gõ `cs sell` để mở menu của mình nha!", ephemeral: true });
			}
			rarity = ["common", "uncommon", "rare", "epic", "legendary", "mythical", "seasonal"].includes(parts[2]) ? parts[2] : null;
			snapshot = consumeSellSnapshot(parts[3], interaction.user.id);
			if (!rarity || !snapshot || snapshot.mismatch || snapshot.kind !== "rarity" || snapshot.rarity !== rarity) {
				return await interaction.update({ content: "💰 Nút bán này đã hết hạn hoặc đã dùng rồi — gõ lại `cs sell` nha!", embeds: [], components: [] });
			}
		} else {
			const embedTitle = interaction.message.embeds[0]?.title || "";
			const rarityMatch = embedTitle.match(/(common|uncommon|rare|epic|legendary|mythical|seasonal)/i);
			rarity = rarityMatch ? rarityMatch[1].toLowerCase() : null;
		}

		if (!rarity) {
			const errorEmbed = new EmbedBuilder()
				.setTitle("❌ Lỗi")
				.setColor("#FF4757")
				.setDescription("Không thể xác định rarity để bán!");
			return await interaction.update({
				embeds: [errorEmbed],
				components: [],
			});
		}

		// Immediately disable the button to prevent double-clicks
		const processingEmbed = new EmbedBuilder()
			.setTitle(`${sparkleEmoji} Processing ${rarity.charAt(0).toUpperCase() + rarity.slice(1)} Sale...`)
			.setColor("#FFD700")
			.setDescription(`🔄 **Đang xử lý việc bán ${rarity} animals...**\n\n⏳ Vui lòng đợi trong giây lát!`)
			.setFooter({
				text: "Đang thực hiện giao dịch an toàn...",
				iconURL: interaction.client.user.displayAvatarURL(),
			})
			.setTimestamp();

		await interaction.update({
			embeds: [processingEmbed],
			components: [], // Remove all buttons immediately
		});

		const userId = interaction.user.id;

		// Perform atomic sale operation
		const saleResult = await performAtomicSaleRarity(DataBase, userId, rarity, snapshot);

		if (!saleResult.success) {
			const errorEmbed = new EmbedBuilder()
				.setTitle("❌ " + saleResult.title)
				.setColor("#FF4757")
				.setDescription(saleResult.message)
				.setFooter({
					text: saleResult.footer,
					iconURL: interaction.client.user.displayAvatarURL(),
				})
				.setTimestamp();

			return await interaction.editReply({
				embeds: [errorEmbed],
				components: [],
			});
		}

		// Apply XP bonus through ZiRank (10% of Star earned as XP)
		const xpReward = Math.floor(saleResult.totalValue * 0.1);
		try {
			await ZiRank.execute({
				user: interaction.user,
				XpADD: xpReward,
				CoinADD: 0, // We already handled coins in the atomic update
			});
		} catch (rankError) {
			console.error("ZiRank error in sell:", rankError);
			// Continue with sale success even if ZiRank fails
		}

		// Rarity emojis and colors
		const rarityEmojis = {
			legendary: "💎",
			epic: "🔮",
			rare: "⚡",
			uncommon: "🌟",
			common: "⚪",
			mythical: "🌌",
			seasonal: "🎉",
		};

		const rarityColors = {
			legendary: "#FFD700",
			epic: "#9C27B0",
			rare: "#2196F3",
			uncommon: "#4CAF50",
			common: "#9E9E9E",
			mythical: "#6C3483",
			seasonal: "#E67E22",
		};

		// Create success embed
		const successEmbed = new EmbedBuilder()
			.setTitle(
				`${sellEmoji} ${rarityEmojis[rarity]} ${rarity.charAt(0).toUpperCase() + rarity.slice(1)} Sale Complete! ${sparkleEmoji}`,
			)
			.setColor(rarityColors[rarity])
			.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
			.setDescription(`**Great sale!** You sold all your non-shiny ${rarity} animals (shiny ✨ stay in your zoo)!`)
			.addFields(
				{
					name: `${sellEmoji} Sale Summary`,
					value: `🦁 **${saleResult.totalAnimals}** ${rarity} animals\n${starCoinEmoji} **+${saleResult.totalValue.toLocaleString()}** Star`,
					inline: true,
				},
				{
					name: `${starEmoji} Rewards`,
					value: `${starEmoji} **+${xpReward}** XP\n🎯 **Rarity Cleared!**`,
					inline: true,
				},
				{
					name: `${sparkleEmoji} New Balance`,
					value: `${starCoinEmoji} **${saleResult.newBalance.toLocaleString()}** Star`,
					inline: true,
				},
			)
			.setFooter({
				text: `💰 Excellent ${rarity} collection sale! • Cosmicstar Market`,
				iconURL: interaction.client.user.displayAvatarURL(),
			})
			.setTimestamp();

		// Add details of what was sold (if not too many)
		if (saleResult.animalsSold && saleResult.animalsSold.length <= 6) {
			let soldDetails = "";
			for (const animal of saleResult.animalsSold) {
				soldDetails += `${animal.emoji} **${animal.count}x** ${animal.name} - ${animal.value.toLocaleString()} ${starCoinEmoji}\n`;
			}
			successEmbed.addFields({
				name: `${sparkleEmoji} Animals Sold`,
				value: soldDetails,
				inline: false,
			});
		}

		// Add achievement message based on rarity and value
		let achievementText = "";
		if (rarity === "legendary" && saleResult.totalValue >= 30000) {
			achievementText = `**💎 LEGENDARY COLLECTOR!** - Massive legendary sale!`;
		} else if (rarity === "epic" && saleResult.totalValue >= 15000) {
			achievementText = `**🔮 EPIC TRADER!** - Amazing epic collection!`;
		} else if (rarity === "rare" && saleResult.totalValue >= 5000) {
			achievementText = `**⚡ RARE HUNTER!** - Impressive rare collection!`;
		} else if (saleResult.totalValue >= 1000) {
			achievementText = `**⭐ SMART TRADER!** - Great collection sale!`;
		}

		if (achievementText) {
			successEmbed.addFields({
				name: `${gemEmoji} Achievement`,
				value: achievementText,
				inline: false,
			});
		}

		await interaction.editReply({ embeds: [successEmbed] });
	} catch (error) {
		console.error("Error in confirm_sell_rarity:", error);
		await handleButtonError(interaction, error);
	}
};

// Atomic sale operation for specific rarity
async function performAtomicSaleRarity(DataBase, userId, rarity, snapshot = null) {
	try {
		// Generate unique transaction ID for this operation
		const transactionId = `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

		// First, get current user data to compute sale value
		const userDB = await DataBase.ZiUser.findOne({ userID: userId });

		if (!userDB || !userDB.huntStats || Object.keys(userDB.huntStats).length === 0) {
			return {
				success: false,
				title: "Không có animals!",
				message: `Bạn không còn animals **${rarity}** nào để bán!`,
				footer: "Animals đã được bán hoặc chuyển đi!",
			};
		}

		const huntStats = userDB.huntStats || {};
		let totalAnimals = 0;
		let totalValue = 0;
		const animalEntries = [];
		const animalsSold = [];

		if (snapshot) {
			for (const entry of snapshot.entries) {
				const huntData = huntStats[entry.huntKey] || {};
				const animalData = animalForKey(entry.huntKey)?.animal;
				const count = Math.max(0, Math.floor(huntData.count || 0));
				const shinyCount = Math.min(count, Math.max(0, Math.floor(huntData.shinyCount || 0)));
				if (!animalData || count - shinyCount < entry.count) {
					return {
						success: false,
						title: "Vườn thú đã thay đổi!",
						message: "Số thú thường không còn như lúc xem trước nên chưa bán gì cả. Gõ lại `cs sell` để xem số mới nha!",
						footer: "Chưa có thú nào bị bán trong lần bấm này.",
					};
				}
				const value = animalData.value * entry.count;
				totalAnimals += entry.count;
				totalValue += value;
				animalEntries.push({ huntKey: entry.huntKey, count: entry.count, shinyCount, value });
				animalsSold.push({ name: animalData.name, emoji: animalData.emoji, count: entry.count, value });
			}
		} else {

		for (const [huntKey, huntData] of Object.entries(huntStats)) {
			if (!huntData || !huntData.count || huntData.count <= 0) continue;

			const parts = huntKey.split("_");
			const huntRarity = parts[0];
			const animalName = parts.slice(1).join("_");

			if (huntRarity !== rarity) continue;
			const animalData = animalForKey(huntKey)?.animal;
			if (animalData) {
				// Chỉ bán thú thường; shiny ở lại vườn. shinyCount kẹp
				// <= count khi đọc phòng dữ liệu cũ lệch.
				const shinyCount = Math.min(huntData.count, Math.max(0, Math.floor(huntData.shinyCount || 0)));
				const count = huntData.count - shinyCount;
				if (count <= 0) continue;
				const value = animalData.value * count;

				totalAnimals += count;
				totalValue += value;
				animalEntries.push({
					huntKey,
					count,
					shinyCount,
					value,
				});
				animalsSold.push({
					name: animalData.name,
					emoji: animalData.emoji,
					count: count,
					value: value,
				});
			}
		}

		}
		if (totalAnimals === 0) {
			return {
				success: false,
				title: "Không có animals!",
				message: `Bạn không còn animals **${rarity}** nào để bán!`,
				footer: "Animals đã được bán rồi!",
			};
		}

		// Build atomic update operations - set all animal counts to 0 for this rarity
		const setOperations = {};
		const incOperations = {};
		for (const entry of animalEntries) {
			incOperations[`huntStats.${entry.huntKey}.count`] = -entry.count;
		}

		// Add transaction tracking to prevent duplicate processing
		setOperations[`lastSaleTransaction`] = transactionId;

		// Build condition that ensures inventory hasn't changed since we calculated totals
		const inventoryConditions = {
			userID: userId,
			$or: [{ lastSaleTransaction: { $exists: false } }, { lastSaleTransaction: { $ne: transactionId } }],
		};

		// Add conditions to verify animal counts are still as expected.
		// Ngưỡng gồm shiny (count + shinyCount) để không ăn vào shiny nếu
		// thú thường vừa bị rút ở nơi khác.
		for (const entry of animalEntries) {
			inventoryConditions[`huntStats.${entry.huntKey}.count`] = { $gte: entry.count + entry.shinyCount };
		}

		// Perform atomic update - only proceed if inventory state matches expectations
		const updateResult = await DataBase.ZiUser.findOneAndUpdate(
			inventoryConditions,
			{
				$inc: {
					coin: totalValue,
					totalAnimals: -totalAnimals,
					...incOperations,
				},
				$set: setOperations,
			},
			{ new: true },
		);

		if (!updateResult) {
			return {
				success: false,
				title: "Giao dịch đã xử lý!",
				message: "Giao dịch này đã được xử lý rồi hoặc inventory đã thay đổi!",
				footer: "Vui lòng kiểm tra lại collection của bạn!",
			};
		}

		return {
			success: true,
			totalAnimals,
			totalValue,
			newBalance: updateResult.coin,
			animalsSold,
			transactionId,
		};
	} catch (error) {
		console.error("Atomic sale rarity operation error:", error);
		return {
			success: false,
			title: "Lỗi hệ thống!",
			message: "Có lỗi xảy ra khi xử lý giao dịch. Vui lòng thử lại!",
			footer: "Nếu vấn đề tiếp tục, hãy liên hệ admin!",
		};
	}
}

async function handleInitializationError(interaction, isDatabaseError) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`⚠️ ${sparkleEmoji} Khởi tạo hệ thống`)
		.setColor("#FFD700")
		.setDescription(
			isDatabaseError ?
				`🔄 **Database đang khởi tạo...**\n\n${sparkleEmoji} Vui lòng đợi vài giây rồi thử lại!`
			:	`🔄 **Hệ thống ZiRank đang khởi tạo...**\n\n${sparkleEmoji} Vui lòng đợi vài giây rồi thử lại!`,
		)
		.setFooter({
			text: "Hệ thống sẽ sẵ sàng trong giây lát!",
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.update({
		embeds: [errorEmbed],
		components: [],
	});
}

async function handleButtonError(interaction, error) {
	console.error("Confirm sell rarity button error:", error);
	const errorEmbed = new EmbedBuilder()
		.setTitle("❌ Lỗi")
		.setColor("#FF0000")
		.setDescription("Có lỗi xảy ra khi bán animals. Vui lòng thử lại!");

	try {
		if (interaction.replied || interaction.deferred) {
			return await interaction.editReply({ embeds: [errorEmbed], components: [] });
		} else {
			return await interaction.update({ embeds: [errorEmbed], components: [] });
		}
	} catch (updateError) {
		console.error("Failed to update interaction after error:", updateError);
	}
}
