const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const animals = require("../../data/animals.json");
const { updateQuestProgress } = require("./quests.js");

const FEED_COOLDOWN = 8 * 60 * 60 * 1000; // 8 hours
const FEED_COST = 25; // Star cost to feed pets
const HAPPINESS_GAIN = 20; // Happiness gained from feeding
const XP_REWARD = 15; // XP reward for feeding

const feedEmoji = "🍖"; // Feed emoji
const starCoinEmoji = "✨"; // Star emoji
const happinessEmoji = "💖"; // Happiness emoji
const sparkleEmoji = "✨"; // Sparkle emoji
const petEmoji = "🐾"; // Pet emoji
const clockEmoji = "⏰"; // Clock emoji

// Food types with different effects
const FOOD_TYPES = {
	basic: {
		name: "Thức ăn cơ bản",
		emoji: "🥓",
		cost: 25,
		happiness: 20,
		xp: 15,
		description: "Thức ăn đơn giản nhưng dinh dưỡng",
	},
	premium: {
		name: "Thức ăn cao cấp",
		emoji: "🥩",
		cost: 75,
		happiness: 35,
		xp: 30,
		description: "Thức ăn chất lượng cao với nhiều dinh dưỡng",
	},
	deluxe: {
		name: "Thức ăn siêu cao cấp",
		emoji: "🦴",
		cost: 150,
		happiness: 50,
		xp: 50,
		description: "Thức ăn tốt nhất dành cho thú cưng của bạn",
	},
};

module.exports.data = {
	name: "feed",
	description: "Cho thú cưng ăn để tăng happiness và nhận XP!",
	type: 1,
	options: [
		{
			type: 3,
			name: "food_type",
			description: "Loại thức ăn",
			required: false,
			choices: [
				{ name: "🥓 Thức ăn cơ bản (25 Star)", value: "basic" },
				{ name: "🥩 Thức ăn cao cấp (75 Star)", value: "premium" },
				{ name: "🦴 Thức ăn siêu cao cấp (150 Star)", value: "deluxe" },
			],
		},
	],
	integration_types: [0, 1], // Guild app + User app
	contexts: [0, 1, 2], // Guild + DM + Private channels
	dm_permission: true,
	nsfw: false,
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

		const userId = interaction.user.id;
		const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
		const foodType = interaction.options?.getString("food_type") || "basic";
		const currentTime = new Date();
		const food = FOOD_TYPES[foodType];
		if (!food) {
			return await interaction.reply({
				content: "🍖 Loại thức ăn không hợp lệ — chọn basic, premium hoặc deluxe nha!",
				ephemeral: true,
			});
		}

		// Get user data
		const userDB = await DataBase.ZiUser.findOne({ userID: userId });

		if (!userDB) {
			return await showNoAnimalsError(interaction);
		}

		// Phải còn ít nhất một loài count > 0 mới nhận thưởng: huntStats
		// còn khóa nhưng count đã về 0 (bán/tặng hết) không tính.
		const hasAnimal = Object.values(userDB.huntStats || {}).some((data) => data && data.count > 0);
		if (!hasAnimal) {
			return await showNoAnimalsError(interaction);
		}

		// Check cooldown
		const lastFeed = userDB.petCare?.lastFeed ? new Date(userDB.petCare.lastFeed) : null;
		if (lastFeed) {
			const timeSinceLastFeed = currentTime - lastFeed;
			if (timeSinceLastFeed < FEED_COOLDOWN) {
				const hoursLeft = Math.ceil((FEED_COOLDOWN - timeSinceLastFeed) / (1000 * 60 * 60));
				return await showFeedCooldown(interaction, hoursLeft);
			}
		}

		// Check if user has enough Star
		if (Number(userDB.coin || 0) < food.cost) {
			return await showInsufficientFunds(interaction, food.cost, Number(userDB.coin || 0));
		}

		// Calculate current happiness (decreases over time)
		const currentHappiness = calculateCurrentHappiness(userDB.petCare);

		// Calculate new happiness (max 100)
		const newHappiness = Math.min(100, currentHappiness + food.happiness);

		// Get random animal from collection for feeding animation
		const randomAnimal = getRandomOwnedAnimal(userDB.huntStats);

		// Update database (có điều kiện số dư + cooldown để hai lệnh song song không trừ tiền hai lần).
		// Điều kiện cooldown LUÔN gắn, kể cả khi chưa từng feed (lastFeed
		// null/thiếu): trước đây bỏ qua khi lastFeed trống nên hai lệnh
		// đầu tiên chạy song song đều qua được.
		// Sở hữu thú gắn luôn vào filter nguyên tử: bán/tặng hết thú
		// chen giữa lúc đọc và ghi thì update không khớp, không trừ tiền.
		const ownedKeys = Object.entries(userDB.huntStats || {})
			.filter(([, data]) => data && data.count > 0)
			.map(([key]) => key);
		const feedFilter = {
			userID: userId,
			coin: { $gte: food.cost },
			$and: [
				{
					$or: [
						{ "petCare.lastFeed": { $lte: new Date(currentTime.getTime() - FEED_COOLDOWN) } },
						{ "petCare.lastFeed": null },
						{ "petCare.lastFeed": { $exists: false } },
					],
				},
				{ $or: ownedKeys.map((key) => ({ [`huntStats.${key}.count`]: { $gte: 1 } })) },
			],
		};
		const feedResult = await DataBase.ZiUser.findOneAndUpdate(
			feedFilter,
			{
				$set: {
					"petCare.lastFeed": currentTime,
					"petCare.happiness": newHappiness,
				},
				$inc: {
					"petCare.totalFeedings": 1,
					coin: -food.cost,
				},
			},
			{ new: true },
		);
		if (!feedResult) {
			const fresh = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
			if (fresh && !Object.values(fresh.huntStats || {}).some((data) => data && data.count > 0)) {
				return await showNoAnimalsError(interaction);
			}
			const freshLastFeed = fresh?.petCare?.lastFeed ? new Date(fresh.petCare.lastFeed) : null;
			if (freshLastFeed && Number.isFinite(freshLastFeed.getTime()) && currentTime - freshLastFeed < FEED_COOLDOWN) {
				const hoursLeft = Math.ceil((FEED_COOLDOWN - (currentTime - freshLastFeed)) / (1000 * 60 * 60));
				return await showFeedCooldown(interaction, hoursLeft);
			}
			if (fresh && Number(fresh.coin || 0) < food.cost) {
				return await showInsufficientFunds(interaction, food.cost, Number(fresh.coin || 0));
			}
			return await handleCommandError(interaction, new Error("Feed update missed"));
		}

		// Tiền/cooldown đã chốt: quest/XP/hiện kết quả lỗi sau commit
		// chỉ ghi log, không ghi đè thành lỗi lệnh.
		await updateQuestProgress(DataBase, userId, "feed", 1).catch((error) =>
			console.error("Feed quest error:", error),
		);
		await ZiRank.execute({
			user: interaction.user,
			XpADD: food.xp,
			CoinADD: 0,
		}).catch((error) => console.error("Feed XP error:", error));
		await showFeedSuccess(interaction, food, randomAnimal, currentHappiness, newHappiness, userName).catch((error) =>
			console.error("Feed result display error:", error),
		);
	} catch (error) {
		console.error("Error in feed command:", error);
		await handleCommandError(interaction, error);
	}
};

