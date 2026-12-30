// Cosmicstar v3.0 đợt 4: giao diện captcha chống farm + đội hình battle.
const {
	EmbedBuilder,
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	StringSelectMenuBuilder,
	ModalBuilder,
	TextInputBuilder,
	TextInputStyle,
} = require("discord.js");
const { fmt, rarityMeta, BRAND_FOOTER } = require("./gameEmbed.js");
const { challengeText } = require("./antiFarm.js");
const { ownedSpecies, resolveTeam, teamPower, MAX_TEAM_SPECIES } = require("./battleTeam.js");
const { WEAPONS, WEAPON_TIERS, ownedWeapons, equippedWeapon, weaponBonusOf, weaponLabel, SHARDS_PER_WEAPON } = require("./weapons.js");

// Embed + nút mở modal captcha (dùng ở cả slash, prefix và nút bấm).
function captchaPayload(result) {
	if (result.reason === "hard_lock") {
		const minutes = Math.max(1, Math.ceil((result.retryAfterMs || 0) / 60000));
		return {
			embeds: [
				new EmbedBuilder()
					.setTitle("🔒 Lệnh game đang tạm khóa")
					.setColor("#E74C3C")
					.setDescription(
						`Bạn đã trả lời sai captcha quá nhiều lần nên lệnh game tạm khóa khoảng **${minutes} phút**.\n` +
							"Lệnh thường và nhạc vẫn dùng bình thường nha!",
					)
					.setFooter({ text: BRAND_FOOTER }),
			],
			components: [],
		};
	}
	return {
		embeds: [
			new EmbedBuilder()
				.setTitle("🧮 Kiểm tra nhanh chống farm")
				.setColor("#F39C12")
				.setDescription(
					"Bạn vừa dùng lệnh game nhanh bất thường nên bot cần xác nhận bạn là người thật.\n\n" +
						`**Phép tính: ${challengeText(result.challenge)}**\n\n` +
						"Bấm nút bên dưới và nhập đáp án để mở khóa lệnh game. Sai 3 lần sẽ bị khóa 10 phút.",
				)
				.setFooter({ text: BRAND_FOOTER }),
		],
		components: [
			new ActionRowBuilder().addComponents(
				new ButtonBuilder().setCustomId("B_captcha_open").setLabel("Nhập đáp án").setStyle(ButtonStyle.Primary).setEmoji("🧮"),
			),
		],
	};
}

function captchaModal(challenge) {
	return new ModalBuilder()
		.setCustomId("M_captcha")
		.setTitle("🧮 Kiểm tra chống farm")
		.addComponents(
			new ActionRowBuilder().addComponents(
				new TextInputBuilder()
					.setCustomId("answer")
					.setLabel(`${challengeText(challenge)}`.slice(0, 45))
					.setStyle(TextInputStyle.Short)
					.setRequired(true)
					.setPlaceholder("Nhập đáp án, vd: 42"),
			),
		);
}

function teamLines(team) {
	if (!team.length) return "Chưa có thú nào — đi săn bằng `cs hunt` trước nha!";
	return team
		.map((entry) => `${entry.emoji} **${entry.displayName || entry.name}** ×${entry.count} · ${rarityMeta(entry.rarity).label}`)
		.join("\n");
}

