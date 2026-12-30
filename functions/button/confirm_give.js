const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const animals = require("../../data/animals.json");
const { animalForKey } = require("../../utils/seasonal.js");
const { withLocks, userLockKey } = require("../../utils/keyedMutex.js");

const GIVE_COOLDOWN = 30 * 1000;
const MAX_GIVE_PER_DAY = 10;

const giveEmoji = "🎁"; // Give emoji
const starCoinEmoji = "✨"; // Star emoji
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
		// customId là dữ liệu từ nút cũ/không tin được: amount phải là
		// số nguyên 1-10 đúng như lệnh gốc, âm/0/>10/chữ đều chặn.
		const amount = /^\d+$/.test(customIdParts[4] || "") ? parseInt(customIdParts[4], 10) : NaN;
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

		if (!giverId || !receiverId || !animalName || giverId === receiverId || !Number.isInteger(amount) || amount < 1 || amount > 10) {
			const errorEmbed = new EmbedBuilder()
				.setTitle("❌ Nút tặng không hợp lệ")
				.setColor("#FF4757")
				.setDescription("Số lượng tặng phải là số nguyên từ **1 đến 10** con. Gõ lại `cs giveanimal` nha!");
			return await interaction.update({ embeds: [errorEmbed], components: [] });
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

		// Khóa theo người tặng quanh toàn bộ confirm: nhiều nút confirm
		// bấm cùng lúc xếp hàng, nút sau đọc lại cooldown/daily mới nhất
		// thay vì cùng qua mặt giới hạn từ một snapshot cũ.
		await withLocks([userLockKey(giverId)], () =>
			processGive({ interaction, DataBase, ZiRank, giverId, receiverId, animalName, amount }),
		);
	} catch (error) {
		console.error("Error in confirm_give:", error);
		await handleButtonError(interaction, error);
	}
};

async function processGive({ interaction, DataBase, ZiRank, giverId, receiverId, animalName, amount }) {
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

	if (dailyGives >= MAX_GIVE_PER_DAY) {
		return await showTransactionError(interaction, "Đã đạt giới hạn tặng hôm nay!");
	}

	// Cooldown kiểm lại tại confirm bằng dữ liệu vừa đọc trong khóa:
	// mở sẵn nhiều nút rồi bấm liên tiếp không qua được 30 giây.
	const lastGiveTime = giverDB.lastGive ? new Date(giverDB.lastGive).getTime() : 0;
	if (lastGiveTime && currentTime.getTime() - lastGiveTime < GIVE_COOLDOWN) {
		const secondsLeft = Math.ceil((GIVE_COOLDOWN - (currentTime.getTime() - lastGiveTime)) / 1000);
		return await showTransactionError(interaction, `Đợi ${secondsLeft} giây nữa rồi tặng tiếp nha!`);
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
		{ dailyGives, rawDailyGives: giverDB.dailyGives || 0, lastGive: giverDB.lastGive || null },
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
		// Thú đã chuyển xong: XP lỗi không được báo giao dịch thất bại.
		await ZiRank.execute({
			user: giverUser,
			XpADD: 5 * amount, // 5 XP per animal given
			CoinADD: 0,
		}).catch((error) => console.error("ZiRank XP error in confirm_give:", error));
	}
}

