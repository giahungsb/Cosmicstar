const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const { questTypes, makeDailyQuest, canRerollToday } = require("../../utils/questsCore.js");
const { withLocks, userLockKey } = require("../../utils/keyedMutex.js");
const { isSameVnDay, startOfVnDay } = require("../../utils/vnTime.js");
const { weekKey } = require("../../utils/weekly.js");

const questEmoji = "📋"; // Biểu tượng nhiệm vụ
const starCoinEmoji = "✨"; // Biểu tượng Star
const sparkleEmoji = "✨"; // Biểu tượng lấp lánh
const checkEmoji = "✅"; // Biểu tượng đánh dấu
const clockEmoji = "⏰"; // Biểu tượng đồng hồ
const targetEmoji = "🎯"; // Biểu tượng mục tiêu
const giftEmoji = "🎁"; // Biểu tượng quà tặng
const fireEmoji = "🔥"; // Biểu tượng lửa

// Định nghĩa quest (gồm quest xã hội pray/cookie) nằm ở utils/questsCore.js

module.exports.data = {
	name: "quests",
	alias: ["quest", "nhiemvu"],
	description: "Xem và nhận quest hàng ngày để kiếm thêm phần thưởng!",
	type: 1,
	options: [],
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

		// Get or create user quest data
		let userDB = await DataBase.ZiUser.findOne({ userID: userId });
		if (!userDB) {
			return await showUserNotFoundError(interaction);
		}

		// Mốc ngày/tuần thống nhất giờ VN (trước đây toDateString theo
		// giờ máy chủ, lệch với reroll/checklist vốn dùng giờ VN).
		const now = new Date();
		if (!isSameVnDay(userDB.lastQuestReset, now) || !userDB.dailyQuests?.length) {
			userDB = (await resetDailyQuests(DataBase, userId)) || userDB;
		}
		if (weekKey(userDB.lastWeeklyReset) !== weekKey(now) || !userDB.weeklyQuests?.length) {
			userDB = (await resetWeeklyQuests(DataBase, userId, null, userDB)) || userDB;
		}

		// Refresh user data to get both daily and weekly quests
		const finalUserDB = await DataBase.ZiUser.findOne({ userID: userId });

		// Show quest menu
		await showQuestMenu(interaction, finalUserDB, userName);
	} catch (error) {
		console.error("Error in quests command:", error);
		await handleCommandError(interaction, error);
	}
};

// Reset/update/claim/reroll đều qua mutex theo user (keyedMutex) để
// không ghi đè mảng quest cũ: hai luồng song song từng làm mất tiến
// trình hoặc hồi sinh claimed=false cho quest đã nhận thưởng.
async function resetDailyQuests(DataBase, userId, _legacyToday, now = new Date()) {
	return withLocks([userLockKey(userId)], async () => {
		// Kiểm tra lại trong khóa: luồng song song có thể vừa reset xong,
		// reset nữa sẽ xóa tiến trình/claim của bộ quest mới.
		const current = await DataBase.ZiUser.findOne({ userID: userId });
		if (current && isSameVnDay(current.lastQuestReset, now) && current.dailyQuests?.length) return current;
		return resetDailyQuestsLocked(DataBase, userId, now);
	});
}

async function resetDailyQuestsLocked(DataBase, userId, now = new Date()) {
	// Generate 3 random daily quests with varying difficulties
	const availableTypes = Object.keys(questTypes);
	const selectedTypes = [];

	// Pick 3 different quest types
	while (selectedTypes.length < 3) {
		const randomType = availableTypes[Math.floor(Math.random() * availableTypes.length)];
		if (!selectedTypes.includes(randomType)) {
			selectedTypes.push(randomType);
		}
	}

	const difficulties = ["easy", "medium", "hard"];
	const newQuests = selectedTypes.map((type, index) => makeDailyQuest(type, difficulties[index]));

	// Update user with new quests
	const updatedUser = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId },
		{
			$set: {
				dailyQuests: newQuests,
				lastQuestReset: startOfVnDay(now),
			},
		},
		{ new: true, upsert: true },
	);

	return updatedUser;
}

