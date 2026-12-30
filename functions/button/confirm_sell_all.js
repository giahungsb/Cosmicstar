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
	name: "confirm_sell_all",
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

		// Nút mới: confirm_sell_all:<ownerId>:<token snapshot một lần>.
		// Kiểm chủ + tiêu token NGAY (đồng bộ, trước mọi await) để bấm
		// đúp/nút cũ không bán thêm thú hunt sau lúc preview. Nút cũ
		// không có owner/token (tin nhắn trước bản này) giữ đường cũ.
		const parts = String(interaction.customId || "").split(":");
		let snapshot = null;
		if (parts[1]) {
			if (parts[1] !== interaction.user.id) {
				return await interaction.reply({ content: "💰 Đây là nút bán thú của người khác nè — gõ `cs sell` để mở menu của mình nha!", ephemeral: true });
			}
			snapshot = consumeSellSnapshot(parts[2], interaction.user.id);
			if (!snapshot || snapshot.mismatch || snapshot.kind !== "all") {
				return await interaction.update({ content: "💰 Nút bán này đã hết hạn hoặc đã dùng rồi — gõ lại `cs sell` nha!", embeds: [], components: [] });
			}
		}

		// Immediately disable the button to prevent double-clicks
		const processingEmbed = new EmbedBuilder()
			.setTitle(`${sparkleEmoji} Processing Sale...`)
			.setColor("#FFD700")
			.setDescription(`🔄 **Đang xử lý việc bán animals...**\n\n⏳ Vui lòng đợi trong giây lát!`)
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

		// Perform atomic sale operation using MongoDB aggregation pipeline
		const saleResult = await performAtomicSaleAll(DataBase, userId, snapshot);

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

		// Create success embed
		const successEmbed = new EmbedBuilder()
			.setTitle(`${sellEmoji} MASSIVE SALE COMPLETE! ${sparkleEmoji}`)
			.setColor("#4CAF50")
			.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
			.setDescription(`**🎉 CONGRATULATIONS!** You sold all your non-shiny animals (shiny ✨ stay in your zoo)!\n\n**This was a HUGE sale!** ${gemEmoji}`)
			.addFields(
				{
					name: `${sellEmoji} Total Sale`,
					value: `🦁 **${saleResult.totalAnimals.toLocaleString()}** animals sold\n${starCoinEmoji} **+${saleResult.totalValue.toLocaleString()}** Star earned`,
					inline: true,
				},
				{
					name: `${starEmoji} Bonuses`,
					value: `${starEmoji} **+${xpReward}** XP\n🏆 **Collection Cleared!**`,
					inline: true,
				},
				{
					name: `${sparkleEmoji} New Balance`,
					value: `${starCoinEmoji} **${saleResult.newBalance.toLocaleString()}** Star`,
					inline: true,
				},
			)
			.setFooter({
				text: `🎯 Time to start hunting again! • Cosmicstar Market`,
				iconURL: interaction.client.user.displayAvatarURL(),
			})
			.setTimestamp();

		// Add motivational message
		if (saleResult.totalValue >= 50000) {
			successEmbed.addFields({
				name: `${gemEmoji} ACHIEVEMENT UNLOCKED!`,
				value: `**💎 BIG SPENDER!** - Sold collection worth 50k+ Star!`,
				inline: false,
			});
		} else if (saleResult.totalValue >= 10000) {
			successEmbed.addFields({
				name: `${starEmoji} Great Sale!`,
				value: `**⭐ COLLECTOR!** - Impressive collection sale!`,
				inline: false,
			});
		}

		await interaction.editReply({ embeds: [successEmbed] });
	} catch (error) {
		console.error("Error in confirm_sell_all:", error);
		await handleButtonError(interaction, error);
	}
};

// Atomic sale operation that prevents race conditions
async function performAtomicSaleAll(DataBase, userId, snapshot = null) {
	try {
		// First, get current user data to compute sale value
		const userDB = await DataBase.ZiUser.findOne({ userID: userId });

		if (!userDB || !userDB.huntStats || Object.keys(userDB.huntStats).length === 0) {
			return {
				success: false,
				title: "Không có animals!",
				message: "Bạn không còn animals nào để bán!",
				footer: "Animals đã được bán hoặc chuyển đi!",
			};
		}

		const huntStats = userDB.huntStats || {};
		let totalAnimals = 0;
		let totalValue = 0;
		const animalEntries = [];

		if (snapshot) {
			// Chỉ bán đúng số lượng từng loài đã chốt ở preview; thú hunt
			// thêm sau đó ở lại vườn. Thiếu thú thường (đã bán/tặng nơi
			// khác) thì dừng hẳn, không bán một phần ăn vào shiny.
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
				totalAnimals += entry.count;
				totalValue += animalData.value * entry.count;
				animalEntries.push({ huntKey: entry.huntKey, count: entry.count, shinyCount, value: animalData.value * entry.count });
			}
		} else {

		for (const [huntKey, huntData] of Object.entries(huntStats)) {
			if (!huntData || !huntData.count || huntData.count <= 0) continue;

			const parts = huntKey.split("_");
			const rarity = parts[0];
			const animalName = parts.slice(1).join("_");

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
			}
		}

		}
		if (totalAnimals === 0) {
			return {
				success: false,
				title: "Không có animals!",
				message: "Bạn không còn animals nào để bán!",
				footer: "Animals đã được bán rồi!",
			};
		}

		// Build atomic update operations - set all animal counts to 0
		const setOperations = {};
		const incOperations = {};
		for (const entry of animalEntries) {
			incOperations[`huntStats.${entry.huntKey}.count`] = -entry.count;
		}

		// Add transaction tracking to prevent duplicate processing
		// Remove transactionId tracking since we're using simple IDs now

		// Build condition that ensures inventory hasn't changed since we calculated totals
		const inventoryConditions = {
			userID: userId,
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
		};
	} catch (error) {
		console.error("Atomic sale operation error:", error);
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
			text: "Hệ thống sẽ sẵn sàng trong giây lát!",
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.update({
		embeds: [errorEmbed],
		components: [],
	});
}

async function handleButtonError(interaction, error) {
	console.error("Confirm sell all button error:", error);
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
