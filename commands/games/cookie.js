const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const { updateQuestProgress } = require("./quests.js");

const cookieEmoji = "🍪"; // Biểu tượng cookie
const zigoldEmoji = "✨"; // Biểu tượng Star
const heartEmoji = "💖"; // Biểu tượng trái tim
const sparkleEmoji = "✨"; // Biểu tượng lấp lánh
const giftEmoji = "🎁"; // Biểu tượng quà tặng
const starEmoji = "⭐"; // Biểu tượng ngôi sao

const COOKIE_COOLDOWN = 5 * 60 * 1000; // Cosmicstar: 5 phút (bản gốc 10 giây = farm ~1800 Star/giờ)
const COOKIE_ZIGOLD_REWARD = 5; // Phần thưởng Star cho việc tặng cookie
const COOKIE_XP_REWARD = 2; // Phần thưởng XP cho việc tặng cookie
const SPECIAL_COOKIE_CHANCE = 0.05; // 5% cơ hội cho cookie đặc biệt

// Tin nhắn cookie thú vị
const COOKIE_MESSAGES = [
	"đã tặng bạn một chiếc cookie ngọt ngào!",
	"đã gửi cho bạn một cookie ấm áp!",
	"đã chia sẻ cookie yêu thích với bạn!",
	"đã làm cookie đặc biệt dành cho bạn!",
	"đã nướng cookie tươi cho bạn!",
	"đã tặng bạn cookie may mắn!",
	"đã gửi cookie tình bạn cho bạn!",
];

const SPECIAL_COOKIE_MESSAGES = [
	"đã tặng bạn một chiếc ✨GOLDEN COOKIE✨ hiếm có!",
	"đã làm ra một 🌟MAGIC COOKIE🌟 đặc biệt cho bạn!",
	"đã nướng một 🎯LUCKY COOKIE🎯 tuyệt vời cho bạn!",
	"đã tạo ra một 💎DIAMOND COOKIE💎 quý hiếm cho bạn!",
];

