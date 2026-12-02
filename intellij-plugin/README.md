# VNPost Java API to Word cho IntelliJ IDEA

Plugin đọc Controller Spring MVC và các kiểu Java trong thư mục được chọn để xuất đặc tả API ra Word, dùng chung bộ quét và mẫu Word với bản VS Code.

## Cài đặt

1. Dùng IntelliJ IDEA 2025.3 trở lên và Node.js 18 trở lên. Plugin tìm Node trong `PATH` hoặc thư mục cài đặt Node mặc định trên Windows. Có thể đặt `VNPOST_NODE_PATH` tới file thực thi Node.js rồi khởi động lại IDE.
2. Mở **Settings → Plugins**, bấm biểu tượng bánh răng và chọn **Install Plugin from Disk…**.
3. Chọn [gói plugin 0.2.3](vnpost-java-api-to-word-0.2.3.zip) và khởi động lại IDEA nếu được yêu cầu.

## Sử dụng

1. Mở **VNPost API** ở thanh công cụ bên phải, hoặc bấm chuột phải lên một thư mục trong **Project** và chọn **Xuất đặc tả API ra Word**.
2. Plugin tự quét dự án đang mở. Nếu IntelliJ đang mở một thư mục chứa nhiều dự án Java trực tiếp bên trong, chọn **Dự án con** trong bảng để quét dự án đó. Giữ các Controller muốn đưa vào tài liệu.
3. Điền **Tên dự án trên bìa** và **Người thực hiện**, rồi bấm **Xuất Word…**. Nếu để trống, plugin dùng tên thư mục và người thực hiện có sẵn trong mẫu.
4. Nếu có cảnh báo, bấm **Xem cảnh báo** để xem các trường hợp chưa phân giải trong mã nguồn.

Plugin dùng tên thư mục viết hoa cho **Mã hiệu dự án** và thêm `_API` cho **Mã hiệu tài liệu**. Ví dụ thư mục `vlp-101` cho hai mã `VLP-101` và `VLP-101_API`. Các tiêu đề Controller ưu tiên `@Tag.description`.

Trong tài liệu Word, **Tên dự án** được viết hoa và **Người thực hiện** giữ nguyên cách viết đã nhập.

Plugin tra cứu các kiểu được import như `PageInfo` trong `src/main/java` của module nằm cùng cấp. Các lớp khai báo bên trong SDI được mở rộng dưới trường request tham chiếu đến chúng.

## Đóng gói từ mã nguồn

Từ thư mục gốc repo, dùng Node.js và một JDK 21 để biên dịch với SDK của IntelliJ IDEA 2025.3 đã cài. Sau khi tạo ZIP thành công, script xóa các bản ZIP cũ của plugin trong thư mục `intellij-plugin`.

```powershell
node .\intellij-plugin\package-plugin.cjs "C:\Program Files\JetBrains\IntelliJ IDEA 2025.3" "C:\Path\To\JDK-21"
```
