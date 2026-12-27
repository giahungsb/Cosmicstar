# Báo cáo vendor các gói Zibot/ZiPlayer cho Cosmicstar

Ngày kiểm tra: 27/12/2026

## Kết luận ngắn

**Làm được, nhưng không nên copy cả 8 gói cùng một lúc.**

- **Clone/vendor được ngay, ít rủi ro:** `zihooks`, `@zibot/db`, `@zibot/ziencryptor`.
- **Kỹ thuật làm được nhưng cần bổ sung/kiểm chứng giấy phép trước:** `@ziplayer/extension`, `@ziplayer/infinity`, `@ziplayer/plugin`.
- **Chưa nên copy ngay vì giấy phép trong gói không rõ:** `@ziji/loader`, `ziplayer`.
- Vendor riêng 8 gói này vẫn **chưa hết phụ thuộc hệ Zi**, vì `@ziplayer/plugin` còn kéo `@zibot/scdl` và `@ziplayer/tts`. Muốn độc lập thật phải kiểm tra và xử lý thêm hai gói con đó.
- Vendor **không xung đột** với dặn dò “giữ nguyên mấy gói zihook zibot để bot chạy được” nếu giữ nguyên tên gói, API, code và attribution, chỉ đổi nơi chứa từ npm sang thư mục `packages/` trong repo. Ngược lại, đổi tên gói/import mới là việc dễ làm bot gãy.

Báo cáo này dựa trên metadata npm, thông tin công khai và việc liệt kê/đọc `package.json` trong tarball của đúng phiên bản bot đang khai. Không cài các gói vào bot và không chạy code của chúng trong quá trình kiểm tra. Đây là đánh giá kỹ thuật/giấy phép thực dụng, không thay thế tư vấn pháp lý.

## Bảng tổng hợp

| Gói | Phiên bản kiểm tra | Giấy phép thấy trong gói | Mã nguồn | Khuyến nghị |
|---|---:|---|---|---|
| `@zibot/db` | 0.0.3 | Metadata ISC, không có file `LICENSE` | JS đọc được, rất nhỏ | **Vendor ngay** |
| `@zibot/ziencryptor` | 0.0.1 | Metadata ISC, README nói MIT, không có file `LICENSE` | JS đọc được, rất nhỏ | **Vendor ngay; dài hạn cân nhắc thay bằng `node:crypto`** |
| `@ziji/loader` | 0.0.2 | Không ghi license/author/repository, không có `LICENSE` | Có source TypeScript và `dist` | **Chưa copy; xin xác nhận giấy phép hoặc tự viết loader** |
| `@ziplayer/extension` | 1.0.1-dev.1 | Metadata MIT, không có file `LICENSE` | Có source TypeScript và `dist` | **Vendor sau khi bổ sung LICENSE/attribution từ upstream** |
| `@ziplayer/infinity` | 0.0.3 | Metadata MIT, không có file `LICENSE` | Có source TypeScript và `dist` | **Vendor cùng cụm ZiPlayer, phải xử lý lệch phiên bản `ziplayer`** |
| `@ziplayer/plugin` | 1.0.5 | Metadata MIT, không có file `LICENSE` | Có một phần/toàn bộ source TS và bundle `dist` | **Vendor cùng cụm ZiPlayer; kiểm tra thêm `@zibot/scdl`, `@ziplayer/tts`** |
| `zihooks` | 2.0.0 | Metadata ISC và có file `LICENSE` | JS đọc được, rất nhỏ | **Vendor ngay** |
| `ziplayer` | 1.0.5 | Không ghi license/author trong `package.json`, không có `LICENSE` | Chỉ bundle `dist`, không có source TS trong tarball | **Giữ npm ghim phiên bản tạm thời; xác minh LICENSE và source upstream trước khi vendor** |

## Phân tích từng gói

### 1. `@zibot/db@0.0.3`

