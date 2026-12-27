function createSingleton(name) {
	let instance = null;

	return (value) => {
		if (!instance) {
			if (value) {
				instance = value;
			} else {
				console.error(`${name} has not been initialized. Please provide ${name} when calling for the first time.`);
				return false;
			}
		}
		return instance;
	};
}

const useAI = createSingleton("AI");
const useDB = createSingleton("Database");
const useClient = createSingleton("Client");
const useConfig = createSingleton("Config");
const useUntil = createSingleton("Until");
const useStatus = createSingleton("Status");
const useLogger = createSingleton("Logger");
const useWelcome = createSingleton("Welcome");
const useCommands = createSingleton("Commands");
const useFunctions = createSingleton("Functions");
const useCooldowns = createSingleton("Cooldowns");
const useGiveaways = createSingleton("Giveaways");
const useResponder = createSingleton("Responder");
const useHooks = new Map();
const useStore = new Map();

const modinteraction = async (message) => {
	/* =======================
	   Interaction content
	======================= */
	message.user = message.author;
	message.guildId = message.guild?.id ?? null;
	message.channelId = message.channel?.id ?? null;

	/* =======================
	   Reply helpers
	======================= */
	message.deferReply = async () => {
		await message.channel.sendTyping().catch(() => false);
		return true;
	};

	message.editReply = async (content) => {
		return message.reply(content);
	};

	message.followUp = async (content) => {
		return message.channel.send(content);
	};

	message.replyEphemeral = async (content) => {
		// fake ephemeral (DM user)
		try {
			return await message.author.send(content);
		} catch {
			return false;
		}
	};

	/* =======================
	   Content helpers
	======================= */
	const normalizeText = () => (Array.isArray(message.content) ? message.content.join(" ") : String(message.content));

	message.getText = normalizeText;

	message.getArgs = () => normalizeText().split(/\s+/);

	message.hasText = (text) => normalizeText().toLowerCase().includes(text.toLowerCase());

	/* =======================
	   Mention extractors
	======================= */
	const getIdsByRegex = (regex) => (normalizeText().match(regex) || []).map((v) => v.match(/\d+/)[0]);

	message.getUserId = () => getIdsByRegex(/<@!?(\d+)>/g);

	message.getChannelId = () => getIdsByRegex(/<#(\d+)>/g);

	message.getRoleId = () => getIdsByRegex(/<@&(\d+)>/g);

	message.getAllMentions = () => ({
		users: message.getUserId(),
		channels: message.getChannelId(),
		roles: message.getRoleId(),
	});

	/* =======================
	   Resolve objects (cache-safe)
	======================= */
	message.getUsers = () =>
		message
			.getUserId()
			.map((id) => message.client.users.cache.get(id))
			.filter(Boolean);

	message.getChannels = () =>
		message
			.getChannelId()
			.map((id) => message.guild?.channels.cache.get(id))
			.filter(Boolean);

	message.getRoles = () =>
		message
			.getRoleId()
			.map((id) => message.guild?.roles.cache.get(id))
			.filter(Boolean);

	/* =======================
	   Permission helpers
	======================= */
	message.isOwner = () => message.author.id === message.client.application?.owner?.id;

	message.hasPermission = (perm) => message.member?.permissions?.has(perm) ?? false;

	/* =======================
	   Cooldown helper
	======================= */
	message.cooldown = (map, time = 3000) => {
		if (map.has(message.author.id)) return false;
		map.set(message.author.id, true);
		setTimeout(() => map.delete(message.author.id), time);
		return true;
	};

	/* =======================
	   Utility
	======================= */
	message.isDM = () => !message.guild;
	message.isGuild = () => !!message.guild;
};

module.exports = {
	useAI,
	useDB,
	useClient,
	useConfig,
	useUntil,
	useStatus,
	useLogger,
	useWelcome,
	useCommands,
	useFunctions,
	useCooldowns,
	useGiveaways,
	useResponder,
	modinteraction,
	useHooks,
	useStore,
};