async function resetWeeklyQuests(DataBase, userId, _legacyWeek, userDB = null, now = new Date()) {
	return withLocks([userLockKey(userId)], async () => {
		const current = await DataBase.ZiUser.findOne({ userID: userId });
		if (current && weekKey(current.lastWeeklyReset) === weekKey(now) && current.weeklyQuests?.length) return current;
		return resetWeeklyQuestsLocked(DataBase, userId, current || userDB, now);
	});
}

async function resetWeeklyQuestsLocked(DataBase, userId, userDB = null, now = new Date()) {
	// Weekly quest types with larger targets and better rewards
	const weeklyQuestTypes = {
		hunt_master: {
			name: "Hunt Master",
			description: "Hunt {target} animals this week",
			emoji: "🏹",
			type: "hunt",
			target: 50,
			reward: { star: 5000, xp: 200 },
		},
		pet_caretaker: {
			name: "Pet Caretaker",
			description: "Feed pets {target} times this week",
			emoji: "🍖",
			type: "feed",
			target: 14,
			reward: { star: 3000, xp: 120 },
		},
		gambling_champion: {
			name: "Gambling Champion",
			description: "Win {target} gambling games this week",
			emoji: "🎰",
			type: "gamble",
			target: 15,
			reward: { star: 8000, xp: 300 },
		},
		battle_legend: {
			name: "Battle Legend",
			description: "Win {target} battles this week",
			emoji: "⚔️",
			type: "battle",
			target: 8,
			reward: { star: 10000, xp: 400 },
		},
	};

	// Generate 2 random weekly quests
	const availableTypes = Object.keys(weeklyQuestTypes);
	const selectedTypes = [];

	while (selectedTypes.length < 2) {
		const randomType = availableTypes[Math.floor(Math.random() * availableTypes.length)];
		if (!selectedTypes.includes(randomType)) {
			selectedTypes.push(randomType);
		}
	}

	const newWeeklyQuests = selectedTypes.map((questKey) => {
		const questConfig = weeklyQuestTypes[questKey];

		return {
			id: `${questKey}_weekly_${Date.now()}`,
			type: questConfig.type,
			questType: "weekly",
			name: questConfig.name,
			target: questConfig.target,
			progress: 0,
			reward: questConfig.reward,
			completed: false,
			claimed: false,
			description: questConfig.description.replace("{target}", questConfig.target),
			emoji: questConfig.emoji,
		};
	});

	// Update user with new weekly quests
	const updatedUser = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId },
		{
			$set: {
				weeklyQuests: newWeeklyQuests,
				lastWeeklyReset: now,
			},
		},
		{ new: true, upsert: true },
	);

	return updatedUser;
}

