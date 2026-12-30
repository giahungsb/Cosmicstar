const { REST, Routes } = require("discord.js");
const { useHooks } = require("zihooks");

// Cosmicstar v3.4.9: Discord giới hạn 100 chat-input command mỗi phạm vi.
// data.slash=false là prefix-only, owner chỉ deploy DevGuild. Payload phải
// bỏ field nội bộ, nếu không REST có thể từ chối cả đợt deploy.
const COMMAND_FIELDS = ["name", "name_localizations", "description", "description_localizations", "options", "default_member_permissions", "dm_permission", "nsfw", "type", "integration_types", "contexts", "handler"];
const OPTION_FIELDS = ["type", "name", "name_localizations", "description", "description_localizations", "required", "choices", "options", "channel_types", "min_value", "max_value", "min_length", "max_length", "autocomplete"];
const CHOICE_FIELDS = ["name", "name_localizations", "value"];
const LIMITS = { 1: 100, 2: 15, 3: 15, 4: 1 };

function pick(source, fields) {
	const out = {};
	for (const field of fields) if (source?.[field] !== undefined) out[field] = source[field];
	return out;
}
function sanitizeOption(option) {
	const clean = pick(option, OPTION_FIELDS);
	if (Array.isArray(option?.choices)) clean.choices = option.choices.map((choice) => pick(choice, CHOICE_FIELDS));
	if (Array.isArray(option?.options)) clean.options = option.options.map(sanitizeOption);
	return clean;
}
function sanitizeCommand(data) {
	const clean = pick(data, COMMAND_FIELDS);
	clean.type = data?.type ?? 1;
	if (Array.isArray(data?.options)) clean.options = data.options.map(sanitizeOption);
	if (clean.type === 2 || clean.type === 3) {
		delete clean.description;
		delete clean.description_localizations;
		delete clean.options;
	}
	return clean;
}
function validateOptions(options, path, errors) {
	if (options === undefined) return;
	if (!Array.isArray(options)) return errors.push(`${path}: options không phải mảng`);
	if (options.length > 25) errors.push(`${path}: ${options.length} options, tối đa 25`);
	const seen = new Set();
	let optionalSeen = false;
	for (const option of options) {
		const optionPath = `${path}.${option?.name || "?"}`;
		if (!option?.name || String(option.name).length > 32) errors.push(`${optionPath}: tên option không hợp lệ`);
		if (seen.has(option?.name)) errors.push(`${optionPath}: trùng tên option`);
		seen.add(option?.name);
		if (!option?.description || String(option.description).length > 100) errors.push(`${optionPath}: description phải dài 1-100 ký tự`);
		if (!Number.isInteger(option?.type) || option.type < 1 || option.type > 11) errors.push(`${optionPath}: type option không hợp lệ`);
		if (option?.type > 2) {
			if (option.required && optionalSeen) errors.push(`${optionPath}: option required đứng sau option optional`);
			if (!option.required) optionalSeen = true;
		}
		if (option?.choices !== undefined) {
			if (!Array.isArray(option.choices) || option.choices.length > 25) errors.push(`${optionPath}: choices tối đa 25`);
			else for (const choice of option.choices) {
				if (!choice?.name || String(choice.name).length > 100 || choice.value === undefined) errors.push(`${optionPath}: choice không hợp lệ`);
			}
		}
		validateOptions(option?.options, optionPath, errors);
	}
}
function validateCommands(commands, scope) {
	const errors = [];
	const seen = new Set();
	const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
	for (const command of commands) {
		const type = command?.type ?? 1;
		const key = `${type}:${String(command?.name || "").toLowerCase()}`;
		if (seen.has(key)) errors.push(`${scope}: trùng command ${command?.name} (type ${type})`);
		seen.add(key);
		if (counts[type] !== undefined) counts[type] += 1;
		else errors.push(`${scope}: ${command?.name || "?"} có type ${type} không hợp lệ`);
		if (!command?.name || String(command.name).length > 32) errors.push(`${scope}: tên command không hợp lệ: ${command?.name || "?"}`);
		if (type === 1) {
			if (command.name !== String(command.name).toLowerCase()) errors.push(`${scope}: /${command.name} phải viết thường`);
			if (!command.description || String(command.description).length > 100) errors.push(`${scope}: /${command.name} description phải dài 1-100 ký tự`);
			validateOptions(command.options, `/${command.name}`, errors);
		}
	}
	for (const [type, limit] of Object.entries(LIMITS)) {
		if (counts[type] > limit) errors.push(`${scope}: ${counts[type]} command type ${type}, tối đa ${limit}`);
	}
	return { errors, counts };
}
function classifyCommands(commands) {
	const groups = { global: [], owner: [], prefixOnly: [], grouped: [] };
	for (const command of commands || []) {
		const data = command?.data;
		if (!data?.name) continue;
		if (data.slash === false) groups.prefixOnly.push(data.name);
		else if (data.slashParent) groups.grouped.push(`${data.name}->/${data.slashParent}`);
		else if (data.owner) groups.owner.push(sanitizeCommand(data));
		else groups.global.push(sanitizeCommand(data));
	}
	return groups;
}
function commandValues(collection) {
	if (!collection) return [];
	if (typeof collection.values === "function") return [...collection.values()];
	return Array.isArray(collection) ? collection : [];
}
function errorText(error) {
	const details = error?.rawError?.errors || error?.errors;
	return [error?.code ? `code=${error.code}` : null, error?.status ? `status=${error.status}` : null, error?.message || String(error), details ? JSON.stringify(details) : null].filter(Boolean).join(" | ");
}

