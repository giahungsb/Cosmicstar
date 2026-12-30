// Cosmicstar v3.4.0 (đợt C): cửa hàng role server mua bằng Star ✨.
// Role KHÔNG tự cấp miễn phí (chốt của chị Đặng): thành viên kiếm Star
// rồi mua role ở đây. Ngoại lệ duy nhất là role xác minh (/xacminh).
//
// Slash: /muarole xem | mua role:@Role
//        /muarole them role:@Role gia:500 [nhan:...] [emoji:...] (admin)
//        /muarole xoa role:@Role · /muarole suagia role:@Role gia:800 (admin)
// Prefix: cs muarole · cs muarole mua @Role · cs muarole them @Role 500
//         cs muarole xoa @Role · cs muarole suagia @Role 800
const { PermissionsBitField } = require("discord.js");
const { useHooks } = require("zihooks");
const {
	getRoleShop,
	saveRoleShop,
	addShopItem,
	removeShopItem,
	setShopItemPrice,
	buyRole,
	hasPurchased,
	MAX_ITEMS,
} = require("../../utils/roleShopCore.js");
const { validateAssignableRole, reasonText } = require("../../utils/roleSafetyCore.js");
const { roleShopPayload } = require("../../utils/serverUi.js");
const { fmtNum } = require("../../utils/serverStoreCore.js");
const { withLocks } = require("../../utils/keyedMutex.js");

module.exports.data = {
	name: "muarole",
	alias: ["roleshop", "shoprole"],
	description: "Cửa hàng role server: xem gian hàng và mua role bằng Star ✨",
	type: 1,
	options: [
		{ type: 1, name: "xem", description: "Xem gian hàng role + số dư Star của bạn" },
		{
			type: 1,
			name: "mua",
			description: "Mua một role trong gian hàng bằng Star ✨",
			options: [{ type: 8, name: "role", description: "Role muốn mua", required: true }],
		},
		{
			type: 1,
			name: "them",
			description: "Admin: bày một role lên gian hàng với giá Star",
			options: [
				{ type: 8, name: "role", description: "Role sẽ bán (không được có quyền quản trị)", required: true },
				{ type: 4, name: "gia", description: "Giá bán bằng Star ✨", required: true, min_value: 1, max_value: 10000000 },
				{ type: 3, name: "nhan", description: "Nhãn hiển thị (mặc định tên role)", required: false },
				{ type: 3, name: "emoji", description: "Emoji cho nút mua, vd 🔴", required: false },
			],
		},
		{
			type: 1,
			name: "xoa",
			description: "Admin: gỡ một role khỏi gian hàng (người đã mua vẫn giữ role)",
			options: [{ type: 8, name: "role", description: "Role cần gỡ khỏi gian hàng", required: true }],
		},
		{
			type: 1,
			name: "suagia",
			description: "Admin: sửa giá Star của một role đang bán",
			options: [
				{ type: 8, name: "role", description: "Role đang bán", required: true },
				{ type: 4, name: "gia", description: "Giá mới bằng Star ✨", required: true, min_value: 1, max_value: 10000000 },
			],
		},
	],
	integration_types: [0],
	contexts: [0],
	ephemeral: true, // số dư Star + quản trị gian hàng không hiện công khai
	cooldown: 0,
};

function canManageRoles(interaction) {
	const perms = interaction.member?.permissions;
	return Boolean(
		perms?.has?.(PermissionsBitField.Flags.ManageRoles) || perms?.has?.(PermissionsBitField.Flags.Administrator),
	);
}

