// Cosmicstar v3.4.0 (đợt C): bình chọn bằng nút bấm.
// Slash: /poll cauhoi:"Tối nay chơi gì?" luachon:"Săn thú | Hát karaoke | Xem phim"
// Prefix: cs poll Tối nay chơi gì? | Săn thú | Hát karaoke | Xem phim
// 2-5 lựa chọn, mỗi người 1 phiếu (đổi/rút được), người tạo hoặc admin
// bấm 🔒 để đóng và chốt kết quả %.
const { useHooks } = require("zihooks");
const { validatePollInput, createPoll, getPoll, savePoll } = require("../../utils/pollCore.js");
const { withLocks } = require("../../utils/keyedMutex.js");
const { pollPayload } = require("../../utils/serverUi.js");

module.exports.data = {
	name: "poll",
	alias: ["binhchon", "vote"],
	description: "Tạo bình chọn 2-5 lựa chọn, bỏ phiếu bằng nút bấm",
	type: 1,
	options: [
		{ type: 3, name: "cauhoi", description: "Câu hỏi bình chọn", required: true },
		{
			type: 3,
			name: "luachon",
			description: "Các lựa chọn cách nhau bằng dấu | (2-5 lựa chọn)",
			required: true,
		},
	],
	integration_types: [0],
	contexts: [0],
	cooldown: 10000,
};

module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild) return interaction.reply({ content: "Lệnh này chỉ dùng trong server nha.", ephemeral: true });
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData) return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });

	const checked = validatePollInput(
		interaction._pollQuestion ?? interaction.options?.getString?.("cauhoi"),
		interaction._pollOptions ?? interaction.options?.getString?.("luachon"),
	);
	if (!checked.ok) {
		return interaction.reply({
			content:
				checked.reason === "empty_question"
					? "Nhập câu hỏi bình chọn nè, vd `/poll cauhoi:\"Tối nay chơi gì?\" luachon:\"Săn thú | Hát karaoke\"`"
					: "Cần 2-5 lựa chọn cách nhau bằng dấu `|`, vd `luachon:\"Săn thú | Hát karaoke | Xem phim\"` nha.",
			ephemeral: true,
		});
	}

	const poll = await createPoll(DataBase, {
		guildId: interaction.guild.id,
		question: checked.question,
		options: checked.options,
		creatorId: interaction.user.id,
		channelId: interaction.channelId || interaction.channel?.id,
	});
	if (!poll) return interaction.reply({ content: "Tạo bình chọn bị lỗi, thử lại sau vài giây nha!", ephemeral: true });

	const sent = await interaction.reply(pollPayload(poll));
	if (sent?.id && sent.id !== poll.messageId) {
		// Nút bấm được ngay khi tin hiện: phải đọc lại bản mới nhất
		// trong cùng khóa với nút vote rồi chỉ gắn messageId, nếu ghi
		// bản cũ sẽ xóa mất phiếu vừa bỏ chen vào giữa hai bước.
		await withLocks([`poll:${poll.guildId}:${poll.pollId}`], async () => {
			const fresh = await getPoll(DataBase, poll.guildId, poll.pollId);
			if (fresh) await savePoll(DataBase, { ...fresh, messageId: sent.id });
		}).catch(() => {});
	}
	return sent;
};

module.exports.run = async ({ message, args }) => {
	const text = (args || []).join(" ");
	const segments = text.split("|").map((s) => s.trim()).filter(Boolean);
	message._pollQuestion = segments[0] || "";
	message._pollOptions = segments.slice(1).join(" | ");
	message.options = { getString: () => null };
	return module.exports.execute({ interaction: message });
};
