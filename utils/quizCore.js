// Cosmicstar v3.4.0 (đợt B): đố vui hằng ngày — ngân hàng câu hỏi viết
// nguyên bản, mỗi ngày một câu chung cho mọi người (chọn theo ngày VN),
// thứ tự đáp án xáo trộn riêng theo từng người để không truyền tai nhau
// kiểu "chọn đáp án B". Mỗi người đúng 1 lượt/ngày: cột lastQuizDay lưu
// chuỗi ngày "YYYY-MM-DD", trả lời là một findOneAndUpdate có điều kiện
// lastQuizDay != hôm nay (ghi lượt + cộng thưởng trong cùng một bước),
// kèm mutex theo người dùng và nhánh race đọc lại hồ sơ như rút quẻ.
const { ensureStarterGrant } = require("./starterGrant.js");
const { withLocks, userLockKey } = require("./keyedMutex.js");
const { vnDateKey } = require("./vnTime.js");
const { msUntilNextVnDay } = require("./fortuneCore.js");

const QUIZ_REWARD = 100; // Star ✨ khi trả lời đúng; sai không thưởng, không phạt

// 34 câu hỏi kiến thức phổ thông. answerIndex là vị trí đáp án đúng
// trong mảng choices gốc (trước khi xáo trộn theo người chơi).
const QUESTIONS = [
	{ question: "Thủ đô của Việt Nam là thành phố nào?", choices: ["Hà Nội", "Huế", "Đà Nẵng", "Cần Thơ"], answerIndex: 0, explain: "Hà Nội là thủ đô của Việt Nam." },
	{ question: "Con sông nào khi vào Việt Nam tách thành chín cửa sông đổ ra biển?", choices: ["Sông Hồng", "Sông Cửu Long", "Sông Đồng Nai", "Sông Cả"], answerIndex: 1, explain: "Sông Mê Kông vào Việt Nam được gọi là sông Cửu Long vì có chín cửa sông." },
	{ question: "15% của 200 bằng bao nhiêu?", choices: ["20", "25", "30", "35"], answerIndex: 2, explain: "200 × 15% = 30." },
	{ question: "Hành tinh nào được gọi là hành tinh đỏ?", choices: ["Kim tinh", "Mộc tinh", "Thổ tinh", "Hỏa tinh"], answerIndex: 3, explain: "Hỏa tinh (Mars) có màu đỏ do bề mặt nhiều oxit sắt." },
	{ question: "Ở áp suất thường, nước sôi ở bao nhiêu độ C?", choices: ["90°C", "100°C", "110°C", "120°C"], answerIndex: 1, explain: "Nước sôi ở 100°C khi áp suất khí quyển bình thường." },
	{ question: "Ai là tác giả của Truyện Kiều?", choices: ["Nguyễn Trãi", "Hồ Xuân Hương", "Nguyễn Du", "Đoàn Thị Điểm"], answerIndex: 2, explain: "Truyện Kiều do đại thi hào Nguyễn Du sáng tác." },
	{ question: "Quốc hoa của Việt Nam là hoa gì?", choices: ["Hoa sen", "Hoa đào", "Hoa mai", "Hoa phượng"], answerIndex: 0, explain: "Hoa sen là quốc hoa của Việt Nam." },
	{ question: "Một tá bằng bao nhiêu đơn vị?", choices: ["10", "12", "14", "20"], answerIndex: 1, explain: "Một tá = 12." },
	{ question: "Châu lục nào có diện tích lớn nhất thế giới?", choices: ["Châu Phi", "Châu Âu", "Châu Á", "Châu Mỹ"], answerIndex: 2, explain: "Châu Á là châu lục lớn nhất cả về diện tích lẫn dân số." },
	{ question: "Đơn vị đo cường độ dòng điện là gì?", choices: ["Vôn", "Oát", "Ôm", "Ampe"], answerIndex: 3, explain: "Cường độ dòng điện đo bằng ampe (A)." },
	{ question: "Quốc kỳ Việt Nam có nền màu gì?", choices: ["Đỏ", "Vàng", "Xanh", "Trắng"], answerIndex: 0, explain: "Quốc kỳ Việt Nam nền đỏ, ở giữa có hình vàng năm cánh." },
	{ question: "Tết Nguyên đán được tính theo loại lịch nào?", choices: ["Dương lịch", "Âm lịch", "Lịch tuần trăng của người Maya", "Lịch Julius"], answerIndex: 1, explain: "Tết Nguyên đán là ngày mùng 1 tháng Giêng âm lịch." },
	{ question: "Loài vật nào thường được gọi là chúa sơn lâm?", choices: ["Sư tử", "Báo", "Hổ", "Gấu"], answerIndex: 2, explain: "Ở rừng Việt Nam, hổ được gọi là chúa sơn lâm." },
	{ question: "7 × 8 bằng bao nhiêu?", choices: ["54", "56", "63", "48"], answerIndex: 1, explain: "7 × 8 = 56." },
	{ question: "Cây xanh hấp thụ khí nào để quang hợp?", choices: ["Oxy", "Nitơ", "Khí cacbonic (CO₂)", "Hiđro"], answerIndex: 2, explain: "Cây hấp thụ CO₂ và thải ra oxy khi quang hợp." },
	{ question: "Đại dương nào lớn nhất thế giới?", choices: ["Đại Tây Dương", "Ấn Độ Dương", "Bắc Băng Dương", "Thái Bình Dương"], answerIndex: 3, explain: "Thái Bình Dương là đại dương lớn nhất hành tinh." },
	{ question: "Ai là người đầu tiên đặt chân lên Mặt Trăng?", choices: ["Neil Armstrong", "Yuri Gagarin", "Buzz Aldrin", "Michael Collins"], answerIndex: 0, explain: "Neil Armstrong đặt chân lên Mặt Trăng năm 1969." },
	{ question: "Vịnh Hạ Long thuộc tỉnh/thành nào?", choices: ["Hải Phòng", "Quảng Ninh", "Ninh Bình", "Thanh Hóa"], answerIndex: 1, explain: "Vịnh Hạ Long nằm ở tỉnh Quảng Ninh." },
	{ question: "Cơ thể người trưởng thành chứa khoảng bao nhiêu phần trăm nước?", choices: ["Khoảng 30%", "Khoảng 45%", "Khoảng 60%", "Khoảng 85%"], answerIndex: 2, explain: "Khoảng 60% khối lượng cơ thể người trưởng thành là nước." },
	{ question: "Nhạc cụ truyền thống Việt Nam có 16 dây là đàn gì?", choices: ["Đàn bầu", "Đàn tranh", "Đàn tỳ bà", "Đàn nguyệt"], answerIndex: 1, explain: "Đàn tranh còn gọi là đàn thập lục vì có 16 dây." },
	{ question: "Số nguyên tố nhỏ nhất là số nào?", choices: ["0", "1", "2", "3"], answerIndex: 2, explain: "2 là số nguyên tố nhỏ nhất và là số nguyên tố chẵn duy nhất." },
	{ question: "Pha màu xanh dương với màu vàng sẽ được màu gì?", choices: ["Tím", "Cam", "Nâu", "Xanh lá"], answerIndex: 3, explain: "Xanh dương + vàng = xanh lá." },
	{ question: "Đỉnh núi cao nhất Việt Nam là đỉnh nào?", choices: ["Fansipan", "Bạch Mộc Lương Tử", "Tà Chì Nhù", "Ngọc Linh"], answerIndex: 0, explain: "Fansipan cao khoảng 3.143 m, là nóc nhà Đông Dương." },
	{ question: "Ai là tác giả của Dế Mèn phiêu lưu ký?", choices: ["Nam Cao", "Tô Hoài", "Vũ Trọng Phụng", "Ngô Tất Tố"], answerIndex: 1, explain: "Dế Mèn phiêu lưu ký là tác phẩm nổi tiếng của Tô Hoài." },
	{ question: "Một giờ có bao nhiêu giây?", choices: ["600 giây", "3.000 giây", "3.600 giây", "6.000 giây"], answerIndex: 2, explain: "60 phút × 60 giây = 3.600 giây." },
	{ question: "Loài chim nào không biết bay nhưng bơi rất giỏi ở vùng Nam Cực?", choices: ["Đà điểu", "Chim cánh cụt", "Hải âu", "Chim kiwi"], answerIndex: 1, explain: "Chim cánh cụt không bay được nhưng bơi lội cực giỏi." },
	{ question: "Kim loại nào ở thể lỏng tại nhiệt độ phòng?", choices: ["Chì", "Thiếc", "Thủy ngân", "Kẽm"], answerIndex: 2, explain: "Thủy ngân là kim loại lỏng ở nhiệt độ phòng." },
	{ question: "Thủ đô của Nhật Bản là thành phố nào?", choices: ["Osaka", "Kyoto", "Nagoya", "Tokyo"], answerIndex: 3, explain: "Tokyo là thủ đô của Nhật Bản." },
	{ question: "Nguyên liệu chính để gói bánh chưng là gì?", choices: ["Gạo nếp", "Gạo tẻ", "Bột mì", "Ngô"], answerIndex: 0, explain: "Bánh chưng gói bằng gạo nếp, đậu xanh và thịt lợn." },
	{ question: "Tam giác vuông có hai cạnh góc vuông 3 và 4 thì cạnh huyền dài bao nhiêu?", choices: ["5", "6", "7", "12"], answerIndex: 0, explain: "Theo định lý Pythagore: √(3² + 4²) = 5." },
	{ question: "Thành phố nào được gọi là thành phố hoa phượng đỏ?", choices: ["Đà Lạt", "Hải Phòng", "Huế", "Quy Nhơn"], answerIndex: 1, explain: "Hải Phòng nổi tiếng với hoa phượng đỏ mỗi mùa hè." },
	{ question: "Vitamin nào cơ thể tự tổng hợp được nhờ ánh nắng mặt trời?", choices: ["Vitamin A", "Vitamin B12", "Vitamin C", "Vitamin D"], answerIndex: 3, explain: "Da tổng hợp vitamin D khi tiếp xúc với ánh nắng." },
	{ question: "Năm nhuận có bao nhiêu ngày?", choices: ["364 ngày", "365 ngày", "366 ngày", "367 ngày"], answerIndex: 2, explain: "Năm nhuận có thêm ngày 29/2 nên tổng là 366 ngày." },
	{ question: "Hình nào có đúng ba cạnh?", choices: ["Hình vuông", "Tam giác", "Hình thang", "Ngũ giác"], answerIndex: 1, explain: "Tam giác là hình có ba cạnh." },
];