- **Giấy phép:** metadata npm ghi **ISC**, author là Ziji, repository trỏ tới `https://github.com/zijipia/Zibot_Package.git`. Tarball không kèm file `LICENSE`. ISC là giấy phép mở, cho phép dùng/copy/sửa/phân phối nếu giữ thông báo bản quyền và giấy phép. Khi vendor cần bổ sung file `LICENSE` lấy đúng từ upstream và giữ attribution cho Ziji.
- **Nội dung:** tarball khoảng 4,1 KB, giải nén 15.537 byte, gồm 5 file. `index.js` khoảng 5.950 byte, có `index.d.ts`, README và test. Mã JS ở thư mục gốc, đọc/sửa được. Không thấy binary native trong tarball.
- **Phụ thuộc con:** chỉ có `path ^0.12.7`.
- **Cách vendor:** copy nguyên gói vào `packages/zibot-db/`, giữ nguyên tên package `@zibot/db`, rồi khai báo npm workspace hoặc dependency `file:packages/zibot-db`. Không có `prepare`/postinstall đáng lo trong dữ kiện đã kiểm tra.
- **Điểm dễ gãy:** thấp. Chủ yếu là đường dẫn file dữ liệu LocalDB khi chạy thật; cần test fallback MongoDB → SQLite → LocalDB sau khi vendor.
- **Đánh giá:** **nên vendor ngay**. Gói nhỏ, vai trò rõ, lợi ích độc lập cao hơn chi phí bảo trì.

### 2. `@zibot/ziencryptor@0.0.1`

- **Giấy phép:** metadata npm ghi **ISC**, author là Ziji, repository trỏ tới `https://github.com/zijipia/Zibot_Package.git`. README công khai lại nói gói dùng AES từ `crypto-js` và “licensed under the MIT License”. Tarball không có file `LICENSE`. ISC và MIT đều là giấy phép mở, nhưng thông tin đang mâu thuẫn; khi vendor nên giữ cả attribution, ghi rõ mâu thuẫn trong hồ sơ giấy phép và bổ sung văn bản giấy phép đúng từ upstream nếu tìm được.
- **Nội dung:** tarball khoảng 2,0 KB, giải nén 5.479 byte, gồm 5 file. `index.js` chỉ khoảng 996 byte, có `index.d.ts`, README và test. Mã JS đọc được, không thấy binary native.
- **Phụ thuộc con:** `crypto-js ^4.2.0`.
- **Cách vendor:** copy vào `packages/zibot-ziencryptor/`, giữ nguyên tên `@zibot/ziencryptor` và API. Cách này an toàn nhất cho dữ liệu đã mã hóa trước đây.
- **Khả năng thay thế:** về dài hạn có thể thay bằng `node:crypto` sẵn có của Node để bỏ `crypto-js`, nhưng **không thay ngay** khi chưa phân tích định dạng dữ liệu mã hóa cũ. Nếu đổi thuật toán/định dạng mà không có lớp đọc tương thích, dữ liệu cũ có thể không giải mã được.
- **Điểm dễ gãy:** thấp nếu vendor nguyên trạng; trung bình/cao nếu tự viết lại mã hóa mà thiếu test tương thích dữ liệu cũ.
- **Đánh giá:** **vendor ngay**, sau đó mới cân nhắc viết lại bằng `node:crypto` kèm test mã hóa/giải mã dữ liệu mẫu cũ.

### 3. `@ziji/loader@0.0.2`

