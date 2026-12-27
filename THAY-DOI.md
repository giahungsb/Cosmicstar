# Cosmicstar — thay đổi so với Zibot gốc

Nền: Ziji-Bot-Fork (Zibot, MIT © 2024 Ziji). Giữ nguyên `LICENSE`, các gói lõi
`zihooks`, `@zibot/db`, `@zibot/ziencryptor`, `@ziji/loader`, `ziplayer` và tên
module/thư mục nội bộ. Chỉ đổi thương hiệu hiển thị, sửa lỗi, cân bằng kinh tế,
port nét riêng Cosmicstar.

## Đổi thương hiệu
- Tên hiển thị ZiBot/Zibot → **Cosmicstar**; tiền ZiGold → **Sao** ✨ (emoji 🪙 → ✨).
  Cột DB `coin` và trường nội bộ `reward.zigold` giữ nguyên để khỏi migration.
- Prefix mặc định `z!` → **`cs `** (`config.js.example`, `startup/defaultconfig.js`).
- Lệnh `/zigold` → **`/sao`** (alias prefix: `zigold`, `balance`, `bal`).
- Link SupportServer/InviteBot/Banner/dashboard của Ziji → placeholder
  (`THAY-BANG-...`, localhost) trong config mẫu + `.env.example`.
- README thêm phần giới thiệu Cosmicstar + attribution MIT + lưu ý thang tiền.

## Bảo mật / vận hành
- **Xóa hẳn lệnh `eval`** (`commands/owner/eval.js`).
- Auto-update: mặc định **tắt** trong code (`extensions/update.js` chỉ chạy khi
  `DISABLE_UPDATE=false` chủ động) và `.env.example` để `DISABLE_UPDATE="true"`.
  Tránh `git pull` ghi đè bản fork.
- Bỏ `JWT_SECRET="your_jwt_secret"` công khai khỏi `.env.example` (để trống + ghi chú tự đặt).
- CORS: mặc định chỉ `http://localhost:2003` + `127.0.0.1:2003` (trước là `*`);
  biến đúng tên `CORS_ORIGIN`; preflight OPTIONS không còn phản chiếu origin lạ.
- Bỏ `FFMPEG_PATH` Windows mẫu (sai đường dẫn trên Linux/macOS), sửa comment `//` thành `#`.
- Xóa `getRandomGems/getRandomFabledGems` trong `utils/lootboxUtil.js`
  (sinh SQL nối chuỗi `uid`, không nơi nào gọi).

## Sửa lỗi game nghiêm trọng
- **give/feed/play/confirm_give đọc sai cấu trúc thú**: hunt lưu khóa phẳng
  `common_chuot_dong`, các lệnh này đọc dạng lồng nên tặng thú không bao giờ
  được, feed/play luôn hiện thú mặc định. Đã parse khóa phẳng; `giveanimal`
  nhận cả tên khóa (`chuot_dong`) lẫn tên hiển thị (`Chuột đồng`).
  `confirm_give` bỏ Mongo session (SQLite không có), trừ có điều kiện số lượng,
  cộng người nhận sau, lỗi thì hoàn lại.
- **claim_quest nhận thưởng lặp**: thêm `$elemMatch` (id/completed/claimed phải
  khớp cùng một quest) + hỗ trợ `$elemMatch` trong lớp DB (`startup/prismaDB.js`:
  `matchesFilter`, `findPositionalIndexes`).
- **sell nhân đôi tiền khi chạy song song**: `sell.js` thêm điều kiện
  `huntStats.<key>.count >= sellCount` cho từng loài; `confirm_sell_all/rarity`
  đổi `$set count=0` thành `$inc -count` (không nuốt thú vừa săn thêm).
- **Khóa ghi theo model trong lớp DB** (`startup/prismaDB.js`): update là
  read-modify-write nên hai update song song ghi đè nhau; nay
  `create/updateOne/findOneAndUpdate/deleteOne/deleteMany` xếp hàng trong cùng
  tiến trình. (Chạy nhiều instance cùng DB vẫn cần transaction thật.)
- Battle: update có điều kiện số dư + cooldown, không ghi đè tên user thành ID.
- Feed: guard `coin` undefined, update có điều kiện số dư + cooldown.
- Người mới hunt lần đầu: tự tạo hồ sơ 1000 Sao trước khi kiểm tra số dư
  (bản gốc báo "không đủ Sao" và không bao giờ tới đoạn tạo user).

