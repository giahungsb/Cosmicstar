const { EmbedBuilder } = require("discord.js");
const { useHooks } = require("zihooks");
const { teamPayload } = require("../../utils/dot4Ui.js");
const { saveTeam, ownedSpecies, MAX_TEAM_SPECIES } = require("../../utils/battleTeam.js");
const { findWeapon, equipWeapon, exchangeShards, weaponLabel, SHARDS_PER_WEAPON } = require("../../utils/weapons.js");
const { findSpecies, normalizeName } = require("../../utils/speciesInfo.js");
const { BRAND_FOOTER } = require("../../utils/gameEmbed.js");

// Cosmicstar v3.0 đợt 4: tự chọn đội battle (tối đa 3 loài), đeo vũ khí,
// đổi mảnh lấy vũ khí. Không tham số = xem đội + menu chọn.
//   cs doihinh chon mèo, cáo, rồng   (chọn đội theo tên loài)
//   cs doihinh deo kiếm sao băng     (đeo vũ khí đã sở hữu)
//   cs doihinh doi manh              (đổi 10 mảnh lấy vũ khí ngẫu nhiên)
//   cs doihinh xoa                   (xóa đội tự chọn, về tự xếp)
module.exports.data = {
	name: "doihinh",
	alias: ["team", "doihinhbattle"],
	description: "Xem/chọn đội hình battle, đeo vũ khí, đổi mảnh vũ khí",
	type: 1,
	options: [
		{
			type: 3,
			name: "hanhdong",
			description: "Để trống xem đội · chon mèo, cáo · deo kiếm sao băng · doi manh · xoa",
			required: false,
		},
	],
	integration_types: [0, 1],
	contexts: [0, 1, 2],
	dm_permission: true,
	nsfw: false,
};

async function loadUser(DataBase, userId) {
	let userDB = await DataBase.ZiUser.findOne({ userID: userId });
	if (!userDB) {
		userDB = await DataBase.ZiUser.create({
			userID: userId,
			level: 1,
			xp: 1,
			volume: 100,
			color: "Random",
			coin: 1000,
			starterGranted: true,
			totalAnimals: 0,
			huntStats: {},
		});
	}
	return userDB;
}

function notice(interaction, title, description, color = "#7C5CFF") {
	return interaction.reply({
		embeds: [new EmbedBuilder().setTitle(title).setColor(color).setDescription(description).setFooter({ text: BRAND_FOOTER })],
		ephemeral: true,
	});
}

module.exports.execute = async ({ interaction }) => {
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiUser) return notice(interaction, "⚠️ Hệ thống đang khởi tạo", "Đợi vài giây rồi thử lại nha!", "#FFD700");

	const userId = interaction.user.id;
	const raw = (interaction.options?.getString("hanhdong") || "").trim();
	const normalized = normalizeName(raw);
	let userDB = await loadUser(DataBase, userId);

	if (!raw) return interaction.reply(teamPayload(userDB, userId));

	if (normalized === "xoa" || normalized === "clear") {
		await DataBase.ZiUser.findOneAndUpdate({ userID: userId }, { $set: { battleTeam: [] } }, { new: true });
		userDB = await loadUser(DataBase, userId);
		return interaction.reply(teamPayload(userDB, userId));
	}

	if (normalized === "doi manh" || normalized === "doimanh" || normalized === "exchange") {
		const result = await exchangeShards(DataBase, userId);
		if (!result.ok) {
			return notice(
				interaction,
				"🧩 Chưa đủ mảnh",
				`Bạn có **${result.shards}** mảnh, cần ${SHARDS_PER_WEAPON} mảnh để đổi 1 vũ khí. Mở hộp quà bằng \`cs lootbox\` để kiếm thêm mảnh nha!`,
				"#E74C3C",
			);
		}
		userDB = await loadUser(DataBase, userId);
		const payload = teamPayload(userDB, userId);
		payload.content = result.duplicate
			? `🧩 Đổi mảnh ra trùng ${result.weapon.name} nên được hoàn +${result.refundedShards} mảnh.`
			: `🎉 Đổi mảnh thành công: nhận ${weaponLabel(result.weapon)}!`;
		return interaction.reply(payload);
	}

	if (normalized.startsWith("deo ") || normalized.startsWith("equip ")) {
		const query = raw.replace(/^\S+\s+/, "");
		const weapon = findWeapon(query);
		if (!weapon) return notice(interaction, "❔ Không thấy vũ khí này", `Thử gõ đúng tên, vd \`cs doihinh deo kiếm sao băng\`.`, "#E74C3C");
		const result = await equipWeapon(DataBase, userId, weapon.code);
		if (!result.ok) {
			return notice(interaction, "🗡️ Chưa sở hữu vũ khí này", `Bạn chưa có ${weaponLabel(weapon)}. Vũ khí mở từ hộp quà hoặc đổi ${SHARDS_PER_WEAPON} mảnh nha!`, "#E74C3C");
		}
		userDB = await loadUser(DataBase, userId);
		const payload = teamPayload(userDB, userId);
		payload.content = `🗡️ Đã đeo ${weaponLabel(weapon)}.`;
		return interaction.reply(payload);
	}

	if (normalized.startsWith("chon ") || normalized.startsWith("pick ") || raw.includes(",")) {
		const listText = normalized.startsWith("chon ") || normalized.startsWith("pick ") ? raw.replace(/^\S+\s+/, "") : raw;
		const names = listText.split(",").map((part) => part.trim()).filter(Boolean).slice(0, MAX_TEAM_SPECIES);
		const owned = new Set(ownedSpecies(userDB).map((row) => row.key));
		const keys = [];
		const missing = [];
		for (const name of names) {
			const { found } = findSpecies(name);
			const key = found ? `${found.rarity}_${found.animal.name}` : null;
			if (!key || !owned.has(key)) missing.push(name);
			else if (!keys.includes(key)) keys.push(key);
		}
		if (!keys.length || missing.length) {
			return notice(
				interaction,
				"🐾 Chưa chọn được đội",
				`Không tìm thấy trong vườn của bạn: **${missing.join(", ") || listText}**.\n` +
					"Gõ tên loài đang sở hữu, cách nhau dấu phẩy, vd `cs doihinh chon mèo, cáo, rồng`.",
				"#E74C3C",
			);
		}
		const result = await saveTeam(DataBase, userId, keys);
		if (!result.ok) return notice(interaction, "🐾 Chưa chọn được đội", "Có loài bạn không còn sở hữu nữa, kiểm tra lại vườn thú nha!", "#E74C3C");
		userDB = await loadUser(DataBase, userId);
		const payload = teamPayload(userDB, userId);
		payload.content = "⚔️ Đã lưu đội tự chọn cho battle!";
		return interaction.reply(payload);
	}

	return notice(
		interaction,
		"⚔️ Đội hình battle",
		"Cách dùng:\n• `cs doihinh` — xem đội + menu chọn\n• `cs doihinh chon mèo, cáo, rồng` — chọn tối đa 3 loài\n• `cs doihinh deo kiếm sao băng` — đeo vũ khí\n• `cs doihinh doi manh` — đổi 10 mảnh lấy vũ khí\n• `cs doihinh xoa` — xóa đội tự chọn",
	);
};
