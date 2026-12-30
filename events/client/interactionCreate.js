const { Events, CommandInteraction, PermissionsBitField, MessageFlags, EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const config = useHooks.get("config");
const fs = require("fs");
const path = require("path");
const Cooldowns = useHooks.get("cooldowns");
const Commands = useHooks.get("commands");
const Functions = useHooks.get("functions");
const { getPlayer } = require("ziplayer");
const antiFarm = require("../../utils/antiFarm.js");
const { isUiComponent, cooldownDisplayName, checkAndSetCooldown } = require("../../utils/cooldown.js");
const { captchaPayload } = require("../../utils/dot4Ui.js");

async function checkStatus(interaction, client, lang, command) {
	// Cosmicstar v3.3.0: OwnerID bypass mọi kiểm tra (quyền kênh, ban,
	// cooldown) — phải xét TRƯỚC ban, nếu không chủ bot lỡ bị đưa vào
	// danh sách cấm là tự khóa mình ngoài bot.
	if (config?.OwnerID?.includes(interaction.user.id)) return false;

	if (interaction.guild) {
		// channel/permissionsFor có thể null (kênh chưa cache, thread lạ):
		// không kiểm chứng được thì không chặn oan, handler tự lỗi sẽ
		// được dispatcher bắt ở vòng try ngoài.
		const permissions = interaction.channel?.permissionsFor?.(client.user);
		const hasPermission =
			!permissions || permissions.has([PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ViewChannel]);

		if (!hasPermission) {
			const response = { content: lang.until.NOPermission, ephemeral: true };
			if (interaction.deferred || interaction.replied) await interaction.editReply(response);
			else await interaction.reply(response);
			return true;
		}
	}

	const configPath = path.join(__dirname, "../../jsons/developer.json");
	let bannedUsers = [];
	try {
		if (!fs.existsSync(configPath)) {
			fs.mkdirSync(path.dirname(configPath), { recursive: true });
			fs.writeFileSync(configPath, JSON.stringify({ bannedUsers: [] }, null, 4));
		}
		const devConfig = JSON.parse(fs.readFileSync(configPath, "utf8"));
		if (Array.isArray(devConfig.bannedUsers)) bannedUsers = devConfig.bannedUsers;
	} catch {
		// File ban hỏng/thiếu quyền ghi: coi như không ai bị cấm thay vì
		// làm sập mọi lệnh.
	}
	if (bannedUsers.includes(interaction.user.id)) {
		const response = { content: lang.until.banned, flags: MessageFlags.Ephemeral };
		if (interaction.deferred || interaction.replied) await interaction.editReply(response).catch(() => {});
		else await interaction.reply(response).catch(() => {});
		return true;
	}

	if (interaction.isModalSubmit()) return false;
	// Cosmicstar v3.2.1: nút bấm/menu chọn là điều hướng giao diện
	// (lật trang help, lọc zoo, hàng đợi nhạc...) — không áp cooldown
	// lệnh, nếu không bấm "Trang sau" liên tiếp sẽ bị chặn oan.
	if (isUiComponent(interaction)) return false;

	const cooldownDuration = command?.data?.cooldown ?? config.defaultCooldownDuration ?? 3000;
	const { blocked, expirationTime } = checkAndSetCooldown(Cooldowns, interaction.user.id, cooldownDuration);
	if (blocked) {
		const expiredTimestamp = Math.round(expirationTime / 1_000);
		const response = {
			content: lang.until.cooldown
				.replace("{command}", cooldownDisplayName(interaction, command))
				.replace("{time}", `<t:${expiredTimestamp}:R>`),
			ephemeral: true,
		};
		if (interaction.deferred || interaction.replied) await interaction.editReply(response).catch(() => {});
		else await interaction.reply(response).catch(() => {});
		return true;
	}

	return false;
}

async function checkMusicstat({ interaction, command, lang }) {
	const ops = { status: false };
	if (!interaction?.guild) {
		const response = { embeds: [new EmbedBuilder().setColor("Red").setDescription(`${lang.until.noGuild} `)] };
		if (interaction.deferred || interaction.replied) await interaction.editReply(response);
		else await interaction.reply(response);
		return ops;
	}

	const voiceChannel = interaction.member?.voice?.channel;
	const player = getPlayer(`${interaction.guild.id}::${voiceChannel?.id}`);
	ops.player = player;

	if (command.data?.lock) {
		if (!player?.connection) {
			const response = { content: lang.music.NoPlaying, ephemeral: true };
			if (interaction.deferred || interaction.replied) await interaction.editReply(response).catch(() => {});
			else await interaction.reply(response).catch(() => {});
			return ops;
		}
		if (player.userdata.LockStatus && player.userdata.requestedBy?.id !== interaction.user?.id) {
			const response = { content: lang.until.noPermission, ephemeral: true };
			if (interaction.deferred || interaction.replied) await interaction.editReply(response).catch(() => {});
			else await interaction.reply(response).catch(() => {});
			return ops;
		}
	}

	if (command.data?.ckeckVoice) {
		const userVoiceChannel = interaction.member?.voice?.channel;
		if (!userVoiceChannel) {
			const response = { content: lang.music.NOvoiceMe, ephemeral: true };
			if (interaction.deferred || interaction.replied) await interaction.editReply(response).catch(() => {});
			else await interaction.reply(response).catch(() => {});
			return ops;
		}
	}

	ops.status = true;
	return ops;
}

module.exports = { name: Events.InteractionCreate, type: "events" };

const EPHEMERAL_COMMANDS = new Set(["afk", "jtc", "encrypt", "decrypt", "listservers", "youtube", "noitu"]);

async function getAckOptions(command, interaction) {
	const value = command?.data?.ephemeral;
	let ephemeral = typeof value === "function" ? await value(interaction) : value === true;

	if (!ephemeral && EPHEMERAL_COMMANDS.has(interaction.commandName)) ephemeral = true;
	if (interaction.commandName === "genshin") ephemeral = ephemeral || interaction.options?.getSubcommand?.(false) === "claim";
	if (interaction.commandName === "confession") ephemeral = ephemeral || interaction.options?.getSubcommand?.(false) === "write";
	if (interaction.commandName === "tienich") ephemeral = ephemeral || ["encrypt", "decrypt"].includes(interaction.options?.getSubcommand?.(false));
	if (interaction.commandName === "guildcommand") {
		const subcommand = interaction.options?.getSubcommand?.(false);
		ephemeral = ephemeral || subcommand === "create" || subcommand === "list";
	}

	return ephemeral ? { flags: MessageFlags.Ephemeral } : undefined;
}

function hasComponentsV2(value) {
	return Boolean(value?.flags && (Number(value.flags) & MessageFlags.IsComponentsV2) === MessageFlags.IsComponentsV2);
}

function prepareMessengerEdit(value, messenger) {
	if (!value || typeof value !== "object" || Array.isArray(value)) return value;

	const edit = { ...value };
	const currentFlags = Number(messenger?.flags?.bitfield ?? messenger?.flags ?? 0);
	const requestedFlags = Number(edit.flags?.bitfield ?? edit.flags ?? 0);

	// Loading is a server-side interaction state. Do not copy Ephemeral/Loading
	// into Message.edit(); only IsComponentsV2 is a message-editable interaction flag.
	const isComponentsV2 = hasComponentsV2(value) || (currentFlags & MessageFlags.IsComponentsV2) === MessageFlags.IsComponentsV2;

	if (isComponentsV2) {
		edit.flags = requestedFlags | MessageFlags.IsComponentsV2;
	} else if (edit.flags !== undefined) {
		// Strip flags that Message.edit() cannot modify. Preserve only flags that
		// are valid for message editing, notably IsComponentsV2 and SuppressEmbeds.
		edit.flags = requestedFlags & (MessageFlags.IsComponentsV2 | MessageFlags.SuppressEmbeds);
		if (!edit.flags) delete edit.flags;
	}

	return edit;
}

async function bindMessenger(interaction, ackOptions) {
	const response = await interaction.deferReply({
		...(ackOptions || {}),
		withResponse: true,
	});

	const messenger = response?.resource?.message || (await interaction.fetchReply());

	if (!messenger?.edit) {
		throw new Error("Unable to create interaction messenger from deferred reply");
	}

	interaction.messenger = messenger;
	interaction.replyValue = undefined;

	const nativeEditReply = interaction.editReply.bind(interaction);

	interaction.editReply = async (value) => {
		interaction.replyValue = value;

		const editValue = {
			...(value && typeof value === "object" ? value : {}),
			content: typeof value === "string" ? value : (value?.content ?? ""),
		};

		return nativeEditReply(prepareMessengerEdit(editValue, interaction.messenger));
	};

	const nativeReply = interaction.reply?.bind(interaction);

	interaction.reply = async (value) => {
		interaction.replyValue = value;

		const editValue = {
			...(value && typeof value === "object" ? value : {}),
			content: typeof value === "string" ? value : (value?.content ?? ""),
		};

		return nativeEditReply(prepareMessengerEdit(editValue, interaction.messenger));
	};

	interaction.deferReply = async () => interaction;

	return messenger;
}

async function handleInteraction(interaction) {
	const { client, user } = interaction;
	if (!client.isReady()) return;

	let command;
	let commandType;
	let cmdops = null;
	const logger = useHooks.get("logger");

	if (
		interaction.isChatInputCommand() ||
		interaction.isAutocomplete() ||
		interaction.isMessageContextMenuCommand() ||
		interaction.isUserContextMenuCommand?.()
	) {
		command = Commands.get(interaction.commandName);
		if (!command && interaction.guildId)
			command = useHooks.get("guildCommands")?.get(`${interaction.guildId}:${interaction.commandName.toLowerCase()}`);
		commandType = "command";
	} else if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
		command = Functions.get(interaction.customId);
		// Cosmicstar: customId có tham số dạng "Tên:tham:số" thì định tuyến theo tên trước dấu ":"
		if (!command && interaction.customId.includes(":")) {
			command = Functions.get(interaction.customId.split(":")[0]);
		}
		commandType = "function";
	}

	if (!command) {
		logger?.debug?.(`No ${commandType} matching ${interaction.commandName || interaction.customId} was found.`);
		return;
	}

	const shouldDefer =
		interaction.isChatInputCommand() || interaction.isMessageContextMenuCommand() || interaction.isUserContextMenuCommand?.();
	if (shouldDefer && !interaction.deferred && !interaction.replied) {
		await bindMessenger(interaction, await getAckOptions(command, interaction));
	}

	const langfunc = Functions.get("ZiRank");
	// Cosmicstar v3.3.0: chỉ lệnh thật (slash/context) mới cộng 1 XP.
	// Nút bấm/menu/modal là điều hướng giao diện — cộng XP ở đây thì
	// bấm qua lại nút help/zoo là farm cấp vô hạn. Autocomplete giữ 0.
	const isCommandInteraction =
		interaction.isChatInputCommand() || interaction.isMessageContextMenuCommand() || interaction.isUserContextMenuCommand?.();
	const lang = await langfunc.execute({ user, XpADD: isCommandInteraction ? 1 : 0, member: interaction.member }); // member: role thưởng cấp (v3.1)

	try {
		if (interaction.isAutocomplete()) {
			await command?.autocomplete({ interaction, lang });
		} else {
			logger?.debug?.(
				`Interaction received: ${interaction?.commandName || interaction?.customId} >> User: ${interaction?.user?.username} >> Guild: ${interaction?.guild?.name} (${interaction?.guildId})`,
			);

			const status = await checkStatus(interaction, client, lang, command);
			logger?.debug?.(`Status check for ${interaction?.commandName || interaction?.customId}: ${status ? "Failed" : "Passed"}`);
			if (status) return;

			// Cosmicstar đợt 4: captcha chống farm cho lệnh/nút game khi
			// dùng nhanh bất thường. Owner bypass; lệnh thường/nhạc/quản
			// trị và handler captcha không bị đếm (utils/antiFarm.js).
			const actionName = interaction.commandName || String(interaction.customId || "").split(":")[0];
			if (antiFarm.isGameAction(actionName) && !config?.OwnerID?.includes(interaction.user.id)) {
				const farmCheck = antiFarm.check(interaction.user.id);
				if (!farmCheck.allowed) {
					const payload = captchaPayload(farmCheck);
					if (interaction.deferred || interaction.replied) await interaction.editReply(payload).catch(() => {});
					else await interaction.reply({ ...payload, ephemeral: true }).catch(() => {});
					return;
				}
			}

			if (command?.data.category == "musix") {
				const sts = await checkMusicstat({ interaction, command, lang });
				logger?.debug?.(
					`Music status check for ${interaction?.commandName || interaction?.customId}: ${sts.status ? "Passed" : "Failed"}`,
				);
				if (!sts.status) return;
				cmdops = sts;
			}
			await command.execute({ interaction, lang, ...cmdops });
		}
	} catch (error) {
		client.errorLog?.(`**${error.message}**`);
		client.errorLog?.(error.stack);
		console.error(error);
		const response = { content: "There was an error while executing this command!", ephemeral: true };
		if (interaction.isAutocomplete()) return;
		if (interaction.replied || interaction.deferred) await interaction.editReply(response).catch(() => {});
		else await interaction.reply(response).catch(() => {});
	}
}

// Cosmicstar v3.3.0: bọc try TOÀN THÂN dispatcher. Trước đây
// bindMessenger/ZiRank nằm ngoài try: lỗi ở đó (defer fail, DB sập)
// làm interaction treo "đang suy nghĩ" vô hạn và lỗi bị nuốt mất.
module.exports.execute = async (interaction) => {
	try {
		await handleInteraction(interaction);
	} catch (error) {
		console.error("interactionCreate dispatcher error:", error);
		interaction?.client?.errorLog?.(`**${error?.message || error}**`);
		if (interaction?.isAutocomplete?.()) return;
		const response = { content: "There was an error while executing this command!", ephemeral: true };
		try {
			if (interaction.replied || interaction.deferred) await interaction.editReply(response).catch(() => {});
			else await interaction.reply(response).catch(() => {});
		} catch {
			// Interaction đã hết hạn/không trả lời được nữa thì thôi.
		}
	}
};
