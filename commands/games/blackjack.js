const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ComponentType } = require("discord.js");
const { useHooks } = require("zihooks");
const { updateQuestProgress } = require("./quests.js");
const { ensureStarterGrant } = require("../../utils/starterGrant.js");

// Cosmicstar v3.4.1: cọc 100 Star trừ TRƯỚC khi chia bài, có điều kiện
// coin >= 100. Trước đây không trừ cọc, thắng cộng 100/xì bàn 150 còn
// thua chỉ trừ tối đa số dư hiện có (clamp trong ZiRank) và bỏ ván xấu
// chờ timeout chỉ mất tối đa 100 — EV dương, farm vô hạn, nhất là khi
// số dư gần 0. Nay: hòa hoàn cọc 100, thắng nhận về 200 (+100), xì bàn
// nhận về 250 (+150), thua/timeout mất cọc. Người được mời chỉ bị trừ
// cọc sau khi tự bấm "Chấp nhận"; từ chối/hết giờ mời thì hoàn cọc cho
// người mời, không ép ai vào ván.
const openBlackjackUsers = new Set();
const BLACKJACK_STAKE = 100;
const PAYOUT_BY_RESULT = { blackjack: 250, win: 200, tie: 100, lose: 0 };

module.exports.data = {
	name: "blackjack",
	description: "Chơi trò chơi blackjack (cọc 100 Star)",
	type: 1,
	options: [
		{
			name: "opponent",
			description: "Người bạn muốn thách đấu (họ phải bấm chấp nhận mới vào ván)",
			type: 6,
			required: false,
		},
	],
	integration_types: [0],
	contexts: [0, 1],
};

async function deductStake(DataBase, userId) {
	return DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, coin: { $gte: BLACKJACK_STAKE } },
		{ $inc: { coin: -BLACKJACK_STAKE } },
		{ new: true },
	);
}

// Cộng tiền (hoàn cọc/trả thưởng) và kiểm kết quả thật: trả số Star đã
// ghi được (0 nếu update trượt/lỗi) để báo đúng giao dịch.
async function creditCoins(DataBase, userId, amount) {
	if (!amount) return 0;
	try {
		const updated = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId },
			{ $inc: { coin: amount } },
			{ new: true },
		);
		return updated ? amount : 0;
	} catch (error) {
		console.error("Blackjack credit error:", error);
		return 0;
	}
}

