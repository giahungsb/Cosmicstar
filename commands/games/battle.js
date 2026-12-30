const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const { updateQuestProgress } = require("./quests");
const { progressBar, fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { simulateBattle, resolveTeam } = require("../../utils/battleTeam.js");
const { weaponLabel } = require("../../utils/weapons.js");

const BATTLE_COOLDOWN = 25 * 1000; // 25 giây
const BATTLE_ENTRY_COST = 150; // Chi phí Star để tham gia chiến đấu

const battleEmoji = "⚔️"; // Biểu tượng chiến đấu
const starCoinEmoji = "✨"; // Biểu tượng Star
const sparkleEmoji = "✨"; // Biểu tượng lấp lánh
const gemEmoji = "💎"; // Biểu tượng đá quý
const crownEmoji = "👑"; // Biểu tượng vương miện
const starEmoji = "⭐"; // Biểu tượng ngôi sao
const rocketEmoji = "🚀"; // Biểu tượng tên lửa
const shieldEmoji = "🛡️"; // Biểu tượng khiên
const swordEmoji = "⚔️"; // Biểu tượng kiếm

module.exports.data = {
	name: "battle",
	description: "Chiến đấu với animals của bạn để kiếm Star và XP!",
	type: 1,
	options: [
		{
			type: 6,
			name: "opponent",
			description: "Challenge một user khác",
			required: false,
		},
	],
	integration_types: [0, 1], // Ứng dụng máy chủ + Ứng dụng người dùng
	contexts: [0, 1, 2], // Máy chủ + Tin nhắn riêng + Kênh riêng tư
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

		// Kiểm tra xem cơ sở dữ liệu và các hàm được khởi tạo đúng cách
		if (!DataBase || !DataBase.ZiUser || !ZiRank) {
			return await handleInitializationError(interaction, !DataBase);
		}

		const opponent = interaction.options?.getUser("opponent");

		if (opponent) {
			// Chiến đấu Người với Người
			return await initiatePvPBattle(interaction, opponent, DataBase, ZiRank);
		} else {
			// Chiến đấu Người với Máy (chống lại AI)
			return await initiatePvEBattle(interaction, DataBase, ZiRank);
		}
	} catch (error) {
		console.error("Error in battle command:", error);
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

	return await interaction.reply({ embeds: [errorEmbed], flags: 64 });
}

async function initiatePvPBattle(interaction, opponent, DataBase, ZiRank) {
	// Check if challenging self
	if (opponent.id === interaction.user.id) {
		return await showCannotChallengeSelf(interaction);
	}

	// Check if opponent is bot
	if (opponent.bot) {
		return await showCannotChallengeBot(interaction);
	}

	// Get both users' data
	const [challengerData, opponentData] = await Promise.all([
		DataBase.ZiUser.findOne({ userID: interaction.user.id }),
		DataBase.ZiUser.findOne({ userID: opponent.id }),
	]);

	// Đội vào trận phải có ít nhất 1 loài thường còn sở hữu: chỉ có thú
	// seasonal/loài cũ không còn trong data thì resolveTeam trả đội rỗng,
	// không được vào trận (trước đây hasValidTeam đếm cả seasonal nên
	// đội rỗng vẫn bị trừ phí).
	if (!challengerData || resolveTeam(challengerData).team.length === 0) {
		return await showNoAnimalsError(interaction, true);
	}

	if (!opponentData || resolveTeam(opponentData).team.length === 0) {
		return await showOpponentNoAnimalsError(interaction, opponent);
	}

	// Show PvP challenge
	await showPvPChallenge(interaction, opponent, challengerData, opponentData);
}

async function initiatePvEBattle(interaction, DataBase, ZiRank) {
	const userId = interaction.user.id;
	const now = new Date();

	// Get user data
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });

	// Check cooldown
	const cooldownCheck = checkBattleCooldown(userDB, now);
	if (cooldownCheck.onCooldown) {
		return await showCooldownMessage(interaction, cooldownCheck);
	}

	// Check if user has a non-empty battle team (seasonal-only = rỗng)
	if (!userDB || resolveTeam(userDB).team.length === 0) {
		return await showNoAnimalsError(interaction, false);
	}

	// Check if user has enough Star
	if (!userDB || (userDB.coin || 0) < BATTLE_ENTRY_COST) {
		return await showInsufficientFunds(interaction, BATTLE_ENTRY_COST, userDB?.coin || 0);
	}

	// Simulate PvE battle (đợt 4: đội tự chọn nếu hợp lệ + vũ khí + đối
	// thủ ghép xứng tầm — xem utils/battleTeam.js)
	const battleResult = simulateBattle(userDB);

	// Update user data. Update trượt (cooldown/số dư đổi do lệnh song
	// song) thì không hiện kết quả thắng/thua như đã trừ phí/thưởng.
	const updated = await updateUserBattle(DataBase, userId, now, battleResult, ZiRank, userDB);
	if (!updated) {
		const fresh = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
		const freshCooldown = checkBattleCooldown(fresh, new Date());
		if (freshCooldown.onCooldown) return await showCooldownMessage(interaction, freshCooldown);
		if (fresh && Number(fresh.coin || 0) < BATTLE_ENTRY_COST) {
			return await showInsufficientFunds(interaction, BATTLE_ENTRY_COST, Number(fresh.coin || 0));
		}
		return await handleCommandError(interaction, new Error("Battle update missed"));
	}

	// Show battle result (tiền đã chốt; hiện lỗi chỉ ghi log)
	await showBattleResult(interaction, battleResult, userDB).catch((error) =>
		console.error("Battle result display error:", error),
	);
}

