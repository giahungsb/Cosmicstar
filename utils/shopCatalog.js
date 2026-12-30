// Cosmicstar v3.0 đợt 2: catalog cửa hàng trang trí (nguyên bản).
// Mọi món chỉ để khoe cá tính: KHÔNG cộng sức mạnh, tỉ lệ săn hay may mắn.
// Hai loại tiền: Star ✨ (coin) và mảnh Tinh Tú (starShards, đổi từ thú thừa
// bằng `cs doithu`, không đổi ngược ra Star).
//
// Cách lưu trong inventory:
// - titles/colors/frames/badges: mảng mã món (vd "tho-san-sao-bang").
//   Riêng danh hiệu nhận từ sự kiện/mốc (vd "Ngôi Sao Bền Bỉ", danh hiệu
//   quán quân tuần) lưu nguyên văn tên hiển thị vì không có mã trong catalog.
//   equippedTitle luôn lưu tên hiển thị; equippedColor lưu mã hex;
//   equippedFrame lưu mã khung (tra template ở đây).
// - rings: tổng số nhẫn đang giữ; ringTiers: { <mã nhẫn>: số lượng } để
//   đợt kết duyên sau này biết nhẫn mức nào.

const CATEGORIES = {
	title: { bucket: "titles", label: "Danh hiệu", icon: "🏷️" },
	color: { bucket: "colors", label: "Màu hồ sơ", icon: "🎨" },
	frame: { bucket: "frames", label: "Khung hồ sơ", icon: "🖼️" },
	badge: { bucket: "badges", label: "Huy hiệu thú Việt", icon: "🏅" },
	ring: { bucket: "rings", label: "Nhẫn kết duyên", icon: "💍" },
};

// price = giá Star; shardPrice = giá mảnh Tinh Tú (chỉ một trong hai).
const SHOP_ITEMS = [
	// --- Danh hiệu (2.000–100.000 Star) ---
	{ code: "tho-san-sao-bang", category: "title", name: "Thợ Săn Sao Băng", icon: "🌠", price: 2000, desc: "Danh hiệu cho người mê đuổi theo vệt sáng." },
	{ code: "nguoi-gac-vuon-sao", category: "title", name: "Người Gác Vườn Sao", icon: "🌿", price: 5000, desc: "Trông coi khu vườn thú dưới trời đêm." },
	{ code: "chua-te-vuon-thu", category: "title", name: "Chúa Tể Vườn Thú", icon: "🦁", price: 15000, desc: "Cả vườn thú đều nể mặt bạn." },
	{ code: "nguoi-gac-ngan-ha", category: "title", name: "Người Gác Ngân Hà", icon: "🌌", price: 40000, desc: "Canh giữ dải ngân hà khỏi bóng tối." },
	{ code: "vua-bau-troi-dem", category: "title", name: "Vua Bầu Trời Đêm", icon: "👑", price: 100000, desc: "Đỉnh cao khoe của của Cosmicstar." },
	{ code: "ke-du-hanh-tinh-tu", category: "title", name: "Kẻ Du Hành Tinh Tú", icon: "🛸", shardPrice: 60, desc: "Chỉ đổi bằng mảnh Tinh Tú từ thú thừa." },

	// --- Màu tên/embed hồ sơ ---
	{ code: "mau-hong-sao-bang", category: "color", name: "Hồng Sao Băng", icon: "🩷", price: 1500, hex: "#FF6B9D", desc: "Hồng dịu như vệt sao lúc chạng vạng." },
	{ code: "mau-xanh-ngoc-luc", category: "color", name: "Xanh Ngọc Lục", icon: "💚", price: 1500, hex: "#2ECC71", desc: "Xanh mát của đồng quê sau mưa." },
	{ code: "mau-tim-ngan-ha", category: "color", name: "Tím Ngân Hà", icon: "💜", price: 4000, hex: "#9B59B6", desc: "Tím sâu thẳm của vũ trụ." },
	{ code: "mau-vang-mat-troi", category: "color", name: "Vàng Mặt Trời", icon: "💛", price: 8000, hex: "#F1C40F", desc: "Vàng rực như nắng sớm trên đồng." },
	{ code: "mau-cuc-quang", category: "color", name: "Xanh Cực Quang", icon: "🌈", shardPrice: 40, hex: "#00FFC6", desc: "Chỉ đổi bằng mảnh Tinh Tú." },

	// --- Khung trang trí quanh tên ({name} là chỗ đặt tên) ---
	{ code: "khung-sao-nho", category: "frame", name: "Khung Sao Nhỏ", icon: "✦", price: 2500, frame: "✦ {name} ✦", desc: "Hai ngôi sao nhỏ hai bên tên." },
	{ code: "khung-trang-khuyet", category: "frame", name: "Khung Trăng Khuyết", icon: "☾", price: 6000, frame: "☾ {name} ☽", desc: "Trăng khuyết ôm lấy tên bạn." },
	{ code: "khung-vuong-mien", category: "frame", name: "Khung Vương Miện", icon: "♛", price: 20000, frame: "♛ {name} ♛", desc: "Dành cho người thích làm vua một cõi." },
	{ code: "khung-ngan-ha", category: "frame", name: "Khung Ngân Hà", icon: "🌌", price: 50000, frame: "🌌 {name} 🌌", desc: "Cả dải ngân hà làm khung tên." },
	{ code: "khung-tinh-tu", category: "frame", name: "Khung Tinh Tú", icon: "✨", shardPrice: 80, frame: "✨🌟 {name} 🌟✨", desc: "Chỉ đổi bằng mảnh Tinh Tú." },

	// --- Huy hiệu thú Việt Nam ---
	{ code: "huy-hieu-chuot-dong", category: "badge", name: "Chuột Đồng", icon: "🐭", price: 2500, desc: "Nhỏ mà lanh, chạy khắp ruộng đồng." },
	{ code: "huy-hieu-trau-dong", category: "badge", name: "Trâu Đồng Quê", icon: "🐃", price: 3000, desc: "Bạn hiền của nhà nông Việt." },
	{ code: "huy-hieu-ech-dong", category: "badge", name: "Ếch Đồng", icon: "🐸", price: 4000, desc: "Tiếng kêu gọi mưa đầu mùa." },
	{ code: "huy-hieu-cua-dong", category: "badge", name: "Cua Đồng", icon: "🦀", price: 5000, desc: "Ngang dọc bờ ruộng, càng khỏe lắm." },
	{ code: "huy-hieu-ong-vang", category: "badge", name: "Ong Vàng", icon: "🐝", price: 8000, desc: "Chăm chỉ góp mật cho đời." },
	{ code: "huy-hieu-sao-bang", category: "badge", name: "Sao Băng", icon: "🌠", shardPrice: 50, desc: "Chỉ đổi bằng mảnh Tinh Tú." },

	// --- Nhẫn kết duyên (mua để dành cho đợt kết đôi sau; mua được nhiều chiếc) ---
	{ code: "nhan-bac-anh-sao", category: "ring", name: "Nhẫn Bạc Ánh Sao", icon: "💍", price: 10000, unique: false, desc: "Nhẫn bạc khắc một ngôi sao nhỏ. Mua để dành, đợt sau dùng để kết duyên." },
	{ code: "nhan-vang-thien-ha", category: "ring", name: "Nhẫn Vàng Thiên Hà", icon: "💎", price: 50000, unique: false, desc: "Nhẫn vàng đính đá thiên hà. Mua để dành, đợt sau dùng để kết duyên." },
];