## Kinh tế (giữ thang gốc, hunt = 200 Sao)
- **Hunt → sell hết lãi vô hạn**: giá bán thú giảm ~45% (Thường ~22, Khá hiếm ~85,
  Hiếm ~291, Sử thi ~945, Huyền thoại ~3180, Thần thoại 12000). Kỳ vọng thú/hunt
  ≈ 159 Sao. Lootbox thưởng ngay 100–1000 → **50–400** (kỳ vọng +44 → +18/hunt).
  Tổng kỳ vọng ≈ 177 < 200. Giảm giá hunt theo level nới nhẹ
  (0.95/0.9/0.85/0.8 → **0.98/0.96/0.94/0.92**, giá thấp nhất 184 > 177).
- **Battle PvE hết kỳ vọng lãi**: thắng 2,0–2,5× phí → **~1,35–1,5× phí** (150 → ~202–225),
  thua hoàn 30% → **20%** (30). Kỳ vọng 50/50 ≈ 120 < 150.
- **Cookie farm**: cooldown 10 giây → **5 phút** (1800 Sao/giờ → tối đa ~60 Sao/giờ).
- Quest bất khả thi: feed/play ngày mục tiêu gốc 5 (hard 15) > tối đa 3–4 lần/ngày
  → `baseTarget` 5 → **1** (hard = 3); quest tuần feed 25 → **14** (tối đa 21/tuần).
- Bỏ cooldown hunt theo yêu cầu (săn liên tục, vẫn tốn 200 Sao/lần).

## Nét riêng Cosmicstar
- **Bậc Thần thoại ~0,1%**: Orion Thợ Săn 🌌, Sao Băng Biết Nói ✨ (giá trị 12000, XP 1500).
  Tỉ lệ mới: Thường 49,9 / Khá hiếm 30 / Hiếm 15 / Sử thi 4 / Huyền thoại 0,9 / Thần thoại 0,1.
  Bonus level không đụng Thần thoại. Thêm mythical vào zoo/sell/battle/play/give
  (lọc, sắp xếp, hệ số sức mạnh 12, XP hunt ×5).
- **Hiệu ứng reveal vệt sao** trước khi ghi DB (thú chưa hiện trong zoo lúc reveal):
  Hiếm = vệt sao mờ (1,2s), Sử thi = vệt sao sáng (1,2s),
  Huyền thoại/Thần thoại = ✨ → ✨✨ → ✨✨✨ (0,9s/bước).
- **Thú Việt Nam bậc Thường**: chuột đồng, thỏ, ếch, chim sẻ, vịt, gà, trâu,
  cua đồng, cá rô, ong vàng (`name` khóa ổn định + `displayName` tiếng Việt).

## Chưa làm / để sau
- Import dữ liệu thú/Sao từ Cosmicstar v5 (thang tiền khác nhau, cần quyết định quy đổi).
- Lỗi trung bình còn lại trong báo cáo phân tích: shiny không lưu DB, bonus level-up
  chỉ hiển thị, nút battle chết, PvP "Coming Soon", blackjack/mini-game trừ tiền
  không kiểm tra số dư, lệnh nhạc qua prefix ngược điều kiện voice, HoYoLAB lưu cookie.

## v2 (theo file gợi ý nâng cấp, đã kiểm chứng từng mục trong code)

### Bảo mật
- **`/config` sau reverse proxy**: thêm mã truy cập dùng một lần in ra console
  khi chạy `--config` (đổi mã sau khi dùng thành công, hết hạn 30 phút, so sánh
  constant-time, cookie phiên HttpOnly/SameSite=Strict 4 giờ) + kiểm tra `Origin`
  cho mọi POST (không Origin chỉ chấp nhận header mật khẩu, không chấp nhận
  cookie đơn thuần). Vẫn giữ kiểm tra localhost làm lớp phụ. Helper mới
  `utils/security.js`. Sau nginx bằng tên miền cần
  `proxy_set_header X-Forwarded-Host $host;` kẻo POST bị 403; đồng thời nên
  chặn hẳn `/config` + `/api/config` ở nginx (xem HUONG-DAN-CAI-DAT.md).
  Coi log console của tiến trình `--config` là bí mật, tắt `--config` khi xong.
- **Transcript ticket**: tên file `transcript-<crypto.randomUUID()>.html`
  (bỏ tên kênh + `Math.random`), tự xóa sau **7 ngày** (quét khi tạo mới +
  cron/quét lúc khởi động + kiểm tra khi phục vụ, quá hạn trả 410), header
  `Cache-Control: private, no-store` + `X-Robots-Tag: noindex` + `nosniff`,
  404 cho tên file không phải transcript. **Không bắt đăng nhập**: link gửi DM
  cho user thường, JWT Bearer không dùng được khi điều hướng trình duyệt và
  transcript không có metadata chủ sở hữu để phân quyền — giữ capability-link
  UUID 122-bit + hết hạn 7 ngày.
