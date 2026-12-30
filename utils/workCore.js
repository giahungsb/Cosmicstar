// Cosmicstar v3.4.0 (đợt B): đi làm kiếm Star ✨ — chọn nghề, mỗi giờ
// một ca. Thưởng cố ý khiêm tốn (kỳ vọng khoảng 85-110 Star/ca tùy nghề)
// so với săn thú tốn 200/lần không cooldown: đây là thu nhập phụ đều
// đặn, không thay thế vòng lặp săn thú. Có rủi ro nhỏ bị mệt/trừ ít.
// Chống nhận lặp: mutex theo người dùng + findOneAndUpdate có điều kiện
// trên mốc lastWork (ép kiểu Date) + nhánh race đọc lại hồ sơ.
const { ensureStarterGrant } = require("./starterGrant.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");

const WORK_COOLDOWN_MS = 60 * 60 * 1000; // 1 giờ giữa hai ca

// min/max: thưởng khi ca suôn sẻ; riskChance: tỉ lệ gặp sự cố;
// penaltyMin/penaltyMax: số Star bị trừ khi sự cố (không trừ quá số dư).
const JOBS = [
	{
		id: "nongdan",
		name: "Nông dân",
		icon: "🌾",
		min: 70,
		max: 120,
		riskChance: 0.08,
		penaltyMin: 10,
		penaltyMax: 25,
		successLines: [
			"Thu hoạch được một gánh rau tươi, bán hết veo ở chợ sớm.",
			"Luống khoai đào lên củ nào củ nấy tròn trịa, thương lái trả giá hời.",
			"Vườn cây sai quả, hái mỏi tay mà vui.",
		],
		riskLine: "Trời đổ mưa bất chợt, rau ướt hết, đành bán rẻ cho kịp chợ tan.",
	},
	{
		id: "ngudan",
		name: "Ngư dân",
		icon: "🎣",
		min: 80,
		max: 140,
		riskChance: 0.12,
		penaltyMin: 15,
		penaltyMax: 35,
		successLines: [
			"Mẻ lưới đầu ngày nặng trĩu cá, thuyền về bến trong tiếng cười.",
			"Câu được con cá to nhất bến, cả chợ trầm trồ.",
			"Biển lặng, cá vào nhiều, bán một buổi là hết sạch.",
		],
		riskLine: "Sóng lớn làm rách lưới, mất cả buổi vá lại mới ra khơi được.",
	},
	{
		id: "thomo",
		name: "Thợ mỏ",
		icon: "⛏️",
		min: 100,
		max: 180,
		riskChance: 0.18,
		penaltyMin: 25,
		penaltyMax: 60,
		successLines: [
			"Đào trúng mạch quặng đẹp, chủ mỏ thưởng nóng tại chỗ.",
			"Một viên đá quý nhỏ lấp lánh trong đống quặng vừa khai thác.",
			"Ca mỏ suôn sẻ, sản lượng vượt chỉ tiêu của tổ.",
		],
		riskLine: "Đường hầm sạt một mảng nhỏ, phải dừng ca để dọn dẹp và sửa chống đỡ.",
	},
	{
		id: "daubep",
		name: "Đầu bếp",
		icon: "🍳",
		min: 90,
		max: 150,
		riskChance: 0.1,
		penaltyMin: 15,
		penaltyMax: 40,
		successLines: [
			"Món đặc biệt hôm nay cháy hàng, khách còn bo thêm vì ngon.",
			"Chủ quán khen tay nghề lên rõ rệt, thưởng cuối ca.",
			"Nồi nước dùng trong veo, thơm nức cả góc phố.",
		],
		riskLine: "Lỡ tay nêm mặn một nồi lớn, phải nấu lại từ đầu và đền nguyên liệu.",
	},
	{
		id: "nghesi",
		name: "Nghệ sĩ",
		icon: "🎨",
		min: 60,
		max: 180,
		riskChance: 0.15,
		penaltyMin: 10,
		penaltyMax: 50,
		successLines: [
			"Bức tranh vẽ buổi chiều được một vị khách mua ngay tại chỗ.",
			"Buổi biểu diễn đường phố đông nghịt, mũ đựng tiền đầy ắp.",
			"Một nhãn hàng nhỏ đặt vẽ minh họa, trả công hậu hĩnh.",
		],
		riskLine: "Trời mưa làm nhòe bức tranh sắp xong, đành vẽ lại và lỡ hẹn với khách.",
	},
	{
		id: "thomoc",
		name: "Thợ mộc",
		icon: "🪵",
		min: 80,
		max: 130,
		riskChance: 0.08,
		penaltyMin: 10,
		penaltyMax: 30,
		successLines: [
			"Đóng xong bộ bàn ghế gỗ, khách ưng ý trả đủ tiền công.",
			"Chạm khắc một chiếc hộp gỗ nhỏ mà được giá hơn mong đợi.",
			"Xưởng nhận thêm đơn hàng mới nhờ tiếng lành đồn xa.",
		],
		riskLine: "Cưa lệch một tấm gỗ tốt, phải mua tấm khác thay thế.",
	},
];

