// Cosmicstar v3.4.0 (đợt C): CỬA HÀNG ROLE SERVER mua bằng Star ✨.
//
// Theo chốt của chị Đặng: "Sau khi kiếm Star thì để mua Role server,
// Role sẽ ko tự cấp cho member" — không có menu role miễn phí tự lấy.
// Admin bày role + giá Star vào gian hàng, thành viên bấm mua:
//   1. Đã có role (hoặc đã mua trước đây) → báo đã sở hữu, KHÔNG trừ.
//   2. Trừ Star bằng MỘT update có điều kiện tại gốc
//      { coin: { $gte: giá }, "inventory.serverRoles": { $ne: khóa } }
//      + $inc coin và $addToSet bản ghi sở hữu trong cùng document
//      (cùng pattern chống mua trùng của utils/shopCore.js), kèm mutex
//      theo người mua để bấm song song trong một tiến trình xếp hàng.
//   3. Trừ xong mới cấp role. Cấp lỗi (thiếu quyền, role bị kéo lên
//      trên bot...) → hoàn đủ Star + gỡ bản ghi sở hữu để mua lại được.
// Role quản trị / cao hơn bot bị chặn cả lúc admin bày bán lẫn lúc mua
// (role có thể bị sửa quyền sau khi đã lên gian hàng) — xem
// utils/roleSafetyCore.js. Tiền tệ hiển thị tên "Star ✨"; trường DB
// vẫn là ZiUser.coin như toàn bộ kinh tế hiện có.
//
// Gian hàng lưu ZiData type="roleshop", key="<guildId>":
//   { items: [{ roleId, price, label, emoji, addedBy, addedAt }] }
// Bản ghi sở hữu nằm ở ZiUser.inventory.serverRoles:
//   ["<guildId>:<roleId>", ...] (như inventory.weapons của weapons.js).
// Đã mua mà bị gỡ role / rời server quay lại: bấm mua sẽ cấp lại miễn
// phí (đã trả Star một lần rồi), không trừ lần hai.
// Ngoại lệ chị Đặng chốt thêm: ADMIN (chủ server hoặc quyền Administrator)
// được role miễn phí, không phải mua — vẫn ghi bản ghi sở hữu để cấp lại
// miễn phí về sau, tuyệt đối không trừ Star.

const { getJson, setJson, isId, sanitizeText, parseEmoji } = require("./serverStoreCore.js");
const { validateAssignableRole } = require("./roleSafetyCore.js");
const { withLocks } = require("./keyedMutex.js");
const { ensureUser } = require("./shopCore.js");

const SHOP_TYPE = "roleshop";
const MAX_ITEMS = 20; // 4 hàng nút × 5
const MIN_PRICE = 1;
const MAX_PRICE = 10_000_000;

function purchaseKey(guildId, roleId) {
	return `${guildId}:${roleId}`;
}

function validatePrice(price) {
	const value = Math.floor(Number(price));
	if (!Number.isFinite(value) || value < MIN_PRICE || value > MAX_PRICE) {
		return { ok: false, reason: "invalid_price" };
	}
	return { ok: true, price: value };
}

// Parse cấu hình gian hàng thô thành { items: [...] } đã lọc mục hợp lệ.
function parseRoleShop(raw) {
	const items = Array.isArray(raw?.items) ? raw.items : [];
	const seen = new Set();
	const clean = [];
	for (const item of items) {
		const roleId = String(item?.roleId ?? "");
		const price = validatePrice(item?.price);
		if (!isId(roleId) || !price.ok || seen.has(roleId)) continue;
		seen.add(roleId);
		clean.push({
			roleId,
			price: price.price,
			label: sanitizeText(item.label, 60) || null,
			emoji: parseEmoji(item.emoji),
			addedBy: isId(item.addedBy) ? String(item.addedBy) : null,
			addedAt: typeof item.addedAt === "string" ? item.addedAt : null,
		});
		if (clean.length >= MAX_ITEMS) break;
	}
	return { items: clean };
}

async function getRoleShop(DataBase, guildId) {
	return parseRoleShop(await getJson(DataBase, SHOP_TYPE, guildId));
}

async function saveRoleShop(DataBase, guildId, shop) {
	const clean = parseRoleShop(shop);
	await setJson(DataBase, SHOP_TYPE, guildId, clean);
	return clean;
}