- **OAuth Discord `state`**: login tạo state ngẫu nhiên 32 byte, cookie
  HttpOnly/SameSite=Lax 10 phút, callback so khớp constant-time và xóa cookie
  mọi trường hợp; sai/thiếu/hết hạn → 400. (`/auth/token` ngoài phạm vi v2.)

### Kinh tế (kiểm chứng RTP bằng liệt kê chính xác + mô phỏng 1e6)
- **Slots**: ba hình trùng x5 → **x20**. RTP 73,4375% → **96,875%** (~97%).
- **Coinflip**: thắng nhận về `Math.floor(bet*1.95)` thay x2. RTP 100% →
  **97,5%** (bet bội của 20; bet lẻ thấp hơn do floor, xấu nhất 95,24% ở bet 21).
  Cược tối thiểu 1 → **20** (bet nhỏ cũ RTP chỉ 50–90%).
- Dice (~92–95%) và wheel (~97,6%) giữ nguyên theo gợi ý.

### Lỗi còn tồn — kết quả kiểm chứng
- **Shiny không lưu DB: thật, đã sửa.** `huntStats.<key>.shinyCount` nay `$inc`
  cùng `count`; zoo hiện `✨ SHINY xN` (kẹp theo `count`). Còn để sau:
  sell/give chưa trừ `shinyCount` (cần quyết định shiny bị bán/tặng trước/sau).
- **Thưởng lên cấp chỉ hiển thị: không đúng.** ZiRank có cộng thật
  (`newLevel*100`/cấp); lỗi thật là hunt hiển thị thiếu khi lên nhiều cấp —
  đã sửa hiển thị cộng dồn khớp số đã cộng.
- **Nút battle chết: thật, đã sửa.** Tạo handler `B_battleAgain`/`B_viewTeam`/
  `B_huntMore`. PvP "Coming Soon" để nguyên (việc tương lai).
- **Nhạc prefix ngược voice: thật, đã sửa.** Ngoài điều kiện ngược, flag đọc
  sai chỗ (`command.lock` thay vì `command.data.lock`) nên check lock/voice
  không bao giờ chạy ở đường prefix; nay khớp đường slash. Slash command nhạc
  hiện không gắn `lock/ckeckVoice` — gắn hay không là quyết định để sau.
- **Cookie HoYoLAB plaintext: thật, đã sửa mức an toàn.** Mã hóa AES-256-GCM
  (key HKDF từ `HOYO_COOKIE_SECRET`, fallback `JWT_SECRET`); cookie cũ tự mã
  hóa lại khi claim. Cả hai secret trống thì vẫn lưu plaintext kèm cảnh báo rõ
  trong embed — **đặt `HOYO_COOKIE_SECRET` trong `.env` khi deploy**; đổi
  secret thì phải bind lại. Ai có cả DB lẫn `.env` vẫn giải mã được.
- **Blackjack/mini-game trừ tiền không kiểm tra số dư: thật, sửa tại gốc
  ZiRank.** Coin áp bằng `$inc` delta kẹp không âm + điều kiện số dư + khóa
  hàng đợi theo user; hết ghi đè coin song song của lệnh khác.

### Bỏ tính năng theo yêu cầu
- **Xóa hẳn lệnh tra phạt nguội** (`commands/utility/phatnguoi.js`) vì phía
  CSGT đã thay đổi, tính năng không còn dùng được. Đã quét toàn repo: không còn
  đăng ký/tham chiếu nào trong help/lang/config (loader tự nạp theo file nên
  xóa file là hết lệnh).

### Hiệu năng / vận hành — chưa làm trong v2 (đã phân tích)
- `/profile` + `leaderboard` vẫn tải toàn bộ user: lớp DB `find()` chưa có
  sort/limit/select đẩy xuống Prisma (coin/level/xp là cột thật nên làm được).
  Phương án an toàn đã thiết kế (method opt-in `findPage`/`count`, không đụng
  khóa ghi, feature-detect cho LocalDB) nhưng **chưa code** vì thư mục bị hệ
  thống gắn cờ execution-risk, cần chị xác nhận mới sửa `startup/prismaDB.js`
  + chạy kiểm chứng được. Lưu ý: leaderboard hiện tải cả `hoyoCookie`/
  `discordAccessToken` vào bộ nhớ — nên làm sớm ở v3.