function jobById(jobId) {
	return JOBS.find((j) => j.id === jobId) || null;
}

// Chuẩn hóa tên nghề người chơi gõ qua prefix: bỏ dấu, bỏ khoảng trắng,
// vd "thợ mỏ" / "tho mo" / "thomo" đều ra "thomo".
function normalizeJobKey(text) {
	return String(text || "")
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/đ/g, "d")
		.replace(/[^a-z0-9]/g, "");
}

function resolveJob(input) {
	if (!input) return null;
	const key = normalizeJobKey(input);
	return JOBS.find((j) => j.id === key || normalizeJobKey(j.name) === key) || null;
}

// Kỳ vọng ròng mỗi ca (để cân bằng/test): thưởng trung bình nhân tỉ lệ
// suôn sẻ, trừ phạt trung bình nhân tỉ lệ sự cố.
function expectedValue(job) {
	const avgReward = (job.min + job.max) / 2;
	const avgPenalty = (job.penaltyMin + job.penaltyMax) / 2;
	return (1 - job.riskChance) * avgReward - job.riskChance * avgPenalty;
}

// Quay kết quả một ca (rng tiêm được để test).
// Trả { job, success, amount, line } — amount dương khi suôn sẻ,
// âm khi sự cố (chưa chặn theo số dư, tầng ghi tiền sẽ chặn).
function rollWork(job, rng = Math.random) {
	if (rng() < job.riskChance) {
		const penalty = job.penaltyMin + Math.floor(rng() * (job.penaltyMax - job.penaltyMin + 1));
		return { job, success: false, amount: -penalty, line: job.riskLine };
	}
	const amount = job.min + Math.floor(rng() * (job.max - job.min + 1));
	const line = job.successLines[Math.min(job.successLines.length - 1, Math.floor(rng() * job.successLines.length))];
	return { job, success: true, amount, line };
}

function workWaitMs(userDB, now = new Date()) {
	const last = userDB?.lastWork ? new Date(userDB.lastWork).getTime() : 0;
	if (!last || Number.isNaN(last)) return 0;
	return Math.max(0, WORK_COOLDOWN_MS - (now.getTime() - last));
}

// Trạng thái cooldown hiện tại (chỉ đọc) để lệnh quyết định hiện nút
// chọn nghề hay báo thời gian chờ.
async function getWorkState(DataBase, userId, now = new Date()) {
	if (!DataBase?.ZiUser || !userId) return { ok: false, reason: "no_db" };
	const userDB = await DataBase.ZiUser.findOne({ userID: String(userId) });
	const waitMs = workWaitMs(userDB, now);
	return { ok: true, ready: waitMs <= 0, waitMs, userDB };
}