module.exports.data = {
	name: "cookie",
	description: "Tặng cookie ngọt ngào cho bạn bè và nhận phần thưởng!",
	type: 1,
	options: [
		{
			type: 6,
			name: "user",
			description: "Người bạn muốn tặng cookie",
			required: false,
		},
	],
	integration_types: [0, 1], // Ứng dụng máy chủ + Ứng dụng người dùng
	contexts: [0, 1, 2], // Máy chủ + Tin nhắn riêng + Kênh riêng tư
	dm_permission: true,
	nsfw: false,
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
	try {
		const ZiRank = useHooks.get("functions").get("ZiRank");
		const DataBase = useHooks.get("db");

		// Kiểm tra xem cơ sở dữ liệu và các hàm được khởi tạo đúng cách
		if (!DataBase || !DataBase.ZiUser || !ZiRank) {
			return await handleInitializationError(interaction, !DataBase);
		}

		const targetUser = interaction.options.getUser("user");

		if (targetUser) {
			// Tặng cookie cho người dùng khác
			await giveCookie(interaction, targetUser, DataBase, ZiRank);
		} else {
			// Hiển thị thống kê cookie
			await showCookieStats(interaction, DataBase);
		}
	} catch (error) {
		console.error("Error in cookie command:", error);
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

	return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
}

async function giveCookie(interaction, targetUser, DataBase, ZiRank) {
	const userId = interaction.user.id;
	const targetId = targetUser.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;
	const targetName = targetUser.member?.displayName ?? targetUser.globalName ?? targetUser.username;
	const now = new Date();

	// Check if trying to give cookie to self
	if (userId === targetId) {
		const selfErrorEmbed = new EmbedBuilder()
			.setTitle(`${cookieEmoji} Không thể tự tặng cookie!`)
			.setColor("#FF6B9D")
			.setDescription(
				`**${userName}**, bạn không thể tự tặng cookie cho chính mình!\n\n${heartEmoji} Hãy chia sẻ cookie với bạn bè nhé!`,
			)
			.setFooter({
				text: "Cookie được tạo ra để chia sẻ tình yêu thương!",
				iconURL: interaction.client.user.displayAvatarURL(),
			});
		return await interaction.reply({ embeds: [selfErrorEmbed], ephemeral: true });
	}

	// Check if target is a bot
	if (targetUser.bot) {
		const botErrorEmbed = new EmbedBuilder()
			.setTitle(`${cookieEmoji} Bot không cần cookie!`)
			.setColor("#FF6B9D")
			.setDescription(`**${userName}**, bot không thể ăn cookie!\n\n🤖 Hãy tặng cookie cho con người thật nhé!`)
			.setFooter({
				text: "Bot chỉ cần điện năng thôi!",
				iconURL: interaction.client.user.displayAvatarURL(),
			});
		return await interaction.reply({ embeds: [botErrorEmbed], ephemeral: true });
	}

	// Cookie ID chứa đủ giver/receiver ID để nút cảm ơn nhận diện đúng
	// người (trước đây chỉ hậu tố 10 số, trùng hậu tố là cảm ơn nhầm).
	const cookieId = `${now.getTime()}_${userId}_${targetId}`;
	const cooldownThreshold = new Date(now.getTime() - COOKIE_COOLDOWN);

	// Determine if special cookie
	const isSpecialCookie = Math.random() < SPECIAL_COOKIE_CHANCE;
	const zigoldBonus = isSpecialCookie ? COOKIE_ZIGOLD_REWARD * 3 : COOKIE_ZIGOLD_REWARD;
	const xpBonus = isSpecialCookie ? COOKIE_XP_REWARD * 2 : COOKIE_XP_REWARD;

	// Đảm bảo hồ sơ người tặng tồn tại TRƯỚC (upsert theo userID thuần).
	// Không upsert ở bước claim cooldown bên dưới: khi đang cooldown,
	// điều kiện lastCookie không khớp nên upsert sẽ tạo document trùng
	// cùng userID và cộng Star/cookie vào hồ sơ trùng đó.
	await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId },
		{
			$setOnInsert: {
				userID: userId,
				name: userName,
				xp: 1,
				level: 1,
				cookiesGiven: 0,
				cookiesReceived: 0,
			},
		},
		{ upsert: true, new: true },
	);
	const giverBefore = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
	const previousLastCookie = giverBefore?.lastCookie || null;

	// Claim cooldown nguyên tử nhưng CHƯA thưởng Star: thưởng chỉ cộng
	// sau khi giao cho receiver thành công, lỗi giữa chừng thì hoàn
	// cooldown/cookiesGiven để tặng lại được.
	const updateResult = await DataBase.ZiUser.findOneAndUpdate(
		{
			userID: userId,
			$or: [
				{ lastCookie: { $lt: cooldownThreshold } },
				{ lastCookie: null },
				{ lastCookie: { $exists: false } },
			],
		},
		{
			$inc: { cookiesGiven: 1 },
			$set: { lastCookie: now },
		},
		{ new: true },
	);

	if (!updateResult) {
		const userDB = await DataBase.ZiUser.findOne({ userID: userId }).catch(() => null);
		const lastMs = userDB?.lastCookie ? new Date(userDB.lastCookie).getTime() : NaN;
		const timeLeft = Number.isFinite(lastMs) ? COOKIE_COOLDOWN - (now.getTime() - lastMs) : NaN;
		if (!Number.isFinite(timeLeft) || timeLeft <= 0) {
			// lastCookie hỏng/thiếu hoặc update trượt backend: không hiện
			// "đợi NaN giây", báo thử lại.
			return await interaction.reply({
				content: "🍪 Giao dịch cookie chưa ghi được, bạn thử lại sau vài giây nha!",
				ephemeral: true,
			});
		}
		const secondsLeft = Math.max(1, Math.ceil(timeLeft / 1000));
		const cooldownEmbed = new EmbedBuilder()
			.setTitle(`⏰ ${cookieEmoji} Cookie Cooldown`)
			.setColor("#FF6B9D")
			.setDescription(
				`**${userName}**, bạn đã tặng cookie gần đây!\n\n🕐 Hãy đợi **${secondsLeft} giây** để tặng cookie tiếp theo.`,
			)
			.setFooter({
				text: "Làm cookie cần thời gian!",
				iconURL: interaction.client.user.displayAvatarURL(),
			});
		return await interaction.reply({ embeds: [cooldownEmbed], ephemeral: true });
	}

	const rollbackGiverClaim = async () => {
		await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId, lastCookie: now },
			{ $inc: { cookiesGiven: -1 }, $set: { lastCookie: previousLastCookie } },
			{ new: true },
		).catch(() => null);
	};

	// Giao cho receiver trước, kiểm kết quả thật.
	let receiverResult = null;
	try {
		receiverResult = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: targetId },
			{
				$inc: { cookiesReceived: 1 },
				$setOnInsert: {
					userID: targetId,
					name: targetName,
					xp: 1,
					level: 1,
					coin: 0,
					cookiesGiven: 0,
				},
			},
			{ upsert: true, new: true },
		);
	} catch (error) {
		console.error("Cookie receiver update error:", error);
	}
	if (!receiverResult) {
		await rollbackGiverClaim();
		return await interaction.reply({
			content: "🍪 Chưa giao được cookie cho bạn ấy nên chưa trừ cooldown/thưởng gì đâu — thử lại sau nha!",
			ephemeral: true,
		});
	}

	// Receiver đã nhận mới cộng thưởng Star cho giver, kiểm kết quả.
	let rewardResult = null;
	try {
		rewardResult = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId },
			{ $inc: { coin: zigoldBonus } },
			{ new: true },
		);
	} catch (error) {
		console.error("Cookie giver reward error:", error);
	}
	if (!rewardResult) {
		// Hoàn cả hai phía để tặng lại từ đầu, không mất thưởng/cooldown oan.
		await DataBase.ZiUser.findOneAndUpdate(
			{ userID: targetId },
			{ $inc: { cookiesReceived: -1 } },
			{ new: true },
		).catch(() => null);
		await rollbackGiverClaim();
		return await interaction.reply({
			content: "🍪 Giao dịch cookie chưa ghi xong nên đã hoàn lại hết — thử lại sau nha!",
			ephemeral: true,
		});
	}

	// XP/quest sau commit: lỗi chỉ ghi log, không phá kết quả đã giao.
	await ZiRank.execute({
		user: interaction.user,
		XpADD: xpBonus,
		CoinADD: 0,
	}).catch((error) => console.error("Cookie XP error:", error));
	await updateQuestProgress(DataBase, userId, "cookie", 1).catch((error) =>
		console.error("Cookie quest error:", error),
	);

	// Choose random message
	const messages = isSpecialCookie ? SPECIAL_COOKIE_MESSAGES : COOKIE_MESSAGES;
	const randomMessage = messages[Math.floor(Math.random() * messages.length)];

	// Create success embed
	const cookieEmbed = new EmbedBuilder()
		.setTitle(`${cookieEmoji} ${isSpecialCookie ? "✨ Special Cookie! ✨" : "Cookie Delivered!"} ${giftEmoji}`)
		.setColor(isSpecialCookie ? "#FFD700" : "#8B4513")
		.setDescription(`**${userName}** ${randomMessage}\n\n${targetUser} ${heartEmoji}`)
		.addFields(
			{
				name: `${giftEmoji} Giver Rewards`,
				value: `${zigoldEmoji} **+${zigoldBonus}** Star\n${starEmoji} **+${xpBonus}** XP`,
				inline: true,
			},
			{
				name: `${cookieEmoji} Cookie Count`,
				value: `**Given:** ${updateResult.cookiesGiven}\n**Received:** ${updateResult.cookiesReceived || 0}`,
				inline: true,
			},
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({
			text: `${isSpecialCookie ? "🌟 Special cookie bonus!" : "💖 Spread the love with cookies!"} • ID:${cookieId} • Cosmicstar`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	if (isSpecialCookie) {
		cookieEmbed.setImage("https://media.giphy.com/media/3o7aD2saalBwwftBIY/giphy.gif"); // Optional: cookie gif
	}

	// Create button for receiver to thank (only for receiver)
	const thankButton = new ButtonBuilder().setCustomId(`thank_cookie:${userId}:${targetId}:${cookieId}`).setLabel("🙏 Cảm ơn!").setStyle(ButtonStyle.Primary);

	const actionRow = new ActionRowBuilder().addComponents(thankButton);

	// Send public cookie message WITH button in guild
	await interaction.reply({
		embeds: [cookieEmbed],
		components: [actionRow],
	});

	// Try to send DM to receiver with thanks button
	try {
		const dmEmbed = new EmbedBuilder()
			.setTitle(`${cookieEmoji} Bạn nhận được cookie! ${giftEmoji}`)
			.setColor("#8B4513")
			.setDescription(`**${userName}** ${randomMessage}`)
			.addFields(
				{
					name: `${sparkleEmoji} Cookie Message`,
					value: `"${heartEmoji} Enjoy your delicious cookie! ${heartEmoji}"`,
					inline: false,
				},
				{
					name: `${giftEmoji} Làm gì tiếp theo?`,
					value: `Hãy thưởng thức cookie ngon lành của bạn! ${heartEmoji}`,
					inline: false,
				},
			)
			.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
			.setFooter({
				text: `ID:${cookieId} • Cosmicstar Cookie Delivery Service`,
				iconURL: interaction.client.user.displayAvatarURL(),
			})
			.setTimestamp();

		await targetUser.send({
			embeds: [dmEmbed],
			// Removed components (button) from DM as requested
		});
		console.log(`Successfully sent cookie notification DM to ${targetUser.username}`);
	} catch (dmError) {
		console.log(`Could not DM cookie notification to ${targetUser.username}: ${dmError.message}`);
		console.log(`Note: ${targetUser.username} won't be able to thank for this cookie as DMs are disabled`);
	}
}

async function showCookieStats(interaction, DataBase) {
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;

	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	const cookiesGiven = userDB?.cookiesGiven || 0;
	const cookiesReceived = userDB?.cookiesReceived || 0;
	const totalCookies = cookiesGiven + cookiesReceived;

	// Calculate cookie rank
	let cookieRank = "🥉 Cookie Newbie";
	let rankDescription = "Bạn mới bắt đầu hành trình cookie!";

	if (totalCookies >= 100) {
		cookieRank = "🏆 Cookie Master";
		rankDescription = "Bạn là bậc thầy về cookie!";
	} else if (totalCookies >= 50) {
		cookieRank = "🥇 Cookie Expert";
		rankDescription = "Bạn là chuyên gia cookie!";
	} else if (totalCookies >= 25) {
		cookieRank = "🥈 Cookie Enthusiast";
		rankDescription = "Bạn rất yêu thích cookie!";
	} else if (totalCookies >= 10) {
		cookieRank = "🍪 Cookie Lover";
		rankDescription = "Bạn đang say mê cookie!";
	}

	const statsEmbed = new EmbedBuilder()
		.setTitle(`${cookieEmoji} Cookie Stats của ${userName}`)
		.setColor("#8B4513")
		.setDescription(`${sparkleEmoji} ${rankDescription}\n\n**Tổng Cookie Activity:** ${totalCookies}`)
		.addFields(
			{
				name: `${giftEmoji} Cookies Đã Tặng`,
				value: `**${cookiesGiven}** cookies`,
				inline: true,
			},
			{
				name: `${heartEmoji} Cookies Đã Nhận`,
				value: `**${cookiesReceived}** cookies`,
				inline: true,
			},
			{
				name: `${starEmoji} Cookie Rank`,
				value: cookieRank,
				inline: true,
			},
		)
		.setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
		.setFooter({
			text: `💡 Sử dụng /cookie @user để tặng cookie! • Cosmicstar Cookie System`,
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	// Add motivational message based on stats
	if (cookiesGiven === 0) {
		statsEmbed.addFields({
			name: `${sparkleEmoji} Tip`,
			value: `Hãy tặng cookie đầu tiên cho ai đó để nhận ${zigoldEmoji} Star và ${starEmoji} XP!`,
			inline: false,
		});
	} else if (cookiesGiven < 5) {
		statsEmbed.addFields({
			name: `${sparkleEmoji} Keep Going!`,
			value: `Tuyệt vời! Hãy tiếp tục chia sẻ yêu thương qua cookies!`,
			inline: false,
		});
	}

	await interaction.reply({ embeds: [statsEmbed] });
}

async function handleCommandError(interaction, error) {
	console.error("Cookie command error:", error);
	const errorEmbed = new EmbedBuilder()
		.setTitle("❌ Lỗi")
		.setColor("#FF0000")
		.setDescription("Có lỗi xảy ra khi thực hiện lệnh cookie. Vui lòng thử lại!");

	if (interaction.replied || interaction.deferred) {
		return await interaction.editReply({ embeds: [errorEmbed] });
	} else {
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
}