function calculateCurrentHappiness(petCare) {
	if (!petCare || (!petCare.lastFeed && !petCare.lastPlay)) {
		return Number.isFinite(Number(petCare?.happiness)) && petCare?.happiness != null ? Math.max(0, Math.min(100, Number(petCare.happiness))) : 100;
	}

	const lastActivity = Math.max(
		petCare.lastFeed ? new Date(petCare.lastFeed).getTime() : 0,
		petCare.lastPlay ? new Date(petCare.lastPlay).getTime() : 0,
	);

	const currentTime = new Date();
	const hoursSinceLastActivity = (currentTime - lastActivity) / (1000 * 60 * 60);

	// Happiness decreases by 2 per hour, minimum 0
	const happinessDecay = Math.floor(hoursSinceLastActivity * 2);
	const baseHappiness = Number.isFinite(Number(petCare.happiness)) && petCare.happiness != null ? Number(petCare.happiness) : 100;
	const currentHappiness = Math.max(0, Math.min(100, baseHappiness) - happinessDecay);

	return currentHappiness;
}

function getRandomOwnedAnimal(huntStats) {
	// Cosmicstar: huntStats lưu khóa phẳng "rarity_animalname".
	const allAnimals = [];
	for (const [huntKey, data] of Object.entries(huntStats)) {
		if (!data || !(data.count > 0)) continue;
		const parts = huntKey.split("_");
		const rarity = parts[0];
		const animalName = parts.slice(1).join("_");
		if (!Array.isArray(animals[rarity])) continue;
		const animalInfo = animals[rarity].find((a) => a.name === animalName);
		if (animalInfo) {
			allAnimals.push({ ...animalInfo, rarity: rarity, count: data.count });
		}
	}
	if (allAnimals.length === 0) {
		return { name: "thú cưng", emoji: "🐾", rarity: "common" };
	}
	return allAnimals[Math.floor(Math.random() * allAnimals.length)];
}

