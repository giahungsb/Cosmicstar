const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const animals = require("../../data/animals.json");

const giveEmoji = "🎁"; // Give emoji
const zigoldEmoji = "✨"; // Star emoji
const sparkleEmoji = "✨"; // Sparkle emoji
const heartEmoji = "💖"; // Heart emoji
const arrowEmoji = "➡️"; // Arrow emoji

module.exports.data = {
	name: "confirm_give",
	type: "button",
};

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

		// Extract data from custom ID and verify ownership
		const customIdParts = interaction.customId.split(":");
		const giverId = customIdParts[1];
		const receiverId = customIdParts[2];
		const animalName = customIdParts[3];
		const amount = parseInt(customIdParts[4]);
		const transactionId = customIdParts[5];

		if (interaction.user.id !== giverId) {
			const errorEmbed = new EmbedBuilder()
				.setTitle("❌ Unauthorized")
				.setColor("#FF4757")
				.setDescription("Bạn không thể sử dụng button này!");
			return await interaction.update({
				embeds: [errorEmbed],
				components: [],
			});
		}

		// Immediately disable the button to prevent double-clicks
		const processingEmbed = new EmbedBuilder()
			.setTitle(`${sparkleEmoji} Processing Give...`)
			.setColor("#FFD700")
			.setDescription(`🔄 **Đang xử lý việc tặng animal...**\n\n⏳ Vui lòng đợi trong giây lát!`)
			.setFooter({
				text: "Đang thực hiện giao dịch an toàn...",
				iconURL: interaction.client.user.displayAvatarURL(),
			})
			.setTimestamp();

		await interaction.update({
			embeds: [processingEmbed],
			components: [], // Remove all buttons immediately
		});

		// Get current data
		const [giverDB, receiverDB] = await Promise.all([
			DataBase.ZiUser.findOne({ userID: giverId }),
			DataBase.ZiUser.findOne({ userID: receiverId }),
		]);

		if (!giverDB || !giverDB.huntStats) {
			return await showTransactionError(interaction, "Người tặng không còn có animals!");
		}

		// Check daily give limit again
		const currentTime = new Date();
		const today = currentTime.toDateString();
		const lastGiveDate = giverDB.lastGive ? new Date(giverDB.lastGive).toDateString() : null;
		const dailyGives = lastGiveDate === today ? giverDB.dailyGives || 0 : 0;

		if (dailyGives >= 10) {
			return await showTransactionError(interaction, "Đã đạt giới hạn tặng hôm nay!");
		}

		// Find animal in giver's collection
		const animalLocation = findAnimalInCollection(giverDB.huntStats, animalName);
		if (!animalLocation) {
			return await showTransactionError(interaction, "Animal không còn tồn tại trong collection!");
		}

		// Chỉ tặng thú thường; shiny ở lại vườn người tặng.
		if (animalLocation.count - animalLocation.shinyCount < amount) {
			return await showTransactionError(
				interaction,
				animalLocation.shinyCount > 0 ?
					"Không đủ thú thường để tặng (thú shiny ✨ không tặng được)!"
				:	"Không đủ số lượng animal để tặng!",
			);
		}

		// Perform atomic transaction
		const result = await performAtomicGive(
			DataBase,
			giverId,
			receiverId,
			animalLocation.rarity,
			animalName,
			amount,
			currentTime,
			dailyGives,
			animalLocation.shinyCount,
		);

		if (!result.success) {
			return await showTransactionError(interaction, result.error || "Giao dịch thất bại!");
		}

		// Get user objects for final display
		const giverUser = await interaction.client.users.fetch(giverId).catch(() => null);
		const receiverUser = await interaction.client.users.fetch(receiverId).catch(() => null);

		// Show success message
		await showGiveSuccess(
			interaction,
			giverUser,
			receiverUser,
			animalLocation,
			amount,
			result.giverNewCount,
			result.receiverNewCount,
		);

		// Give small XP reward to giver for being generous
		if (giverUser) {
			await ZiRank.execute({
				user: giverUser,
				XpADD: 5 * amount, // 5 XP per animal given
				CoinADD: 0,
			});
		}
	} catch (error) {
		console.error("Error in confirm_give:", error);
		await handleButtonError(interaction, error);
	}
};

