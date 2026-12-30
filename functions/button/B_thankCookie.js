const { EmbedBuilder, ButtonBuilder, ActionRowBuilder } = require("discord.js");
const { useHooks } = require("zihooks");

const cookieEmoji = "🍪"; // Cookie emoji
const heartEmoji = "💖"; // Heart emoji
const sparkleEmoji = "✨"; // Sparkle emoji
const starCoinEmoji = "✨"; // Star emoji

module.exports.data = {
	name: "thank_cookie",
	type: "button",
};

/**
 * @param { object } params - Parameters object
 * @param { import("discord.js").ButtonInteraction } params.interaction - interaction
 * @param { object } params.lang - language object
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
	let user = null; // Declare in function scope for error logging
	try {
		// Get user from interaction (works for both guild and DM interactions)
		user = interaction.user || interaction.member?.user;
		if (!user) {
			console.error(`[THANKS_COOKIE_ERROR] No user found in interaction`);
			return;
		}

		// For button interactions, we need to defer the update to prevent timeout
		await interaction.deferUpdate();

		const ZiRank = useHooks.get("functions").get("ZiRank");
		const DataBase = useHooks.get("db");

		// Validate that required services are available
		if (!DataBase || !DataBase.ZiUser || !ZiRank) {
			console.error("Thank cookie - Missing required services");
			return await interaction.followUp({
				content: "❌ Hệ thống đang khởi tạo, vui lòng thử lại sau!",
				ephemeral: true,
			});
		}

		// Nhận diện cookie: ưu tiên customId đủ giver/receiver ID
		// (thank_cookie:<giverId>:<receiverId>:<cookieId>); nút cũ chỉ có
		// "thank_cookie" thì đọc cookieId ở footer như trước (hậu tố ID).
		const customParts = String(interaction.customId || "").split(":");
		let cookieId = null;
		let giverId = null;
		let receiverId = null;
		if (customParts.length >= 4 && customParts[1] && customParts[2]) {
			giverId = customParts[1];
			receiverId = customParts[2];
			cookieId = customParts.slice(3).join(":");
		} else {
			const embed = interaction.message.embeds[0];
			const footerMatch = embed?.footer?.text?.match(/ID:([^•]+)/);
			if (!footerMatch) {
				return await interaction.followUp({
					content: "❌ Không thể tìm thấy thông tin cookie!",
					ephemeral: true,
				});
			}
			cookieId = footerMatch[1].trim();
		}
		const thankerId = user.id;

		if (receiverId && thankerId !== receiverId) {
			return await interaction.followUp({
				content: "❌ Bạn không phải người nhận cookie này!",
				ephemeral: true,
			});
		}

		if (!giverId) {
			// Đường cũ: cookieId = timestamp_giverSuffix_receiverSuffix
			// (hoặc bản mới timestamp_giverId_receiverId ở footer).
			const cookieParts = cookieId.split("_");
			if (cookieParts.length !== 3) {
				return await interaction.followUp({
					content: "❌ Format cookie ID không đúng!",
					ephemeral: true,
				});
			}
			const [, giverPart, receiverPart] = cookieParts;
			if (receiverPart.length >= 15) {
				if (thankerId !== receiverPart) {
					return await interaction.followUp({
						content: "❌ Bạn không phải người nhận cookie này!",
						ephemeral: true,
					});
				}
			} else if (!thankerId.endsWith(receiverPart)) {
				return await interaction.followUp({
					content: "❌ Bạn không phải người nhận cookie này!",
					ephemeral: true,
				});
			}
			if (giverPart.length >= 15) {
				giverId = giverPart;
			} else {
				// Hậu tố ngắn: chỉ nhận khi khớp DUY NHẤT một người, không
				// lấy đại người đầu tiên khi trùng hậu tố.
				try {
					const guild = interaction.guild;
					if (guild) {
						await guild.members.fetch();
						const possible = guild.members.cache.filter(
							(member) => member.id.endsWith(giverPart) && !member.user.bot && member.id !== thankerId,
						);
						if (possible.size === 1) giverId = possible.first().id;
					}
				} catch {}
				if (!giverId && /^\d+$/.test(giverPart)) {
					const rows = await DataBase.ZiUser.find({ userID: { $regex: giverPart + "$" } }).catch(() => []);
					const valid = (Array.isArray(rows) ? rows : []).filter((row) => row.userID !== thankerId);
					if (valid.length === 1) giverId = valid[0].userID;
				}
			}
		}

		if (!giverId) {
			return await interaction.followUp({
				content: "❌ Không thể tìm thấy người tặng cookie! Có thể cookie đã quá cũ.",
				ephemeral: true,
			});
		}
		if (giverId === thankerId) {
			return await interaction.followUp({
				content: "❌ Bạn không thể cảm ơn chính mình!",
				ephemeral: true,
			});
		}

		const THANK_REWARD = 2;
		const THANK_XP = 1;

		// Đảm bảo hồ sơ hai phía tồn tại trước bước có điều kiện.
		for (const [uid, name] of [
			[thankerId, user.username],
			[giverId, "Unknown User"],
		]) {
			await DataBase.ZiUser.findOneAndUpdate(
				{ userID: uid },
				{
					$setOnInsert: { userID: uid, name, xp: 1, level: 1, coin: 0, thankedCookies: [] },
				},
				{ upsert: true, new: true },
			);
		}

		// Đánh dấu thanked + cộng thưởng thanker trong MỘT update có
		// điều kiện chưa thanked: trượt thì đọc lại phân biệt đã cảm ơn
		// thật với lỗi ghi (không báo "đã cảm ơn" oan, không mất thưởng).
		let thankResult = null;
		try {
			thankResult = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: thankerId, thankedCookies: { $ne: cookieId } },
				{ $addToSet: { thankedCookies: cookieId }, $inc: { coin: THANK_REWARD } },
				{ new: true },
			);
		} catch (error) {
			console.error("Thank cookie mark error:", error);
		}
		if (!thankResult) {
			const fresh = await DataBase.ZiUser.findOne({ userID: thankerId }).catch(() => null);
			const already = Array.isArray(fresh?.thankedCookies) && fresh.thankedCookies.map(String).includes(String(cookieId));
			return await interaction.followUp({
				content: already
					? "❌ Bạn đã cảm ơn cookie này rồi!"
					: "❌ Chưa ghi được lời cảm ơn, bạn bấm lại sau vài giây nha!",
				ephemeral: true,
			});
		}

		// Thưởng giver, kiểm kết quả: lỗi thì hoàn dấu thanked + thưởng
		// thanker để bấm cảm ơn lại được, không mất thưởng giữa chừng.
		let giverResult = null;
		try {
			giverResult = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: giverId },
				{ $inc: { coin: THANK_REWARD } },
				{ new: true },
			);
		} catch (error) {
			console.error("Thank cookie giver reward error:", error);
		}
		if (!giverResult) {
			await DataBase.ZiUser.findOneAndUpdate(
				{ userID: thankerId, thankedCookies: cookieId },
				{ $pull: { thankedCookies: cookieId }, $inc: { coin: -THANK_REWARD } },
				{ new: true },
			).catch(() => null);
			return await interaction.followUp({
				content: "❌ Chưa gửi được thưởng cảm ơn nên đã hoàn lại — bạn bấm cảm ơn lại sau nha!",
				ephemeral: true,
			});
		}

		await ZiRank.execute({
			user: user,
			XpADD: THANK_XP,
			CoinADD: 0,
		}).catch((error) => console.error("Thank cookie XP error:", error));

		// Get giver's user object
		let giverUser;
		try {
			giverUser = await interaction.client.users.fetch(giverId);
		} catch (error) {
			giverUser = { username: "Unknown User", displayAvatarURL: () => interaction.client.user.displayAvatarURL() };
		}

		const thankEmbed = new EmbedBuilder()
			.setTitle(`${heartEmoji} Cảm ơn đã gửi! ${sparkleEmoji}`)
			.setColor("#FF69B4")
			.setDescription(
				`**${user.username}** đã cảm ơn **${giverUser.username}** vì chiếc cookie ngon lành!\n\n${cookieEmoji} Kindness begets kindness! ${heartEmoji}`,
			)
			.addFields({
				name: `${starCoinEmoji} Bonus Rewards`,
				value: `Cả hai đều nhận **+${THANK_REWARD}** Star cho sự tử tế!`,
				inline: false,
			})
			.setFooter({
				text: "💕 Spreading positivity in the community!",
				iconURL: interaction.client.user.displayAvatarURL(),
			})
			.setTimestamp();

		// Disable the button after use - create proper ButtonBuilder from existing component
		let updatedComponents = [];
		if (interaction.message.components?.[0]?.components?.[0]) {
			try {
				const originalButton = interaction.message.components[0].components[0];
				const disabledButton = ButtonBuilder.from(originalButton).setDisabled(true).setLabel("✅ Đã cảm ơn");

				const actionRow = new ActionRowBuilder().addComponents(disabledButton);
				updatedComponents = [actionRow];
			} catch (buttonError) {
				updatedComponents = []; // Remove components if we can't disable
			}
		}

		// Update the original message with thank response
		await interaction.editReply({
			embeds: [thankEmbed],
			components: updatedComponents,
		});

		// Try to notify the giver via DM
		try {
			if (giverUser && !giverUser.bot && giverUser.username !== "Unknown User") {
				const dmEmbed = new EmbedBuilder()
					.setTitle(`${heartEmoji} Bạn được cảm ơn! ${sparkleEmoji}`)
					.setColor("#FF69B4")
					.setDescription(
						`**${user.username}** đã cảm ơn bạn vì chiếc cookie!\n\n${starCoinEmoji} Bạn nhận được **+${THANK_REWARD}** Star bonus!`,
					)
					.setThumbnail(user.displayAvatarURL({ dynamic: true }))
					.setFooter({ text: "Cosmicstar Cookie System • Kindness Rewards" })
					.setTimestamp();

				await giverUser.send({ embeds: [dmEmbed] });
			}
		} catch (dmError) {
			// DM failed, but that's okay - many users have DMs disabled
		}
	} catch (error) {
		console.error("Thank cookie error:", error.message);

		// Since we used deferUpdate(), we need to use followUp for error messages
		try {
			await interaction.followUp({
				content: "❌ Có lỗi xảy ra khi gửi lời cảm ơn. Vui lòng thử lại!",
				ephemeral: true,
			});
		} catch (followUpError) {
			console.error("Thank cookie - Failed to send error message via followUp:", followUpError.message);

			// Last resort: try editReply (might work if deferUpdate was successful)
			try {
				await interaction.editReply({
					content: "❌ Có lỗi xảy ra khi gửi lời cảm ơn. Vui lòng thử lại!",
					components: [],
				});
			} catch (editError) {
				console.error("Thank cookie - Failed to send error message via editReply:", editError.message);
			}
		}
	}
};
