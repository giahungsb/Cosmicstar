# Cosmicstar ✨

Cosmicstar là bot Discord đa năng bằng JavaScript, gồm săn thú, kinh tế Star, mini-game, phát nhạc, quản lý server và nhiều tiện ích cho cộng đồng.

## Tính năng chính

- **Săn thú:** `cs hunt`, `cs zoo`, bán/tặng/cho thú ăn/chơi với thú, battle và nhiệm vụ.
- **Kinh tế Star:** điểm danh hằng ngày reset lúc 00:00 giờ Việt Nam, xem số dư, chuyển Star, ngân hàng, cửa hàng, mua role server và bảng xếp hạng.
- **Hoạt động hằng ngày:** rút quẻ, đố vui, đi làm, cầu may, thành tựu và huy hiệu.
- **Mini-game:** coinflip, slots, dice, wheel, blackjack, 2048, rắn săn mồi, cờ caro, nối từ và nhiều trò khác.
- **Âm nhạc:** phát nhạc trong kênh thoại, hàng đợi, âm lượng, bộ lọc, lời bài hát, karaoke highlight và TTS.
- **Quản lý server:** ban/kick/timeout, purge, role, ticket, welcome, autoresponder, giveaway, kênh thoại tạm thời, xác minh thành viên, antinuke, poll và góp ý.
- **Tiện ích:** ping, avatar, userinfo, dịch, thời tiết, ghi chú, AFK, confession, sinh nhật và nhắc việc.

Prefix mặc định là `cs `, ví dụ `cs hunt`. Bot cũng hỗ trợ slash command như `/help`, `/daily`, `/hunt`, `/sell`, `/battle` và `/play` tùy tính năng.

## Cài đặt

### 1. Chuẩn bị

Bạn cần:

- Một tài khoản Discord.
- Một server Discord mà bạn có quyền quản trị để mời bot vào.
- Node.js 22.12.0 trở lên, khuyến nghị Node.js 22 LTS mới nhất.
- Git, nếu bạn muốn tải mã nguồn bằng lệnh clone.

Kiểm tra Node.js và npm:

```bash
node -v
npm -v
```

### 2. Tải mã nguồn

```bash
git clone https://github.com/giahungsb/Cosmicstar.git
cd Cosmicstar
```

Giữ nguyên thư mục `packages/` trong mã nguồn. Đây là các gói nội bộ bot cần để khởi động.

### 3. Cài thư viện

```bash
npm install
```

Lần cài đầu tiên cần Internet và có thể mất vài phút. Chỉ dùng `npm install --force` khi npm báo xung đột peer dependency và bạn đã lưu lại thông báo lỗi để kiểm tra.

### 4. Tạo ứng dụng bot trên Discord