function findAnimalInCollection(huntStats, animalName) {
	// Cosmicstar: huntStats lưu khóa phẳng "rarity_animalname".
	for (const [huntKey, data] of Object.entries(huntStats)) {
		if (!data || !(data.count > 0)) continue;
		const parts = huntKey.split("_");
		const rarity = parts[0];
		const storedAnimalName = parts.slice(1).join("_");
		if (storedAnimalName !== animalName) continue;
		const animalInfo = animalForKey(huntKey)?.animal;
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

async function performAtomicGive(DataBase, giverId, receiverId, rarity, animalName, amount, currentTime, snapshot, shinyCount = 0) {
	// Khóa phẳng "rarity_animalname"; trừ người tặng bằng update có điều
	// kiện (số thú gồm shiny + lastGive đúng snapshot vừa đọc trong khóa
	// để dailyGives không ghi đè từ dữ liệu cũ), cộng người nhận sau.
	// Cộng lỗi/throw thì hoàn thú + totalAnimals + dailyGives/lastGive
	// và KIỂM kết quả hoàn trước khi khẳng định đã hoàn.
	const huntKey = `${rarity}_${animalName}`;
	let debited = false;
	const rollbackGiver = async () => {
		try {
			const restored = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: giverId },
				{
					$inc: { [`huntStats.${huntKey}.count`]: amount, totalAnimals: amount },
					$set: { lastGive: snapshot.lastGive, dailyGives: snapshot.rawDailyGives },
				},
				{ new: true },
			);
			return Boolean(restored);
		} catch (error) {
			console.error("Give rollback failed:", error);
			return false;
		}
	};
	try {
		// Người nhận chưa có hồ sơ: upsert thay check-then-create.
		await DataBase.ZiUser.findOneAndUpdate(
			{ userID: receiverId },
			{
				$setOnInsert: {
					userID: receiverId,
					level: 1,
					xp: 1,
					volume: 100,
					color: "Random",
					coin: 1000,
					starterGranted: true,
					totalAnimals: 0,
					huntStats: {},
				},
			},
			{ new: true, upsert: true },
		);

		const giverFilter = {
			userID: giverId,
			[`huntStats.${huntKey}.count`]: { $gte: amount + shinyCount },
		};
		// CAS bằng $gte+$lte cùng mốc: equality Date trượt trên LocalDB
	// (lưu ISO string) dù đọc ra đã chuẩn hóa thành Date.
	if (snapshot.lastGive) giverFilter.lastGive = { $gte: snapshot.lastGive, $lte: snapshot.lastGive };
		else giverFilter.$or = [{ lastGive: { $exists: false } }, { lastGive: null }];

		const giverUpdate = await DataBase.ZiUser.findOneAndUpdate(
			giverFilter,
			{
				$inc: {
					[`huntStats.${huntKey}.count`]: -amount,
					totalAnimals: -amount,
				},
				$set: {
					lastGive: currentTime,
					dailyGives: snapshot.dailyGives + 1,
				},
			},
			{ new: true },
		);
		if (!giverUpdate) {
			return { success: false, error: "Người tặng không có đủ animals hoặc dữ liệu đã thay đổi!" };
		}
		debited = true;

		let receiverUpdate = null;
		try {
			receiverUpdate = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: receiverId },
				{
					$inc: {
						[`huntStats.${huntKey}.count`]: amount,
						totalAnimals: amount,
					},
					$set: {
						[`huntStats.${huntKey}.emoji`]: animalForKey(huntKey)?.animal?.emoji || "🐾",
					},
				},
				{ new: true },
			);
		} catch (error) {
			console.error("Give receiver credit failed:", error);
		}
		if (!receiverUpdate) {
			const refunded = await rollbackGiver();
			return {
				success: false,
				refunded,
				error: refunded ?
					"Không cộng được thú cho người nhận, đã hoàn lại cho người tặng!"
				:	"Không cộng được thú cho người nhận và hoàn lại cũng lỗi — báo admin giúp mình với!",
			};
		}

		return {
			success: true,
			giverNewCount: giverUpdate.huntStats?.[huntKey]?.count ?? 0,
			receiverNewCount: receiverUpdate.huntStats?.[huntKey]?.count ?? amount,
		};
	} catch (error) {
		console.error("Give transaction failed:", error);
		if (debited) {
			const refunded = await rollbackGiver();
			return {
				success: false,
				refunded,
				error: refunded ? "Giao dịch lỗi, đã hoàn lại cho người tặng!" : "Giao dịch lỗi và hoàn lại cũng lỗi — báo admin giúp mình với!",
			};
		}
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
		seasonal: "🎉",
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