function checkBattleCooldown(userDB, now) {
	if (!userDB?.lastBattle) {
		return { onCooldown: false };
	}

	const lastBattle = new Date(userDB.lastBattle);
	const timeDiff = now.getTime() - lastBattle.getTime();

	if (timeDiff < BATTLE_COOLDOWN) {
		const timeLeft = BATTLE_COOLDOWN - timeDiff;
		const secondsLeft = Math.ceil(timeLeft / 1000);

		return {
			onCooldown: true,
			timeLeft: { seconds: secondsLeft },
			totalTimeLeft: timeLeft,
		};
	}

	return { onCooldown: false };
}

async function showCooldownMessage(interaction, cooldownCheck) {
	const { seconds } = cooldownCheck.timeLeft;

	const cooldownEmbed = new EmbedBuilder()
		.setTitle(`⏰ ${battleEmoji} Battle Cooldown ${sparkleEmoji}`)
		.setColor("#FF6B9D")
		.setDescription(`**${sparkleEmoji} Bạn đã battle gần đây!**\n\n🎯 Animals của bạn đang nghỉ ngơi ${gemEmoji}`)
		.addFields({
			name: `⏳ ${sparkleEmoji} Thời gian còn lại`,
			value: `\`\`\`${seconds} giây\`\`\``,
			inline: true,
		})
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({
			text: `${battleEmoji} Hãy chuẩn bị chiến thuật cho battle tiếp theo! • Cosmicstar Battle System`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.reply({ embeds: [cooldownEmbed], flags: 64 });
}

async function showNoAnimalsError(interaction, isChallenger) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`❌ ${gemEmoji} Không có animals!`)
		.setColor("#FF4757")
		.setDescription(
			`**${sparkleEmoji} ${isChallenger ? "Bạn" : "Bạn"} cần ít nhất 1 animal để battle!**\n\n🏹 Sử dụng \`/hunt\` để bắt animals trước!\n${rocketEmoji} Hãy tạo đội hình mạnh mẽ!`,
		)
		.setFooter({
			text: `${battleEmoji} Hunt animals để bắt đầu battle! • Cosmicstar Battle System`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.reply({ embeds: [errorEmbed], flags: 64 });
}

async function showOpponentNoAnimalsError(interaction, opponent) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`❌ ${gemEmoji} Đối thủ không có animals!`)
		.setColor("#FF4757")
		.setDescription(
			`**${sparkleEmoji} ${opponent.username} chưa có animals để battle!**\n\n🏹 Họ cần hunt animals trước!\n${rocketEmoji} Hãy challenge người khác hoặc battle PvE!`,
		)
		.setFooter({
			text: `${battleEmoji} Tìm đối thủ xứng tầm khác! • Cosmicstar Battle System`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.reply({ embeds: [errorEmbed], flags: 64 });
}

async function showCannotChallengeSelf(interaction) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`❌ ${gemEmoji} Không thể tự battle!`)
		.setColor("#FF4757")
		.setDescription(
			`**${sparkleEmoji} Bạn không thể challenge chính mình!**\n\n${battleEmoji} Sử dụng \`\`\`text\n/battle\n\`\`\` không có opponent để battle PvE!\n${rocketEmoji} Hoặc tag một user khác để challenge!`,
		)
		.setFooter({
			text: `${battleEmoji} Hãy tìm đối thủ xứng tầm! • Cosmicstar Battle System`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.reply({ embeds: [errorEmbed], flags: 64 });
}

async function showCannotChallengeBot(interaction) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`❌ ${gemEmoji} Không thể challenge bot!`)
		.setColor("#FF4757")
		.setDescription(
			`**${sparkleEmoji} Bạn không thể challenge bot!**\n\n${battleEmoji} Sử dụng \`\`\`text\n/battle\n\`\`\` để battle PvE!\n${rocketEmoji} Hoặc challenge một user thật!`,
		)
		.setFooter({
			text: `${battleEmoji} Hãy challenge đối thủ là con người! • Cosmicstar Battle System`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.reply({ embeds: [errorEmbed], flags: 64 });
}

async function showInsufficientFunds(interaction, battleCost, userCoin) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`❌ ${gemEmoji} Không đủ Star!`)
		.setColor("#FF4757")
		.setDescription(
			`**Oops!** ${sparkleEmoji} Bạn cần **${battleCost.toLocaleString()}** ${starCoinEmoji} Star để battle!\n\n💰 **Số dư hiện tại:** ${userCoin.toLocaleString()} ${starCoinEmoji}\n\n🔄 Hãy claim daily hoặc hunt để kiếm thêm Star!`,
		)
		.setFooter({
			text: `${battleEmoji} Sử dụng /daily để nhận Star miễn phí!`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.reply({ embeds: [errorEmbed], flags: 64 });
}

async function updateUserBattle(DataBase, userId, now, battleResult, ZiRank, oldUserData) {
	try {
		// Update user data (có điều kiện số dư + cooldown chống spam hai lệnh song song;
		// không ghi đè tên người dùng thành ID như bản gốc)
		const battleFilter = { userID: userId, coin: { $gte: battleResult.battleCost } };
		battleFilter.$or = [
			{ lastBattle: { $lte: new Date(now.getTime() - BATTLE_COOLDOWN) } },
			{ lastBattle: null },
			{ lastBattle: { $exists: false } },
		];
		const battleUpdate = await DataBase.ZiUser.findOneAndUpdate(
			battleFilter,
			{
				$set: {
					lastBattle: now,
				},
				$inc: {
					coin: battleResult.starReward - battleResult.battleCost,
					[`battleStats.${battleResult.victory ? "wins" : "losses"}`]: 1,
					"battleStats.total": 1,
				},
				$setOnInsert: {
					level: 1,
					xp: 1,
					volume: 100,
					color: "Random",
				},
			},
			{ new: true },
		);
		if (!battleUpdate) return false; // cooldown/số dư đã thay đổi do lệnh song song

		// Tiền/cooldown đã chốt ở update trên: quest/XP lỗi sau commit
		// chỉ ghi log, không được biến trận đã ghi thành "update trượt".
		if (battleResult.victory) {
			await updateQuestProgress(DataBase, userId, "battle", 1).catch((error) =>
				console.error("Battle quest error:", error),
			);
		}
		await ZiRank.execute({
			user: { id: userId },
			XpADD: battleResult.xpReward,
			CoinADD: 0,
		}).catch((error) => console.error("Battle XP error:", error));
		return true;
	} catch (error) {
		console.error("Database update error:", error);
		return false;
	}
}

async function showBattleResult(interaction, battleResult, userDB) {
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const victory = battleResult.victory;

	const totalPower = battleResult.userPower + battleResult.aiPower || 1;
	const powerBar = progressBar(battleResult.userPower, totalPower, 14);
	const teamText = (team) =>
		team
			.slice(0, 5)
			.map((animal) => `${animal.emoji} **${animal.displayName || animal.name}**${animal.count > 1 ? ` ×${animal.count}` : ""}`)
			.join("\n") || "—";

	const battleStats = userDB.battleStats || { wins: 0, losses: 0, total: 0 };
	const wins = battleStats.wins + (victory ? 1 : 0);
	const losses = battleStats.losses + (victory ? 0 : 1);
	const winRate = wins + losses > 0 ? Math.round((wins / (wins + losses)) * 100) : 0;
	const netSao = battleResult.starReward - battleResult.battleCost;

	const embed = new EmbedBuilder()
		.setTitle(victory ? `⚔️ CHIẾN THẮNG! 🎉` : `⚔️ Thua rồi... 💔`)
		.setColor(victory ? "#2ECC71" : "#E74C3C")
		.setDescription(
			`**${userName}** ${victory ? "và đội thú đã thắng vang dội dưới bầu trời sao!" : "và đội thú đã chiến đấu hết mình, hẹn trận sau!"}\n` +
				`⚔️ Sức mạnh: **${fmt(battleResult.userPower)}** ${powerBar} **${fmt(battleResult.aiPower)}** 🛡️`,
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.addFields(
			{
				name: `🐾 Đội của bạn (${battleResult.teamSource === "chosen" ? "tự chọn" : "tự xếp mạnh nhất"})`,
				value: teamText(battleResult.userTeam) + (battleResult.weapon ? `\n🗡️ ${weaponLabel(battleResult.weapon)}` : ""),
				inline: true,
			},
			{
				name: "👾 Đội đối thủ (ghép xứng tầm)",
				value: teamText(battleResult.aiTeam),
				inline: true,
			},
			{
				name: "🎁 Phần thưởng",
				value: `✨ Star \`${netSao >= 0 ? "+" : ""}${fmt(netSao)}\` (phí vào trận -${fmt(battleResult.battleCost)})\n⭐ XP \`+${fmt(battleResult.xpReward)}\``,
				inline: false,
			},
			{
				name: "🏆 Thành tích",
				value: `Thắng **${fmt(wins)}** · Thua **${fmt(losses)}** · Tỉ lệ thắng **${winRate}%** ${progressBar(wins, wins + losses)}`,
				inline: false,
			},
		)
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();

	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId(`B_battleAgain:${interaction.user.id}`).setLabel("Đánh tiếp").setStyle(ButtonStyle.Success).setEmoji("⚔️"),
		new ButtonBuilder().setCustomId(`B_viewTeam:${interaction.user.id}`).setLabel("Vườn thú").setStyle(ButtonStyle.Secondary).setEmoji("🦁"),
		new ButtonBuilder().setCustomId(`B_huntMore:${interaction.user.id}`).setLabel("Đi săn").setStyle(ButtonStyle.Primary).setEmoji("🏹"),
	);

	await interaction.reply({ embeds: [embed], components: [row] });
}

async function showPvPChallenge(interaction, opponent, challengerData, opponentData) {
	// For now, just show that PvP is coming soon
	const pvpEmbed = new EmbedBuilder()
		.setTitle(`${battleEmoji} ${gemEmoji} PvP Challenge`)
		.setColor("#9B59B6")
		.setDescription(
			`**${sparkleEmoji} PvP battles đang được phát triển!**\n\n🚧 **Coming Soon:**\n• Player vs Player battles\n• Tournament system\n• Betting system\n• Guild wars\n\n${battleEmoji} Hiện tại hãy sử dụng \`/battle\` để battle PvE!`,
		)
		.setFooter({
			text: `${sparkleEmoji} PvP system sẽ có trong update tiếp theo! • Cosmicstar Battle System`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.reply({ embeds: [pvpEmbed], flags: 64 });
}

async function handleCommandError(interaction, error) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`❌ ${gemEmoji} Lỗi hệ thống`)
		.setColor("#FF4757")
		.setDescription(
			`**Oops!** ${sparkleEmoji} Đã xảy ra lỗi khi battle.\n\n🔄 **Vui lòng thử lại sau** hoặc liên hệ admin nếu vấn đề vẫn tiếp tục!\n\n${rocketEmoji} *Chúng tôi đang làm việc để khắc phục sự cố.*`,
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

	const errorResponse = { embeds: [errorEmbed], flags: 64 };

	if (interaction.replied || interaction.deferred) {
		await interaction.followUp(errorResponse).catch(() => {});
	} else {
		await interaction.reply(errorResponse).catch(() => {});
	}
}