1. Mở [Discord Developer Portal](https://discord.com/developers/applications).
2. Chọn **New Application**, đặt tên cho bot rồi tạo ứng dụng.
3. Vào mục **Bot**, tạo bot nếu Discord yêu cầu.
4. Bật hai mục sau rồi bấm **Save Changes**:
   - **Server Members Intent**
   - **Message Content Intent**
5. Sao chép token của bot và giữ riêng. Không gửi token qua chat, không đăng token lên GitHub và không đưa token vào ảnh chụp màn hình.

Nếu token bị lộ, hãy reset token ngay trong Developer Portal.

### 5. Tạo file `.env`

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
AUTO_UPDATE="true"
```

Các biến khác đều tùy chọn:

- `AUTO_UPDATE_INTERVAL_MINUTES`: chu kỳ kiểm tra bản mới, mặc định 45 phút.
- `MONGO`: chuỗi kết nối MongoDB. Để trống nếu muốn dùng SQLite.
- `JWT_SECRET`: chuỗi ngẫu nhiên dài dùng cho dashboard. Không dùng giá trị mẫu.
- `HOYO_COOKIE_SECRET`: bắt buộc đặt chuỗi ngẫu nhiên dài nếu dùng tính năng HoYoLAB/Genshin.
- `GEMINI_API_KEY`, `WEATHER_API_KEY`, `OCR_API_KEY`: chỉ cần khi dùng tính năng tương ứng.
- `SERVER_HOST`: mặc định `127.0.0.1`. Không đổi thành `0.0.0.0` nếu chưa có firewall hoặc reverse proxy phù hợp.
- `SERVER_PORT`: cổng dashboard/API, mặc định `2003`.

### 6. Tạo file `config.js`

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

### 7. Mời bot vào server

Dùng link `InviteBot` trong `config.js` hoặc tạo link mời trong Developer Portal tại **OAuth2 > URL Generator**:

- Scopes: `bot`, `applications.commands`.
- Quyền tối thiểu cho tính năng cơ bản: View Channel, Send Messages, Embed Links, Add Reactions, Connect, Speak và Use Application Commands.
- Nếu dùng moderation, role shop, xác minh hoặc antinuke, cấp thêm Manage Messages, Manage Roles, View Audit Log và Moderate Members khi thật sự cần. Role của bot phải nằm trên các role cần cấp hoặc gỡ.

Chỉ cấp quyền bot cần dùng. Không nên cấp Administrator cho bot ở server công cộng.

### 8. Chạy bot

```bash
npm start
```

Khi khởi động thành công, terminal sẽ hiện log kết nối Discord và cơ sở dữ liệu. Bot tự đăng ký slash command khi khởi động.

Để dừng bot, nhấn `Ctrl + C` trong terminal.

### 9. Kiểm tra sau khi chạy

Thử lần lượt trong server:

```text
cs daily
cs hunt
cs zoo
cs star
cs taikhoan
/help
```

Sau đó thử thêm `/battle`, `/sell`, `/giveanimal`, `/quests` và vào kênh thoại để thử `/play`.

Một số tiện ích phụ dùng slash gộp `/tienich encrypt`, `/tienich decrypt`, `/tienich mc-server`, `/tienich font`, `/tienich variable`, `/tienich statistics`; prefix cũ `cs encrypt`, `cs decrypt`, `cs mc-server`, `cs font`, `cs variable`, `cs statistics` vẫn dùng được.

### 10. Chạy lâu dài

Khi chạy trên VPS hoặc máy chủ riêng, bạn có thể dùng trình quản lý tiến trình như PM2:

```bash
npm install -g pm2
pm2 start index.js --name cosmicstar
pm2 logs cosmicstar
```

Không chạy hai bản bot cùng dùng một cơ sở dữ liệu.

### 11. An toàn vận hành

- Không chia sẻ `.env`, `config.js` chứa thông tin riêng, token hoặc khóa API.
- Không mở cổng dashboard `2003` ra Internet nếu chưa có bảo vệ phù hợp.
- `AUTO_UPDATE="true"` cho phép bot kiểm tra bản mới trên GitHub và tự cập nhật; đặt `AUTO_UPDATE="false"` nếu muốn cập nhật thủ công. Chủ bot/admin gõ `/capnhat` để kiểm tra ngay, `/capnhat action:capnhat` để cập nhật ngay. Chủ bot gõ `/env` để xem trạng thái đã che secret, `/env action:dat key:AUTO_UPDATE value:true` để cập nhật biến `.env` ngay trong Discord mà không cần mở file trên server; thêm `khoi_dong_lai:true` khi muốn bot tự khởi động lại sau khi lưu.
- Sao lưu cơ sở dữ liệu trước khi nâng cấp.
- Khi báo lỗi, gửi log đã che token và các khóa bí mật.

### 12. Lỗi thường gặp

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

### 13. Chạy trên Termux (Android)

Gói `ffmpeg-static` không có bản dựng sẵn cho Android nên `npm install` thường sẽ lỗi ở bước tải FFmpeg. Cách xử lý:

```bash
pkg install ffmpeg
npm install --ignore-scripts
export FFMPEG_PATH="$(command -v ffmpeg)"
npm start
```

Khi cập nhật mã nguồn trên Termux, giữ nguyên thư mục `packages/` và file `.env` cũ. Các bản sửa lỗi nhỏ không thêm slash command mới thì không cần deploy lại slash commands.

## Chính sách bảo mật

### Báo cáo lỗ hổng

Nếu phát hiện lỗ hổng bảo mật, vui lòng không đăng chi tiết khai thác công khai trước khi dự án có cơ hội xử lý. Hãy tạo issue với tiêu đề bắt đầu bằng `Security:` và chỉ mô tả phạm vi ảnh hưởng ở mức cần thiết, hoặc liên hệ riêng với người duy trì repository nếu có kênh liên hệ phù hợp.

Không gửi token bot, khóa API, cookie, dữ liệu người dùng hoặc thông tin đăng nhập trong báo cáo. Hãy che các giá trị bí mật trong log và ảnh chụp màn hình.

### Vận hành an toàn

- Giữ token và khóa bí mật trong `.env`.
- Reset token ngay nếu bị lộ.
- Chỉ cấp cho bot các quyền Discord thật sự cần thiết.
- Không mở dashboard quản trị ra Internet nếu chưa có lớp bảo vệ phù hợp.

## Đóng góp cho Cosmicstar

Cảm ơn bạn đã quan tâm đến Cosmicstar.

### Bắt đầu

1. Fork repository và clone bản fork về máy.
2. Cài Node.js 22.12.0 trở lên (khuyến nghị bản 22 LTS mới nhất).
3. Chạy `npm install`.
4. Tạo `.env` và `config.js` từ các file mẫu để chạy thử trên server riêng.
5. Không commit token, khóa API, file `.env` hoặc dữ liệu người dùng.

### Khi gửi pull request

- Mô tả rõ vấn đề và cách sửa.
- Giữ thay đổi tập trung vào một mục đích.
- Kiểm tra cú pháp các file JavaScript đã sửa.
- Nêu cách bạn đã kiểm tra thay đổi.
- Không đổi tên các gói nội bộ trong `packages/` nếu chưa kiểm tra toàn bộ import liên quan.

### Báo lỗi

Khi tạo issue, hãy cung cấp phiên bản Node.js, hệ điều hành, các bước tái hiện lỗi và log đã che thông tin bí mật.

## Quy tắc ứng xử

Mọi người tham gia dự án Cosmicstar cần giao tiếp tôn trọng, không quấy rối, không kỳ thị và không công kích cá nhân.

Hãy tập trung vào vấn đề kỹ thuật, chấp nhận góp ý mang tính xây dựng và tôn trọng quyền riêng tư của người khác. Không đăng token, khóa API, dữ liệu cá nhân hoặc nội dung riêng tư của người dùng trong issue, pull request hay thảo luận công khai.

Người duy trì dự án có thể chỉnh sửa hoặc gỡ nội dung vi phạm, đồng thời hạn chế quyền tham gia đối với hành vi tái phạm.

## Giấy phép

Dự án được phát hành theo giấy phép trong file [LICENSE](LICENSE). Các thư mục trong `packages/` có file giấy phép riêng đi kèm.


Coinflip dùng emoji động `cosmiccoin` nếu server đã có. Nếu chưa có và bot được cấp quyền tùy chọn **Manage Guild Expressions**, bot tự tạo emoji từ `emoji/cosmiccoin.gif`; không có quyền này bot vẫn chạy và hiện ký tự C thay thế.