// Thêm role vào gian hàng (thuần, chưa ghi DB). Role đã có → lỗi
// already_listed để admin dùng lệnh sửa giá, tránh ghi đè giá âm thầm.
function addShopItem(shop, { roleId, price, label, emoji, addedBy, now = new Date() }) {
	const current = parseRoleShop(shop);
	const checked = validatePrice(price);
	if (!isId(roleId)) return { ok: false, reason: "invalid_role" };
	if (!checked.ok) return checked;
	if (current.items.some((item) => item.roleId === String(roleId))) {
		return { ok: false, reason: "already_listed", shop: current };
	}
	if (current.items.length >= MAX_ITEMS) return { ok: false, reason: "shop_full", shop: current };
	const item = {
		roleId: String(roleId),
		price: checked.price,
		label: sanitizeText(label, 60) || null,
		emoji: parseEmoji(emoji),
		addedBy: isId(addedBy) ? String(addedBy) : null,
		addedAt: now.toISOString(),
	};
	return { ok: true, item, shop: { items: [...current.items, item] } };
}

function removeShopItem(shop, roleId) {
	const current = parseRoleShop(shop);
	const items = current.items.filter((item) => item.roleId !== String(roleId));
	if (items.length === current.items.length) return { ok: false, reason: "not_listed", shop: current };
	return { ok: true, shop: { items } };
}

function setShopItemPrice(shop, roleId, price) {
	const current = parseRoleShop(shop);
	const checked = validatePrice(price);
	if (!checked.ok) return { ...checked, shop: current };
	const item = current.items.find((entry) => entry.roleId === String(roleId));
	if (!item) return { ok: false, reason: "not_listed", shop: current };
	const items = current.items.map((entry) =>
		entry.roleId === String(roleId) ? { ...entry, price: checked.price } : entry,
	);
	return { ok: true, item: { ...item, price: checked.price }, shop: { items } };
}

function ownedServerRoles(userDB) {
	const list = userDB?.inventory?.serverRoles;
	return Array.isArray(list) ? list.map(String) : [];
}

function hasPurchased(userDB, guildId, roleId) {
	return ownedServerRoles(userDB).includes(purchaseKey(guildId, roleId));
}