- **Giấy phép:** `package.json` trong tarball **không có trường license, author hoặc repository**; tarball cũng không có file `LICENSE`. Không thể chỉ vì gói được đăng npm mà mặc định được copy/phân phối lại trong repo. Đây là vướng mắc chính.
- **Nội dung:** tarball khoảng 37 KB, giải nén 170.292 byte, gồm 49 file. Có source TypeScript trong `src/`, bản build `dist/`, file `.d.ts`, source maps, test và `tsconfig.tsbuildinfo`. Về kỹ thuật, mã đọc và bảo trì được. Không thấy binary native.
- **Phụ thuộc con:** không có runtime dependency; chỉ có devDependency `@types/node ^20.11.0`.
- **Cách vendor nếu giấy phép được xác nhận:** copy vào `packages/ziji-loader/`, giữ nguyên tên `@ziji/loader`. Có thể vendor bản `dist` đã build để máy chạy bot không cần TypeScript, đồng thời giữ `src/` để sửa lỗi về sau.
- **Điểm dễ gãy:** loader là xương sống nạp commands/events/functions/extensions. Bot đang dựa vào việc thêm/xóa file đúng thư mục, hot-reload ở development, validation, gắn event, cleanup bằng AbortSignal và atomic reload. Tự viết loader bằng `fs`/`path`/`url` + `require`/`import` của Node là làm được, nhưng phải tái tạo đúng các hành vi trên; thiếu một điểm có thể gây lỗi khó thấy như đăng ký trùng event hoặc reload dở dang.
- **Khả năng thay thế:** discord.js thuần không tự thay loader này; vẫn phải tự viết lớp quét file/nạp module. Có thể làm, nhưng đây là một hạng mục riêng, không phải việc copy nhanh.
- **Đánh giá:** **chưa vendor** cho tới khi xác minh được giấy phép từ upstream/tác giả. Phương án tạm thời là ghim đúng phiên bản `0.0.2` và giữ `package-lock.json`. Phương án độc lập dài hạn là tự viết loader của Cosmicstar với test riêng.

### 4. `@ziplayer/extension@1.0.1-dev.1`

- **Giấy phép:** metadata ghi **MIT**, author là Ziji, repository trỏ tới `https://github.com/ZiProject/ZiPlayer.git`. Tarball không kèm file `LICENSE`. MIT cho phép copy/sửa/phân phối nếu giữ thông báo bản quyền và giấy phép; khi vendor cần bổ sung `LICENSE` và attribution lấy từ upstream.
- **Nội dung:** tarball khoảng 79 KB, giải nén 376.856 byte, gồm 33 file. Có source TypeScript, `dist`, `.d.ts`, source maps, README và tsconfig. Không thấy binary native trực tiếp trong tarball.
- **Phụ thuộc con:** `ws`, `axios`, `stream`, `ziplayer ^1.0.5-dev.4`, `opusscript`, `prism-media`, `@google/generative-ai`.
- **Cách vendor:** đưa vào `packages/ziplayer-extension/` cùng cụm ZiPlayer, giữ nguyên tên `@ziplayer/extension`. Nên vendor bản `dist` đã build và loại script `prepare` khỏi `package.json` bản vendor, hoặc có bước build rõ ràng trong repo. Nếu giữ `prepare: npm run build` mà máy cài thiếu TypeScript/devDependencies, `npm install` có thể gãy.
- **Điểm dễ gãy:** gói khai `ziplayer ^1.0.5-dev.4` trong khi bot dùng `ziplayer ^1.0.5`. Khi dùng workspaces/`file:` phải ép extension dùng đúng một bản `ziplayer` vendored duy nhất. Nếu tồn tại hai instance/class identity khác nhau của PlayerManager, nhạc có thể lỗi khó đoán.
- **Đánh giá:** **vendor được**, nhưng làm cùng cụm ZiPlayer sau khi xử lý giấy phép và thống nhất một bản `ziplayer`.

### 5. `@ziplayer/infinity@0.0.3`

