// Cosmicstar v3.0: checklist "Hôm nay làm gì?" — gom mọi việc hằng ngày
// vào một chỗ. Hàm thuần: nhận hồ sơ + quà sự kiện chưa nhận, trả trạng thái.
const { isSameVnDay } = require("./vnTime.js");
const { dailyResetWaitMs, hasClaimedTodayVn, vnDayDiff } = require("./dailyStreak.js");

const COOKIE_COOLDOWN_MS = 5 * 60 * 1000;
const PRAY_COOLDOWN_MS = 5 * 60 * 1000;

function waitText(waitMs) {
	// Làm tròn xuống: vừa điểm danh xong còn 23:59:59 thì hiện
	// "23 giờ 59 phút", không làm tròn lên thành tròn "24 giờ 0 phút".
	const totalSeconds = Math.max(1, Math.floor(waitMs / 1000));
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	if (minutes >= 60) return `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
	if (minutes > 0) return `${minutes} phút ${seconds} giây`;
	return `${seconds} giây`;
}

// Việc lặp lại mỗi 5 phút (cookie/cầu may): vừa làm xong (đang chờ hồi)
// coi như đã xong lượt này; sẵn sàng làm = việc còn chờ mình.
function repeatableItem(key, label, lastAt, cooldownMs, now, readyDetail) {
	const last = lastAt ? new Date(lastAt).getTime() : 0;
	const waitMs = last ? cooldownMs - (now.getTime() - last) : 0;
	if (waitMs > 0) return { key, label, done: true, detail: `vừa làm xong, sẵn sàng lại sau ${waitText(waitMs)}` };
	return { key, label, done: false, detail: readyDetail };
}

function buildChecklist(userDB, unclaimedAnnouncements = [], now = new Date()) {
	const user = userDB || {};
	const items = [];

	// 1. Điểm danh: 1 lần/ngày lịch Việt Nam, reset 00:00 giờ VN.
	const lastDaily = user.lastDaily ? new Date(user.lastDaily).getTime() : 0;
	const dailyWait = hasClaimedTodayVn(lastDaily, now) ? dailyResetWaitMs(now) : 0;
	items.push({
		key: "daily",
		label: "✨ Điểm danh nhận Star",
		done: dailyWait > 0,
		detail:
			dailyWait > 0 ?
				`đã nhận hôm nay, reset 00:00 ngày mai (sau ${waitText(dailyWait)})`
			:	"sẵn sàng nhận — đừng để đứt chuỗi nha!",
	});

	// 2. Quest ngày: xong khi đã nhận thưởng hết; quest của ngày cũ
	// (lastQuestReset không phải hôm nay giờ VN) coi như chưa bắt đầu.
	const quests = Array.isArray(user.dailyQuests) ? user.dailyQuests : [];
	const questsAreToday = quests.length > 0 && isSameVnDay(user.lastQuestReset, now);
	if (!questsAreToday) {
		items.push({ key: "quests", label: "📋 Nhiệm vụ ngày", done: false, detail: "chưa mở quest hôm nay" });
	} else {
		const claimed = quests.filter((q) => q.claimed).length;
		const readyToClaim = quests.filter((q) => q.completed && !q.claimed).length;
		items.push({
			key: "quests",
			label: "📋 Nhiệm vụ ngày",
			done: claimed >= quests.length,
			detail:
				claimed >= quests.length ? `đã nhận hết ${quests.length}/${quests.length} quest`
				: readyToClaim > 0 ? `${claimed}/${quests.length} đã nhận — có ${readyToClaim} quest xong chờ nhận thưởng!`
				:	`${claimed}/${quests.length} đã nhận, cố lên!`,
		});
	}

	// 3 + 4. Tặng cookie / cầu may (hồi 5 phút)
	items.push(repeatableItem("cookie", "🍪 Tặng cookie cho bạn", user.lastCookie, COOKIE_COOLDOWN_MS, now, "sẵn sàng tặng"));
	items.push(repeatableItem("pray", "🍀 Cầu may mắn", user.lastPray, PRAY_COOLDOWN_MS, now, "sẵn sàng cầu may"));

	// 5. Hộp quà chưa mở
	const boxes = (user.lootboxes || 0) + (user.fabledLootboxes || 0);
	items.push({
		key: "lootbox",
		label: "🎁 Mở hộp quà",
		done: boxes <= 0,
		detail:
			boxes <= 0 ? "không còn hộp nào chờ mở"
			:	`còn ${boxes} hộp chưa mở${user.fabledLootboxes ? ` (có ${user.fabledLootboxes} hộp huyền thoại 🌟)` : ""}`,
	});

	// 6. Săn thú hôm nay (theo ngày giờ VN)
	const huntedToday = isSameVnDay(user.lastHunt, now);
	items.push({
		key: "hunt",
		label: "🏹 Săn thú hôm nay",
		done: huntedToday,
		detail: huntedToday ? "đã ghé vườn sao hôm nay rồi" : "chưa săn lần nào hôm nay (200 Star/lần)",
	});

	// 7. Quà sự kiện chưa nhận
	const gifts = Array.isArray(unclaimedAnnouncements) ? unclaimedAnnouncements : [];
	items.push({
		key: "event",
		label: "📣 Quà sự kiện",
		done: gifts.length === 0,
		detail:
			gifts.length === 0 ? "không có quà nào đang chờ"
			:	`${gifts.length} quà chưa nhận: ${gifts.map((a) => a.title).join(", ")}`,
	});

	// Chuỗi còn sống nếu claim hôm nay hoặc hôm qua giờ VN; bỏ lỡ từ
	// một ngày lịch trở lên thì hiện 0 thay vì số cũ trong DB.
	const dayDiff = vnDayDiff(lastDaily, now);
	const streakAlive = dayDiff === 0 || dayDiff === 1;
	return {
		items,
		doneCount: items.filter((i) => i.done).length,
		total: items.length,
		streak: streakAlive ? user.dailyStreak || 0 : 0,
		bestStreak: user.bestDailyStreak || 0,
	};
}

module.exports = { buildChecklist, waitText, COOKIE_COOLDOWN_MS, PRAY_COOLDOWN_MS };
