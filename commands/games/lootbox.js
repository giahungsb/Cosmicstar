const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const lootboxUtil = require("../../utils/lootboxUtil.js");
const { grantWeaponDrops, weaponLabel } = require("../../utils/weapons.js");

const blank = "⬜"; // Biểu tượng khoảng trống
const normalBox = "📦"; // Biểu tượng lootbox thường
const boxShake = "🎁"; // Biểu tượng hộp lắc (động hình trong Discord với emoji tùy chỉnh)
const boxOpen = "✨"; // Biểu tượng hộp đã mở
const fabledBox = "🌟"; // Biểu tượng lootbox huyền thoại
const fboxShake = "💫"; // Hộp huyền thoại lắc
const fboxOpen = "🎆"; // Hộp huyền thoại đã mở

const maxBoxes = 100;
const starCoinEmoji = "✨"; // Biểu tượng Star
const gemEmoji = "💎"; // Biểu tượng đá quý

module.exports.data = {
	name: "lootbox",
	description: "Mở lootbox để nhận rewards ngẫu nhiên! Kiểm tra inventory bằng /star xem",
	type: 1,
	options: [
		{
			type: 3,
			name: "count",
			description: "Số lượng lootbox hoặc loại: [số, 'all', 'fabled']",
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

		const countOption = interaction.options.getString("count");
		const normalized = countOption === null || countOption === undefined ? "" : String(countOption).trim().toLowerCase();

		// Parse chặt: chỉ số nguyên dương / all / f / fabled / bỏ trống.
		// "3abc", "3.5", "-5", "0", chữ lạ đều báo lỗi, không mở hộp
		// (parseInt cũ nuốt "3abc" thành 3 và chữ lạ thành mở 1 hộp).
		if (normalized === "") {
			await openBox(interaction, DataBase, ZiRank);
		} else if (/^\d+$/.test(normalized) && parseInt(normalized, 10) >= 1) {
			await openMultiple(interaction, parseInt(normalized, 10), DataBase, ZiRank);
		} else if (normalized === "all") {
			await openAllBoxes(interaction, DataBase, ZiRank);
		} else if (["f", "fabled"].includes(normalized)) {
			await openFabledBox(interaction, DataBase, ZiRank);
		} else {
			return await interaction.reply({
				content: "📦 Dùng `cs lootbox` (1 hộp), `cs lootbox <số nguyên dương>`, `cs lootbox all` hoặc `cs lootbox fabled` nha!",
				ephemeral: true,
			});
		}
	} catch (error) {
		console.error("Error in lootbox command:", error);
		await handleCommandError(interaction, error);
	}
};

async function handleInitializationError(interaction, isDatabaseError) {
	const errorEmbed = new EmbedBuilder()
		.setTitle(`⚠️ ✨ Khởi tạo hệ thống`)
		.setColor("#FFD700")
		.setDescription(
			isDatabaseError ?
				`🔄 **Database đang khởi tạo...**\n\n✨ Vui lòng đợi vài giây rồi thử lại!`
			:	`🔄 **Hệ thống ZiRank đang khởi tạo...**\n\n✨ Vui lòng đợi vài giây rồi thử lại!`,
		)
		.setFooter({
			text: "Hệ thống sẽ sẵn sàng trong giây lát!",
			iconURL: interaction.client.user.displayAvatarURL(),
		})
		.setTimestamp();

	return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
}

async function openBox(interaction, DataBase, ZiRank) {
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;

	// Check if user has lootboxes
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });

	if (!userDB || (userDB.lootboxes || 0) <= 0) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Không có lootbox!")
			.setColor("#FF4757")
			.setDescription(`**${userName}**, bạn không có lootbox nào!\n\n🎯 Hãy hunt animals để có cơ hội nhận lootbox!`)
			.setFooter({
				text: "Sử dụng /hunt để có cơ hội nhận lootbox!",
				iconURL: interaction.client.user.displayAvatarURL(),
			});
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}

	// Quay thưởng TRƯỚC, rồi trừ hộp + cộng Star trong MỘT update có
	// điều kiện: không còn cảnh hộp đã mất mà Star chưa cộng.
	const reward = lootboxUtil.generateRandomReward(1);
	const firstReward = reward.rewards[0];
	const totals = rewardTotals(reward);
	const updateResult = await commitBoxOpen(DataBase, userId, "lootboxes", 1, totals.totalSao);
	if (!updateResult) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Không thể mở lootbox!")
			.setColor("#FF4757")
			.setDescription("Có lỗi xảy ra khi mở lootbox. Vui lòng thử lại!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
	const { weaponDrop, failures } = await grantExtras(DataBase, ZiRank, userId, totals.totalXP, interaction.user, 1);

	// Create animated messages
	const text1 = `${blank} **| ${userName}** mở một lootbox\n${boxShake} **|** và tìm thấy...`;
	const text2 = `${firstReward.emoji} **| ${userName}** mở một lootbox\n${boxOpen} **|** và tìm thấy **${firstReward.displayName}**!\n\n💰 **Reward:** +${firstReward.starReward.toLocaleString()} ${starCoinEmoji} Star${weaponDropText(weaponDrop)}${failureText(failures)}`;

	await interaction.reply(text1);
	setTimeout(async () => {
		try {
			await interaction.editReply(text2);
		} catch (error) {
			console.error("Error editing lootbox message:", error);
		}
	}, 3000);
}

