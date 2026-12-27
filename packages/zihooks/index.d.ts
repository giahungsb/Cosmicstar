import type { Client, Message, User, TextBasedChannel, Role, PermissionResolvable } from "discord.js";

import { Logger } from "winston";

export class customMap extends Map {
	constructor(entries?: readonly (readonly [string, any])[] | null);
}

export interface CommandInteraction extends Message {
	/* =======================
	   Interaction-like
	======================= */
	user: User;
	guildId: string | null;

	deferReply(): Promise<boolean>;
	editReply(content: string | object): Promise<Message>;
	followUp(content: string | object): Promise<Message>;
	replyEphemeral(content: string | object): Promise<Message | false>;

	/* =======================
	   Content helpers
	======================= */
	getText(): string;
	getArgs(): string[];
	hasText(text: string): boolean;

	/* =======================
	   Mention extractors
	======================= */
	getUserId(): string[];
	getChannelId(): string[];
	getRoleId(): string[];
	getAllMentions(): {
		users: string[];
		channels: string[];
		roles: string[];
	};

	/* =======================
	   Resolve objects
	======================= */
	getUsers(): User[];
	getChannels(): TextBasedChannel[];
	getRoles(): Role[];

	/* =======================
	   Permission helpers
	======================= */
	isOwner(): boolean;
	hasPermission(perm: PermissionResolvable): boolean;

	/* =======================
	   State helpers
	======================= */
	isDM(): boolean;
	isGuild(): boolean;

	/* =======================
	   Cooldown helper
	======================= */
	cooldown(map: Map<string, any>, time?: number): boolean;
}

export function useAI(AI?: any): any;
export function useDB(DB?: any): any;
export function useUtils(Utils?: any): any;
export function useClient(Client?: Client): Client;
export function useConfig(Config?: Object): Object;
export function useUntil(Until?: any): any;
export function useGiveaways(Giveaways?: any): any;
export function useStatus(Status?: Object): Object;
export function useLogger(Logger?: Logger): Logger;
export function useWelcome(Welcome?: any): customMap;
export function useCommands(Commands?: any): customMap;
export function useFunctions(Functions?: any): customMap;
export function useCooldowns(Cooldowns?: any): customMap;
export function useResponder(Responder?: any): customMap;
export function modinteraction(message?: Message): CommandInteraction;

/**
 * @description Hooks store commands and data
 * @example
 * const { useHooks } = require("@zibot/zihooks");
 * useHooks.set("myHook", myHook);
 * const myHook = useHooks.get("myHook");
 * @returns {customMap}
 */

export const useHooks: customMap;
/**
 * @description Store store commands and data
 * @example
 * const { useStore } = require("@zibot/zihooks");
 * useStore.set("myStore", myStore);
 * const myStore = useStore.get("myStore");
 * @returns {customMap}
 */

export const useStore: customMap;
