const { Client, Events, Message, PermissionsBitField, MessageFlags, EmbedBuilder } = require("discord.js");
const { useHooks, modinteraction } = require("zihooks");
const fs = require("fs");
const path = require("path");
const Cooldowns = useHooks.get("cooldowns");
const Commands = useHooks.get("Mcommands");
const Functions = useHooks.get("functions");
const config = useHooks.get("config");
const { getPlayer } = require("ziplayer");
const antiFarm = require("../../utils/antiFarm.js");
const { cooldownDisplayName, checkAndSetCooldown } = require("../../utils/cooldown.js");
const { captchaPayload } = require("../../utils/dot4Ui.js");

module.exports = {
	name: Events.MessageCreate,
	type: "events",
	enable: true,
};

/**
 *
 * @param { import("zihooks").CommandInteraction } message
 * @param { Client } client
 * @param { import("./../../lang/vi.js") } lang
 * @returns
 */
async function checkStatus(message, client, lang, command) {
	// Cosmicstar v3.3.0: OwnerID bypass mọi kiểm tra, xét trước ban
	// (đồng bộ với interactionCreate).
	if (config?.OwnerID?.includes(message.author.id)) return false;

	// Check permission (channel/permissionsFor có thể null -> không chặn oan)
	if (message.guild) {
		const permissions = message.channel?.permissionsFor?.(client.user);
		const hasPermission =
			!permissions || permissions.has([PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ViewChannel]);

		if (!hasPermission) {
			await message.reply({ content: lang.until.NOPermission, ephemeral: true });
			return true;
		}
	}
	// Check banned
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
		// File ban hỏng/thiếu quyền ghi: coi như không ai bị cấm.
	}
	if (bannedUsers.includes(message.author.id)) {
		await message
			.reply({
				content: lang.until.banned,
				flags: MessageFlags.Ephemeral,
			})
			.catch(() => {});
		return true;
	}

	// Check cooldown (Cosmicstar v3.2.1: lưu mốc hết hạn, xem utils/cooldown.js)
	const cooldownDuration = command?.data?.cooldown ?? config.defaultCooldownDuration ?? 3000;
	const { blocked, expirationTime } = checkAndSetCooldown(Cooldowns, message.author.id, cooldownDuration);

	if (blocked) {
		const expiredTimestamp = Math.round(expirationTime / 1_000);
		await message
			.reply({
				content: lang.until.cooldown
					.replace("{command}", cooldownDisplayName(message, command))
					.replace("{time}", `<t:${expiredTimestamp}:R>`),
				ephemeral: true,
			})
			.catch(() => {});
		return true;
	}
	return false;
}

/**
 * @param { object } fns
 * @param { Message } fns.message
 * @param { object } fns.command
 * @param { import("./../../lang/vi.js") } fns.lang
 */
async function checkMusicstat({ message, command, lang }) {
	let ops = {
		status: false,
	};

	if (!message?.guild) {
		await message.reply({ embeds: [new EmbedBuilder().setColor("Red").setDescription(`${lang.until.noGuild} `)] });
		return ops;
	}
	const voiceChannel = message.member?.voice?.channel;
	const player = getPlayer(`${message.guild.id}::${voiceChannel?.id}`);

	ops.player = player;
	// Flags live on command.data (same as interactionCreate); command.lock
	// was always undefined, so these checks never ran on the prefix path.
	if (command?.data?.lock) {
		if (!player?.connection) {
			await message.reply({ content: lang.music.NoPlaying, ephemeral: true });
			return ops;
		}
		// Kiểm tra xem có khóa player không
		if (player.userdata.LockStatus && player.userdata.requestedBy?.id !== message.author?.id) {
			await message.reply({ content: lang.until.noPermission, ephemeral: true });
			return ops;
		}
	}
	if (command?.data?.ckeckVoice) {
		const userVoiceChannel = message.member?.voice?.channel;
		if (!userVoiceChannel) {
			await message.reply({ content: lang.music.NOvoiceMe, ephemeral: true });
			return ops;
		}
	}
	ops.status = true;
	return ops;
}

/**
 * Cosmicstar v3.3.0: gán args prefix vào option theo vị trí.
 * - Option STRING chỉ nuốt toàn bộ phần còn lại khi nó là option CUỐI;
 *   ở giữa nó chỉ lấy một token, nếu không các option sau bị nuốt mất
 *   (vd "cs role add @user Tên Role" / lệnh string+integer).
 * - USER (6) / CHANNEL (7) / ROLE (8) / MENTIONABLE (9): parse mention
 *   <@id>, <#id>, <@&id> hoặc id trần, tra trong mentions/cache của
 *   guild; không parse được thì lấy mention kế tiếp cùng loại.
 * - Option không có arg tương ứng thì để undefined để getter trả null
 *   (trước đây string thành "", user thành mention đầu tiên lặp lại).
 */
