// Cosmicstar v3.4.17: giao diện gọn lệnh cs autohunt / cs autobattle.
// Prefix-only (data.slash=false) để slash global giữ nguyên 99/100 theo
// chốt chặn phát hành; tắt phiên bằng lệnh hoặc nút bấm.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { useHooks } = require("zihooks");
const {
	startSession,
	stopSession,
	getSession,
	statusText,
	progressPercent,
	AUTOHUNT_INTERVAL_MS,
	AUTOBATTLE_INTERVAL_MS,
} = require("./autoCore.js");
const { fmt } = require("./gameEmbed.js");

const LABELS = {
	autohunt: { icon: "🏹", title: "Autohunt", intervalText: "30 giây/lượt, mỗi lượt bằng 3 hunt tay", costText: "120 Star/lượt x3 thú" },
	autobattle: { icon: "⚔️", title: "Autobattle", intervalText: "1 phút/trận", costText: "150 Star/trận" },
};

// Học cơ chế OwO: cs autohunt 1000 (ngân sách Star) hoặc cs autohunt 1h
// / 30p (thời lượng gửi đi). Số liệu nguyên bản Cosmicstar.
function parsePlan(raw) {
	const text = String(raw || "").trim().toLowerCase().replace(/\./g, "");
	const duration = text.match(/^(\d+)\s*(p|phut|phút|m|h|gio|giờ)$/);
	if (duration) {
		const amount = Number(duration[1]);
		const minutes = ["h", "gio", "giờ"].includes(duration[2]) ? amount * 60 : amount;
		return { durationMs: Math.min(minutes, 120) * 60000 };
	}
	if (/^\d+$/.test(text)) return { budget: Number(text) };
	return {};
}

function normalizeAction(raw) {
	const text = String(raw || "").trim().toLowerCase();
	if (["tat", "tắt", "stop", "off", "dung", "dừng"].includes(text)) return "tat";
	if (["trangthai", "status", "xem"].includes(text)) return "trangthai";
	return "bat"; // bat/bật/on/để trống đều là bật
}

// XP + quest cho từng lượt tự động, như hunt/battle tay (lỗi chỉ bỏ qua).
async function onAutoRound(session, outcome) {
	const DataBase = useHooks.get("db");
	const ZiRank = useHooks.get("functions")?.get("ZiRank");
	if (session.kind === "autohunt") {
		const { recordHuntProgress } = require("./weekly.js");
		await recordHuntProgress(DataBase, session.userId, { starPoints: outcome.points || 0, streak: 1, now: new Date() }).catch(() => null);
		const { updateQuestProgress } = require("../commands/games/quests.js");
		await updateQuestProgress(DataBase, session.userId, "hunt", 1).catch(() => null);
		const xp = Math.floor((outcome.animal?.xp || 10) * (outcome.isShiny ? 2 : 1)) + (outcome.lootbox?.xpReward || 0);
		if (ZiRank) await ZiRank.execute({ user: { id: session.userId }, XpADD: xp, CoinADD: 0 }).catch(() => null);
	} else {
		if (outcome.victory) {
			const { updateQuestProgress } = require("../commands/games/quests.js");
			await updateQuestProgress(DataBase, session.userId, "battle", 1).catch(() => null);
		}
		if (ZiRank) await ZiRank.execute({ user: { id: session.userId }, XpADD: outcome.xpReward || 0, CoinADD: 0 }).catch(() => null);
	}
}

function progressBar(percent) {
	const filled = Math.round(percent / 10);
	return `${"█".repeat(filled)}${"░".repeat(10 - filled)} ${percent}%`;
}

function statusEmbed(kind, session) {
	const label = LABELS[kind];
	const percent = progressPercent(session);
	const unit = kind === "autohunt" ? "thú" : "trận";
	return new EmbedBuilder()
		.setTitle(`${label.icon} ${label.title} đang chạy`)
		.setColor("#7C5CFF")
		.setDescription(
			`${progressBar(percent)}\n` +
			`**${session.stats.rounds}/${session.maxRounds} ${unit}** · ` +
			(kind === "autohunt" ? "30 giây/lượt · 3 thú/lượt · 120 Star/lượt" : "1 phút/trận · 150 Star/trận"),
		);
}

