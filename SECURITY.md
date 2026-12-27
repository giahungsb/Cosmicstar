# Chính sách bảo mật

## Báo cáo lỗ hổng

Nếu phát hiện lỗ hổng bảo mật, vui lòng không đăng chi tiết khai thác công khai trước khi dự án có cơ hội xử lý. Hãy tạo issue với tiêu đề bắt đầu bằng `Security:` và chỉ mô tả phạm vi ảnh hưởng ở mức cần thiết, hoặc liên hệ riêng với người duy trì repository nếu có kênh liên hệ phù hợp.

Không gửi token bot, khóa API, cookie, dữ liệu người dùng hoặc thông tin đăng nhập trong báo cáo. Hãy che các giá trị bí mật trong log và ảnh chụp màn hình.

## Vận hành an toàn

- Giữ token và khóa bí mật trong `.env`.
- Reset token ngay nếu bị lộ.
- Chỉ cấp cho bot các quyền Discord thật sự cần thiết.
- Không mở dashboard quản trị ra Internet nếu chưa có lớp bảo vệ phù hợp.
