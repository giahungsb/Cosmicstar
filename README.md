# Cosmicstar ✨

Cosmicstar là bot Discord đa năng bằng JavaScript, gồm săn thú, kinh tế Sao, mini-game, phát nhạc, quản lý server và nhiều tiện ích cho cộng đồng.

## Tính năng chính

- **Săn thú:** `cs hunt`, `cs zoo`, bán/tặng/cho thú ăn/chơi với thú, battle và nhiệm vụ.
- **Kinh tế Sao:** nhận thưởng hằng ngày, xem số dư, chuyển Sao, bảng xếp hạng và hồ sơ người chơi.
- **Mini-game:** coinflip, slots, dice, wheel, blackjack, 2048, rắn săn mồi, cờ caro, nối từ và nhiều trò khác.
- **Âm nhạc:** phát nhạc trong kênh thoại, hàng đợi, âm lượng, bộ lọc, lời bài hát và TTS.
- **Quản lý server:** ban/kick/timeout, purge, role, ticket, welcome, autoresponder, giveaway và kênh thoại tạm thời.
- **Tiện ích:** ping, avatar, userinfo, dịch, thời tiết, ghi chú, AFK, confession và phản hồi.

Prefix mặc định là `cs `, ví dụ `cs hunt`. Bot cũng hỗ trợ slash command như `/help`, `/daily`, `/battle` và `/play` tùy tính năng.

## Chạy bot

Xem hướng dẫn đầy đủ tại [HUONG-DAN-CAI-DAT.md](HUONG-DAN-CAI-DAT.md).

Tóm tắt nhanh:

```bash
git clone https://github.com/giahungsb/Cosmicstar.git
cd Cosmicstar
npm install
```

Sau đó:

1. Tạo ứng dụng bot trên [Discord Developer Portal](https://discord.com/developers/applications).
2. Bật **Server Members Intent** và **Message Content Intent**.
3. Sao chép `.env.example` thành `.env`, điền `TOKEN` của bot.
4. Sao chép `config.js.example` thành `config.js`, điền `OwnerID` và các liên kết của bạn.
5. Mời bot vào server.
6. Chạy:

```bash
npm start
```

Không chia sẻ file `.env`, token bot hoặc các khóa bí mật cho người khác.

## Yêu cầu

- Node.js 20 trở lên, khuyến nghị Node.js 22 LTS.
- npm đi kèm Node.js.
- Kết nối Internet khi cài thư viện và khi bot hoạt động.
- MongoDB là tùy chọn; nếu để trống `MONGO`, bot dùng SQLite.

## Giấy phép

Dự án được phát hành theo giấy phép trong file [LICENSE](LICENSE). Các thư mục trong `packages/` có file giấy phép riêng đi kèm.