// Thông điệp kết quả mua dùng chung cho lệnh /muarole mua và nút bấm.
function buyResultText(result, roleId) {
	if (result.ok && result.adminFree) {
		return `✅ Bạn là admin nên nhận <@&${roleId}> **miễn phí**, không trừ Star ✨ nào. Số dư: **${fmtNum(result.balance)} Star ✨**.`;
	}
	if (result.ok && result.restored) {
		return `✅ Bạn đã mua <@&${roleId}> trước đây rồi nên bot cấp lại **miễn phí**, không trừ Star ✨ nào. Số dư: **${fmtNum(result.balance)} Star ✨**.`;
	}
	if (result.ok) {
		return `🎉 Mua thành công <@&${roleId}> với **${fmtNum(result.price)} Star ✨**! Số dư còn **${fmtNum(result.balance)} Star ✨**.`;
	}
	switch (result.reason) {
		case "already_owned":
			return `✅ Bạn đã sở hữu <@&${roleId}> rồi, bot không trừ Star ✨ lần nữa đâu.`;
		case "insufficient_star":
			return `💸 Chưa đủ Star ✨ nè: role này giá **${fmtNum(result.need)} Star ✨**, bạn đang có **${fmtNum(result.balance)} Star ✨** (thiếu **${fmtNum(result.need - result.balance)}**). Kiếm thêm bằng điểm danh/săn thú rồi quay lại nha!`;
		case "not_listed":
			return "Role này không còn trong gian hàng nữa. Gõ `/muarole xem` để xem danh sách hiện tại nha.";
		case "transaction_failed":
			return `⚠️ Giao dịch mua <@&${roleId}> bị lỗi hệ thống nên bot **không trừ Star ✨** nào (số dư **${fmtNum(result.balance)} Star ✨**). Thử lại sau vài giây nha.`;
		case "grant_failed":
			if (!result.refunded) {
				return `😢 Bot chưa cấp được <@&${roleId}> nên **không trừ Star ✨** nào của bạn (số dư **${fmtNum(result.balance)} Star ✨**). Báo admin kiểm tra quyền Quản lý role + vị trí role của bot nha.`;
			}
			return `😢 Bot trừ Star rồi nhưng cấp role bị lỗi nên đã **hoàn lại ${fmtNum(result.refunded)} Star ✨** cho bạn (số dư **${fmtNum(result.balance)} Star ✨**). Báo admin kiểm tra quyền Quản lý role + vị trí role của bot nha.`;
		default:
			return `⚠️ Không mua được role này: ${reasonText(result.reason)}`;
	}
}

async function shopView(DataBase, interaction) {
	const shop = await getRoleShop(DataBase, interaction.guild.id);
	const userDB = DataBase.ZiUser ? await DataBase.ZiUser.findOne({ userID: interaction.user.id }) : null;
	const owned = new Set(
		shop.items
			.filter(
				(item) =>
					interaction.member?.roles?.cache?.has?.(item.roleId) ||
					hasPurchased(userDB, interaction.guild.id, item.roleId),
			)
			.map((item) => item.roleId),
	);
	return roleShopPayload({
		shop,
		guild: interaction.guild,
		ownedRoleIds: owned,
		balance: Math.floor(Number(userDB?.coin) || 0),
	});
}