async function deploy(client) {
	const config = useHooks.get("config");
	const logger = useHooks.get("logger");
	const manager = useHooks.get("functions")?.get("guildCommandManager");
	const groups = classifyCommands(commandValues(useHooks.get("commands")));
	const rest = new REST().setToken(process.env.TOKEN);
	const log = (message) => { logger?.info?.(message); console.log(message); };
	const logError = (message, error) => {
		const text = error ? `${message}: ${errorText(error)}` : message;
		if (logger?.error) logger.error(text); else logger?.info?.(text);
		console.error(text);
		client?.errorLog?.(text);
	};
	const globalCounts = validateCommands(groups.global, "global").counts;
	log(`[deploy] global=${groups.global.length} (chat=${globalCounts[1]}, user-context=${globalCounts[2]}, message-context=${globalCounts[3]}), owner=${groups.owner.length}, prefix-only=${groups.prefixOnly.length}, grouped=${groups.grouped.length}${groups.grouped.length ? ` (${groups.grouped.join(", ")})` : ""}`);

	const putCommands = async (label, route, body) => {
		const { errors } = validateCommands(body, label);
		if (errors.length) {
			logError(`[deploy] Không deploy ${label} vì payload không hợp lệ:\n- ${errors.join("\n- ")}`);
			return false;
		}
		try {
			await rest.put(route, { body });
			log(`[deploy] Đã deploy ${body.length} ${label} command.`);
			client?.errorLog?.(`Successfully reloaded ${body.length} ${label} application [/] commands.`);
			return true;
		} catch (error) {
			logError(`[deploy] REST lỗi khi deploy ${label} (${body.length} command)`, error);
			return false;
		}
	};
	const getGuildCustomCommands = async (guildId) => {
		const db = useHooks.get("db");
		if (!db?.ZiGuildCommand || !manager) return [];
		const records = await db.ZiGuildCommand.find({ guildId, enabled: true });
		const built = await Promise.all(records.map((record) => manager.execute({ action: "buildSlashData", record })));
		return built.filter(Boolean).map(sanitizeCommand);
	};

	// Tách từng nhóm: global lỗi không chặn owner/guild-custom.
	await putCommands("global", Routes.applicationCommands(client.user.id), groups.global);

	const guildIds = config?.DevGuild || [];
	const devGuildSet = new Set(guildIds);
	for (const guildId of guildIds) {
		try {
			let customCommands = [];
			try { customCommands = await getGuildCustomCommands(guildId); }
			catch (error) { logError(`[deploy] Không đọc được guild-custom của ${guildId}, vẫn deploy owner`, error); }
			let body = [...groups.owner, ...customCommands];
			if (customCommands.length && validateCommands(body, `owner+custom:${guildId}`).errors.length) {
				logError(`[deploy] Guild-custom của ${guildId} không hợp lệ/trùng owner, chỉ deploy owner`);
				body = groups.owner;
			}
			await putCommands(`owner:${guildId}`, Routes.applicationGuildCommands(client.user.id, guildId), body);
		} catch (error) {
			logError(`[deploy] Lỗi deploy owner cho guild ${guildId}`, error);
		}
	}

	try {
		const db = useHooks.get("db");
		if (db?.ZiGuildCommand && manager) {
			const allCustom = await db.ZiGuildCommand.find({ enabled: true });
			const grouped = new Map();
			for (const record of allCustom) {
				if (devGuildSet.has(record.guildId)) continue;
				if (!grouped.has(record.guildId)) grouped.set(record.guildId, []);
				grouped.get(record.guildId).push(record);
			}
			for (const [guildId, records] of grouped) {
				try {
					const built = await Promise.all(records.map((record) => manager.execute({ action: "buildSlashData", record })));
					await putCommands(`guild-custom:${guildId}`, Routes.applicationGuildCommands(client.user.id, guildId), built.filter(Boolean).map(sanitizeCommand));
				} catch (error) {
					logError(`[deploy] Lỗi deploy guild-custom cho guild ${guildId}`, error);
				}
			}
		}
	} catch (error) {
		logError("[deploy] Không đọc được danh sách guild-custom", error);
	}
}

module.exports = deploy;
module.exports.sanitizeCommand = sanitizeCommand;
module.exports.validateCommands = validateCommands;
module.exports.classifyCommands = classifyCommands;