function findAnimalInCollection(huntStats, animalName) {
	// Cosmicstar: huntStats lưu khóa phẳng "rarity_animalname".
	for (const [huntKey, data] of Object.entries(huntStats)) {
		if (!data || !(data.count > 0)) continue;
		const parts = huntKey.split("_");
		const rarity = parts[0];
		const storedAnimalName = parts.slice(1).join("_");
		if (storedAnimalName !== animalName) continue;
		if (!Array.isArray(animals[rarity])) continue;
		const animalInfo = animals[rarity].find((a) => a.name === storedAnimalName);
		if (animalInfo) {
			return {
				...animalInfo,
				rarity: rarity,
				count: data.count,
				// Kẹp shinyCount <= count khi đọc phòng dữ liệu cũ lệch.
				shinyCount: Math.min(data.count, Math.max(0, Math.floor(data.shinyCount || 0))),
			};
		}
	}
	return null;
}

async function performAtomicGive(
	DataBase,
	giverId,
	receiverId,
	rarity,
	animalName,
	amount,
	currentTime,
	currentDailyGives,
	shinyCount = 0,
) {
	// Cosmicstar: khóa phẳng "rarity_animalname"; không dùng Mongo session
	// (bản chạy SQLite không có transaction kiểu đó). Trừ người tặng bằng
	// update có điều kiện số lượng, cộng người nhận sau; nếu cộng thất bại
	// thì hoàn lại cho người tặng. Lớp DB đã có khóa ghi nên hai giao dịch
	// song song không ghi đè nhau trong cùng tiến trình.
	const huntKey = `${rarity}_${animalName}`;
	try {
		// Đảm bảo người nhận có hồ sơ trước khi cộng thú
		const receiverExists = await DataBase.ZiUser.findOne({ userID: receiverId });
		if (!receiverExists) {
			await DataBase.ZiUser.create({
				userID: receiverId,
				level: 1,
				xp: 1,
				volume: 100,
				color: "Random",
				coin: 1000,
				starterGranted: true,
				totalAnimals: 0,
				huntStats: {},
			});
		}

		// Ngưỡng gồm shiny (amount + shinyCount): thú thường bị rút ở nơi
		// khác sau bước kiểm tra sẽ chặn giao dịch thay vì ăn vào shiny.
		const giverUpdate = await DataBase.ZiUser.findOneAndUpdate(
			{
				userID: giverId,
				[`huntStats.${huntKey}.count`]: { $gte: amount + shinyCount },
			},
			{
				$inc: {
					[`huntStats.${huntKey}.count`]: -amount,
					totalAnimals: -amount,
				},
				$set: {
					lastGive: currentTime,
					dailyGives: currentDailyGives + 1,
				},
			},
			{ new: true },
		);
		if (!giverUpdate) {
			return { success: false, error: "Người tặng không có đủ animals hoặc dữ liệu đã thay đổi!" };
		}

		const receiverUpdate = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: receiverId },
			{
				$inc: {
					[`huntStats.${huntKey}.count`]: amount,
					totalAnimals: amount,
				},
				$set: {
					[`huntStats.${huntKey}.emoji`]:
						animals[rarity]?.find((a) => a.name === animalName)?.emoji || "🐾",
				},
			},
			{ new: true },
		);
		if (!receiverUpdate) {
			// Hoàn lại cho người tặng để không mất thú
			await DataBase.ZiUser.updateOne(
				{ userID: giverId },
				{
					$inc: {
						[`huntStats.${huntKey}.count`]: amount,
						totalAnimals: amount,
					},
				},
			);
			return { success: false, error: "Không cộng được thú cho người nhận, đã hoàn lại cho người tặng!" };
		}

		return {
			success: true,
			giverNewCount: giverUpdate.huntStats?.[huntKey]?.count ?? 0,
			receiverNewCount: receiverUpdate.huntStats?.[huntKey]?.count ?? amount,
		};
	} catch (error) {
		console.error("Give transaction failed:", error);
		return { success: false, error: error.message };
	}
}

