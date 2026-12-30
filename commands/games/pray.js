const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { fmt, BRAND_FOOTER } = require("../../utils/gameEmbed.js");
const { updateQuestProgress } = require("./quests.js");

// Cosmicstar: cầu may mắn — tặng điểm may mắn cho mình hoặc bạn bè.
// Điểm may mắn thuần túy là con số xã hội để khoe/tương tác,
// cố ý KHÔNG ảnh hưởng tỉ lệ hunt để không phá cân bằng kinh tế.
const PRAY_COOLDOWN_MS = 5 * 60 * 1000;

const PRAY_LINES = [
	"Ngôi sao may mắn vừa nháy mắt với {name}!",
	"Một vệt sao nhỏ đậu xuống vai {name}.",
	"Bầu trời đêm gửi lời chúc lành tới {name}.",
	"Gió đêm thì thầm: hôm nay {name} sẽ gặp điều tốt.",
	"Chòm sao hộ mệnh đang dõi theo {name}.",
];

module.exports.data = {
	name: "pray",
	alias: ["caumay", "mayman"],
	description: "Cầu may mắn cho mình hoặc bạn bè (5 phút/lần)",
	type: 1,
	options: [
		{
			type: 6,
			name: "user",
			description: "Người bạn muốn cầu may cho (để trống = cầu cho mình)",
			required: false,
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
	cooldown: 0, // tự quản lý cooldown 5 phút trong lệnh
};

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}

	const giver = interaction.user;
	const target = interaction.options?.getUser("user") || giver;
	if (target.bot) {
		return interaction.reply({ content: "Bot thì tự may mắn sẵn rồi, cầu cho người thật đi nè 😄", ephemeral: true });
	}

	const now = new Date();
	// Tạo hồ sơ bằng upsert thay check-then-create.
	const ensureProfile = (userId) =>
		DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId },
			{ $setOnInsert: { userID: userId, level: 1, xp: 1, coin: 1000, starterGranted: true, luckPoints: 0 } },
			{ new: true, upsert: true },
		);
	let giverDB = await ensureProfile(giver.id);

	// Claim cooldown: vòng đầu điều kiện lastPray < now-5phút; trượt
	// thì đọc lại và retry CAS đúng giá trị lastPray vừa đọc, không
	// ghi vô điều kiện (hai lần cầu song song cùng fallback trước đây
	// đều qua). Tối đa 3 vòng.
	let claimed = null;
	for (let attempt = 0; attempt < 3 && !claimed; attempt++) {
		const lastPray = giverDB?.lastPray ? new Date(giverDB.lastPray).getTime() : 0;
		const waitMs = lastPray ? PRAY_COOLDOWN_MS - (now.getTime() - lastPray) : 0;
		if (waitMs > 0) {
			const totalSeconds = Math.max(1, Math.floor(waitMs / 1000));
			const minutes = Math.floor(totalSeconds / 60);
			const seconds = totalSeconds % 60;
			return interaction.reply({
				content: `🍀 Ngôi sao đang nghỉ một lát... cầu tiếp sau **${minutes} phút ${seconds} giây** nữa nha!`,
				ephemeral: true,
			});
		}
		const filter =
			attempt === 0 ?
				{
					userID: giver.id,
					$or: [{ lastPray: { $lt: new Date(now.getTime() - PRAY_COOLDOWN_MS) } }, { lastPray: { $exists: false } }, { lastPray: null }],
				}
			: giverDB?.lastPray ?
				{ userID: giver.id, lastPray: giverDB.lastPray }
			:	{ userID: giver.id, $or: [{ lastPray: { $exists: false } }, { lastPray: null }] };
		claimed = await DataBase.ZiUser.findOneAndUpdate(filter, { $set: { lastPray: now } }, { new: true });
		if (!claimed) {
			giverDB = await DataBase.ZiUser.findOne({ userID: giver.id });
			if (!giverDB) break;
		}
	}
	if (!claimed) {
		return interaction.reply({ content: "🍀 Vừa có lượt cầu khác chạy cùng lúc, đợi một nhịp rồi cầu lại nha!", ephemeral: true });
	}

	// Cộng điểm may mắn: upsert hồ sơ người nhận rồi $inc lấy số mới
	// từ chính update (không cộng tay từ snapshot cũ).
	await ensureProfile(target.id);
	const updatedTarget = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: target.id },
		{ $inc: { luckPoints: 1 } },
		{ new: true },
	);
	if (!updatedTarget) {
		return interaction.reply({ content: "🍀 Hệ thống trục trặc khi cộng điểm may mắn, thử lại sau nha!", ephemeral: true });
	}
	const newLuck = updatedTarget.luckPoints || 0;

	// Quest xã hội: chỉ tính khi cầu may cho người khác.
	if (target.id !== giver.id) {
		await updateQuestProgress(DataBase, giver.id, "pray", 1).catch(() => {});
	}

	const targetName = target.globalName || target.username;
	const line = PRAY_LINES[Math.floor(Math.random() * PRAY_LINES.length)].replace("{name}", `**${targetName}**`);
	const embed = new EmbedBuilder()
		.setTitle("🍀 Cầu may mắn")
		.setColor("#2ECC71")
		.setDescription(
			(target.id === giver.id ? `**${giver.globalName || giver.username}** tự cầu may cho mình.\n` : `**${giver.globalName || giver.username}** cầu may cho **${targetName}**.\n`) +
				`${line}\n\n🍀 Điểm may mắn của **${targetName}**: **${fmt(newLuck)}**`,
		)
		.setThumbnail(target.displayAvatarURL({ dynamic: true }))
		.setFooter({ text: BRAND_FOOTER, iconURL: interaction.client.user.displayAvatarURL() })
		.setTimestamp();

	return interaction.reply({ embeds: [embed] });
};