async function showQuestMenu(interaction, userDB, userName) {
	const dailyQuests = userDB.dailyQuests || [];
	const weeklyQuests = userDB.weeklyQuests || [];
	const dailyCompletedCount = dailyQuests.filter((q) => q.completed).length;
	const dailyClaimedCount = dailyQuests.filter((q) => q.claimed).length;
	const weeklyCompletedCount = weeklyQuests.filter((q) => q.completed).length;
	const weeklyClaimedCount = weeklyQuests.filter((q) => q.claimed).length;

	let description = `${sparkleEmoji} **Quest System của ${userName}**\n\n`;
	description += `📅 **Daily:** ${dailyCompletedCount}/3 hoàn thành • ${dailyClaimedCount}/3 đã nhận\n`;
	description += `📆 **Weekly:** ${weeklyCompletedCount}/2 hoàn thành • ${weeklyClaimedCount}/2 đã nhận\n\n`;

	// Show Daily Quests
	description += `📅 **═══ DAILY QUESTS ═══**\n`;
	if (dailyQuests.length === 0) {
		description += `${clockEmoji} **Chưa có quest nào!**\n\n`;
	} else {
		dailyQuests.forEach((quest, index) => {
			const questConfig = questTypes[quest.type];
			const difficultyConfig = questConfig.difficulty[quest.difficulty];
			const progressBar = createProgressBar(quest.progress, quest.target);

			let status =
				quest.claimed ? checkEmoji
				: quest.completed ? giftEmoji
				: targetEmoji;

			description += `${status} **${questConfig.name}** (${difficultyConfig.label})\n`;
			description += `${questConfig.emoji} ${quest.description}\n`;
			description += `📈 ${progressBar} ${quest.progress}/${quest.target}\n`;
			description += `🎁 **Phần thưởng:** ${(quest.reward.star ?? quest.reward.zigold ?? 0).toLocaleString()} ${starCoinEmoji} + ${quest.reward.xp} XP\n`;

			if (quest.claimed) {
				description += `✅ **Đã nhận phần thưởng**\n\n`;
			} else if (quest.completed) {
				description += `🎉 **Hoàn thành! Nhấn Claim để nhận thưởng**\n\n`;
			} else {
				description += `⏳ **Đang thực hiện...**\n\n`;
			}
		});
	}

	// Show Weekly Quests
	description += `📆 **═══ WEEKLY QUESTS ═══**\n`;
	if (weeklyQuests.length === 0) {
		description += `${clockEmoji} **Chưa có quest nào!**\n\n`;
	} else {
		weeklyQuests.forEach((quest, index) => {
			const progressBar = createProgressBar(quest.progress, quest.target);

			let status =
				quest.claimed ? checkEmoji
				: quest.completed ? giftEmoji
				: targetEmoji;

			description += `${status} **${quest.name}** ${fireEmoji}\n`;
			description += `${quest.emoji} ${quest.description}\n`;
			description += `📈 ${progressBar} ${quest.progress}/${quest.target}\n`;
			description += `🎁 **Phần thưởng:** ${(quest.reward.star ?? quest.reward.zigold ?? 0).toLocaleString()} ${starCoinEmoji} + ${quest.reward.xp} XP\n`;

			if (quest.claimed) {
				description += `✅ **Đã nhận phần thưởng**\n\n`;
			} else if (quest.completed) {
				description += `🎉 **Hoàn thành! Nhấn Claim để nhận thưởng**\n\n`;
			} else {
				description += `⏳ **Đang thực hiện...**\n\n`;
			}
		});
	}

	const embed = new EmbedBuilder()
		.setTitle(`${questEmoji} Quest System ${sparkleEmoji}`)
		.setColor("#4ECDC4")
		.setDescription(description)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({
			text: "Quest ngày đổi được 1 lần/ngày bằng nút Đổi • Hoàn thành để nhận phần thưởng!",
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	// Nút nhận thưởng quest đã hoàn thành + nút đổi quest ngày chưa xong
	// (đổi 1 lần/ngày, chỉ hiện khi còn lượt đổi hôm nay).
	const claimableDailyQuests = dailyQuests.filter((q) => q.completed && !q.claimed);
	const claimableWeeklyQuests = weeklyQuests.filter((q) => q.completed && !q.claimed);
	const rerollableQuests = canRerollToday(userDB) ? dailyQuests.filter((q) => !q.completed && !q.claimed) : [];
	const components = [];

	if (claimableDailyQuests.length > 0) {
		const dailyRow = new ActionRowBuilder();
		claimableDailyQuests.slice(0, 5).forEach((quest) => {
			const questConfig = questTypes[quest.type];
			dailyRow.addComponents(
				new ButtonBuilder()
					.setCustomId(`claim_quest:${interaction.user.id}:${quest.id}`)
					.setLabel(`Daily: ${questConfig?.name || quest.type}`.slice(0, 80))
					.setStyle(ButtonStyle.Success)
					.setEmoji(giftEmoji),
			);
		});
		components.push(dailyRow);
	}

	if (claimableWeeklyQuests.length > 0 && components.length < 5) {
		const weeklyRow = new ActionRowBuilder();
		claimableWeeklyQuests.slice(0, 5).forEach((quest) => {
			weeklyRow.addComponents(
				new ButtonBuilder()
					.setCustomId(`claim_quest:${interaction.user.id}:${quest.id}`)
					.setLabel(`Weekly: ${quest.name}`.slice(0, 80))
					.setStyle(ButtonStyle.Primary)
					.setEmoji(fireEmoji),
			);
		});
		components.push(weeklyRow);
	}

	if (rerollableQuests.length > 0 && components.length < 5) {
		const rerollRow = new ActionRowBuilder();
		rerollableQuests.slice(0, 5).forEach((quest) => {
			const questConfig = questTypes[quest.type];
			rerollRow.addComponents(
				new ButtonBuilder()
					.setCustomId(`B_rerollQuest:${interaction.user.id}:${quest.id}`)
					.setLabel(`Đổi: ${questConfig?.name || quest.type}`.slice(0, 80))
					.setStyle(ButtonStyle.Secondary)
					.setEmoji("🔄"),
			);
		});
		components.push(rerollRow);
	}

	await interaction.reply(components.length ? { embeds: [embed], components } : { embeds: [embed] });
}

function createProgressBar(current, max) {
	const percentage = Math.min(current / max, 1);
	const filled = Math.floor(percentage * 10);
	const empty = 10 - filled;

	return "█".repeat(filled) + "░".repeat(empty);
}

// Helper function to update quest progress (called from other commands)
async function updateQuestProgress(DataBase, userId, questType, amount = 1, now = new Date()) {
	return withLocks([userLockKey(userId)], () => updateQuestProgressLocked(DataBase, userId, questType, amount, now));
}

async function updateQuestProgressLocked(DataBase, userId, questType, amount = 1, now = new Date()) {
	try {
		let user = await DataBase.ZiUser.findOne({ userID: userId });
		if (!user) return;
		const add = Math.max(0, Math.floor(Number(amount) || 0));
		if (!add) return;

		// Tự khởi tạo/reset daily+weekly theo ngày VN TRƯỚC khi cộng:
		// trước đây người chưa mở /quests hôm nay (hoặc quest đã qua
		// ngày/tuần) bị mất tiến trình lặng lẽ. Đang giữ mutex theo
		// user nên gọi bản Locked, không lồng withLocks cùng khóa.
		if (!isSameVnDay(user.lastQuestReset, now) || !user.dailyQuests?.length) {
			user = (await resetDailyQuestsLocked(DataBase, userId, now)) || user;
		}
		if (weekKey(user.lastWeeklyReset) !== weekKey(now) || !user.weeklyQuests?.length) {
			user = (await resetWeeklyQuestsLocked(DataBase, userId, user, now)) || user;
		}
		// Reset ghi trượt (user vẫn là bản cũ) thì đọc lại một lần.
		if (!isSameVnDay(user.lastQuestReset, now) || weekKey(user.lastWeeklyReset) !== weekKey(now)) {
			user = (await DataBase.ZiUser.findOne({ userID: userId })) || user;
		}

		const applyProgress = (quests) => {
			let changed = false;
			const updated = (Array.isArray(quests) ? quests : []).map((quest) => {
				if (quest.type === questType && !quest.completed) {
					const target = Math.max(1, Math.floor(Number(quest.target) || 1));
					quest.progress = Math.min((Number(quest.progress) || 0) + add, target);
					if (quest.progress >= target) quest.completed = true;
					changed = true;
				}
				return quest;
			});
			return { updated, changed };
		};

		const updateFields = {};
		if (isSameVnDay(user.lastQuestReset, now)) {
			const daily = applyProgress(user.dailyQuests);
			if (daily.changed) updateFields.dailyQuests = daily.updated;
		}
		if (weekKey(user.lastWeeklyReset) === weekKey(now)) {
			const weekly = applyProgress(user.weeklyQuests);
			if (weekly.changed) updateFields.weeklyQuests = weekly.updated;
		}
		if (Object.keys(updateFields).length > 0) {
			await DataBase.ZiUser.updateOne({ userID: userId }, { $set: updateFields });
		}
	} catch (error) {
		console.error("Error updating quest progress:", error);
	}
}

async function showUserNotFoundError(interaction) {
	const embed = new EmbedBuilder()
		.setTitle("❌ Người dùng không tìm thấy")
		.setColor("#FF4757")
		.setDescription("Không tìm thấy dữ liệu của bạn trong hệ thống. Hãy sử dụng một số lệnh khác trước!");
	await interaction.reply({ embeds: [embed], ephemeral: true });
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
	console.error("Quests command error:", error);
	const errorEmbed = new EmbedBuilder()
		.setTitle("❌ Lỗi")
		.setColor("#FF0000")
		.setDescription("Có lỗi xảy ra khi xem quest. Vui lòng thử lại!");

	if (interaction.replied || interaction.deferred) {
		return await interaction.editReply({ embeds: [errorEmbed] });
	} else {
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
}

// Export the helper function for use in other commands
module.exports.updateQuestProgress = updateQuestProgress;
module.exports.resetDailyQuests = resetDailyQuests;
module.exports.resetWeeklyQuests = resetWeeklyQuests;
module.exports.questTypes = questTypes;