async function showTransactionError(interaction, errorMessage) {
	const errorEmbed = new EmbedBuilder()
		.setTitle("❌ Giao dịch thất bại")
		.setColor("#FF4757")
		.setDescription(`**Lỗi:** ${errorMessage}\n\n🔄 Vui lòng thử lại nếu cần thiết!`)
		.setFooter({
			text: "Giao dịch đã được hủy để bảo đảm an toàn",
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	await interaction.editReply({ embeds: [errorEmbed], components: [] });
}

async function showGiveSuccess(interaction, giverUser, receiverUser, animalInfo, amount, giverNewCount, receiverNewCount) {
	const totalValue = animalInfo.value * amount;
	const rarityEmojis = {
		common: "⚪",
		uncommon: "🟢",
		rare: "🔵",
		epic: "🟣",
		legendary: "🟡",
		mythical: "🌌",
	};

	let description = `${sparkleEmoji} **Tặng animal thành công!**\n\n`;
	description += `${arrowEmoji} **Từ:** ${giverUser?.username || "Unknown"}\n`;
	description += `${arrowEmoji} **Đến:** ${receiverUser?.username || "Unknown"}\n\n`;
	description += `${animalInfo.emoji} **Animal:** ${animalInfo.displayName || animalInfo.name}\n`;
	description += `${rarityEmojis[animalInfo.rarity]} **Rarity:** ${animalInfo.rarity}\n`;
	description += `📊 **Số lượng:** ${amount}\n`;
	description += `💰 **Tổng giá trị:** ${totalValue.toLocaleString()} Star\n\n`;
	description += `📈 **Số dư mới:**\n`;
	description += `• ${giverUser?.username || "Giver"}: ${giverNewCount}\n`;
	description += `• ${receiverUser?.username || "Receiver"}: ${receiverNewCount}\n\n`;
	description += `${heartEmoji} **Cảm ơn bạn đã chia sẻ!**`;

	const embed = new EmbedBuilder()
		.setTitle(`${giveEmoji} Animal Gift Completed`)
		.setColor("#00FF00")
		.setDescription(description)
		.setThumbnail(receiverUser?.displayAvatarURL({ dynamic: true }) || null)
		.setFooter({
			text: `Giao dịch hoàn tất • +${5 * amount} XP cho người tặng!`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	await interaction.editReply({ embeds: [embed], components: [] });
}

async function handleInitializationError(interaction, isDatabaseError) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`⚠️ ${sparkleEmoji} Khởi tạo hệ thống`)
		.setColor("#FFD700")
		.setDescription(
			isDatabaseError ?
				"🔄 **Đang khởi tạo database...**\n\n⏳ Vui lòng đợi trong giây lát và thử lại!"
			:	"🔄 **Đang khởi tạo functions...**\n\n⏳ Vui lòng đợi trong giây lát và thử lại!",
		)
		.setThumbnail(interaction.client.user.displayAvatarURL({ size: 1024 }))
		.setFooter({
			text: "Hệ thống đang được khởi tạo, vui lòng thử lại sau ít phút!",
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	if (interaction.replied || interaction.deferred) {
		return await interaction.editReply({ embeds: [errorEmbed] });
	} else {
		return await interaction.update({ embeds: [errorEmbed], components: [] });
	}
}

async function handleButtonError(interaction, error) {
	console.error("Confirm give button error:", error);
	const errorEmbed = new EmbedBuilder()
		.setTitle("❌ Lỗi")
		.setColor("#FF0000")
		.setDescription("Có lỗi xảy ra khi xử lý tặng animal. Vui lòng thử lại!");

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
