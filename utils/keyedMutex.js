// Cosmicstar v3.0 đợt 3: mutex theo khóa trong cùng một tiến trình.
// Dùng để xếp hàng các thao tác nhiều bước chạm cùng một cặp người chơi
// (kết duyên, ly hôn, chốt trade) hoặc cùng một quỹ (xổ số), tránh hai
// luồng chen nhau giữa bước kiểm tra và bước ghi. Đây chỉ là lớp bổ sung:
// mọi bước ghi tiền/thú vẫn dùng update có điều kiện ở DB, nên nếu bot
// chạy nhiều tiến trình thì điều kiện DB vẫn là chốt chặn cuối.
const queues = new Map();

function acquire(key) {
	const previous = queues.get(key) || Promise.resolve();
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	const tail = previous.then(
		() => gate,
		() => gate,
	);
	queues.set(key, tail);
	return previous.then(
		() => () => {
			release();
			if (queues.get(key) === tail) queues.delete(key);
		},
		() => () => {
			release();
			if (queues.get(key) === tail) queues.delete(key);
		},
	);
}

// Khóa nhiều khóa cùng lúc theo thứ tự đã sắp xếp để hai luồng khóa
// ngược thứ tự nhau không kẹt (deadlock). Không lồng withLocks với
// cùng một khóa bên trong callback.
async function withLocks(keys, fn) {
	const sorted = [...new Set((keys || []).map(String))].sort();
	const releases = [];
	try {
		for (const key of sorted) releases.push(await acquire(key));
		return await fn();
	} finally {
		for (const release of releases.reverse()) release();
	}
}

function userLockKey(userId) {
	return `user:${userId}`;
}

module.exports = { withLocks, userLockKey };
