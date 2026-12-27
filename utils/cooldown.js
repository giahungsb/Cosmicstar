// Cosmicstar v3.2.1: cooldown lệnh dùng chung cho slash + prefix.
//
// Lỗi gốc (ảnh thật 28/12/2026): nút "Trang sau" của /help bị cooldown
// chung 5 giây chặn vì handler nút không khai cooldown: 0, và mốc hết
// hạn được tính bằng thời lượng của lệnh *hiện tại* cộng với dấu thời
// gian của lệnh *trước* nên thời gian còn lại hiển thị sai.
//
// Cách sửa:
// - Nút bấm/menu chọn (message component) là điều hướng giao diện,
//   không áp cooldown lệnh. Nút có tác dụng kinh tế tự bảo vệ bằng
//   update có điều kiện trong handler của chúng; captcha chống farm
//   (utils/antiFarm.js) vẫn đếm các hành động game như cũ.
// - Lưu thẳng mốc hết hạn (expiration) thay vì dấu thời gian bắt đầu,
//   để thời gian còn lại luôn đúng bất kể lệnh sau khai cooldown bao lâu.

function isUiComponent(interaction) {
	return Boolean(
		interaction?.isMessageComponent?.() ||
			interaction?.isButton?.() ||
			interaction?.isStringSelectMenu?.() ||
			interaction?.isAnySelectMenu?.(),
	);
}

// Tên hiển thị trong thông báo cooldown: không bao giờ lộ customId thô
// kèm tham số (ví dụ "B_help_next:1087...:guild_commands:2").
function cooldownDisplayName(interaction, command) {
	const raw = interaction?.commandName || command?.data?.name || String(interaction?.customId || "").split(":")[0];
	return raw || "lệnh này";
}

// Kiểm tra + ghi cooldown. Trả { blocked, expirationTime }.
// cooldowns: Map/Collection userId -> mốc hết hạn (ms epoch).
function checkAndSetCooldown(cooldowns, userId, durationMs, now = Date.now()) {
	if (!durationMs || durationMs <= 0) return { blocked: false, expirationTime: 0 };

	const expirationTime = cooldowns.get(userId);
	if (expirationTime && now < expirationTime) {
		return { blocked: true, expirationTime };
	}

	const nextExpiration = now + durationMs;
	cooldowns.set(userId, nextExpiration);
	const timer = setTimeout(() => {
		// Chỉ xóa nếu chưa có lượt cooldown mới ghi đè.
		if (cooldowns.get(userId) === nextExpiration) cooldowns.delete(userId);
	}, durationMs);
	if (typeof timer.unref === "function") timer.unref();
	return { blocked: false, expirationTime: nextExpiration };
}

module.exports = { isUiComponent, cooldownDisplayName, checkAndSetCooldown };
