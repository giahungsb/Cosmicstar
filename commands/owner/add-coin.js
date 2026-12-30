const { EmbedBuilder, ApplicationCommandOptionType } = require("discord.js");
const { useHooks } = require("zihooks");
const { StarManager, StarTransactionLogger } = require("../../utils/starManager");

const starCoinEmoji = "✨"; // Biểu tượng Star

module.exports.data = {
	name: "add-coin",
	description: "Thêm Star cho user (Chỉ Owner)",
	type: 1, // lệnh slash
	options: [
		{
			name: "user",
			description: "User cần thêm Star",
			type: ApplicationCommandOptionType.User,
			required: true,
		},
		{
			name: "amount",
			description: "Số lượng Star cần thêm (1 - 1,000,000)",
			type: ApplicationCommandOptionType.Integer,
			required: true,
			min_value: 1,
			max_value: 1000000,
		},
		{
			name: "reason",
			description: "Lý do thêm Star (không bắt buộc)",
			type: ApplicationCommandOptionType.String,
			required: false,
			max_length: 100,
		},
	],
	integration_types: [0],
	contexts: [0],
	ephemeral: true,
	owner: true, // slash chỉ deploy DevGuild; execute vẫn kiểm OwnerID
};

module.exports.execute = async ({ interaction, lang }) => {
	const config = useHooks.get("config");
	const DataBase = useHooks.get("db");

	// Kiểm tra quyền Owner
	if (!config.OwnerID.length || !config.OwnerID.includes(interaction.user.id)) {
		const noPermEmbed = new EmbedBuilder()
			.setTitle("❌ Không có quyền truy cập")
			.setColor("#FF0000")
			.setDescription("Chỉ có Owner bot mới được sử dụng lệnh này!")
			.setFooter({ text: "Cosmicstar • Access Denied" })
			.setTimestamp();

		return interaction.reply({ embeds: [noPermEmbed], ephemeral: true });
	}

	// Kiểm tra database
	if (!DataBase || !DataBase.ZiUser) {
		const dbErrorEmbed = new EmbedBuilder()
			.setTitle("❌ Lỗi Database")
			.setColor("#FF0000")
			.setDescription("Không thể kết nối đến database. Vui lòng thử lại sau!");

		return interaction.reply({ embeds: [dbErrorEmbed], ephemeral: true });
	}

	const targetUser = interaction.options.getUser("user");
	const amount = interaction.options.getInteger("amount");
	const reason = interaction.options.getString("reason") || "Owner manual adjustment";

	try {
		// Validate user và amount
		await StarManager.validateUser(targetUser);
		await StarManager.validateAmount(amount);

		// Defer reply để có thời gian xử lý
		await interaction.deferReply();

		// Log transaction bắt đầu
		await StarTransactionLogger.logTransaction(targetUser.id, amount, "ADD_START", interaction.user.id, reason, {
			command: "add-coin",
			guildId: interaction.guild?.id,
		});

		// Thực hiện thêm Star với atomic operation
		const updatedUser = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: targetUser.id },
			{
				$inc: { coin: amount },
				$setOnInsert: {
					name: targetUser.username,
					userID: targetUser.id,
					xp: 0,
					level: 1,
				},
			},
			{
				new: true,
				upsert: true,
				setDefaultsOnInsert: true,
			},
		);

		if (!updatedUser) {
			throw new Error("Không thể cập nhật database!");
		}

		const newBalance = updatedUser.coin;
		const userLevel = updatedUser.level || 1;

		// Log transaction thành công
		await StarTransactionLogger.logTransaction(targetUser.id, amount, "ADD_SUCCESS", interaction.user.id, reason, {
			command: "add-coin",
			guildId: interaction.guild?.id,
			newBalance: newBalance,
			previousBalance: newBalance - amount,
		});

		// Tạo embed thành công
		const successEmbed = await StarManager.createSuccessEmbed(targetUser, amount, newBalance, userLevel, interaction.user);

		// Gửi thông báo cho user (nếu có thể)
		const dmSent = await StarManager.sendUserNotification(targetUser, amount, newBalance, userLevel, interaction.client.user);

		// Thêm thông tin về DM status
		if (dmSent) {
			successEmbed.addFields({
				name: "📨 Notification",
				value: "User đã được thông báo qua DM",
				inline: true,
			});
		} else {
			successEmbed.addFields({
				name: "📨 Notification",
				value: "Không thể gửi DM cho user",
				inline: true,
			});
		}

		await interaction.followUp({ embeds: [successEmbed] });
	} catch (error) {
		console.error("[ADD-COIN-ERROR]", error);

		// Log transaction thất bại
		await StarTransactionLogger.logTransaction(targetUser.id, amount, "ADD_FAILED", interaction.user.id, reason, {
			command: "add-coin",
			error: error.message,
			guildId: interaction.guild?.id,
		});

		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Lỗi thêm Star")
			.setColor("#FF0000")
			.setDescription(error.message || "Có lỗi xảy ra khi thêm Star!")
			.addFields([
				{ name: "👤 Target User", value: `${targetUser.username} (${targetUser.id})`, inline: true },
				{ name: "💎 Amount", value: `${starCoinEmoji} ${amount.toLocaleString()} Star`, inline: true },
				{ name: "🔍 Reason", value: reason, inline: false },
			])
			.setFooter({
				text: `Admin: ${interaction.user.username} • Cosmicstar Error Log`,
				iconURL: interaction.user.displayAvatarURL(),
			})
			.setTimestamp();

		const errorResponse = { embeds: [errorEmbed], ephemeral: true };

		if (interaction.replied || interaction.deferred) {
			await interaction.followUp(errorResponse).catch(() => {});
		} else {
			await interaction.reply(errorResponse).catch(() => {});
		}
	}
};