// Băm chuỗi đơn giản (djb2) + bộ sinh số giả ngẫu nhiên mulberry32:
// cùng một hạt giống luôn cho cùng kết quả, không cần lưu trạng thái.
function hashSeed(text) {
	let hash = 5381;
	for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
	return hash;
}

function seededRng(seedText) {
	let state = hashSeed(seedText) || 1;
	return function next() {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// Câu hỏi của một ngày (chung cho mọi người): chỉ số suy từ chuỗi ngày.
function questionForDay(dateKey) {
	const index = hashSeed(`quiz:${dateKey}`) % QUESTIONS.length;
	return { index, ...QUESTIONS[index] };
}

// Thứ tự đáp án riêng cho từng người trong ngày: trả mảng vị trí gốc
// theo thứ tự hiển thị, vd [2,0,3,1] nghĩa là nút đầu tiên là choices[2].
function choiceOrderFor(userId, dateKey) {
	const order = [0, 1, 2, 3];
	const rng = seededRng(`quiz-order:${dateKey}:${userId}`);
	for (let i = order.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		[order[i], order[j]] = [order[j], order[i]];
	}
	return order;
}

// Đề bài hiển thị cho một người: câu hỏi + đáp án đã xáo trộn.
// Không kèm đáp án đúng để tầng hiển thị không vô tình lộ ra.
function quizForUser(userId, now = new Date()) {
	const dateKey = vnDateKey(now);
	const q = questionForDay(dateKey);
	const order = choiceOrderFor(userId, dateKey);
	return {
		dateKey,
		questionIndex: q.index,
		question: q.question,
		choices: order.map((originalIndex) => q.choices[originalIndex]),
	};
}

// Người chơi đã dùng lượt hôm nay chưa (chỉ đọc, không ghi).
async function getQuizState(DataBase, userId, now = new Date()) {
	const dateKey = vnDateKey(now);
	if (!DataBase?.ZiUser || !userId) return { ok: false, reason: "no_db", dateKey };
	const userDB = await DataBase.ZiUser.findOne({ userID: String(userId) });
	return {
		ok: true,
		dateKey,
		answered: userDB?.lastQuizDay === dateKey,
		waitMs: msUntilNextVnDay(now),
		userDB,
	};
}

// Trả lời câu đố hôm nay. choicePos là vị trí nút người chơi bấm (0-3)
// theo thứ tự đã xáo trộn cho riêng họ; dateKey phải là hôm nay (nút cũ
// của hôm qua bị từ chối mà không mất lượt hôm nay).
// Trả { ok:true, correct, reward, correctChoice, explain, user, dateKey }
// hoặc { ok:false, reason: "already"|"stale"|"invalid_choice"|"no_db"|"race", ... }.
async function answerQuiz(DataBase, userId, choicePos, dateKey, now = new Date()) {
	if (!DataBase?.ZiUser || !userId) return { ok: false, reason: "no_db" };
	const id = String(userId);
	const todayKey = vnDateKey(now);
	if (dateKey !== todayKey) return { ok: false, reason: "stale", dateKey: todayKey };
	const pos = Number(choicePos);
	if (!Number.isInteger(pos) || pos < 0 || pos > 3) return { ok: false, reason: "invalid_choice", dateKey: todayKey };

	const q = questionForDay(todayKey);
	const order = choiceOrderFor(id, todayKey);
	const chosenOriginal = order[pos];
	const correct = chosenOriginal === q.answerIndex;
	const reward = correct ? QUIZ_REWARD : 0;

	return withLocks([userLockKey(id)], async () => {
		const starter = await ensureStarterGrant(DataBase, id);
		const userDB = starter.userDB || (await DataBase.ZiUser.findOne({ userID: id }));
		if (!userDB) return { ok: false, reason: "no_db", dateKey: todayKey };
		if (userDB.lastQuizDay === todayKey) {
			return { ok: false, reason: "already", waitMs: msUntilNextVnDay(now), userDB, dateKey: todayKey };
		}

		const update = {
			$set: { lastQuizDay: todayKey },
			$inc: { coin: reward, quizTotal: 1, quizCorrect: correct ? 1 : 0 },
		};
		// Ghi lượt + thưởng trong một update có điều kiện: bấm hai nút
		// cùng lúc cũng chỉ một lần khớp, không farm được lượt thứ hai.
		const updated = await DataBase.ZiUser.findOneAndUpdate(
			{ userID: id, lastQuizDay: { $ne: todayKey } },
			update,
			{ new: true },
		);
		const result = (user) => ({
			ok: true,
			correct,
			reward,
			chosenChoice: q.choices[chosenOriginal],
			correctChoice: q.choices[q.answerIndex],
			explain: q.explain,
			user,
			dateKey: todayKey,
		});
		if (updated) return result(updated);

		// Nhánh race: đọc lại hồ sơ (bài học v3.2.2).
		const fresh = await DataBase.ZiUser.findOne({ userID: id });
		if (!fresh) return { ok: false, reason: "race", waitMs: msUntilNextVnDay(now), userDB, dateKey: todayKey };
		if (fresh.lastQuizDay === todayKey) {
			return { ok: false, reason: "already", waitMs: msUntilNextVnDay(now), userDB: fresh, dateKey: todayKey };
		}
		await DataBase.ZiUser.updateOne({ userID: id }, update);
		const retried = await DataBase.ZiUser.findOne({ userID: id });
		if (!retried || retried.lastQuizDay !== todayKey) {
			return { ok: false, reason: "race", waitMs: msUntilNextVnDay(now), userDB: fresh, dateKey: todayKey };
		}
		return result(retried);
	});
}

module.exports = {
	QUIZ_REWARD,
	QUESTIONS,
	hashSeed,
	questionForDay,
	choiceOrderFor,
	quizForUser,
	getQuizState,
	answerQuiz,
};