- **Giấy phép:** metadata ghi **MIT**, author là Ziji, repository trỏ tới `https://github.com/ZiProject/ZiPlayer.git`. Tarball không kèm file `LICENSE`; cần bổ sung giấy phép/attribution từ upstream khi vendor.
- **Nội dung:** tarball khoảng 19 KB, giải nén 72.202 byte, gồm 8 file. Có `src/index.ts` khoảng 22.043 byte, `dist/index.js`, `.d.ts`, source maps, README và tsconfig. Không thấy binary native trực tiếp.
- **Phụ thuộc con:** chỉ có `ziplayer ^0.2.6`, lệch xa `ziplayer ^1.0.5` mà bot đang dùng.
- **Cách vendor:** đưa vào `packages/ziplayer-infinity/`, giữ nguyên tên `@ziplayer/infinity`, vendor bản `dist` đã build và bỏ `prepare` khỏi bản vendor hoặc build có kiểm soát.
- **Điểm dễ gãy:** lệch phiên bản `ziplayer` là rủi ro chính. Cần kiểm tra cây dependency thực tế và ép dùng một bản `ziplayer` duy nhất bằng workspace/`file:`/override phù hợp. Không nên để npm cài một bản `ziplayer` lồng riêng cho infinity.
- **Đánh giá:** **vendor được cùng cụm ZiPlayer**, nhưng không làm riêng lẻ trước khi thống nhất `ziplayer`.

### 6. `@ziplayer/plugin@1.0.5`

- **Giấy phép:** metadata ghi **MIT**, author là Ziji, repository trỏ tới `https://github.com/ZiProject/ZiPlayer.git`. Tarball không kèm file `LICENSE`; cần bổ sung giấy phép/attribution từ upstream.
- **Nội dung:** tarball khoảng 280 KB, giải nén 1.232.673 byte, gồm 22 file. Có bundle `dist/index.js` khoảng 168.647 byte, `dist/index.mjs` khoảng 165.306 byte, source maps lớn, `.d.ts`, một phần/toàn bộ source TypeScript của plugin/utils, README, tsconfig, `tsup.config.ts` và `test.ts`. Không thấy binary native trực tiếp trong tarball.
- **Phụ thuộc con:** `@zibot/scdl ^0.1.7`, `@ziplayer/tts ^1.0.0`, `axios`, `bgutils-js`, `file-type`, `googlevideo`, `jsdom`, `mime-types`, `music-metadata`, `spotify-url-info`, `youtubei.js`, `ziplayer ^1.0.5`.
- **Vấn đề độc lập:** vendor riêng `@ziplayer/plugin` vẫn kéo thêm hai gói hệ Zi là `@zibot/scdl` và `@ziplayer/tts`. Nếu mục tiêu là không phụ thuộc trực tiếp upstream Zibot/ZiPlayer trên npm, phải kiểm tra giấy phép/nội dung và vendor/thay thế cả hai gói con này.
- **Cách vendor:** đưa vào `packages/ziplayer-plugin/` cùng cụm ZiPlayer, giữ nguyên tên `@ziplayer/plugin`. Vendor bản `dist` đã build, loại `prepare` khỏi bản vendor hoặc có bước build bằng `tsup` rõ ràng. Giữ source để sửa extractor khi YouTube/SoundCloud/Spotify thay đổi.
- **Điểm dễ gãy:** extractor nhạc là phần dễ hỏng nhất theo thời gian vì nền tảng ngoài thay đổi API/chống bot. Tách khỏi upstream đồng nghĩa Cosmicstar phải tự theo dõi và vá các thay đổi đó. Ngoài ra vẫn còn nhiều dependency ngoài hệ Zi, nên vendor không làm bot “không cần npm” nói chung.
- **Đánh giá:** **vendor được**, nhưng chỉ có ý nghĩa đầy đủ khi xử lý cùng `ziplayer`, `@zibot/scdl` và `@ziplayer/tts`.

### 7. `zihooks@2.0.0`