// Màn hình cs doihinh: đội hiện tại + sức mạnh ước tính + vũ khí/mảnh,
// kèm menu chọn loài (tối đa 3), menu đeo vũ khí, nút đổi mảnh/xóa đội.
function teamPayload(userDB, userId) {
	const { team, source } = resolveTeam(userDB);
	const power = teamPower(team);
	const weapon = equippedWeapon(userDB);
	const bonus = weapon ? weaponBonusOf(weapon) : 0;
	const owned = ownedSpecies(userDB);
	const weapons = ownedWeapons(userDB);
	const shards = Math.max(0, Math.floor(userDB?.weaponShards || 0));

	const embed = new EmbedBuilder()
		.setTitle("⚔️ Đội hình battle")
		.setColor("#7C5CFF")
		.setDescription(
			(source === "chosen" ? "Đội bạn tự chọn đang được dùng khi battle." : "Chưa chọn đội riêng — battle tự xếp đội mạnh nhất.") +
				"\nChọn tối đa 3 loài ở menu bên dưới, hoặc gõ `cs doihinh chon mèo, cáo, rồng`.",
		)
		.addFields(
			{
				name: `🐾 Đội hiện tại (${source === "chosen" ? "tự chọn" : "tự xếp"})`,
				value: teamLines(team),
				inline: true,
			},
			{
				name: "💪 Sức mạnh ước tính",
				value:
					`**${fmt(Math.round(power * (1 + bonus)))}**` +
					(bonus ? ` (gốc ${fmt(Math.round(power))} + vũ khí ${Math.round(bonus * 100)}%)` : "") +
					`\nĐối thủ được ghép xứng tầm sức đội, vũ khí giúp tăng tỉ lệ thắng.`,
				inline: true,
			},
			{
				name: "🗡️ Vũ khí",
				value:
					(weapon ? `Đang đeo: ${weaponLabel(weapon)}` : "Chưa đeo vũ khí nào.") +
					`\nSở hữu: ${weapons.length ? weapons.map((code) => WEAPONS.find((w) => w.code === code)?.name).join(", ") : "chưa có"}` +
					`\n🧩 Mảnh vũ khí: **${fmt(shards)}** (đủ ${SHARDS_PER_WEAPON} mảnh đổi 1 vũ khí ngẫu nhiên)` +
					"\nVũ khí chỉ mở từ hộp quà hoặc đổi mảnh, không bán bằng Star.",
				inline: false,
			},
		)
		.setFooter({ text: BRAND_FOOTER })
		.setTimestamp();

	const components = [];
	if (owned.length) {
		components.push(
			new ActionRowBuilder().addComponents(
				new StringSelectMenuBuilder()
					.setCustomId(`S_team_pick:${userId}`)
					.setPlaceholder(`Chọn tối đa ${MAX_TEAM_SPECIES} loài vào đội...`)
					.setMinValues(1)
					.setMaxValues(Math.min(MAX_TEAM_SPECIES, owned.length))
					.addOptions(
						owned.slice(0, 25).map((row) => ({
							label: `${row.animal.displayName || row.animal.name} ×${row.owned}`.slice(0, 100),
							description: `${rarityMeta(row.rarity).label} · sức mạnh ${fmt(Math.round(row.power))}`.slice(0, 100),
							value: row.key,
							emoji: row.animal.emoji || "🐾",
						})),
					),
			),
		);
	}
	if (weapons.length) {
		components.push(
			new ActionRowBuilder().addComponents(
				new StringSelectMenuBuilder()
					.setCustomId(`S_weapon_pick:${userId}`)
					.setPlaceholder("Đeo vũ khí...")
					.setMinValues(1)
					.setMaxValues(1)
					.addOptions(
						weapons.map((code) => {
							const w = WEAPONS.find((item) => item.code === code);
							return {
								label: `${w.name} (+${Math.round(weaponBonusOf(w) * 100)}%)`.slice(0, 100),
								description: `Bậc ${WEAPON_TIERS[w.tier].label}`.slice(0, 100),
								value: w.code,
								emoji: w.emoji,
							};
						}),
					),
			),
		);
	}
	components.push(
		new ActionRowBuilder().addComponents(
			new ButtonBuilder()
				.setCustomId(`B_shard_exchange:${userId}`)
				.setLabel(`Đổi ${SHARDS_PER_WEAPON} mảnh lấy vũ khí`)
				.setStyle(ButtonStyle.Success)
				.setEmoji("🧩")
				.setDisabled(shards < SHARDS_PER_WEAPON),
			new ButtonBuilder()
				.setCustomId(`B_team_clear:${userId}`)
				.setLabel("Xóa đội tự chọn")
				.setStyle(ButtonStyle.Secondary)
				.setEmoji("↩️")
				.setDisabled(source !== "chosen"),
			new ButtonBuilder().setCustomId(`B_battleAgain:${userId}`).setLabel("Battle ngay").setStyle(ButtonStyle.Primary).setEmoji("⚔️"),
		),
	);
	return { embeds: [embed], components };
}

module.exports = { captchaPayload, captchaModal, teamPayload, teamLines };