// Làm một ca nghề jobId. Trả { ok:true, job, success, amount, line, user }
// (amount là số Star thực nhận/trừ sau khi chặn không âm số dư) hoặc
// { ok:false, reason: "cooldown"|"unknown_job"|"no_db"|"race", waitMs, userDB }.
async function doWork(DataBase, userId, jobId, now = new Date(), rng = Math.random) {
	if (!DataBase?.ZiUser || !userId) return { ok: false, reason: "no_db" };
	const job = jobById(jobId);
	if (!job) return { ok: false, reason: "unknown_job" };
	const id = String(userId);
	return withLocks([userLockKey(id)], async () => {
		const starter = await ensureStarterGrant(DataBase, id);
		let userDB = starter.userDB || (await DataBase.ZiUser.findOne({ userID: id }));
		if (!userDB) return { ok: false, reason: "no_db" };
		const rolled = rollWork(job, rng);

		for (let attempt = 0; attempt < 3; attempt += 1) {
			const waitMs = workWaitMs(userDB, now);
			if (waitMs > 0) return { ok: false, reason: "cooldown", waitMs, userDB };

			// Sự cố không trừ quá số dư hiện có: số dư không bao giờ âm
			// vì đi làm. Điều kiện coin nằm ngay trong filter để một lệnh
			// khác trừ tiền chen giữa lúc đọc và ghi cũng không làm âm.
			const balance = Math.max(0, Math.floor(Number(userDB.coin) || 0));
			const amount = rolled.amount < 0 ? -Math.min(balance, -rolled.amount) || 0 : rolled.amount;
			const update = {
				$set: { lastWork: now },
				$inc: { coin: amount, workCount: 1 },
			};
			const filter = {
				userID: id,
				$or: [
					{ lastWork: { $exists: false } },
					{ lastWork: null },
					{ lastWork: { $lte: new Date(now.getTime() - WORK_COOLDOWN_MS) } },
				],
			};
			if (amount < 0) filter.coin = { $gte: -amount };
			const updated = await DataBase.ZiUser.findOneAndUpdate(filter, update, { new: true });
			if (updated) return { ok: true, job, success: rolled.success, amount, line: rolled.line, user: updated };

			// Update trượt: đọc lại để phân biệt cooldown thật với số dư
			// vừa thay đổi. Còn đủ điều kiện thì vòng sau tính lại số
			// phạt theo số dư mới rồi thử update có điều kiện tiếp —
			// không ghi thẳng updateOne vì ghi thẳng có thể làm coin âm.
			const fresh = await DataBase.ZiUser.findOne({ userID: id });
			if (!fresh) return { ok: false, reason: "race", waitMs: WORK_COOLDOWN_MS, userDB };
			userDB = fresh;
		}
		const waitMs = workWaitMs(userDB, now);
		if (waitMs > 0) return { ok: false, reason: "cooldown", waitMs, userDB };
		// Backend cũ lưu lastWork dạng chuỗi có thể làm matcher $lte
		// trượt dù đã qua cooldown. Fallback vẫn giữ điều kiện số dư
		// trong filter updateOne nên phạt không thể làm coin âm, và
		// mutex theo người dùng chống bấm đôi trong tiến trình này.
		const balance = Math.max(0, Math.floor(Number(userDB.coin) || 0));
		const amount = rolled.amount < 0 ? -Math.min(balance, -rolled.amount) || 0 : rolled.amount;
		const fallbackFilter = { userID: id };
		if (amount < 0) fallbackFilter.coin = { $gte: -amount };
		const fallback = await DataBase.ZiUser.updateOne(fallbackFilter, {
			$set: { lastWork: now },
			$inc: { coin: amount, workCount: 1 },
		});
		if (fallback?.matchedCount || fallback?.modifiedCount) {
			const retried = await DataBase.ZiUser.findOne({ userID: id });
			if (retried && workWaitMs(retried, now) > 0) {
				return { ok: true, job, success: rolled.success, amount, line: rolled.line, user: retried };
			}
		}
		return { ok: false, reason: "race", waitMs: WORK_COOLDOWN_MS, userDB };
	});
}

// Nội dung hiển thị kết quả một ca (dùng chung cho lệnh dilam và nút
// chọn nghề): trả { title, color, description } thuần, tầng giao diện
// tự bọc EmbedBuilder. fmt tiêm từ gameEmbed để tránh vòng require.
function workResultText(result, userName, fmt) {
	const { job, success, amount, line, user } = result;
	const amountText =
		amount > 0 ? `**+${fmt(amount)} Star ✨**`
		: amount < 0 ? `**${fmt(amount)} Star ✨**`
		: "**0 Star ✨** (may mà không bị trừ thêm)";
	return {
		title: success ? `${job.icon} Ca ${job.name} suôn sẻ!` : `${job.icon} Ca ${job.name} gặp sự cố`,
		color: success ? "#2ECC71" : "#E67E22",
		description:
			`**${userName}** vừa làm xong một ca ${job.name.toLowerCase()}.\n\n${line}\n\n` +
			`${success ? "🎁 Tiền công" : "💸 Thiệt hại"}: ${amountText}\n` +
			`🏦 Số dư mới: **${fmt(user.coin)} Star ✨** · 💼 Tổng số ca đã làm: ${fmt(user.workCount || 0)}\n\n` +
			"Nghỉ ngơi một giờ rồi làm ca tiếp theo nha!",
	};
}

module.exports = {
	WORK_COOLDOWN_MS,
	JOBS,
	jobById,
	resolveJob,
	expectedValue,
	rollWork,
	workWaitMs,
	getWorkState,
	doWork,
	workResultText,
};
