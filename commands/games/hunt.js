const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const animals = require("../../data/animals.json");
const { updateQuestProgress } = require("./quests.js");
const { rarityMeta, starPointsFor, xpProgress, fmt, huntFlavor, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { huntCost: economyHuntCost, adjustedProbabilities } = require("../../utils/huntEconomy.js");
const { activeEvent, rollSeasonal } = require("../../utils/seasonal.js");
const { recordHuntProgress } = require("../../utils/weekly.js");
const { ensureStarterGrant } = require("../../utils/starterGrant.js");

// Cosmicstar: chuỗi săn liên hoàn — săn tiếp trong 10 phút thì chuỗi tăng,
// mỗi bậc chuỗi +0,2% tỉ lệ shiny (tối đa +2%). Shiny không tăng giá bán
// nên cơ chế này không bơm Star vào kinh tế, chỉ thêm cảm giác "đang nóng tay".
const STREAK_WINDOW_MS = 10 * 60 * 1000;
const SHINY_BASE_CHANCE = 0.02;
const SHINY_STREAK_BONUS = 0.002;
const SHINY_STREAK_CAP = 10;

function nextHuntStreak(userDB, now) {
	const last = userDB?.lastHunt ? new Date(userDB.lastHunt).getTime() : 0;
	if (last && now.getTime() - last <= STREAK_WINDOW_MS) return (userDB.huntStreak || 0) + 1;
	return 1;
}

const HUNT_COOLDOWN = 0; // Cosmicstar: bỏ cooldown hunt theo yêu cầu (săn liên tục, vẫn tốn Star)
const LOOTBOX_CHANCE = animals.lootbox.chance;

const huntEmoji = "🏹"; // Biểu tượng săn bắn
const zigoldEmoji = "✨"; // Biểu tượng Star
const sparkleEmoji = "✨"; // Biểu tượng lấp lánh
const gemEmoji = "💎"; // Biểu tượng đá quý
const crownEmoji = "👑"; // Biểu tượng vương miện
const starEmoji = "⭐"; // Biểu tượng ngôi sao
const rocketEmoji = "🚀"; // Biểu tượng tên lửa

module.exports.data = {
	name: "hunt",
	description: "Đi săn bắt thú để thu thập vào collection của bạn!",
	type: 1,
	options: [],
	integration_types: [0, 1], // Ứng dụng máy chủ + Ứng dụng người dùng
	contexts: [0, 1, 2], // Máy chủ + Tin nhắn riêng + Kênh riêng tư
	dm_permission: true,
	nsfw: false,
	cooldown: 0, // Cosmicstar: hunt không cooldown, kể cả cooldown chung 5 giây
};

module.exports.execute = async ({ interaction, lang }) => {
	// Check if useHooks is available
	await interaction.deferReply();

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

		// Kiểm tra xem cơ sở dữ liệu và các hàm được khởi tạo đúng cách
		if (!DataBase || !DataBase.ZiUser || !ZiRank) {
			return await handleInitializationError(interaction, !DataBase);
		}

		const userId = interaction.user.id;
		const guildId = interaction.guild?.id;
		const now = new Date();
		// Lấy dữ liệu người dùng với tích hợp ZiRank
		let userLang;
		try {
			userLang = await ZiRank.execute({ user: interaction.user, XpADD: 0, CoinADD: 0 });
		} catch (error) {
			console.error("Hunt command - ZiRank error:", error.message);
			userLang = lang;
		}

		// Cosmicstar v3.0.1: quà khởi đầu 1000 Star qua ensureStarterGrant.
		// ZiRank ở trên có thể đã tạo hồ sơ coin 0, nên không thể dựa vào
		// `if (!userDB)` như trước; ensureStarterGrant tặng/bù đúng một lần
		// (cờ starterGranted), kể cả tài khoản kẹt 0 Star của bản v3.0.
		const starter = await ensureStarterGrant(DataBase, userId);
		let userDB = starter.userDB || (await DataBase.ZiUser.findOne({ userID: userId }));

		// Tính toán chi phí săn bắn với giảm giá theo cấp độ
		const huntCost = calculateHuntCost(userDB);

		// Kiểm tra xem người dùng có đủ Star không
		if ((userDB.coin || 0) < huntCost) {
			return await showInsufficientFunds(interaction, huntCost, userDB?.coin || 0);
		}

		// Chuỗi săn liên hoàn + săn bắn động vật
		const huntStreak = nextHuntStreak(userDB, now);
		const huntResult = generateHuntResult(userDB, huntStreak, now);
		huntResult.streak = huntStreak;
		huntResult.starPoints = starPointsFor(huntResult.rarity, huntResult.isShiny);

		// Cosmicstar: hiệu ứng reveal vệt sao cho thú hiếm trở lên.
		// Chạy TRƯỚC khi ghi DB nên trong lúc reveal, thú chưa xuất hiện trong zoo.
		await playRevealAnimation(interaction, huntResult);

		// Tính toán phần thưởng XP
		const xpReward = calculateXPReward(huntResult, userDB);

		// Kiểm tra lootbox
		const lootboxResult = checkLootbox(userDB, huntResult);

		// Tính toán ngưỡng thời gian chờ cho việc thực thi nguyên tử
		const cooldownThreshold = new Date(now.getTime() - HUNT_COOLDOWN);

		// Update user data with atomic cooldown and coin checks
		const updateResult = await updateUserHunt(DataBase, userId, now, huntResult, huntCost, lootboxResult, cooldownThreshold);

		if (!updateResult.success) {
			// Handle different error types
			if (updateResult.error === "INVALID_CONDITIONS" || updateResult.error === "RACE_CONDITION") {
				// This could be cooldown active, insufficient funds, or race condition
				// Calculate remaining cooldown time to provide helpful message
				const timeSinceLastHunt = userDB?.lastHunt ? now.getTime() - new Date(userDB.lastHunt).getTime() : HUNT_COOLDOWN;
				const isOnCooldown = timeSinceLastHunt < HUNT_COOLDOWN;

				if (isOnCooldown) {
					const timeLeft = HUNT_COOLDOWN - timeSinceLastHunt;
					const secondsLeft = Math.ceil(timeLeft / 1000);
					const cooldownCheck = {
						onCooldown: true,
						timeLeft: { seconds: secondsLeft },
						totalTimeLeft: timeLeft,
					};
					return await showCooldownMessage(interaction, cooldownCheck, userDB);
				} else {
					// Cosmicstar v3.4.1: update nguyên tử trượt không đồng nghĩa
					// thiếu Star. Đọc lại số dư mới nhất: chỉ báo không đủ khi
					// số dư thật lúc này < giá hunt; nếu vẫn đủ (race/backend
					// trượt điều kiện) thì báo lỗi thử lại, không hiển thị số
					// dư cũ kiểu "cần 200, hiện có 760" như ảnh lỗi 30/12.
					const freshUser = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
					const freshCoin = Number(freshUser?.coin || 0);
					if (freshUser && freshCoin < huntCost) {
						return await showInsufficientFunds(interaction, huntCost, freshCoin);
					}
					return await showHuntError(interaction);
				}
			} else {
				// Generic database error
				return await showHuntError(interaction);
			}
		}

		// Calculate total XP reward including lootbox bonus
		let totalXpReward = xpReward;
		if (lootboxResult && lootboxResult.found) {
			totalXpReward += lootboxResult.xpReward;
		}

		// Hunt đã commit (trừ Star + cộng thú) ở updateUserHunt: XP lỗi
		// sau đó chỉ mất phần XP, không báo hunt thất bại.
		let updatedLang = userLang;
		try {
			updatedLang = await ZiRank.execute({
				user: interaction.user,
				XpADD: totalXpReward,
				CoinADD: 0, // We handle coins in updateUserHunt
			});
		} catch (rankError) {
			console.error("Hunt ZiRank XP error after commit:", rankError);
		}

		const finalUserData =
			(await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null)) || updateResult.userData || userDB;

		// Check for level up
		const levelUpInfo = checkLevelUp(userDB, finalUserData);

		// Send success message
		await sendHuntSuccessMessage(
			interaction,
			huntResult,
			totalXpReward,
			huntCost,
			finalUserData,
			levelUpInfo,
			lootboxResult,
			updatedLang || userLang,
		);
	} catch (error) {
		logHuntDebug(
			"COMMAND_FATAL_ERROR",
			{
				userID: interaction.user.id,
				guildID: interaction.guild?.id,
				userTag: interaction.user.tag,
			},
			error,
		);
		await handleCommandError(interaction, error);
	}
};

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

	return await interaction.editReply({ embeds: [errorEmbed], ephemeral: true });
}