module.exports.execute = async ({ interaction }) => {
	if (!interaction.guild) return interaction.reply({ content: "Lệnh này chỉ dùng trong server nha.", ephemeral: true });
	const DataBase = useHooks.get("db");
	if (!DataBase?.ZiData || !DataBase?.ZiUser) {
		return interaction.reply({ content: "Hệ thống đang khởi tạo, đợi vài giây rồi thử lại nha!", ephemeral: true });
	}
	const action = interaction._muaroleAction || interaction.options?.getSubcommand?.(false) || "xem";

	if (action === "xem") {
		return interaction.reply({ ...(await shopView(DataBase, interaction)), ephemeral: true });
	}

	if (action === "mua") {
		const role = interaction.options?.getRole?.("role");
		if (!role) return interaction.reply({ content: "Chọn role muốn mua nè: `cs muarole mua @Role`", ephemeral: true });
		const result = await buyRole(DataBase, interaction.member, role.id);
		return interaction.reply({ content: buyResultText(result, role.id), ephemeral: true });
	}

	// them / xoa / suagia: chỉ admin quản lý role.
	if (!canManageRoles(interaction)) {
		return interaction.reply({
			content: "Bạn cần quyền **Quản lý role** (Manage Roles) hoặc Admin để quản lý gian hàng nha.",
			ephemeral: true,
		});
	}
	const role = interaction.options?.getRole?.("role");
	if (!role) return interaction.reply({ content: "Chọn role nè, vd `cs muarole them @Role 500`", ephemeral: true });
	// Hai admin sửa gian hàng cùng lúc phải xếp hàng quanh đoạn
	// đọc -> sửa -> ghi toàn bộ, nếu không người ghi sau xóa mất
	// thay đổi của người ghi trước.
	return withLocks([`roleshop-config:${interaction.guild.id}`], async () => {
	const shop = await getRoleShop(DataBase, interaction.guild.id);

	if (action === "them") {
		const safety = validateAssignableRole(role, {
			guildId: interaction.guild.id,
			botHighestPosition: interaction.guild.members?.me?.roles?.highest?.position,
		});
		if (!safety.ok) return interaction.reply({ content: `⚠️ Không bày bán được: ${reasonText(safety.reason)}`, ephemeral: true });
		const added = addShopItem(shop, {
			roleId: role.id,
			price: interaction.options?.getInteger?.("gia"),
			label: interaction.options?.getString?.("nhan"),
			emoji: interaction.options?.getString?.("emoji"),
			addedBy: interaction.user.id,
		});
		if (!added.ok) {
			const text =
				added.reason === "already_listed"
					? `<@&${role.id}> đã có trong gian hàng rồi. Muốn đổi giá dùng \`/muarole suagia\` nha.`
					: added.reason === "shop_full"
						? `Gian hàng đầy rồi (tối đa ${MAX_ITEMS} role). Gỡ bớt bằng \`/muarole xoa\` nha.`
						: "Giá phải là số nguyên từ 1 đến 10.000.000 Star ✨ nha.";
			return interaction.reply({ content: text, ephemeral: true });
		}
		await saveRoleShop(DataBase, interaction.guild.id, added.shop);
		return interaction.reply({
			content: `🛒 Đã bày <@&${role.id}> lên gian hàng với giá **${fmtNum(added.item.price)} Star ✨**. Thành viên mua bằng \`/muarole xem\` rồi bấm nút, hoặc \`/muarole mua\`.`,
			ephemeral: true,
		});
	}

	if (action === "xoa") {
		const removed = removeShopItem(shop, role.id);
		if (!removed.ok) return interaction.reply({ content: `<@&${role.id}> không có trong gian hàng.`, ephemeral: true });
		await saveRoleShop(DataBase, interaction.guild.id, removed.shop);
		return interaction.reply({
			content: `Đã gỡ <@&${role.id}> khỏi gian hàng. Người đã mua trước đây vẫn giữ role (và cấp lại miễn phí nếu bị gỡ role).`,
			ephemeral: true,
		});
	}

	if (action === "suagia") {
		const updated = setShopItemPrice(shop, role.id, interaction.options?.getInteger?.("gia"));
		if (!updated.ok) {
			return interaction.reply({
				content:
					updated.reason === "not_listed"
						? `<@&${role.id}> chưa có trong gian hàng. Bày bán trước bằng \`/muarole them\` nha.`
						: "Giá phải là số nguyên từ 1 đến 10.000.000 Star ✨ nha.",
				ephemeral: true,
			});
		}
		await saveRoleShop(DataBase, interaction.guild.id, updated.shop);
		return interaction.reply({
			content: `💰 Đã sửa giá <@&${role.id}> thành **${fmtNum(updated.item.price)} Star ✨**.`,
			ephemeral: true,
		});
	}

	return interaction.reply({ content: "Dùng `/muarole xem` để xem gian hàng nha.", ephemeral: true });
	});
};

module.exports.run = async ({ message, args }) => {
	const tokens = args || [];
	const first = String(tokens[0] || "").toLowerCase();
	const aliases = {
		xem: "xem",
		list: "xem",
		shop: "xem",
		mua: "mua",
		buy: "mua",
		them: "them",
		add: "them",
		xoa: "xoa",
		remove: "xoa",
		suagia: "suagia",
		gia: "suagia",
		price: "suagia",
	};
	const action = aliases[first] || "xem";
	const rest = aliases[first] ? tokens.slice(1) : tokens;
	const role = message.mentions?.roles?.first?.() || null;
	const price = Number.parseInt(rest.find((t) => /^\d+$/.test(t)), 10) || null;
	message._muaroleAction = action;
	message.options = {
		getSubcommand: () => action,
		getRole: (name) => (name === "role" ? role : null),
		getInteger: (name) => (name === "gia" ? price : null),
		getString: () => null,
	};
	return module.exports.execute({ interaction: message });
};

module.exports.buyResultText = buyResultText;
module.exports.shopView = shopView;