- **Giấy phép:** metadata ghi **ISC**, author là Ziji, repository trỏ tới `https://github.com/ZiProject/hooks.git`. Tarball có file `LICENSE` khoảng 1.082 byte. Đây là gói sạch nhất về giấy phép trong tám gói: chỉ cần giữ nguyên `LICENSE` và attribution.
- **Nội dung:** tarball khoảng 6,8 KB, giải nén 21.897 byte, gồm 7 file. `index.js` khoảng 4.153 byte, có `index.d.ts`, README, test và `.prettierrc`. Mã JS đọc được, không thấy binary native.
- **Phụ thuộc con:** không có runtime dependency; devDependencies gồm `discord.js ^14.16.3` và `winston ^3.17.0`.
- **Cách vendor:** copy vào `packages/zihooks/`, giữ nguyên tên `zihooks` và mọi import hiện tại. Dùng npm workspaces hoặc `file:packages/zihooks`.
- **Điểm dễ gãy:** rất thấp. `zihooks` giữ global state/Collections của bot, nên điều quan trọng là chỉ có một instance duy nhất; vendor giữ nguyên tên/API giúp tránh rủi ro này.
- **Đánh giá:** **vendor ngay**. Đây là ứng viên đầu tiên để làm mẫu quy trình vendor.

### 8. `ziplayer@1.0.5`

- **Giấy phép:** `package.json` trong tarball **không có trường license hoặc author**; tarball không có file `LICENSE`. Repository ghi `https://github.com/ZiProject/ZiPlayer.git`, homepage ghi `https://player.ziji.best`, yêu cầu Node `>=20.3.0`. Một số nguồn thứ cấp/README hệ ZiPlayer nói MIT, nhưng metadata/tarball của chính `ziplayer@1.0.5` không ghi giấy phép. Cần kiểm chứng file `LICENSE` ở repo upstream tại đúng tag/commit tương ứng với bản 1.0.5 trước khi kết luận copy là hợp lệ.
- **Nội dung:** tarball khoảng 781 KB, giải nén 3.756.010 byte, gồm 27 file. Chỉ có bundle `dist/index.js` khoảng 529.200 byte, `dist/index.mjs` khoảng 475.473 byte, chunk, source maps rất lớn, `.d.ts`, README và `AGENTS.md`. **Không có source TypeScript `src/` và không có `LICENSE` trong tarball.** Source maps có thể giúp đọc lại logic nhưng không tương đương repo source gốc; bảo trì dài hạn khó hơn các gói có `src/`.
- **Phụ thuộc con:** `@discordjs/voice`, `@snazzah/davey`, `ffmpeg-static`, `libsodium-wrappers`, `lru-cache`, `opusscript`, `prism-media`.
- **Binary/native:** không thấy binary native trực tiếp trong tarball `ziplayer`, nhưng các dependency như `ffmpeg-static`, `opusscript`, `@snazzah/davey`, `libsodium-wrappers` có thể kéo binary/WASM/native tùy nền tảng. Vendor code ZiPlayer không loại bỏ các phụ thuộc runtime này.
- **Cách vendor nếu giấy phép/source được xác minh:** tốt nhất là lấy source từ repo upstream tại đúng commit/tag của 1.0.5, đưa phần core vào `packages/ziplayer/`, giữ nguyên tên `ziplayer`, build ra `dist` trong repo và ghi rõ commit gốc. Phương án kém hơn là vendor nguyên bundle `dist` từ tarball: chạy được nhưng sửa lỗi về sau rất khó.
- **Điểm dễ gãy:** đây là lõi nhạc. Script `prepare: npm run build` có thể làm `npm install` gãy nếu vendor source mà thiếu `tsup`/devDependencies. Phải bảo đảm extension/infinity/plugin và bot dùng cùng một instance `ziplayer`. Lỗi audio/voice/FFmpeg/Opus cũng khó kiểm chứng nếu chưa chạy Discord thật.
- **Khả năng thay thế:** thay bằng `@discordjs/voice` thuần hoặc thư viện nhạc Discord phổ biến khác là viết lại lớn phần quản lý queue/player/filter/recovery, không phải thay thế nhanh.
- **Đánh giá:** **chưa vendor ngay**. Tạm thời giữ npm nhưng ghim đúng `1.0.5` và lockfile; song song xác minh LICENSE/source upstream. Đây là gói vướng nhất cả về giấy phép lẫn bảo trì.