module.exports.execute = async ({ interaction, lang }) => {
	if (!useHooks) {
		console.error("useHooks is not available");
		return (
			interaction?.reply?.({ content: "System is under maintenance, please try again later.", ephemeral: true }) ||
			console.error("No interaction available")
		);
	}
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang bảo trì, vui lòng thử lại sau.", ephemeral: true });
	}

	const opponent = interaction.options.getUser("opponent");
	if (opponent && (opponent.bot || opponent.id === interaction.user.id))
		return interaction.reply({ content: "Bạn không thể thách đấu người này.", ephemeral: true });

	// Chỉ khóa người mời lúc đầu; opponent chỉ bị khóa (và trừ cọc) khi
	// đã bấm chấp nhận.
	if (openBlackjackUsers.has(interaction.user.id)) {
		return interaction.reply({
			content: "🃏 Đang có một ván Blackjack chưa xong — chốt ván đó trước rồi mở ván mới nha!",
			ephemeral: true,
		});
	}
	openBlackjackUsers.add(interaction.user.id);
	const lockedIds = new Set([interaction.user.id]);
	const releaseGame = () => lockedIds.forEach((id) => openBlackjackUsers.delete(id));

	const players = [interaction.user];
	let invitePending = Boolean(opponent);
	let settled = false;
	let busy = false; // khóa in-flight chống bấm đúp trong lúc deferUpdate/ghi DB

	// Trừ cọc người mời trước khi hiện bài/mời: không đủ 100 thì không mở ván.
	try {
		await ensureStarterGrant(DataBase, interaction.user.id).catch(() => null);
		const charged = await deductStake(DataBase, interaction.user.id);
		if (!charged) {
			releaseGame();
			const fresh = await DataBase.ZiUser.findOne({ userID: interaction.user.id }).catch(() => null);
			const balance = Number(fresh?.coin || 0);
			return interaction.reply({
				content:
					fresh && balance >= BLACKJACK_STAKE
						? "❌ Giao dịch cọc chưa ghi được, bạn thử lại sau vài giây nha!"
						: `❌ Blackjack cọc ${BLACKJACK_STAKE} Star mà bạn chỉ có ${balance.toLocaleString()} Star. Kiếm thêm Star rồi quay lại nha!`,
				ephemeral: true,
			});
		}
	} catch (error) {
		releaseGame();
		throw error;
	}

	const createDeck = () => {
		const suits = ["♠️", "♥️", "♦️", "♣️"];
		const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
		const deck = [];
		for (const suit of suits) for (const rank of ranks) deck.push({ suit, rank });
		return deck;
	};
	const shuffle = (array) => {
		for (let i = array.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[array[i], array[j]] = [array[j], array[i]];
		}
		return array;
	};
	const handValue = (hand) => {
		let value = 0;
		let aces = 0;
		for (const card of hand) {
			if (card.rank === "A") {
				value += 11;
				aces += 1;
			} else if (["K", "Q", "J"].includes(card.rank)) value += 10;
			else value += Number(card.rank);
		}
		while (value > 21 && aces) {
			value -= 10;
			aces -= 1;
		}
		return value;
	};
	const formatHand = (hand) => hand.map((c) => `${c.rank}${c.suit}`).join(" ");

	// Bài chỉ chia khi ván thật sự bắt đầu (solo ngay, PvP sau khi đối
	// thủ chấp nhận) để không ai thấy bài xấu rồi tìm cách hủy ván.
	let deck = [];
	let dealerHand = [];
	let dealerState = { blackjack: false, natural21: false };
	const playerHands = {};
	const playerStates = {};
	let currentPlayerIndex = 0;

	const advanceToNextPlayer = () => {
		while (currentPlayerIndex < players.length && playerStates[players[currentPlayerIndex].id].stand) {
			currentPlayerIndex++;
		}
	};

	const dealCards = () => {
		deck = shuffle(createDeck());
		dealerHand = [deck.pop(), deck.pop()];
		dealerState = { blackjack: false, natural21: false };
		if (dealerHand[0].rank === "A" && dealerHand[1].rank === "A") dealerState.blackjack = true;
		else if (handValue(dealerHand) === 21) dealerState.natural21 = true;
		players.forEach((p) => {
			const hand = [deck.pop(), deck.pop()];
			playerHands[p.id] = hand;
			const state = { stand: false, bust: false, blackjack: false, natural21: false };
			if (hand[0].rank === "A" && hand[1].rank === "A") {
				state.blackjack = true;
				state.stand = true;
			} else if (handValue(hand) === 21) {
				state.natural21 = true;
				state.stand = true;
			}
			playerStates[p.id] = state;
		});
		currentPlayerIndex = 0;
		advanceToNextPlayer();
	};

	const inviteButtons = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId("bj_accept").setLabel("Chấp nhận (cọc 100 Star)").setStyle(ButtonStyle.Success),
		new ButtonBuilder().setCustomId("bj_decline").setLabel("Từ chối").setStyle(ButtonStyle.Secondary),
	);
	const playButtons = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId("hit").setLabel("Rút").setStyle(ButtonStyle.Primary),
		new ButtonBuilder().setCustomId("stand").setLabel("Dừng").setStyle(ButtonStyle.Danger),
	);

	const renderDescription = (revealDealer = false) => {
		const lines = players.map((p) => {
			const label = players.length === 1 ? "bạn" : p.toString();
			const hand = playerHands[p.id] || [];
			const state = playerStates[p.id] || {};
			const total = state.blackjack ? "Xì bàn" : handValue(hand);
			return `**Bài của ${label}**: ${formatHand(hand)} (Tổng: ${total})`;
		});
		const dealerTotal = dealerState.blackjack ? "Xì bàn" : handValue(dealerHand);
		const dealerShown = revealDealer ? `${formatHand(dealerHand)} (Tổng: ${dealerTotal})` : `${formatHand([dealerHand[0]])} ??`;
		lines.push(`**Bài của nhà cái**: ${dealerShown}`);
		if (!revealDealer && players.length > 1 && currentPlayerIndex < players.length) {
			lines.push(`**Lượt hiện tại**: ${players[currentPlayerIndex]}`);
		}
		lines.push(`💰 Cọc mỗi người: **${BLACKJACK_STAKE} Star** · thắng nhận về 200 · xì bàn 250 · hòa hoàn cọc`);
		return lines.join("\n");
	};

	let embed;
	let replyPayload;
	if (invitePending) {
		embed = new EmbedBuilder()
			.setTitle("Blackjack — lời thách đấu")
			.setColor("#5865F2")
			.setDescription(
				`${interaction.user} thách đấu ${opponent} với cọc **${BLACKJACK_STAKE} Star** mỗi người.\n` +
					`${opponent} bấm **Chấp nhận** mới bị trừ cọc và chia bài; từ chối hoặc hết 60 giây thì ván hủy, người mời được hoàn cọc.`,
			);
		replyPayload = { content: `${opponent}, bạn được mời chơi Blackjack!`, embeds: [embed], components: [inviteButtons] };
	} else {
		dealCards();
		embed = new EmbedBuilder().setTitle("Blackjack").setColor("#5865F2").setDescription(renderDescription());
		replyPayload = { embeds: [embed], components: [playButtons] };
	}

	let collector;
	try {
		await interaction.reply(replyPayload);
		const message = await interaction.fetchReply();
		collector = message.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60000 });
	} catch (error) {
		// Hiện ván lỗi sau khi đã trừ cọc: hoàn cọc rồi mới ném lỗi.
		await creditCoins(DataBase, interaction.user.id, BLACKJACK_STAKE);
		releaseGame();
		throw error;
	}

	const disableButtons = (row) => row.components.forEach((btn) => btn.setDisabled(true));

	const endGame = async (fields, footerText) => {
		disableButtons(playButtons);
		disableButtons(inviteButtons);
		collector.stop("finished");
		embed = new EmbedBuilder().setTitle("Blackjack").setColor("#5865F2").setDescription(renderDescription(true)).addFields(fields);
		if (footerText) embed.setFooter({ text: footerText });
		await interaction.editReply({ content: null, embeds: [embed], components: [playButtons] }).catch((error) => {
			console.error("Blackjack editReply error:", error);
		});
	};

	const resultFor = (p, dealerTotal) => {
		const total = handValue(playerHands[p.id]);
		const state = playerStates[p.id];
		if (state.blackjack) return dealerState.blackjack ? "tie" : "blackjack";
		if (dealerState.blackjack) return "lose";
		if (state.bust) return "lose";
		if (dealerState.natural21) return state.natural21 ? "tie" : "lose";
		if (state.natural21) return dealerTotal === 21 ? "tie" : "win";
		if (dealerTotal > 21 || total > dealerTotal) return "win";
		if (total === dealerTotal) return "tie";
		return "lose";
	};

	const fieldFor = (user, result, credited) => {
		const payout = PAYOUT_BY_RESULT[result];
		const label = result === "blackjack" ? "Xì bàn" : result === "win" ? "Thắng" : result === "tie" ? "Hòa" : "Thua";
		let money;
		if (payout === 0) money = `-${BLACKJACK_STAKE} Star (mất cọc)`;
		else if (credited === payout) money = `+${payout - BLACKJACK_STAKE} Star (nhận về ${payout})`;
		else money = `chưa ghi được ${payout} Star nhận về — báo admin kiểm tra nha`;
		return { name: user.username, value: `${label} · ${money}`, inline: true };
	};

	// Chốt ván: overrides = { userId: "lose" | "refund" } cho timeout
	// (người câu giờ thua cọc, người chưa tới lượt hoàn cọc); người còn
	// lại xét bài với nhà cái như thường.
	const settleGame = async (overrides = {}, footerText) => {
		if (settled) return;
		settled = true;
		while (!dealerState.blackjack && !dealerState.natural21 && handValue(dealerHand) < 17) dealerHand.push(deck.pop());
		const dealerTotal = handValue(dealerHand);
		const fields = [];
		for (const p of players) {
			const override = overrides[p.id];
			if (override === "refund") {
				const credited = await creditCoins(DataBase, p.id, BLACKJACK_STAKE);
				fields.push({
					name: p.username,
					value:
						credited === BLACKJACK_STAKE
							? `Hoàn cọc ${BLACKJACK_STAKE} Star (chưa tới lượt)`
							: `chưa hoàn được cọc ${BLACKJACK_STAKE} Star — báo admin nha`,
					inline: true,
				});
				continue;
			}
			const result = override === "lose" ? "lose" : resultFor(p, dealerTotal);
			const credited = await creditCoins(DataBase, p.id, PAYOUT_BY_RESULT[result]);
			fields.push(fieldFor(p, result, credited));
			if (result === "win" || result === "blackjack") {
				await updateQuestProgress(DataBase, p.id, "gamble", 1).catch((error) =>
					console.error("Blackjack quest error:", error),
				);
			}
		}
		await endGame(fields, footerText);
	};

	const cancelInvite = async (footerText) => {
		if (settled) return;
		settled = true;
		invitePending = false;
		const credited = await creditCoins(DataBase, interaction.user.id, BLACKJACK_STAKE);
		disableButtons(inviteButtons);
		collector.stop("finished");
		const cancelEmbed = new EmbedBuilder()
			.setTitle("Blackjack — ván đã hủy")
			.setColor("#5865F2")
			.setDescription(footerText)
			.setFooter({
				text:
					credited === BLACKJACK_STAKE
						? `Đã hoàn cọc ${BLACKJACK_STAKE} Star cho ${interaction.user.username}.`
						: `Chưa hoàn được cọc ${BLACKJACK_STAKE} Star cho ${interaction.user.username} — báo admin kiểm tra nha.`,
			});
		await interaction.editReply({ content: null, embeds: [cancelEmbed], components: [inviteButtons] }).catch((error) => {
			console.error("Blackjack cancel editReply error:", error);
		});
	};

	const nextPlayer = async () => {
		currentPlayerIndex++;
		advanceToNextPlayer();
		if (currentPlayerIndex >= players.length) {
			await settleGame();
		} else {
			embed = EmbedBuilder.from(embed).setDescription(renderDescription());
			await interaction.editReply({ embeds: [embed], components: [playButtons] });
		}
	};

	const acceptInvite = async (i) => {
		if (openBlackjackUsers.has(opponent.id)) {
			await i
				.followUp({ content: "🃏 Bạn đang có một ván Blackjack chưa xong nên chưa vào ván này được.", ephemeral: true })
				.catch(() => {});
			return cancelInvite(`${opponent.username} đang bận ván khác nên ván này hủy.`);
		}
		// Khóa + trừ cọc opponent chỉ sau khi họ đã bấm chấp nhận.
		openBlackjackUsers.add(opponent.id);
		lockedIds.add(opponent.id);
		await ensureStarterGrant(DataBase, opponent.id).catch(() => null);
		let charged = null;
		try {
			charged = await deductStake(DataBase, opponent.id);
		} catch (error) {
			console.error("Blackjack opponent stake error:", error);
		}
		if (!charged) {
			const fresh = await DataBase.ZiUser.findOne({ userID: opponent.id }).catch(() => null);
			const balance = Number(fresh?.coin || 0);
			await i
				.followUp({
					content:
						fresh && balance >= BLACKJACK_STAKE
							? "❌ Giao dịch cọc chưa ghi được, ván hủy nha."
							: `❌ Blackjack cọc ${BLACKJACK_STAKE} Star mà bạn chỉ có ${balance.toLocaleString()} Star nên chưa vào ván được.`,
					ephemeral: true,
				})
				.catch(() => {});
			return cancelInvite(`${opponent.username} chưa đủ ${BLACKJACK_STAKE} Star để cọc nên ván hủy.`);
		}
		invitePending = false;
		players.push(opponent);
		dealCards();
		collector.resetTimer?.();
		embed = new EmbedBuilder().setTitle("Blackjack").setColor("#5865F2").setDescription(renderDescription());
		await interaction.editReply({ content: null, embeds: [embed], components: [playButtons] });
		if (currentPlayerIndex >= players.length) await settleGame();
	};

	collector.on("collect", async (i) => {
		if (settled) return;
		if (busy) {
			return i.reply({ content: "⏳ Đang xử lý lượt trước, đợi một chút nha!", ephemeral: true }).catch(() => {});
		}
		busy = true;
		try {
			if (invitePending) {
				if (i.user.id !== opponent.id) {
					return await i.reply({ content: `Chỉ ${opponent} mới trả lời lời mời này được.`, ephemeral: true });
				}
				await i.deferUpdate();
				if (settled || !invitePending) return;
				if (i.customId === "bj_accept") await acceptInvite(i);
				else if (i.customId === "bj_decline") await cancelInvite(`${opponent.username} đã từ chối thách đấu.`);
				return;
			}
			const player = players[currentPlayerIndex];
			if (!player) return;
			if (i.user.id !== player.id) {
				return await i.reply({ content: `Chỉ ${player} mới có thể sử dụng các nút này.`, ephemeral: true });
			}
			await i.deferUpdate();
			// Bấm đúp/lượt đã qua trong lúc defer: kiểm lại settled + lượt.
			if (settled || players[currentPlayerIndex]?.id !== player.id) return;
			if (i.customId === "hit") {
				playerHands[player.id].push(deck.pop());
				if (handValue(playerHands[player.id]) > 21) {
					playerStates[player.id].bust = true;
					playerStates[player.id].stand = true;
					await nextPlayer();
				} else {
					embed = EmbedBuilder.from(embed).setDescription(renderDescription());
					await interaction.editReply({ embeds: [embed], components: [playButtons] });
				}
			} else if (i.customId === "stand") {
				playerStates[player.id].stand = true;
				await nextPlayer();
			}
		} catch (error) {
			console.error("Blackjack collect error:", error);
		} finally {
			busy = false;
		}
	});

	collector.on("end", async (_, reason) => {
		try {
			if (reason !== "time" || settled) return;
			if (invitePending) {
				await cancelInvite(`${opponent.username} không trả lời trong 60 giây nên ván hủy.`);
				return;
			}
			const overrides = {};
			players.forEach((p, index) => {
				if (index === currentPlayerIndex) overrides[p.id] = "lose";
				else if (index > currentPlayerIndex) overrides[p.id] = "refund";
			});
			const staller = players[currentPlayerIndex];
			await settleGame(
				overrides,
				staller
					? `Hết thời gian! ${staller.username} chưa chốt bài nên tính thua, mất cọc ${BLACKJACK_STAKE} Star.`
					: "Trò chơi đã hết thời gian!",
			);
		} catch (error) {
			console.error("Blackjack timeout error:", error);
		} finally {
			releaseGame();
		}
	});

	if (!invitePending && currentPlayerIndex >= players.length) {
		await settleGame();
	}
};

module.exports._openBlackjackUsers = openBlackjackUsers;
module.exports._BLACKJACK_STAKE = BLACKJACK_STAKE;
module.exports._PAYOUT_BY_RESULT = PAYOUT_BY_RESULT;