function checkHuntCooldown(userDB, now) {
	if (!userDB?.lastHunt) {
		return { onCooldown: false };
	}

	const lastHunt = new Date(userDB.lastHunt);
	const timeDiff = now.getTime() - lastHunt.getTime();

	if (timeDiff < HUNT_COOLDOWN) {
		const timeLeft = HUNT_COOLDOWN - timeDiff;
		const secondsLeft = Math.ceil(timeLeft / 1000);

		return {
			onCooldown: true,
			timeLeft: { seconds: secondsLeft },
			totalTimeLeft: timeLeft,
		};
	}

	return { onCooldown: false };
}

async function showCooldownMessage(interaction, cooldownCheck, userDB) {
	const { seconds } = cooldownCheck.timeLeft;

	const cooldownEmbed = new EmbedBuilder()
		.setTitle(`⏰ ${huntEmoji} Hunt Cooldown ${sparkleEmoji}`)
		.setColor("#FF6B9D")
		.setDescription(`**${sparkleEmoji} Bạn đã hunt gần đây!**\n\n🎯 Hãy đợi một chút để tiếp tục hunt ${gemEmoji}`)
		.addFields({
			name: `⏳ ${sparkleEmoji} Thời gian còn lại`,
			value: `\`\`\`${seconds} giây\`\`\``,
			inline: true,
		})
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({
			text: `${huntEmoji} Hãy chuẩn bị sẵn sàng cho cuộc hunt tiếp theo! • Cosmicstar Hunt System`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.editReply({ embeds: [cooldownEmbed], ephemeral: true });
}

// Giá hunt + bonus hiếm theo level lấy từ utils/huntEconomy.js (đợt 4 bịt
// lỗ EV: bonus trần +0,4%, giảm giá tối đa 0,98 — xem bảng EV ở đó).
function calculateHuntCost(userDB) {
	return economyHuntCost(userDB?.level || 1);
}

async function showInsufficientFunds(interaction, huntCost, userCoin) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`❌ ${gemEmoji} Không đủ Star!`)
		.setColor("#FF4757")
		.setDescription(
			`**Oops!** ${sparkleEmoji} Bạn cần **${huntCost.toLocaleString()}** ${zigoldEmoji} Star để hunt!\n\n💰 **Số dư hiện tại:** ${userCoin.toLocaleString()} ${zigoldEmoji}\n\n🔄 Kiếm thêm Star miễn phí bằng \`/daily\`, \`/dilam\`, \`/dovui\`, \`/rutque\` hoặc \`/pray\` nha!`,
		)
		.setFooter({
			text: `${huntEmoji} Daily đang chờ thì đi làm/đố vui/rút quẻ/cầu may vẫn kiếm được Star!`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.editReply({ embeds: [errorEmbed], ephemeral: true });
}

function generateHuntResult(userDB, huntStreak = 1, now = new Date()) {
	const userLevel = userDB?.level || 1;
	const rand = Math.random();
	const adjustedProbabilitiesMap = adjustedProbabilities(userLevel);

	let cumulativeChance = 0;
	let selectedRarity = "common";
	const rarityOrder = ["common", "uncommon", "rare", "epic", "legendary", "mythical"];

	for (const rarity of rarityOrder) {
		cumulativeChance += adjustedProbabilitiesMap[rarity];
		if (rand <= cumulativeChance) {
			selectedRarity = rarity;
			break;
		}
	}

	const shinyChance = SHINY_BASE_CHANCE + Math.min(huntStreak, SHINY_STREAK_CAP) * SHINY_STREAK_BONUS;
	const isShiny = Math.random() < shinyChance;
	const event = activeEvent(now);

	// Sự kiện mùa: một phần kết quả Thường hóa thành thú mùa + lì xì nhỏ.
	// Ngoài sự kiện event = null nên hunt không đổi gì.
	if (selectedRarity === "common" && event) {
		const seasonal = rollSeasonal(event);
		if (seasonal) {
			return {
				rarity: "seasonal",
				animal: seasonal.animal,
				isShiny,
				event,
				seasonal: { eventId: event.id, lixi: seasonal.lixi },
			};
		}
	}

	const rarityAnimals = animals[selectedRarity];
	const selectedAnimal = rarityAnimals[Math.floor(Math.random() * rarityAnimals.length)];
	return {
		rarity: selectedRarity,
		animal: selectedAnimal,
		isShiny,
		event,
	};
}

function calculateXPReward(huntResult, userDB) {
	let baseXP = huntResult.animal.xp;

	// Rarity multiplier
	const rarityMultipliers = {
		common: 1.0,
		uncommon: 1.2,
		rare: 1.5,
		epic: 2.0,
		legendary: 3.0,
		mythical: 5.0,
		seasonal: 1.2,
	};

	baseXP *= rarityMultipliers[huntResult.rarity];

	// Shiny bonus
	if (huntResult.isShiny) {
		baseXP *= 2;
	}

	// Level bonus (small)
	const levelBonus = Math.floor((userDB?.level || 1) * 0.5);

	return Math.floor(baseXP + levelBonus);
}

async function updateUserHunt(DataBase, userId, now, huntResult, huntCost, lootboxResult, cooldownThreshold) {
	try {
		const animalKey = `${huntResult.rarity}_${huntResult.animal.name.replace(/[^a-zA-Z0-9]/g, "_")}`;

		// Prepare lootbox rewards if found
		const lootboxRewards = {};
		if (lootboxResult && lootboxResult.found) {
			lootboxRewards.coin = lootboxResult.zigoldReward;
			lootboxRewards.lootboxes = 1; // Give 1 lootbox
		}

		// Tạo hồ sơ bằng upsert thay check-then-create (hai hunt đầu tiên
		// song song không tạo trùng hồ sơ).
		await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId },
			{
				$setOnInsert: {
					userID: userId,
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

		// MỘT update có điều kiện gộp coin + totalAnimals + huntStats:
		// trước đây trừ Star/cộng totalAnimals xong mới cộng huntStats ở
		// update thứ hai, lỗi giữa chừng là mất Star mà không có thú.
		const huntFilter = { userID: userId, coin: { $gte: huntCost } };
		if (HUNT_COOLDOWN > 0) {
			huntFilter.$or = [{ lastHunt: { $lt: cooldownThreshold } }, { lastHunt: { $exists: false } }];
		}
		const basicUpdateResult = await DataBase.ZiUser.findOneAndUpdate(
			huntFilter,
			{
				$inc: {
					coin: -huntCost + (lootboxRewards.coin || 0) + (huntResult.seasonal?.lixi || 0),
					totalAnimals: 1,
					lootboxes: lootboxRewards.lootboxes || 0,
					starPoints: huntResult.starPoints || 0,
					[`huntStats.${animalKey}.count`]: 1,
					[`huntStats.${animalKey}.shinyCount`]: huntResult.isShiny ? 1 : 0,
				},
				$set: {
					lastHunt: now,
					huntStreak: huntResult.streak || 1,
					[`huntStats.${animalKey}.lastCaught`]: now,
					[`huntStats.${animalKey}.emoji`]: huntResult.animal.emoji,
				},
			},
			{
				new: true,
			},
		);

		if (!basicUpdateResult) {
			return {
				success: false,
				error: "INVALID_CONDITIONS",
				message: "Insufficient coins or cooldown active",
			};
		}

		// Sau commit: weekly/quest lỗi chỉ mất tiến trình phụ, không
		// được biến hunt thành công thành báo lỗi/thiếu Star.
		await recordHuntProgress(DataBase, userId, {
			starPoints: huntResult.starPoints || 0,
			streak: huntResult.streak || 1,
			now,
		}).catch((error) => console.error("recordHuntProgress error:", error));

		await updateQuestProgress(DataBase, userId, "hunt", 1).catch((error) =>
			console.error("updateQuestProgress error:", error),
		);

		const finalResult = (await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null)) || basicUpdateResult;
		return { success: true, userData: finalResult };
	} catch (error) {
		console.error("Database update error:", error);
		console.error("Error details:", {
			name: error.name,
			message: error.message,
			code: error.code,
			userId: userId,
			huntCost: huntCost,
			huntResult: huntResult,
		});
		return { success: false, error: error.message || "Database error" };
	}
}

async function showHuntError(interaction) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`❌ ${gemEmoji} Lỗi hunt!`)
		.setColor("#FF4757")
		.setDescription(`**Oops!** ${sparkleEmoji} Có lỗi xảy ra khi hunt.\n\n🔄 Vui lòng thử lại sau vài giây!`)
		.setFooter({
			text: "Nếu vấn đề vẫn tiếp tục, hãy liên hệ admin!",
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.editReply({ embeds: [errorEmbed], ephemeral: true });
}

function checkLevelUp(oldUserData, newUserData) {
	if (!oldUserData || !newUserData) return { leveledUp: false };

	const oldLevel = oldUserData.level || 1;
	const newLevel = newUserData.level || 1;

	if (newLevel > oldLevel) {
		// ZiRank credits newLevel*100 for EACH level gained; mirror that sum
		// here so the displayed bonus matches what was actually paid.
		let levelUpReward = 0;
		for (let level = oldLevel + 1; level <= newLevel; level++) levelUpReward += level * 100;
		return {
			leveledUp: true,
			oldLevel,
			newLevel,
			levelUpReward,
		};
	}

	return { leveledUp: false };
}

function checkLootbox(userDB, huntResult) {
	if (Math.random() <= LOOTBOX_CHANCE) {
		const rewards = animals.lootbox.rewards;
		const zigoldReward = Math.floor(Math.random() * (rewards.zigold.max - rewards.zigold.min + 1)) + rewards.zigold.min;
		const xpReward = Math.floor(Math.random() * (rewards.bonus_xp.max - rewards.bonus_xp.min + 1)) + rewards.bonus_xp.min;

		return {
			found: true,
			zigoldReward,
			xpReward,
		};
	}

	return { found: false };
}


// Cosmicstar: reveal vệt sao theo bậc hiếm.
// Hiếm: vệt sao mờ. Sử thi: vệt sao sáng. Huyền thoại/Thần thoại: ✨ -> ✨✨ -> ✨✨✨.
async function playRevealAnimation(interaction, huntResult) {
	const frames = {
		rare: ["🌠 Một vệt sao mờ lướt qua bầu trời..."],
		epic: ["🌠✨ Một vệt sao sáng rực đang rơi xuống!"],
		legendary: ["✨", "✨✨", "✨✨✨"],
		mythical: ["✨", "✨✨", "✨✨✨"],
	}[huntResult.rarity];
	if (!frames) return; // Thường/Khá hiếm hiện ngay, không chờ

	const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	for (const frame of frames) {
		const revealEmbed = new EmbedBuilder()
			.setTitle(`${huntEmoji} Đang săn...`)
			.setColor(animals.rarities[huntResult.rarity].color)
			.setDescription(`**${frame}**`)
			.setFooter({ text: "Cosmicstar • Có gì đó sắp xuất hiện..." });
		await interaction.editReply({ embeds: [revealEmbed], components: [] }).catch(() => {});
		await delay(frames.length > 1 ? 900 : 1200);
	}
}

async function sendHuntSuccessMessage(interaction, huntResult, xpReward, huntCost, userData, levelUpInfo, lootboxResult, lang) {
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const meta = rarityMeta(huntResult.rarity);
	const animalName = huntResult.animal.displayName || huntResult.animal.name;
	const isGrand = ["rare", "epic", "legendary", "mythical"].includes(huntResult.rarity);
	const shinyTag = huntResult.isShiny ? " ✨**SHINY**✨" : "";
	const flavor =
		huntResult.rarity === "seasonal" && huntResult.event?.flavor?.length ?
			huntResult.event.flavor[Math.floor(Math.random() * huntResult.event.flavor.length)]
		: huntFlavor(huntResult.rarity);

	const embed = new EmbedBuilder()
		.setColor(huntResult.event && huntResult.rarity === "seasonal" ? huntResult.event.color : meta.color)
		.setTitle(
			isGrand ?
				`${meta.icon} ${meta.label.toUpperCase()}! ${huntResult.animal.emoji} ${animalName}${shinyTag}`
			:	`🏹 ${userName} săn được ${huntResult.animal.emoji} ${animalName}${shinyTag}`,
		)
		.setDescription(
			`${meta.stars} **${meta.label}**${isGrand ? `\n*${flavor}*` : ` · *${flavor}*`}` +
				(huntResult.event ? `\n${huntResult.event.banner}` : ""),
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }));

	const streak = huntResult.streak || 1;
	const streakText = streak >= 3 ? `\n🔥 Chuỗi săn **x${streak}**` : "";
	embed.addFields(
		{
			name: "🎒 Thu hoạch",
			value:
				`${huntResult.animal.emoji} **${animalName}** · giá trị \`${fmt(huntResult.animal.value)}\` Star\n` +
				`🌟 Điểm Tinh Tú \`+${fmt(huntResult.starPoints)}\` (tổng \`${fmt(userData.starPoints)}\`)${streakText}`,
			inline: true,
		},
		{
			name: "✨ Ví Star",
			value:
				`Chi phí \`-${fmt(huntCost)}\` · còn \`${fmt(userData.coin)}\` Star\n` +
				`⭐ XP \`+${fmt(xpReward)}\` · Cấp \`${userData.level || 1}\``,
			inline: true,
		},
	);

	const xp = xpProgress(userData.level, userData.xp);
	embed.addFields({
		name: `📈 Tiến trình cấp ${userData.level || 1}`,
		value: `${xp.bar} \`${fmt(xp.current)}/${fmt(xp.threshold)} XP\` · 🦁 Tổng thú \`${fmt(userData.totalAnimals)}\``,
		inline: false,
	});

	if (levelUpInfo.leveledUp) {
		embed.addFields({
			name: "🎆 LÊN CẤP!",
			value: `Cấp **${levelUpInfo.oldLevel}** ➜ **${levelUpInfo.newLevel}** · thưởng \`+${fmt(levelUpInfo.levelUpReward)}\` Star ✨`,
			inline: false,
		});
	}

	if (huntResult.seasonal) {
		embed.addFields({
			name: `${huntResult.event?.emoji || "🎉"} Lì xì ${huntResult.event?.name || "mùa lễ"}!`,
			value: `Thú mùa lễ mang theo lì xì \`+${fmt(huntResult.seasonal.lixi)}\` Star ✨ — chúc bạn một mùa lễ vui vẻ!`,
			inline: false,
		});
	}

	if (lootboxResult.found) {
		embed.addFields({
			name: "📦 Nhặt được hộp quà sao!",
			value: `\`+1\` hộp · \`+${fmt(lootboxResult.zigoldReward)}\` Star · \`+${fmt(lootboxResult.xpReward)}\` XP — mở bằng \`/lootbox\` nha!`,
			inline: false,
		});
	}

	embed
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();

	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId("B_huntAgain")
			.setLabel(`Săn tiếp · ${fmt(huntCost)} Star`)
			.setStyle(ButtonStyle.Success)
			.setEmoji("🏹"),
		new ButtonBuilder().setCustomId("B_huntZoo").setLabel("Vườn thú").setStyle(ButtonStyle.Secondary).setEmoji("🦁"),
		new ButtonBuilder().setCustomId("B_refProfile").setLabel("Hồ sơ").setStyle(ButtonStyle.Secondary).setEmoji("👤"),
	);

	await interaction.editReply({ embeds: [embed], components: [row] });
}