## Phương án tổng thể đề xuất

### Cách tổ chức repo

Đề xuất dùng cấu trúc:

```text
packages/
  zihooks/
  zibot-db/
  zibot-ziencryptor/
  ziji-loader/              (chỉ khi giấy phép rõ hoặc tự viết)
  ziplayer/                 (chỉ khi giấy phép/source rõ)
  ziplayer-extension/
  ziplayer-infinity/
  ziplayer-plugin/
  zibot-scdl/               (cần kiểm tra thêm)
  ziplayer-tts/             (cần kiểm tra thêm)
```

- Giữ nguyên `name` trong từng `package.json` vendored: `zihooks`, `@zibot/db`, `@zibot/ziencryptor`, `@ziplayer/plugin`, v.v. Nhờ vậy code bot không phải đổi import.
- Dùng **npm workspaces** nếu repo sẽ bảo trì lâu dài và muốn một cây dependency thống nhất. Dùng **`file:packages/<tên>`** nếu muốn thay đổi tối thiểu trong `package.json` hiện tại. Cả hai đều đóng gói zip gửi cho Quỳnh được, miễn là thư mục `packages/` nằm trong zip.
- **Không khuyến nghị git submodule** cho bản gửi zip/test hiện tại: clone lần đầu vẫn phụ thuộc repo ngoài, dễ thiếu bước khởi tạo submodule và làm quy trình cài đặt của Quỳnh phức tạp hơn.
- Với gói có `prepare` build như ZiPlayer/plugin/extension/infinity, bản vendor nên chứa `dist` đã build và bỏ `prepare`, hoặc repo phải có lệnh build riêng, rõ ràng, chạy trước khi đóng gói. Không để máy của Quỳnh tự build TypeScript/tsup trong lúc `npm install` nếu không cần thiết.
- Mỗi gói vendored cần có `LICENSE`, attribution, ghi chú phiên bản/commit gốc và danh sách thay đổi cục bộ. Không xóa thông báo bản quyền của Ziji/ZiProject.

### Thứ tự làm

1. **Ghim nền hiện tại:** đổi các dependency hệ Zi từ khoảng phiên bản sang phiên bản chính xác đã kiểm tra, giữ `package-lock.json`, ghi lại hash/phiên bản gốc. Việc này giảm rủi ro upstream đổi gói bất ngờ ngay cả trước khi vendor.
2. **Vendor ba gói nhỏ:** `zihooks`, `@zibot/db`, `@zibot/ziencryptor`. Test khởi động, hunt, daily, zoo, fallback LocalDB và mã hóa/giải mã dữ liệu mẫu.
3. **Quyết định loader:** xác minh giấy phép `@ziji/loader`; nếu không rõ, tự viết loader của Cosmicstar với test hot-reload/event cleanup/atomic reload, hoặc tạm giữ npm ghim phiên bản.
4. **Kiểm tra hai gói con còn thiếu:** `@zibot/scdl` và `@ziplayer/tts` về giấy phép, source, dependency và khả năng vendor/thay thế.
5. **Vendor cụm ZiPlayer cùng lúc:** `ziplayer`, `@ziplayer/plugin`, `@ziplayer/extension`, `@ziplayer/infinity` và hai gói con liên quan. Ép toàn bộ dùng một bản `ziplayer` duy nhất; kiểm tra cây dependency không còn bản lồng lệch phiên bản.
6. **Kiểm chứng đóng gói:** cài sạch từ zip trong thư mục trống, kiểm tra `npm ls` cho các gói hệ Zi, chạy bot test Discord thật với token của người chạy bot, test nhạc/voice, hunt, database fallback và restart bot. Token không gửi qua chat.

