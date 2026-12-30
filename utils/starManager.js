const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");

// Star emoji
const starCoinEmoji = "✨";

// Transaction model for audit logging - you could create a separate collection for this
// For now we'll use console logging with structured data that could be easily moved to DB
class StarTransactionLogger {
	static async logTransaction(userID, amount, type, adminID, reason = "Admin operation", additionalData = {}) {
		try {
			const transactionRecord = {
				timestamp: new Date().toISOString(),
				userID,
				adminID,
				type, // ADD_START, ADD_SUCCESS, ADD_FAILED, SUBTRACT_START, SUBTRACT_SUCCESS, SUBTRACT_FAILED
				amount,
				reason,
				...additionalData,
			};

			// TODO: Replace with actual database logging to a Transaction collection
			// Example: await TransactionLog.create(transactionRecord);
			console.log(`[STAR-TRANSACTION] ${JSON.stringify(transactionRecord)}`);

			return transactionRecord;
		} catch (error) {
			console.error("[STAR-LOG-ERROR] Failed to log transaction:", error);
		}
	}
}

// Utility functions for Star operations
class StarManager {
	static async validateUser(user) {
		if (!user || user.bot) {
			throw new Error("❌ User không hợp lệ hoặc là bot!");
		}
		return true;
	}

	static async validateAmount(amount) {
		if (!amount || amount <= 0 || amount > 1000000) {
			throw new Error("❌ Số lượng Star phải từ 1 đến 1,000,000!");
		}
		return true;
	}

	static async createSuccessEmbed(targetUser, amount, newBalance, level, adminUser) {
		return new EmbedBuilder()
			.setTitle(`${starCoinEmoji} Star Added Successfully!`)
			.setColor("#00FF00")
			.setDescription(`**${targetUser.username}** đã nhận được **${starCoinEmoji} ${amount.toLocaleString()} Star**!`)
			.addFields(
				{ name: "👤 Target User", value: `${targetUser.username} (${targetUser.id})`, inline: true },
				{ name: "💎 Amount Added", value: `${starCoinEmoji} ${amount.toLocaleString()} Star`, inline: true },
				{ name: "💰 New Balance", value: `${starCoinEmoji} ${newBalance.toLocaleString()} Star`, inline: true },
				{ name: "📊 Level", value: `${level || 1}`, inline: true },
				{ name: "🔒 Security", value: `Transaction logged`, inline: true },
				{ name: "⏰ Time", value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
			)
			.setThumbnail(targetUser.displayAvatarURL({ dynamic: true }))
			.setFooter({
				text: `Admin: ${adminUser.username} • Cosmicstar Secure Transaction`,
				iconURL: adminUser.displayAvatarURL(),
			})
			.setTimestamp();
	}

	static async sendUserNotification(targetUser, amount, newBalance, level, clientUser) {
		try {
			const dmEmbed = new EmbedBuilder()
				.setTitle(`🎉 You Received ${starCoinEmoji} Star!`)
				.setColor("#FFD700")
				.setDescription(`Bạn đã nhận được **${starCoinEmoji} ${amount.toLocaleString()} Star** từ admin!`)
				.addFields(
					{ name: "💰 New Balance", value: `${starCoinEmoji} ${newBalance.toLocaleString()} Star`, inline: true },
					{ name: "📊 Your Level", value: `${level || 1}`, inline: true },
					{ name: "🔐 Secure Transaction", value: "Verified & Logged", inline: true },
				)
				.setThumbnail(clientUser.displayAvatarURL())
				.setFooter({ text: "Cosmicstar • Secure Star System" })
				.setTimestamp();

			await targetUser.send({ embeds: [dmEmbed] });
			return true;
		} catch (dmError) {
			console.log(`[STAR-DM] Could not notify user ${targetUser.username}: ${dmError.message}`);
			return false;
		}
	}

	static async checkUserBalance(userID) {
		const db = useHooks.get("db");
		if (!db?.ZiUser) {
			throw new Error("❌ Database hiện không khả dụng!");
		}

		const { ZiUser } = db;
		const user = await ZiUser.findOne({ userID });
		if (!user) {
			throw new Error("❌ User không tồn tại trong database!");
		}
		return { user, balance: user.coin || 0 };
	}

	static async validateSufficientFunds(balance, amount, username) {
		if (balance < amount) {
			throw new Error(
				`❌ **${username}** chỉ có **${starCoinEmoji} ${balance.toLocaleString()} Star**, không thể trừ **${starCoinEmoji} ${amount.toLocaleString()} Star**!`,
			);
		}
		return true;
	}

	static async createSubtractSuccessEmbed(targetUser, amount, newBalance, previousBalance, level, adminUser) {
		return new EmbedBuilder()
			.setTitle(`💸 Star Subtracted Successfully!`)
			.setColor("#FF6B6B")
			.setDescription(`**${starCoinEmoji} ${amount.toLocaleString()} Star** đã được trừ từ **${targetUser.username}**!`)
			.addFields(
				{ name: "👤 Target User", value: `${targetUser.username} (${targetUser.id})`, inline: true },
				{ name: "💸 Amount Subtracted", value: `${starCoinEmoji} ${amount.toLocaleString()} Star`, inline: true },
				{ name: "💰 New Balance", value: `${starCoinEmoji} ${newBalance.toLocaleString()} Star`, inline: true },
				{ name: "📊 Level", value: `${level || 1}`, inline: true },
				{ name: "🔄 Previous Balance", value: `${starCoinEmoji} ${previousBalance.toLocaleString()} Star`, inline: true },
				{ name: "🔒 Security", value: `Transaction verified & logged`, inline: true },
				{ name: "⏰ Time", value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
			)
			.setThumbnail(targetUser.displayAvatarURL({ dynamic: true }))
			.setFooter({
				text: `Admin: ${adminUser.username} • Cosmicstar Secure Transaction`,
				iconURL: adminUser.displayAvatarURL(),
			})
			.setTimestamp();
	}

	static async sendSubtractUserNotification(targetUser, amount, newBalance, level, clientUser) {
		try {
			const dmEmbed = new EmbedBuilder()
				.setTitle(`💸 ${starCoinEmoji} Star Deducted`)
				.setColor("#FFA500")
				.setDescription(`**${starCoinEmoji} ${amount.toLocaleString()} Star** đã được trừ từ tài khoản của bạn.`)
				.addFields(
					{ name: "💰 New Balance", value: `${starCoinEmoji} ${newBalance.toLocaleString()} Star`, inline: true },
					{ name: "📊 Your Level", value: `${level || 1}`, inline: true },
					{ name: "🔐 Secure Transaction", value: "Verified & Logged", inline: true },
					{ name: "📞 Support", value: "Contact admin if you have questions", inline: false },
				)
				.setThumbnail(clientUser.displayAvatarURL())
				.setFooter({ text: "Cosmicstar • Secure Star System" })
				.setTimestamp();

			await targetUser.send({ embeds: [dmEmbed] });
			return true;
		} catch (dmError) {
			console.log(`[STAR-SUBTRACT-DM] Could not notify user ${targetUser.username}: ${dmError.message}`);
			return false;
		}
	}
}

module.exports = { StarManager, StarTransactionLogger };