- `package-lock.json`: **chưa tạo được** cùng lý do trên (chưa chạy npm trong
  thư mục). Cần xác nhận để chạy `npm install --package-lock-only
  --ignore-scripts`.
- Lớp DB chỉ khóa ghi trong một tiến trình: không chạy nhiều instance chung DB.

### Tính năng mới — kế hoạch (chưa code trong v2)
- **Bộ sưu tập thú Việt Nam** (đã nghiên cứu khả thi): đủ 10 loài Việt bậc
  Thường thưởng một lần **2.000 Sao** (kỳ vọng ~100 lần hunt), cờ
  `vnCollectionClaimed` cột scalar khai đủ 5 chỗ schema/config/DDL, hook sau
  `updateUserHunt` + ZiRank trong hunt, chống nhận lặp bằng update có điều
  kiện `$ne: true` + `$inc` nguyên tử, badge tiến độ x/10 trong `/zoo`.
  Chưa code vì mảng hiệu năng chưa xong và cần quyết định "đang sở hữu" hay
  "đã từng săn".
- **Sự kiện theo mùa** (vd Tết tăng tỉ lệ thú hiếm): kế hoạch ngắn — cấu hình
  cửa sổ thời gian + hệ số nhân tỉ lệ bậc hiếm trong config, áp ở hunt khi
  tính tỉ lệ, thông báo trong embed hunt/zoo; chưa code.
- **PvP cược Sao**: kế hoạch ngắn — thách đấu 2 người, khóa cược cả hai phía
  bằng update có điều kiện số dư, đội thú theo zoo hiện có, thắng nhận tổng
  cược trừ phí nhà cái nhỏ (chống farm qua lại), timeout tự hoàn cược; chưa code.

### Kiểm tra v2
- `node --check` đạt mọi file đã sửa/tạo (18 file).
- Script kiểm chứng: RTP slots/coinflip (số ở trên), middleware bảo mật
  (config/OAuth/transcript, stub deps) pass, HoYoLAB mã hóa roundtrip pass,
  ZiRank DB giả pass.
- Chưa chạy `npm test`/bot thật: không có `node_modules`, cài đặt bị chặn
  mạng/execution-risk như v1. Lần chạy đầu trên máy Quỳnh là kiểm chứng runtime.

## v2.1 (vá bảo mật cookie HoYoLAB — fail-closed khi thiếu secret)
- **Thiếu cả `HOYO_COOKIE_SECRET` lẫn `JWT_SECRET` (kể cả để trống/toàn
  khoảng trắng): bot từ chối bind/lưu cookie HoYoLAB mới** và từ chối bật
  `/genshin auto`, trả thông báo rõ cần chủ bot đặt secret trong `.env` rồi
  khởi động lại. Không còn đường lưu plaintext kèm cảnh báo như v2.
  (`utils/hoyolab.js`: `hasHoyoCookieSecret()` +
  `HOYO_SECRET_REQUIRED_MESSAGE`; `commands/utility/genshin.js` kiểm tra ở
  đầu `bind`/`auto` và chặn ghi nếu mã hóa không thành công.)
- **Cookie plaintext cũ: không tự xóa.** Khi `claim`/auto-claim mà chưa có
  secret thì dừng, thông báo cần đặt secret để mã hóa lại (auto-claim ghi log
  cảnh báo + DM người dùng); có secret thì tự mã hóa lại như v2 rồi mới claim.
  `claimGenshinDaily`/`decryptHoyoCookie` cũng tự chặn plaintext khi thiếu
  secret (phòng thủ nhiều lớp). `/genshin status` hiện thêm trạng thái mã hóa.
- **API/dashboard không phục vụ cookie nữa:** `GET /user/settings`
  (`extensions/routes/botApi.js`) trước đây trả nguyên object user gồm cả
  `hoyoCookie`; nay loại `hoyoCookie` + `discordAccessToken` khỏi response
  (chỉ còn cờ `hoyoLinked`), bất kể cookie đã mã hóa hay chưa.
- Kiểm tra v2.1: `node --check` 4 file sửa đạt; test stub pass — thiếu
  secret: bind/claim/auto bị từ chối, không ghi DB, cookie cũ giữ nguyên;
  có secret (kể cả fallback `JWT_SECRET`): bind lưu `enc:v1:...`, roundtrip
  mã hóa/giải mã đúng. Chưa chạy bot thật (như v1/v2).