function parsePrefixOptions(optionDefs, args, message) {
	const values = {};
	let cursor = 0;
	const mentionQueues = {
		users: [...(message.mentions?.users?.values?.() || [])],
		channels: [...(message.mentions?.channels?.values?.() || [])],
		roles: [...(message.mentions?.roles?.values?.() || [])],
	};
	const takeMention = (kind, id) => {
		const queue = mentionQueues[kind];
		const index = id ? queue.findIndex((item) => item?.id === id) : 0;
		if (index >= 0 && queue[index]) return queue.splice(index, 1)[0];
		return null;
	};

	optionDefs.forEach((opt, index) => {
		if (cursor >= args.length) return;
		const token = args[cursor];
		const isLast = index === optionDefs.length - 1;

		switch (opt.type) {
			case 3: // STRING
				values[opt.name] = isLast ? args.slice(cursor).join(" ") : token;
				cursor = isLast ? args.length : cursor + 1;
				break;
			case 6: { // USER
				const id = token.match(/^<@!?(\d+)>$/)?.[1] || (/^\d+$/.test(token) ? token : null);
				values[opt.name] =
					takeMention("users", id) ||
					(id ? message.guild?.members?.cache?.get(id)?.user || message.client?.users?.cache?.get(id) : null) ||
					null;
				cursor += 1;
				break;
			}
			case 7: { // CHANNEL
				const id = token.match(/^<#(\d+)>$/)?.[1] || (/^\d+$/.test(token) ? token : null);
				values[opt.name] =
					takeMention("channels", id) ||
					(id ? message.guild?.channels?.cache?.get(id) || message.client?.channels?.cache?.get(id) : null) ||
					null;
				cursor += 1;
				break;
			}
			case 8: { // ROLE
				const id = token.match(/^<@&(\d+)>$/)?.[1] || (/^\d+$/.test(token) ? token : null);
				values[opt.name] = takeMention("roles", id) || (id ? message.guild?.roles?.cache?.get(id) : null) || null;
				cursor += 1;
				break;
			}
			case 9: { // MENTIONABLE (user hoặc role)
				const userId = token.match(/^<@!?(\d+)>$/)?.[1];
				const roleId = token.match(/^<@&(\d+)>$/)?.[1];
				values[opt.name] =
					(userId && takeMention("users", userId)) ||
					(roleId && takeMention("roles", roleId)) ||
					takeMention("users", null) ||
					takeMention("roles", null) ||
					null;
				cursor += 1;
				break;
			}
			case 11: // ATTACHMENT: lấy từ message.attachments ở getter
				break;
			default: // INTEGER (4), BOOLEAN (5), NUMBER (10), còn lại
				values[opt.name] = token;
				cursor += 1;
				break;
		}
	});

	return values;
}

/**
 * @param { Message } message
 */
async function handleMessageCommand(message) {
	if (!message.client.isReady()) return;

	if (message.author.bot) return;

	const prefix = config?.prefix || "z!";

	if (!message.content?.toLowerCase().startsWith(prefix.toLowerCase())) return;

	const args = message.content.slice(prefix.length).trim().split(/ +/).filter(Boolean);
	const commandName = args.shift()?.toLowerCase();
	if (!commandName) return;
	const command = Commands.get(commandName);

	if (!command) return;
	// Get the user's language preference
	const langfunc = Functions.get("ZiRank");

	const lang = await langfunc.execute({ user: message.author, XpADD: 1, member: message.member }); // member: role thưởng cấp (v3.1)

	modinteraction(message);

	const commandStatus = await checkStatus(message, message.client, lang, command);

	if (commandStatus) return;
	if (command.data?.default_member_permissions && command.data.default_member_permissions === "0") {
		// DM thì message.member là null: không chứng minh được quyền
		// Administrator thì chặn, thay vì crash đọc .permissions của null.
		if (!message.member?.permissions?.has(PermissionsBitField.Flags.Administrator)) {
			return message.reply({ content: lang.until.noPermission, ephemeral: true });
		}
	}

	// Cosmicstar đợt 4: captcha chống farm cho lệnh game qua prefix.
	// Owner bypass; lệnh thường/nhạc/quản trị không bị đếm.
	if (antiFarm.isGameAction(command.data?.name) && !config?.OwnerID?.includes(message.author.id)) {
		const farmCheck = antiFarm.check(message.author.id);
		if (!farmCheck.allowed) {
			await message.reply(captchaPayload(farmCheck)).catch(() => {});
			return;
		}
	}

	try {
		useHooks
			.get("logger")
			.debug(
				`Messenger received: ${command.data.name} >> User: ${message.author?.username} >> Guild: ${message?.guild?.name} (${message?.guildId})`,
			);

		let cmdops = null;
		if (command?.data.category == "musix") {
			const sts = await checkMusicstat({ message, command, lang });
			if (!sts.status) return;
			cmdops = sts;
		}

		message.getFlag = (name) => {
			const index = args.indexOf(`${config.Moptions || "--"}${name}`);
			if (index === -1) return null;
			const value = args[index + 1];
			args.splice(index, 2);
			return value ?? null;
		};

		if (command.run) {
			await command.run({ message, args, lang, ...cmdops });
		} else if (command.execute) {
			const options = {
				_options: {},
				_subcommand: null,
				_subcommandGroup: null,
				getSubcommandGroup: function () {
					return this._subcommandGroup;
				},
				getSubcommand: function () {
					return this._subcommand;
				},
				get: function (name) {
					const val = this._options[name];
					return val !== undefined ? { value: val, user: val, member: val, role: val, channel: val } : null;
				},
				getString: function (name) {
					const val = this._options[name];
					return val !== undefined ? String(val) : null;
				},
				getUser: function (name) {
					const val = this._options[name];
					return val && val.id ? val : null;
				},
				getMember: function (name) {
					const user = this.getUser(name);
					return user ? message.guild?.members.cache.get(user.id) : null;
				},
				getBoolean: function (name) {
					// Thiếu option -> null như slash thật, để pattern
					// `getBoolean("x") ?? true` hoạt động đúng.
					const val = this._options[name];
					if (val === undefined || val === null || val === "") return null;
					if (typeof val === "boolean") return val;
					const normalized = String(val).toLowerCase();
					if (["true", "1", "yes", "on"].includes(normalized)) return true;
					if (["false", "0", "no", "off"].includes(normalized)) return false;
					return null;
				},
				getInteger: function (name) {
					const val = parseInt(this._options[name]);
					return isNaN(val) ? null : val;
				},
				getChannel: function (name) {
					const val = this._options[name];
					return val && val.id ? val : null;
				},
				getRole: function (name) {
					const val = this._options[name];
					return val && val.id ? val : null;
				},
				getMentionable: function (name) {
					return this._options[name] || null;
				},
				getNumber: function (name) {
					const val = parseFloat(this._options[name]);
					return isNaN(val) ? null : val;
				},
				getAttachment: function (name) {
					return message.attachments?.first?.() || null;
				},
			};

			const commandData = command.data;
			let currentArgs = [...args];

			if (commandData.options && commandData.options.length > 0) {
				const firstOption = commandData.options[0];
				if (firstOption.type === 1 || firstOption.type === 2) {
					// Subcommand or SubcommandGroup
					const subName = currentArgs.shift()?.toLowerCase();
					let subData = commandData.options.find((o) => o.name.toLowerCase() === subName);
					if (subData?.type === 2) {
						// Group: token kế tiếp mới là subcommand thật.
						const innerName = currentArgs.shift()?.toLowerCase();
						const innerData = subData.options?.find((o) => o.name.toLowerCase() === innerName);
						if (innerData) {
							options._subcommandGroup = subData.name;
							subData = innerData;
						} else if (innerName) {
							currentArgs.unshift(innerName);
						}
					}
					if (subData && subData.type === 1) {
						options._subcommand = subData.name;
						options._options = parsePrefixOptions(subData.options || [], currentArgs, message);
					} else if (subName) {
						currentArgs.unshift(subName);
					}
				} else {
					// Root options
					options._options = parsePrefixOptions(commandData.options, currentArgs, message);
				}
			}

			message.options = options;
			await command.execute({ interaction: message, lang, ...cmdops });
		}
	} catch (error) {
		console.error(`Error executing message command ${command.data?.name}:`, error);
	}
}

// Cosmicstar v3.3.0: bọc try TOÀN THÂN (ZiRank/checkStatus/modinteraction
// trước đây nằm ngoài try — lỗi ở đó làm lệnh prefix chết im lặng).
// DM (message.member null) cũng không còn crash ở các guard phía trên.
module.exports.execute = async (message) => {
	try {
		await handleMessageCommand(message);
	} catch (error) {
		console.error("messageCommands dispatcher error:", error);
		await message?.reply?.({ content: "There was an error while executing this command!" }).catch(() => {});
	}
};