async function openMultiple(interaction, count, DataBase, ZiRank) {
	if (count > maxBoxes) count = maxBoxes;
	if (count <= 0) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Số lượng không hợp lệ!")
			.setColor("#FF4757")
			.setDescription("Bạn cần mở ít nhất 1 lootbox!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}

	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;

	// Check if user has enough lootboxes
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });

	if (!userDB || (userDB.lootboxes || 0) < count) {
		const availableBoxes = userDB?.lootboxes || 0;
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Không đủ lootbox!")
			.setColor("#FF4757")
			.setDescription(
				`**${userName}**, bạn chỉ có **${availableBoxes}** lootbox!\n\nBạn cần **${count}** lootbox để thực hiện lệnh này.`,
			)
			.setFooter({
				text: "Sử dụng /hunt để có cơ hội nhận thêm lootbox!",
				iconURL: interaction.client.user.displayAvatarURL(),
			});
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}

	const reward = lootboxUtil.generateRandomReward(count);
	const totals = rewardTotals(reward);
	const updateResult = await commitBoxOpen(DataBase, userId, "lootboxes", count, totals.totalSao);
	if (!updateResult) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Không thể mở lootbox!")
			.setColor("#FF4757")
			.setDescription("Có lỗi xảy ra khi mở lootbox. Vui lòng thử lại!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
	const { weaponDrop, failures } = await grantExtras(DataBase, ZiRank, userId, totals.totalXP, interaction.user, count);

	// Create reward text
	let rewardText = "";
	for (const rewardItem of reward.rewards) {
		rewardText += `${rewardItem.emoji}${rewardItem.count > 1 ? rewardItem.count : ""} `;
	}
	const totalSao = totals.totalSao;

	const text1 = `${blank} **| ${userName}** mở ${count} lootboxes\n${boxShake} **|** và tìm thấy...`;
	const text2 = `${blank} **| ${userName}** mở ${count} lootboxes\n${boxOpen} **|** và tìm thấy: ${rewardText}\n\n💰 **Tổng Star:** +${totalSao.toLocaleString()} ${starCoinEmoji}${weaponDropText(weaponDrop)}${failureText(failures)}`;

	await interaction.reply(text1);
	setTimeout(async () => {
		try {
			await interaction.editReply(text2);
		} catch (error) {
			console.error("Error editing multiple lootbox message:", error);
		}
	}, 3000);
}

async function openAllBoxes(interaction, DataBase, ZiRank) {
	const userId = interaction.user.id;

	const userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB || (userDB.lootboxes || 0) <= 0) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Không có lootbox!")
			.setColor("#FF4757")
			.setDescription("Bạn không có lootbox nào để mở!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}

	let boxcount = userDB.lootboxes;
	if (boxcount > maxBoxes) boxcount = maxBoxes;

	await openMultiple(interaction, boxcount, DataBase, ZiRank);
}