async function handleCommandError(interaction, error) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`❌ ${gemEmoji} Lỗi hệ thống`)
		.setColor("#FF4757")
		.setDescription(
			`**Oops!** ${sparkleEmoji} Đã xảy ra lỗi khi xử lý lệnh hunt.\n\n🔄 **Vui lòng thử lại sau** hoặc liên hệ admin nếu vấn đề vẫn tiếp tục!\n\n${rocketEmoji} *Chúng tôi đang làm việc để khắc phục sự cố.*`,
		)
		.addFields({
			name: "🛠️ Hướng dẫn khắc phục",
			value: `• Đợi vài giây rồi thử lại\n• Kiểm tra kết nối mạng\n• Liên hệ admin nếu cần hỗ trợ`,
			inline: false,
		})
		.setFooter({
			text: `${sparkleEmoji} Cosmicstar luôn cố gắng mang đến trải nghiệm tốt nhất!`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	const errorResponse = { embeds: [errorEmbed], ephemeral: true };

	if (interaction.replied || interaction.deferred) {
		await interaction.followUp(errorResponse).catch(() => {});
	} else {
		await interaction.editReply(errorResponse).catch(() => {});
	}
}

async function logHuntDebug(type, context, error) {
	const logger = useHooks.get("logger");
	if (logger) {
		logger.error(`[HUNT_DEBUG] [${type}]: ${context}\nError: ${error?.message || error}`);
	} else {
		console.error(`[HUNT_DEBUG] [${type}]`, { context, error: error?.message || error });
	}
}
