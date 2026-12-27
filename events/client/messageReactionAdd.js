// Cosmicstar v3.1 (nhóm A): starboard ⭐.
// Tin nhắn trong server được đủ ngưỡng ⭐ (không tính sao của chính
// tác giả và bot) sẽ được đăng vào kênh starboard kèm link gốc.
// Thêm ⭐ sau đó chỉ cập nhật số sao trên bài đã đăng (chống trùng
// bằng bản ghi ZiData, xem utils/starboardCore.js). Cần
// Partials.Reaction trong index.js để nhận reaction trên tin cũ.
const { Events, EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const {
	STAR_EMOJI,
	starboardDecision,
	getStarboardConfig,
	getStarboardRecord,
	saveStarboardRecord,
} = require("../../utils/starboardCore.js");
const { withLocks } = require("../../utils/keyedMutex.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");

module.exports = {
	name: Events.MessageReactionAdd,
	type: "events",
	enable: true,
};

function starboardEmbed(message, count) {
	const embed = new EmbedBuilder()
		.setColor("#FFD700")
		.setAuthor({
			name: message.member?.displayName || message.author?.username || "Thành viên",
			iconURL: message.author?.displayAvatarURL?.() || undefined,
		})
		.setDescription((message.content || "").slice(0, 1500) || "*(tin nhắn không có chữ, xem link gốc)*")
		.addFields(
			{ name: "⭐ Số sao", value: `**${count}**`, inline: true },
			{ name: "🔗 Tin nhắn gốc", value: `[Nhấn để xem](${message.url})`, inline: true },
		)
		.setFooter({ text: BRAND_FOOTER })
		.setTimestamp(message.createdAt || new Date());
	const image = message.attachments?.find?.((a) => a.contentType?.startsWith("image/") || /\.(png|jpe?g|gif|webp)$/i.test(a.url || ""));
	if (image) embed.setImage(image.url);
	return embed;
}

async function countStars(reaction, message) {
	try {
		const users = await reaction.users.fetch();
		let count = 0;
		for (const user of users.values()) {
			if (user.bot) continue;
			if (user.id === message.author?.id) continue; // tự sao không tính
			count += 1;
		}
		return count;
	} catch {
		return Math.max(0, reaction.count || 0);
	}
}

async function handleReaction(reaction, user) {
	if (user?.bot) return;
	if (reaction.emoji?.name !== STAR_EMOJI) return;
	// Partial (tin/reaction cũ chưa cache): fetch đầy đủ trước khi xử lý.
	if (reaction.partial) reaction = await reaction.fetch().catch(() => null);
	if (!reaction) return;
	let message = reaction.message;
	if (message?.partial) message = await message.fetch().catch(() => null);
	if (!message?.guild || message.author?.bot) return;

	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiGuild || !DataBase?.ZiData) return;
	const config = await getStarboardConfig(DataBase, message.guild.id);
	if (!config.enabled || !config.channelId) return;
	if (message.channel.id === config.channelId) return;

	// Khóa theo tin nhắn để hai ⭐ đến cùng lúc không đăng trùng hai bài.
	await withLocks([`starboard:${message.guild.id}:${message.id}`], async () => {
		const count = await countStars(reaction, message);
		const record = await getStarboardRecord(DataBase, message.guild.id, message.id);
		const decision = starboardDecision({
			count,
			threshold: config.threshold,
			alreadyPosted: Boolean(record?.starboardMessageId),
			channelId: message.channel.id,
			starboardChannelId: config.channelId,
			authorBot: Boolean(message.author?.bot),
		});
		if (decision === "skip") return;

		const starboardChannel =
			message.guild.channels.cache.get(config.channelId) ||
			(await message.guild.channels.fetch(config.channelId).catch(() => null));
		if (!starboardChannel?.send) return;
		const payload = {
			content: `⭐ **${count}** | <#${message.channel.id}>`,
			embeds: [starboardEmbed(message, count)],
		};

		if (decision === "update" && record?.starboardMessageId) {
			const existing = await starboardChannel.messages.fetch(record.starboardMessageId).catch(() => null);
			if (existing) {
				await existing.edit(payload).catch(() => {});
				await saveStarboardRecord(DataBase, message.guild.id, message.id, { ...record, count });
				return;
			}
			// Bài starboard đã bị xóa: đăng lại bài mới bên dưới.
		}
		const posted = await starboardChannel.send(payload);
		await saveStarboardRecord(DataBase, message.guild.id, message.id, {
			starboardMessageId: posted.id,
			channelId: message.channel.id,
			authorId: message.author.id,
			count,
		});
	});
}

module.exports.execute = async (reaction, user) => {
	try {
		await handleReaction(reaction, user);
	} catch (error) {
		useHooks.get("logger")?.error?.("[Cosmicstar] Starboard lỗi:", error?.message || error);
	}
};

module.exports.handleReaction = handleReaction;