async function openFabledBox(interaction, DataBase, ZiRank) {
	const userId = interaction.user.id;
	const userName = interaction.member?.displayName ?? interaction.user.globalName ?? interaction.user.username;

	// Check if user has fabled lootboxes
	const userDB = await DataBase.ZiUser.findOne({ userID: userId });

	if (!userDB || (userDB.fabledLootboxes || 0) <= 0) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Không có Fabled lootbox!")
			.setColor("#FF4757")
			.setDescription(
				`**${userName}**, bạn không có Fabled lootbox nào!\n\n${fabledBox} Fabled lootbox là phần thưởng đặc biệt rất hiếm!`,
			)
			.setFooter({
				text: "Fabled lootbox chỉ có thể nhận được từ các event đặc biệt!",
				iconURL: interaction.client.user.displayAvatarURL(),
			});
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}

	const reward = lootboxUtil.generateFabledReward(1);
	const firstReward = reward.rewards[0];
	const totals = rewardTotals(reward);
	const updateResult = await commitBoxOpen(DataBase, userId, "fabledLootboxes", 1, totals.totalSao);
	if (!updateResult) {
		const errorEmbed = new EmbedBuilder()
			.setTitle("❌ Không thể mở Fabled lootbox!")
			.setColor("#FF4757")
			.setDescription("Có lỗi xảy ra khi mở Fabled lootbox. Vui lòng thử lại!");
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
	const { weaponDrop, failures } = await grantExtras(DataBase, ZiRank, userId, totals.totalXP, interaction.user, 1);

	// Create animated messages for fabled box
	const text1 = `${blank} **| ${userName}** mở một Fabled lootbox\n${fboxShake} **|** và tìm thấy...`;
	const text2 = `${firstReward.emoji} **| ${userName}** mở một Fabled lootbox\n${fboxOpen} **|** và tìm thấy **${firstReward.displayName}**!\n\n💰 **Reward:** +${firstReward.starReward.toLocaleString()} ${starCoinEmoji} Star\n✨ **XP:** +${firstReward.xpReward || 0}${weaponDropText(weaponDrop)}${failureText(failures)}`;

	await interaction.reply(text1);
	setTimeout(async () => {
		try {
			await interaction.editReply(text2);
		} catch (error) {
			console.error("Error editing fabled lootbox message:", error);
		}
	}, 3000);
}

// Dòng hiển thị vũ khí/mảnh mở được từ hộp (đợt 4).
function weaponDropText(drop) {
	if (!drop) return "";
	const lines = [];
	for (const weapon of drop.weapons || []) lines.push(`🗡️ Mở được vũ khí ${weaponLabel(weapon)} — đeo ở \`cs doihinh\`!`);
	for (const weapon of drop.duplicates || []) lines.push(`🗡️ Trùng ${weapon.name} nên quy thành +3 mảnh vũ khí.`);
	if (drop.shards > 0 && !(drop.duplicates || []).length) lines.push(`🧩 Nhận +${drop.shards} mảnh vũ khí (đủ 10 mảnh đổi vũ khí ở \`cs doihinh\`).`);
	else if (drop.shards > 0) lines.push(`🧩 Tổng mảnh nhận thêm: +${drop.shards}.`);
	return lines.length ? `\n${lines.join("\n")}` : "";
}

// Tổng thưởng: lootboxUtil đã cộng dồn starReward/xpReward của
// từng hộp vào nhóm, nên ở đây cộng thẳng, không nhân count nữa.
function rewardTotals(reward) {
	let totalSao = 0;
	let totalXP = 0;
	for (const rewardItem of reward.rewards) {
		totalSao += rewardItem.starReward || 0;
		totalXP += rewardItem.xpReward || 0;
	}
	return { totalSao, totalXP };
}

// Trừ hộp + cộng Star nguyên tử một update có điều kiện số hộp.
async function commitBoxOpen(DataBase, userId, field, count, totalSao) {
	return DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, [field]: { $gte: count } },
		{ $inc: { [field]: -count, coin: totalSao } },
		{ new: true },
	);
}

// XP + vũ khí/mảnh sau commit: lỗi từng phần được báo rõ phần chưa
// nhận, không nuốt im lặng và không báo mất hộp/Star đã nhận.
async function grantExtras(DataBase, ZiRank, userId, totalXP, user, boxCount = 1) {
	const failures = [];
	if (totalXP > 0) {
		try {
			await ZiRank.execute({ user, XpADD: totalXP, CoinADD: 0 });
		} catch (error) {
			console.error("Lootbox XP error:", error);
			failures.push(`+${totalXP} XP chưa cộng được`);
		}
	}
	let weaponDrop = null;
	try {
		weaponDrop = await grantWeaponDrops(DataBase, userId, boxCount);
	} catch (error) {
		console.error("Lootbox weapon drop error:", error);
		failures.push("phần vũ khí/mảnh vũ khí chưa nhận đủ");
	}
	return { weaponDrop, failures };
}

function failureText(failures) {
	if (!failures?.length) return "";
	return `\n⚠️ Star đã cộng rồi, nhưng ${failures.join(" và ")} — báo admin kèm thời gian này nếu cần kiểm tra nha!`;
}

async function handleCommandError(interaction, error) {
	console.error("Lootbox command error:", error);
	const errorEmbed = new EmbedBuilder()
		.setTitle("❌ Lỗi")
		.setColor("#FF0000")
		.setDescription("Có lỗi xảy ra khi thực hiện lệnh. Vui lòng thử lại!");

	if (interaction.replied || interaction.deferred) {
		return await interaction.editReply({ embeds: [errorEmbed] });
	} else {
		return await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
	}
}