## Rủi ro bảo trì khi tách khỏi upstream

- **Mất bản vá tự động:** lỗi bảo mật, lỗi tương thích discord.js/Node và thay đổi của YouTube/SoundCloud/Spotify sẽ không tự đến nữa. Cosmicstar phải tự theo dõi upstream và quyết định khi nào đồng bộ.
- **Extractor nhạc dễ hỏng:** `@ziplayer/plugin` và các gói con liên quan phụ thuộc hành vi của nền tảng ngoài; đây là phần cần cập nhật thường xuyên nhất.
- **Lõi nhạc khó sửa nếu chỉ có bundle:** vendor `ziplayer` từ `dist` mà không có source gốc sẽ biến việc sửa lỗi thành đọc bundle/source map, tốn công và dễ sửa sai.
- **Loader là điểm nhạy cảm:** tự viết hoặc sửa loader có thể gây lỗi đăng ký trùng, reload không sạch hoặc event còn sót.
- **Giấy phép chưa đồng nhất:** một số gói thiếu file `LICENSE`, một gói mâu thuẫn ISC/MIT, hai gói không ghi giấy phép. Cần một hồ sơ giấy phép riêng trong repo để sau này không phải đoán lại.
- **Không hết phụ thuộc npm:** vendor chỉ cắt phụ thuộc trực tiếp vào upstream Zibot/ZiPlayer. Bot vẫn cần discord.js, Prisma, FFmpeg/Opus và nhiều thư viện ngoài khác.
- **Quy trình đồng bộ cần kỷ luật:** mỗi lần lấy bản upstream mới phải ghi version/commit, diff thay đổi, chạy test và chỉ cập nhật khi có kiểm chứng. Không nên tự động kéo bản mới nhất vào bản vendored.

## Có xung đột với dặn dò “giữ nguyên mấy gói zihook zibot” không?

**Không, nếu vendor đúng cách.**

Dặn dò trước đây nhằm tránh đổi tên/thương hiệu các gói lõi khiến import và cơ chế chạy của bot bị gãy. Vendor giữ nguyên:

- tên gói (`zihooks`, `@zibot/db`, `@zibot/ziencryptor`, `ziplayer`, v.v.),
- API và code,
- attribution/giấy phép,
- cách bot import và sử dụng.

Thứ thay đổi duy nhất là **nơi chứa code**: từ npm registry của upstream sang thư mục `packages/` trong repo Cosmicstar. Cách này thậm chí giữ bot ổn định hơn vì phiên bản code được đóng băng cùng repo, không bị upstream thay đổi bất ngờ.

Việc sẽ xung đột với dặn dò là đổi tên gói, đổi import, viết lại API hoặc xóa attribution. Những việc đó không nằm trong phương án vendor đề xuất, trừ trường hợp riêng `@ziji/loader` nếu phải tự viết loader mới vì giấy phép không rõ; khi đó cần chị chốt riêng vì đó là thay thế kỹ thuật, không còn là vendor nguyên trạng.

## Khuyến nghị cuối

1. **Làm ngay được:** vendor `zihooks`, `@zibot/db`, `@zibot/ziencryptor`.
2. **Làm sau khi bổ sung giấy phép và thống nhất phiên bản:** `@ziplayer/extension`, `@ziplayer/infinity`, `@ziplayer/plugin`, kèm kiểm tra `@zibot/scdl` và `@ziplayer/tts`.
3. **Chưa copy:** `@ziji/loader` và `ziplayer` cho tới khi giấy phép rõ ràng; riêng `ziplayer` còn cần source upstream tương ứng để bảo trì được.
4. **Phương án tổng thể:** `packages/` + npm workspaces hoặc `file:` dependency, giữ nguyên tên/API/attribution, đóng gói cả `packages/` trong zip gửi Quỳnh. Không dùng git submodule cho giai đoạn test hiện tại.
