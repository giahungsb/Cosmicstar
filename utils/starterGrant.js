// Cosmicstar v3.0.1: quà khởi đầu 1000 Star cho người chơi mới.
//
// Lỗi runtime đầu tiên (27/12/2026): /hunt báo "Không đủ Star, số dư 0" dù
// người mới đáng lẽ có 1000 Star. Nguyên nhân: ZiRank.execute chạy trước
// hunt và upsert hồ sơ ZiUser với coin mặc định 0, nên đoạn
// `if (!userDB) create({ coin: 1000 })` trong hunt không bao giờ chạy.
// Daily cũng tự tạo hồ sơ coin 0. Tức là quà khởi đầu phụ thuộc vào việc
// lệnh nào "chạm" hồ sơ trước — sai thiết kế.
//
// Cách sửa: một điểm duy nhất ensureStarterGrant(), được gọi từ ZiRank
// (mọi lệnh/tin nhắn đều qua đây), hunt và daily. Cờ starterGranted đảm
// bảo tặng đúng một lần trọn đời:
// - Chưa có hồ sơ: tạo hồ sơ với 1000 Star + starterGranted = true.
// - Có hồ sơ, chưa nhận quà, chưa có hoạt động game thật (chưa hunt/battle,
//   chưa có thú/điểm Tinh Tú): bù 1000 Star — cứu cả tài khoản kẹt kiểu
//   "đã điểm danh nhưng số dư 0" của bản v3.0. Điểm danh/XP tin nhắn
//   KHÔNG tính là hoạt động làm mất quà.
// - Có hồ sơ, chưa nhận quà nhưng đã chơi thật (tài khoản cũ trước khi có
//   cờ này): chỉ đánh dấu starterGranted = true, không tặng — tránh phát
//   1000 Star cho toàn bộ người chơi cũ.
// Cộng tiền bằng findOneAndUpdate có điều kiện starterGranted != true nên
// hai lệnh chạy song song cũng chỉ tặng một lần.
const STARTER_COINS = 1000;

function hasGameActivity(userDB) {
	if (!userDB) return false;
	if ((userDB.totalAnimals || 0) > 0) return true;
	if (userDB.lastHunt) return true;
	if ((userDB.starPoints || 0) > 0) return true;
	if (userDB.huntStats && Object.keys(userDB.huntStats).length > 0) return true;
	if ((userDB.battleStats?.total || 0) > 0) return true;
	if (userDB.lastBattle) return true;
	if (userDB.companion) return true;
	if (userDB.partnerID) return true;
	return false;
}

// Trả về { userDB, granted } — userDB là hồ sơ mới nhất sau khi xử lý,
// granted = true nếu lần gọi này vừa tặng/bù 1000 Star.
async function ensureStarterGrant(DataBase, userId, knownUserDB) {
	if (!DataBase?.ZiUser || !userId) return { userDB: knownUserDB || null, granted: false };

	let userDB = knownUserDB !== undefined ? knownUserDB : await DataBase.ZiUser.findOne({ userID: userId });

	if (!userDB) {
		// Tạo hồ sơ kèm quà khởi đầu. Dùng upsert + $setOnInsert thay vì
		// create để hai lệnh đầu tiên chạy song song không tạo hai hồ sơ.
		userDB = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId },
			{
				$setOnInsert: {
					userID: userId,
					level: 1,
					xp: 1,
					volume: 100,
					color: "Random",
					coin: STARTER_COINS,
					starterGranted: true,
					totalAnimals: 0,
					huntStats: {},
				},
			},
			{ new: true, upsert: true },
		);
		if (userDB?.starterGranted) return { userDB, granted: true };
		// Hồ sơ vừa bị một đường khác tạo trước (coin 0, chưa có cờ):
		// rơi xuống nhánh bù ở dưới.
		if (!userDB) userDB = await DataBase.ZiUser.findOne({ userID: userId });
		if (!userDB) return { userDB: null, granted: false };
	}

	if (userDB.starterGranted) return { userDB, granted: false };

	if (hasGameActivity(userDB)) {
		// Tài khoản cũ đã chơi thật: đánh dấu đã xử lý, không tặng.
		const marked = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: userId, starterGranted: { $ne: true } },
			{ $set: { starterGranted: true } },
			{ new: true },
		);
		return { userDB: marked || userDB, granted: false };
	}

	// Chưa nhận quà + chưa chơi thật: bù 1000 Star, điều kiện starterGranted
	// != true chống tặng đôi khi hai lệnh chạy song song.
	const granted = await DataBase.ZiUser.findOneAndUpdate(
		{ userID: userId, starterGranted: { $ne: true } },
		{ $inc: { coin: STARTER_COINS }, $set: { starterGranted: true } },
		{ new: true },
	);
	if (granted) return { userDB: granted, granted: true };

	// Không khớp điều kiện = một lệnh song song vừa tặng xong.
	return { userDB: await DataBase.ZiUser.findOne({ userID: userId }), granted: false };
}

module.exports = { STARTER_COINS, hasGameActivity, ensureStarterGrant };