async function showNoAnimalsError(interaction) {
	const embed = new EmbedBuilder()
		.setTitle(`${petEmoji} Không có thú cưng`)
		.setColor("#FF6B6B")
		.setDescription(
			`🔍 **Bạn chưa có thú cưng nào để chăm sóc!**\n\n🏹 Hãy dùng lệnh \`\`\`text\n/hunt\n\`\`\` để bắt thú cưng đầu tiên của bạn!\n\n${sparkleEmoji} Sau khi có thú cưng, bạn có thể cho chúng ăn để tăng happiness và nhận XP!`,
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({
			text: "Sử dụng /hunt để bắt đầu collection của bạn!",
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	await interaction.reply({ embeds: [embed] });
}

async function showFeedCooldown(interaction, hoursLeft) {
	const embed = new EmbedBuilder()
		.setTitle(`${clockEmoji} Feed Cooldown`)
		.setColor("#FFD700")
		.setDescription(
			`⏳ **Thú cưng của bạn vẫn đang no!**\n\n${feedEmoji} **Thời gian còn lại:** ${hoursLeft} giờ\n\n💡 Thú cưng cần thời gian để tiêu hóa trước khi ăn tiếp!`,
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({
			text: `Quay lại sau ${hoursLeft} giờ để feed tiếp!`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	await interaction.reply({ embeds: [embed] });
}

async function showInsufficientFunds(interaction, cost, currentCoin) {
	const embed = new EmbedBuilder()
		.setTitle(`${starCoinEmoji} Không đủ Star`)
		.setColor("#FF6B6B")
		.setDescription(
			`💸 **Bạn không đủ Star để mua thức ăn!**\n\n${starCoinEmoji} **Cần:** ${cost} Star\n${starCoinEmoji} **Hiện có:** ${currentCoin} Star\n${starCoinEmoji} **Thiếu:** ${cost - currentCoin} Star\n\n🏹 Hãy đi săn thêm hoặc bán animals để kiếm Star!`,
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({
			text: "Sử dụng /hunt hoặc /sell để kiếm Star!",
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	await interaction.reply({ embeds: [embed] });
}

async function showFeedSuccess(interaction, food, animal, oldHappiness, newHappiness, userName) {
	const happinessGain = newHappiness - oldHappiness;
	const happinessBar = getHappinessBar(newHappiness);

	// Create feeding messages
	const feedingMessages = [
		`${animal.emoji} **${animal.name}** đang thưởng thức ${food.emoji} **${food.name}**!`,
		`${animal.emoji} **${animal.name}** rất hài lòng với ${food.emoji} **${food.name}**!`,
		`${animal.emoji} **${animal.name}** ăn ${food.emoji} **${food.name}** với vẻ thích thú!`,
		`${animal.emoji} **${animal.name}** cảm ơn bạn vì ${food.emoji} **${food.name}** ngon!`,
	];

	const randomMessage = feedingMessages[Math.floor(Math.random() * feedingMessages.length)];

	let description = `${sparkleEmoji} **Pet feeding thành công!**\n\n`;
	description += `${randomMessage}\n\n`;
	description += `${starCoinEmoji} **-${food.cost} Star**\n`;
	description += `${happinessEmoji} **+${happinessGain} Happiness** (${oldHappiness} → ${newHappiness})\n`;
	description += `✨ **+${food.xp} XP**\n\n`;
	description += `${happinessEmoji} **Happiness:** ${happinessBar} ${newHappiness}/100\n`;

	// Add bonus message for high happiness
	if (newHappiness >= 80) {
		description += `\n🌟 **Thú cưng của bạn rất hạnh phúc!**`;
	} else if (newHappiness <= 30) {
		description += `\n😢 **Thú cưng cần được chăm sóc thêm!**`;
	}

	const embed = new EmbedBuilder()
		.setTitle(`${feedEmoji} Pet Feeding - ${userName}`)
		.setColor(
			newHappiness >= 80 ? "#00FF00"
			: newHappiness >= 50 ? "#FFD700"
			: "#FF6B6B",
		)
		.setDescription(description)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({
			text: `${food.description} • Quay lại sau 8 giờ để feed tiếp!`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	await interaction.reply({ embeds: [embed] });
}

function getHappinessBar(happiness) {
	const bars = Math.floor(happiness / 10);
	const fullBars = "💖".repeat(bars);
	const emptyBars = "💔".repeat(10 - bars);
	return fullBars + emptyBars;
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
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
}

async function handleCommandError(interaction, error) {
	console.error("Feed command error:", error);
	const errorEmbed = new EmbedBuilder()
		.setTitle("❌ Lỗi")
		.setColor("#FF0000")
		.setDescription("Có lỗi xảy ra khi feed thú cưng. Vui lòng thử lại!");

	if (interaction.replied || interaction.deferred) {
		return await interaction.editReply({ embeds: [errorEmbed] });
	} else {
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
}
