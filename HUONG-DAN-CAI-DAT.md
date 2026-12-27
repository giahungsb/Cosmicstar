# Hướng dẫn cài đặt Cosmicstar (cho Quỳnh)

Bot chạy trên máy của Quỳnh. Token bot do Quỳnh giữ riêng — **không gửi token qua chat cho bất kỳ ai**.

## 1. Cài Node.js
- Cài **Node.js 22 LTS** từ https://nodejs.org (Node 20+ dùng được; ưu tiên 22 LTS cho thư viện native/Prisma).
- Kiểm tra: mở terminal/PowerShell, gõ `node -v` và `npm -v`.

## 2. Giải nén và cài thư viện
- Giải nén `cosmicstar-zibot-v2.3.zip` vào thư mục riêng (ví dụ `C:\cosmicstar` hoặc `~/cosmicstar`).
- Giữ nguyên thư mục `packages/` trong bản giải nén — đó là mã nguồn 3 gói lõi (`zihooks`, `@zibot/db`, `@zibot/ziencryptor`) đã clone về chạy thẳng trong bot, `npm install` sẽ tự nối vào; xóa đi là bot không chạy được.
- Mở terminal tại thư mục đó, chạy:

```bash
npm install
```

- Cần mạng lúc cài (tải ffmpeg, prisma, yt-dlp...), có thể mất vài phút. Chỉ dùng `npm install --force` nếu npm báo xung đột peer dependency và đã lưu lại log lỗi; nếu lỗi ở bước `postinstall`/`prisma generate`, chụp màn hình lỗi gửi lại để cùng xem.

## 3. Chuẩn bị ứng dụng bot trên Discord Developer Portal
1. Vào https://discord.com/developers/applications → ứng dụng bot **Cosmicstar** (đổi tên + avatar tại đây).
2. Mục **Bot** → bật cả hai: **Server Members Intent** và **Message Content Intent** → Save. (Không bật thì bot không đăng nhập được.)
3. Reset/copy **token** và giữ riêng.

## 4. Tạo file `.env`
Copy `.env.example` thành `.env`, chỉ cần điền tối thiểu:

```ini
TOKEN="token-cua-ban"
DISABLE_UPDATE="true"
```

- Để trống `MONGO` → bot tự dùng SQLite, không cần cài database.
- `JWT_SECRET`: chỉ cần nếu dùng web dashboard; tự đặt chuỗi ngẫu nhiên dài, **không** dùng giá trị mẫu. Để trống thì dashboard không đăng nhập được nhưng bot vẫn chạy bình thường.
- `HOYO_COOKIE_SECRET`: **bắt buộc đặt chuỗi ngẫu nhiên dài nếu dùng tính năng HoYoLAB/Genshin** (`/genshin bind/claim/auto`) — cookie được mã hóa AES-256-GCM bằng secret này. Để trống cả `HOYO_COOKIE_SECRET` lẫn `JWT_SECRET` thì bot **từ chối liên kết/nhận daily HoYoLAB** (không lưu cookie dạng thường nữa); cookie cũ chưa mã hóa cũng tạm dừng claim cho tới khi đặt secret để bot mã hóa lại (không bị xóa). Đổi secret sau này thì người dùng phải bind lại cookie.
- Các API key khác (Gemini, thời tiết, OCR...) đều tùy chọn; thiếu thì tính năng đó tắt êm.

## 5. Tạo file `config.js`
Copy `config.js.example` thành `config.js` rồi sửa:
- `prefix: "cs "` (đã đặt sẵn)
- `OwnerID: ["ID Discord của Quỳnh"]` (bật Developer Mode trong Discord → chuột phải vào avatar → Copy User ID)
- `DevGuild: ["ID server test"]`
- `SupportServer`, `InviteBot`: thay link placeholder bằng link của mình (InviteBot thay `THAY-BANG-CLIENT-ID-CUA-BAN` bằng Application ID).
- `DefaultLang: "vi"` (đã đặt sẵn)

> Nếu không tạo `.env`/`config.js`, bot sẽ tự copy từ file mẫu — nhưng vẫn phải điền TOKEN và OwnerID sau đó.

## 6. (Tùy chọn) Tạo schema SQLite cho chắc chắn
```bash
npm run prisma:push:sqlite
```
Bỏ qua cũng được, bot tự tạo schema khi kết nối.

## 7. Mời bot vào server test
Dùng link InviteBot ở bước 5 (quyền tối thiểu: Send Messages, Embed Links, Add Reactions, Connect + Speak cho nhạc; thêm Manage Messages/Roles nếu dùng moderation).

## 8. Chạy bot
```bash
npm start
```
- Bot tự deploy slash command khi khởi động, không cần chạy lệnh deploy riêng.
- Log khỏe mạnh có dòng kết nối SQLite thành công, không có lỗi intents/login.

## 9. Test trong server
Theo thứ tự:
1. `cs daily` (hoặc `/daily`) — nhận Sao
2. `cs hunt` vài lần liên tiếp — săn không cooldown, tốn 200 Sao/lần; thú Hiếm trở lên có hiệu ứng vệt sao
3. `cs zoo` — xem vườn thú (thú Việt Nam + bậc Thần thoại nếu may mắn)
4. `cs sao` (hoặc `/sao`, `cs balance`) — xem số dư
5. `/battle`, `/sell`, `/giveanimal @bạn chuot_dong`, `/quests`
6. Vào voice channel, thử một lệnh nhạc (ví dụ `/play`)

Có lỗi thì chụp màn hình + copy đoạn log lỗi trong terminal gửi lại (nhớ che token nếu lỡ hiện).

## 10. An toàn vận hành
- **Không mở cổng 2003 ra internet** (web dashboard + trang `/config` sửa được cấu hình). Bot mặc định chỉ nghe `127.0.0.1:2003`; chỉ dùng local `http://localhost:2003`, đừng đổi `SERVER_HOST=0.0.0.0` nếu chưa có firewall/reverse proxy.
- **Trang `/config` có mật khẩu dùng một lần**: khi chạy bot với `--config`, console in mã truy cập; mở `/config` rồi nhập mã đó (mã đổi ngay sau khi dùng, hết hạn sau 30 phút — luôn dùng mã mới nhất trong console). Coi log console lúc chạy `--config` là bí mật và tắt `--config` khi setup xong.
- **Nếu đặt bot sau nginx/reverse proxy**: người ngoài có thể trông giống localhost với bot, nên chặn hẳn trang config ở nginx:

```nginx
location ^~ /config     { return 404; }
location ^~ /api/config { return 404; }
```

  Nếu vẫn cần vào `/config` qua tên miền, thêm `proxy_set_header X-Forwarded-Host $host;` nếu không các POST sẽ bị 403.
- Link transcript ticket là link bí mật dùng trong **7 ngày** rồi tự xóa — đừng chia sẻ link cho người không liên quan.
- Giữ `DISABLE_UPDATE="true"` để bot không tự `git pull` ghi đè bản Cosmicstar.
- Không chạy 2 bản bot cùng một database.
- Không chia sẻ file `.env` cho ai.
