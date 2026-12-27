# Hướng dẫn cài đặt và chạy Cosmicstar

Hướng dẫn này dành cho bất kỳ ai muốn tự chạy Cosmicstar trên máy cá nhân, máy chủ riêng hoặc VPS.

## 1. Chuẩn bị

Bạn cần:

- Một tài khoản Discord.
- Một server Discord mà bạn có quyền quản trị để mời bot vào.
- Node.js 20 trở lên, khuyến nghị Node.js 22 LTS.
- Git, nếu bạn muốn tải mã nguồn bằng lệnh clone.

Kiểm tra Node.js và npm:

```bash
node -v
npm -v
```

## 2. Tải mã nguồn

```bash
git clone https://github.com/giahungsb/Cosmicstar.git
cd Cosmicstar
```

Giữ nguyên thư mục `packages/` trong mã nguồn. Đây là các gói nội bộ bot cần để khởi động.

## 3. Cài thư viện

```bash
npm install
```

Lần cài đầu tiên cần Internet và có thể mất vài phút. Chỉ dùng `npm install --force` khi npm báo xung đột peer dependency và bạn đã lưu lại thông báo lỗi để kiểm tra.

## 4. Tạo ứng dụng bot trên Discord

1. Mở [Discord Developer Portal](https://discord.com/developers/applications).
2. Chọn **New Application**, đặt tên cho bot rồi tạo ứng dụng.
3. Vào mục **Bot**, tạo bot nếu Discord yêu cầu.
4. Bật hai mục sau rồi bấm **Save Changes**:
   - **Server Members Intent**
   - **Message Content Intent**
5. Sao chép token của bot và giữ riêng. Không gửi token qua chat, không đăng token lên GitHub và không đưa token vào ảnh chụp màn hình.

Nếu token bị lộ, hãy reset token ngay trong Developer Portal.

## 5. Tạo file `.env`

Sao chép file mẫu:

Trên Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Trên macOS/Linux:

```bash
cp .env.example .env
```

Mở `.env` và điền tối thiểu:

```ini
TOKEN="token-cua-bot"
DISABLE_UPDATE="true"
```

Các biến khác đều tùy chọn:

- `MONGO`: chuỗi kết nối MongoDB. Để trống nếu muốn dùng SQLite.
- `JWT_SECRET`: chuỗi ngẫu nhiên dài dùng cho dashboard. Không dùng giá trị mẫu.
- `HOYO_COOKIE_SECRET`: bắt buộc đặt chuỗi ngẫu nhiên dài nếu dùng tính năng HoYoLAB/Genshin.
- `GEMINI_API_KEY`, `WEATHER_API_KEY`, `OCR_API_KEY`: chỉ cần khi dùng tính năng tương ứng.
- `SERVER_HOST`: mặc định `127.0.0.1`. Không đổi thành `0.0.0.0` nếu chưa có firewall hoặc reverse proxy phù hợp.
- `SERVER_PORT`: cổng dashboard/API, mặc định `2003`.

## 6. Tạo file `config.js`

Sao chép file mẫu:

Trên Windows PowerShell:

```powershell
Copy-Item config.js.example config.js
```

Trên macOS/Linux:

```bash
cp config.js.example config.js
```

Mở `config.js` và sửa các mục quan trọng:

- `prefix`: tiền tố lệnh, mặc định `"cs "`.
- `OwnerID`: danh sách ID Discord của chủ bot, ví dụ `["123456789012345678"]`.
- `DevGuild`: danh sách ID server dùng để thử nghiệm, có thể để `[]`.
- `SupportServer`: link server hỗ trợ của bạn.
- `InviteBot`: link mời bot, thay `THAY-BANG-CLIENT-ID-CUA-BAN` bằng Application ID trong Developer Portal.
- `DefaultLang`: ngôn ngữ mặc định, ví dụ `"vi"`.

Cách lấy ID Discord: bật **Developer Mode** trong Discord Settings > Advanced, sau đó chuột phải vào người dùng hoặc server và chọn **Copy User ID** hoặc **Copy Server ID**.

## 7. Mời bot vào server

Dùng link `InviteBot` trong `config.js` hoặc tạo link mời trong Developer Portal tại **OAuth2 > URL Generator**:

- Scopes: `bot`, `applications.commands`.
- Quyền tối thiểu cho tính năng cơ bản: View Channel, Send Messages, Embed Links, Add Reactions, Connect, Speak và Use Application Commands.
- Nếu dùng moderation, cấp thêm Manage Messages và Manage Roles khi thật sự cần.

Chỉ cấp quyền bot cần dùng. Không nên cấp Administrator cho bot ở server công cộng.

## 8. Chạy bot

```bash
npm start
```

Khi khởi động thành công, terminal sẽ hiện log kết nối Discord và cơ sở dữ liệu. Bot tự đăng ký slash command khi khởi động.

Để dừng bot, nhấn `Ctrl + C` trong terminal.

## 9. Kiểm tra sau khi chạy

Thử lần lượt trong server:

```text
cs daily
cs hunt
cs zoo
cs sao
/help
```

Sau đó thử thêm `/battle`, `/sell`, `/giveanimal`, `/quests` và vào kênh thoại để thử `/play`.

## 10. Chạy lâu dài

Khi chạy trên VPS hoặc máy chủ riêng, bạn có thể dùng trình quản lý tiến trình như PM2:

```bash
npm install -g pm2
pm2 start index.js --name cosmicstar
pm2 logs cosmicstar
```

Không chạy hai bản bot cùng dùng một cơ sở dữ liệu.

## 11. An toàn vận hành

- Không chia sẻ `.env`, `config.js` chứa thông tin riêng, token hoặc khóa API.
- Không mở cổng dashboard `2003` ra Internet nếu chưa có bảo vệ phù hợp.
- Giữ `DISABLE_UPDATE="true"` để bot không tự cập nhật mã nguồn ngoài ý muốn.
- Sao lưu cơ sở dữ liệu trước khi nâng cấp.
- Khi báo lỗi, gửi log đã che token và các khóa bí mật.

## 12. Lỗi thường gặp

### Bot không đăng nhập được

Kiểm tra token trong `.env`, đồng thời bảo đảm đã bật **Server Members Intent** và **Message Content Intent**.

### Bot online nhưng không phản hồi lệnh prefix

Kiểm tra `prefix` trong `config.js`, quyền xem/gửi tin nhắn của bot trong kênh và **Message Content Intent**.

### Slash command chưa xuất hiện

Chờ vài phút để Discord cập nhật, kiểm tra bot đã được mời với scope `applications.commands`, rồi khởi động lại bot.

### `npm install` bị lỗi

Kiểm tra phiên bản Node.js, kết nối Internet và dung lượng ổ đĩa. Xóa thư mục `node_modules` rồi chạy lại `npm install` nếu lần cài trước bị gián đoạn.

### Bot không phát nhạc

Kiểm tra bot có quyền Connect và Speak trong kênh thoại, đồng thời bảo đảm máy chạy bot có kết nối Internet ổn định.

## 13. Chạy trên Termux (Android)

Gói `ffmpeg-static` không có bản dựng sẵn cho Android nên `npm install` thường sẽ lỗi ở bước tải FFmpeg. Cách xử lý:

```bash
pkg install ffmpeg
npm install --ignore-scripts
export FFMPEG_PATH="$(command -v ffmpeg)"
npm start
```

Khi cập nhật mã nguồn trên Termux, giữ nguyên thư mục `packages/` và file `.env` cũ. Các bản sửa lỗi nhỏ không thêm slash command mới thì không cần deploy lại slash commands.