const ITEM_BY_CODE = new Map(SHOP_ITEMS.map((item) => [item.code, item]));

function getItem(code) {
	return ITEM_BY_CODE.get(String(code || "").trim().toLowerCase()) || null;
}

function itemsByCategory(category) {
	return SHOP_ITEMS.filter((item) => item.category === category);
}

function isUnique(item) {
	return item.unique !== false;
}

function priceLabel(item) {
	return item.shardPrice ? `${item.shardPrice} mảnh Tinh Tú 💠` : `${(item.price || 0).toLocaleString("vi-VN")} Star ✨`;
}

// Chuẩn hóa inventory về đủ các ngăn, không sửa object gốc.
function normalizeInventory(userDB) {
	const inv = userDB?.inventory && typeof userDB.inventory === "object" ? userDB.inventory : {};
	return {
		titles: Array.isArray(inv.titles) ? [...inv.titles] : [],
		colors: Array.isArray(inv.colors) ? [...inv.colors] : [],
		frames: Array.isArray(inv.frames) ? [...inv.frames] : [],
		badges: Array.isArray(inv.badges) ? [...inv.badges] : [],
		rings: Math.max(0, Math.floor(inv.rings || 0)),
		ringTiers: inv.ringTiers && typeof inv.ringTiers === "object" ? { ...inv.ringTiers } : {},
	};
}

// Đã sở hữu món này chưa (nhẫn: có ít nhất 1 chiếc thuộc mức đó).
function ownsItem(userDB, item) {
	if (!item) return false;
	const inv = normalizeInventory(userDB);
	if (item.category === "ring") return (inv.ringTiers[item.code] || 0) > 0;
	const bucket = CATEGORIES[item.category].bucket;
	// Danh hiệu đợt 1 lưu nguyên văn tên, nên kiểm cả mã lẫn tên.
	return inv[bucket].includes(item.code) || (item.category === "title" && inv.titles.includes(item.name));
}

// Tên hiển thị của một mục trong inventory.titles (mã catalog hoặc tên nguyên văn).
function titleDisplayName(entry) {
	const item = getItem(entry);
	return item && item.category === "title" ? item.name : String(entry);
}

// Màu embed đang đeo: equippedColor lưu hex, nhưng vẫn nhận mã catalog cho chắc.
function equippedColorHex(userDB) {
	const raw = userDB?.equippedColor;
	if (!raw) return null;
	if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
	const item = getItem(raw);
	return item?.hex || null;
}

// Khung đang đeo: equippedFrame lưu mã; nếu là template nguyên văn thì dùng luôn.
function applyFrame(userDB, name) {
	const raw = userDB?.equippedFrame;
	if (!raw) return name;
	const item = getItem(raw);
	const template = item?.frame || (String(raw).includes("{name}") ? String(raw) : null);
	return template ? template.replace("{name}", name) : name;
}

function frameDisplayName(userDB) {
	const raw = userDB?.equippedFrame;
	if (!raw) return null;
	return getItem(raw)?.name || String(raw);
}

function colorDisplayName(userDB) {
	const raw = userDB?.equippedColor;
	if (!raw) return null;
	const item = SHOP_ITEMS.find((i) => i.category === "color" && (i.code === raw || i.hex === raw));
	return item ? item.name : String(raw);
}

// Huy hiệu đã sở hữu -> chuỗi icon + tên để hiện trong hồ sơ/túi đồ.
function badgeLine(userDB) {
	const inv = normalizeInventory(userDB);
	return inv.badges
		.map((code) => {
			const item = getItem(code);
			return item ? `${item.icon} ${item.name}` : String(code);
		})
		.join(" · ");
}

module.exports = {
	CATEGORIES,
	SHOP_ITEMS,
	getItem,
	itemsByCategory,
	isUnique,
	priceLabel,
	normalizeInventory,
	ownsItem,
	titleDisplayName,
	equippedColorHex,
	applyFrame,
	frameDisplayName,
	colorDisplayName,
	badgeLine,
};