// Mua một role trong gian hàng.
// member: GuildMember của người mua (roles.cache + roles.add).
// Trả { ok: true, item, price, balance, restored? } hoặc
// { ok: false, reason, ... } với reason: not_listed | already_owned |
// insufficient_star | grant_failed | <reason của roleSafetyCore>.
// grant_failed nghĩa là đã hoàn Star xong.
async function buyRole(DataBase, member, roleId) {
	const guild = member?.guild;
	if (!DataBase?.ZiUser || !DataBase?.ZiData || !guild?.id || !member?.id) {
		return { ok: false, reason: "no_db" };
	}
	// Mutex theo người mua trên MỌI server: bản ghi sở hữu nằm chung một
	// mảng inventory.serverRoles, nên mua/hoàn tiền ở hai server cũng
	// phải xếp hàng để không ghi đè sở hữu của nhau.
	return withLocks([`roleshop:${member.id}`], async () => {
		const shop = await getRoleShop(DataBase, guild.id);
		const listedItem = shop.items.find((entry) => entry.roleId === String(roleId));

		await ensureUser(DataBase, member.id);
		const userDB = await DataBase.ZiUser.findOne({ userID: member.id });
		const balance = Math.floor(Number(userDB?.coin) || 0);
		const purchased = hasPurchased(userDB, guild.id, roleId);
		// Role đã gỡ khỏi gian hàng: người CHƯA mua thì không mua được nữa,
		// nhưng người ĐÃ trả Star vẫn phải cấp lại miễn phí như đã hứa.
		if (!listedItem && !purchased) return { ok: false, reason: "not_listed", balance };
		const item = listedItem || { roleId: String(roleId), price: 0, label: null, emoji: null, restoredOnly: true };

		const role = guild.roles?.cache?.get?.(item.roleId) || null;
		const botHighest = guild.members?.me?.roles?.highest?.position;
		const safety = validateAssignableRole(role, { guildId: guild.id, botHighestPosition: botHighest });
		if (!safety.ok) return { ok: false, reason: safety.reason, dangerous: safety.dangerous, item, balance };

		// Đã đeo role rồi: báo sở hữu, tuyệt đối không trừ Star.
		if (member.roles?.cache?.has?.(item.roleId)) {
			return { ok: false, reason: "already_owned", item, balance };
		}
		// Đã mua trước đây nhưng hiện không đeo (bị gỡ/rời server):
		// cấp lại miễn phí, không trừ lần hai.
		if (hasPurchased(userDB, guild.id, item.roleId)) {
			try {
				await member.roles.add(item.roleId, "Cosmicstar: cấp lại role đã mua bằng Star ✨");
			} catch (error) {
				return { ok: false, reason: "grant_failed", item, balance, refunded: 0, error: error?.message };
			}
			return { ok: true, item, price: 0, balance, restored: true };
		}

		// Admin/chủ server: cấp miễn phí, không trừ Star (chốt của chị Đặng).
		const isAdmin =
			guild.ownerId === member.id ||
			member.permissions?.has?.(8n) || // PermissionsBitField.Flags.Administrator
			member.permissions?.has?.("Administrator");
		if (isAdmin && listedItem) {
			const key = purchaseKey(guild.id, item.roleId);
			try {
				await member.roles.add(item.roleId, "Cosmicstar: admin nhận role miễn phí");
			} catch (error) {
				// Cấp lỗi thì KHÔNG ghi entitlement: admin chưa từng nhận
				// role thành công không được giữ quyền cấp lại miễn phí
				// sau khi đã mất quyền admin.
				return { ok: false, reason: "grant_failed", item, balance, refunded: 0, error: error?.message };
			}
			await DataBase.ZiUser.findOneAndUpdate(
				{ userID: member.id },
				{ $addToSet: { "inventory.serverRoles": key } },
				{ new: true },
			).catch(() => null);
			return { ok: true, item, price: 0, balance, adminFree: true };
		}

		// Trừ Star nguyên tử: điều kiện số dư + chưa có bản ghi sở hữu
		// nằm ngay trong filter, $inc và $addToSet cùng một document.
		const key = purchaseKey(guild.id, item.roleId);
		const deducted = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: member.id, coin: { $gte: item.price }, "inventory.serverRoles": { $ne: key } },
			{ $inc: { coin: -item.price }, $addToSet: { "inventory.serverRoles": key } },
			{ new: true },
		);
		if (!deducted) {
			const current = await DataBase.ZiUser.findOne({ userID: member.id });
			if (hasPurchased(current, guild.id, item.roleId)) {
				// Tiến trình khác vừa mua xong cho cùng người: coi như
				// đã sở hữu, không trừ thêm.
				return { ok: false, reason: "already_owned", item, balance: Math.floor(Number(current?.coin) || 0) };
			}
			const currentBalance = Math.floor(Number(current?.coin) || 0);
			if (currentBalance >= item.price) {
				// Update trượt mà số dư vẫn đủ: lỗi giao dịch/backend,
				// tuyệt đối không báo "thiếu Star" với số thiếu âm.
				return { ok: false, reason: "transaction_failed", item, balance: currentBalance, need: item.price };
			}
			return {
				ok: false,
				reason: "insufficient_star",
				item,
				balance: currentBalance,
				need: item.price,
			};
		}

		try {
			await member.roles.add(item.roleId, `Cosmicstar: mua role bằng ${item.price} Star ✨`);
		} catch (error) {
			// Cấp role lỗi sau khi đã trừ: hoàn đủ Star + gỡ đúng bản ghi
			// sở hữu bằng $pull. Không $set toàn bộ mảng từ bản đọc cũ,
			// tránh xóa sở hữu vừa ghi ở server khác.
			const refunded = await DataBase.ZiUser.findOneAndUpdate(
				{ userID: member.id },
				{ $inc: { coin: item.price }, $pull: { "inventory.serverRoles": key } },
				{ new: true },
			).catch(() => null);
			return {
				ok: false,
				reason: "grant_failed",
				item,
				refunded: item.price,
				balance: Math.floor(Number(refunded?.coin ?? deducted.coin + item.price) || 0),
				error: error?.message || String(error),
			};
		}

		return { ok: true, item, price: item.price, balance: Math.floor(Number(deducted.coin) || 0) };
	});
}

module.exports = {
	SHOP_TYPE,
	MAX_ITEMS,
	MIN_PRICE,
	MAX_PRICE,
	purchaseKey,
	validatePrice,
	parseRoleShop,
	getRoleShop,
	saveRoleShop,
	addShopItem,
	removeShopItem,
	setShopItemPrice,
	ownedServerRoles,
	hasPurchased,
	buyRole,
};