## v2.2 (rà soát sau v2.1)
- **Hunt hết bị cooldown chung 5 giây chặn:** dispatcher nay tôn trọng `data.cooldown` theo lệnh/nút; `hunt`, `B_huntAgain`, `B_huntMore`, `B_startHunt` đặt `cooldown: 0`. Lệnh khác vẫn giữ cooldown chung chống spam, owner vẫn được bypass như cũ.
- **Dashboard/API chỉ nghe localhost mặc định:** `SERVER_HOST` mặc định `127.0.0.1` thay vì nghe mọi interface; chỉ đổi `0.0.0.0` khi chủ động cần truy cập từ máy khác.
- **Link mời mẫu bỏ Administrator:** `permissions=8` đổi thành quyền tối thiểu View Channel + Send Messages + Embed Links + Add Reactions + Connect + Speak + Use Application Commands.
- **Profile/leaderboard/statistics dùng projection:** chỉ lấy `userID/level/xp` (statistics chỉ lấy ID) thay vì giữ toàn bộ hồ sơ user trong mảng kết quả; lớp DB vẫn cần tối ưu sort/limit/select ở tầng Prisma cho server rất đông user.
- Sửa `npm run deploy` trỏ đúng `startup/deploy.js`, khai báo Node `>=20`, sửa comment HoYoLAB trong `.env.example` khớp cơ chế fail-closed v2.1, hướng dẫn cài dùng `npm install` trước thay vì `--force` ngay.
- Kiểm tra: `node --check` đạt 289/289 file JS của v2.1 trước khi sửa; các file sửa ở v2.2 kiểm tra lại sau khi đóng gói. Chưa chạy bot Discord thật vì cần token/server của chủ bot.
- Thêm `package-lock.json` tạo bằng `npm install --package-lock-only --ignore-scripts` để lần cài trên máy chị Quỳnh khóa đúng phiên bản thư viện; bỏ `package-lock.json` và `*.json` khỏi `.gitignore` để lockfile/data JSON mới không bị ẩn khỏi repo.

## v2.3 (vendor giai đoạn 1–2: clone 3 gói sạch về chạy thẳng trong bot)

Theo `BAO-CAO-VENDOR-ZIBOT.md` và quyết định của chị Đặng: giảm phụ thuộc
upstream Zibot bằng cách đưa mã nguồn 3 gói giấy phép mở vào thẳng repo,
giữ nguyên tên gói/API/code/attribution — chỉ đổi nơi chứa.

- **Đã vendor vào `packages/`** (tarball npm đúng phiên bản, giải nén nguyên
  trạng, không sửa logic):
  - `zihooks@2.0.0` → `packages/zihooks/` (ISC, có sẵn `LICENSE`).
  - `@zibot/db@0.0.3` → `packages/zibot-db/` (metadata ISC, README ghi MIT;
    tarball thiếu `LICENSE` nên bổ sung văn bản MIT © 2024 Ziji lấy từ gói
    `zihooks` cùng tác giả).
  - `@zibot/ziencryptor@0.0.1` → `packages/zibot-ziencryptor/` (metadata ISC,
    README ghi MIT; bổ sung `LICENSE` như trên. Vendor nguyên trạng để dữ
    liệu đã mã hóa cũ vẫn giải mã được).
- **Cách nối:** dependency `file:packages/<tên>` trong `package.json` gốc
  (thay vì npm workspaces) — thay đổi tối thiểu, đóng zip gửi đi cài vẫn
  chạy vì `packages/` nằm trong zip; npm tự link vào `node_modules` khi
  `npm install`, các phụ thuộc con (`path`, `crypto-js`) vẫn lấy từ npm.
  Code bot không đổi import nào.
- **Ghim phiên bản cứng** (bỏ `^`) cho 5 gói hệ Zi còn lại trên npm:
  `ziplayer@1.0.5`, `@ziplayer/extension@1.0.1-dev.1`,
  `@ziplayer/infinity@0.0.3`, `@ziplayer/plugin@1.0.5`, `@ziji/loader@0.0.2`.
  Cụm ZiPlayer và loader chưa vendor ở đợt này (giấy phép/đồng bộ phiên bản
  cần xử lý riêng theo báo cáo).
- **`package-lock.json` đã cập nhật** (`npm install --package-lock-only
  --ignore-scripts`): 3 gói vendor thành link `packages/...`, không còn
  tải từ registry npm; 5 gói còn lại khóa đúng phiên bản trên.
- Kiểm tra: `node --check` đạt cho `index.js` của cả 3 gói; require thử
  trong môi trường stub đạt (`zihooks` set/get, `@zibot/db` export
  `Database`/`createModel`, `@zibot/ziencryptor` mã hóa/giải mã roundtrip).
  Chưa chạy bot Discord thật — lần chạy đầu trên máy người chạy bot vẫn là
  kiểm chứng runtime.