function makeAutoCommand(kind) {
	const label = LABELS[kind];
	return {
		data: {
			name: kind,
			alias: kind === "autohunt" ? ["tusansan", "autosansan"] : ["tudanh", "autodanh"],
			description: `${label.title} tự động tối đa 2 giờ (chỉ prefix cs ${kind})`,
			type: 1,
			slash: false, // prefix-only: slash global đang 99/100
			options: [
				{
					type: 3,
					name: "action",
					description: "bat (mặc định) / tat / trangthai",
					required: false,
					choices: [
						{ name: "Bật", value: "bat" },
						{ name: "Tắt", value: "tat" },
						{ name: "Trạng thái", value: "trangthai" },
					],
				},
			],
			integration_types: [0, 1],
			contexts: [0, 1, 2],
			dm_permission: true,
			nsfw: false,
			cooldown: 0,
		},
		execute: async ({ interaction }) => {
			const DataBase = useHooks.get("db");
			if (!DataBase?.ZiUser) {
				return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
			}
			const userId = interaction.user.id;
			const rawAction = interaction.options?.getString?.("action");
			const action = normalizeAction(rawAction);
			const plan = action === "bat" ? parsePlan(rawAction) : {};
			const channel = interaction.channel;

			if (action === "tat") {
				const stopped = await stopSession(DataBase, userId);
				if (!stopped.ok) {
					return interaction.reply({ content: `${label.icon} Bạn chưa bật phiên tự động nào. Bật bằng \`cs ${kind}\` nha!`, ephemeral: true });
				}
				return interaction.reply({ content: `${label.icon} Đã tắt ${label.title}.`, ephemeral: true });
			}
			if (action === "trangthai") {
				const session = getSession(userId);
				return interaction.reply({
					content: session ? statusText(session) : `${label.icon} Chưa có phiên tự động nào đang chạy. Bật bằng \`cs ${kind}\` nha!`,
					ephemeral: true,
				});
			}

			const notify = async (text) => {
				if (channel?.send) await channel.send({ content: `<@${userId}> ${text}` }).catch(() => null);
			};
			const started = await startSession(
				DataBase,
				{ kind, userId, channelId: channel?.id, guildId: interaction.guild?.id || null, notify, ...plan },
				{ onRound: onAutoRound },
			);
			if (!started.ok) {
				const message =
					started.reason === "already_running" ?
						`⏳ Bạn đang có phiên tự động chạy rồi (một phiên/người thôi).${started.session ? ` ${statusText(started.session)}` : " Đợi vài giây rồi thử lại nha!"}`
					: started.reason === "no_team" ?
						"⚔️ Đội hình chưa có thú để đánh — săn vài con bằng `cs hunt` rồi quay lại nha!"
					: started.reason === "insufficient" ?
						`❌ Không đủ Star: cần **${fmt(started.cost)} Star** cho lượt đầu, bạn có **${fmt(started.coin)} Star**. Kiếm thêm bằng \`/daily\`, \`cs dilam\`, \`cs rutque\` nha!`
					:	"Hệ thống chưa sẵn sàng, thử lại sau vài giây nha!";
				return interaction.reply({ content: message, ephemeral: true });
			}
			const row = new ActionRowBuilder().addComponents(
				new ButtonBuilder().setCustomId(`B_autoStop:${userId}`).setLabel(`Tắt ${label.title}`).setStyle(ButtonStyle.Danger).setEmoji("⏹️"),
			);
			const sent = await interaction.reply({ embeds: [statusEmbed(kind, started.session)], components: [row] });
			const statusMessage = sent?.edit ? sent : await interaction.fetchReply?.().catch(() => null);
			if (statusMessage?.edit) {
				started.session.statusMessage = statusMessage;
				started.session.statusTimer = setInterval(() => {
					if (!getSession(userId)) return clearInterval(started.session.statusTimer);
					statusMessage.edit({ embeds: [statusEmbed(kind, started.session)], components: [row] }).catch(() => null);
				}, 5000);
				started.session.statusTimer.unref?.();
			}
			return sent;
		},
	};
}

module.exports = { makeAutoCommand, normalizeAction, parsePlan, onAutoRound, LABELS, AUTOHUNT_INTERVAL_MS, AUTOBATTLE_INTERVAL_MS };
