# VNPost Java API to Word

Extension VS Code xuất đặc tả Word từ mã nguồn Java Spring MVC. Extension đọc file `.java` trong thư mục người dùng chọn và dùng lại mẫu Word VNPost.

## Cài bản VSIX

Nếu có file `.vsix`, mở **Extensions → … → Install from VSIX…** và chọn file đó. Bạn cũng có thể cài bằng lệnh sau.

```powershell
code --install-extension .\vnpost-java-api-to-word-0.1.1.vsix
```

Để tự tạo gói, chạy từ thư mục gốc của repo với Node.js 18 trở lên. Lệnh tạo file VSIX trong thư mục `vscode-extension`.

```powershell
node .\vscode-extension\package-vsix.cjs
```

## Sử dụng

1. Trong Explorer của VS Code, bấm chuột phải lên thư mục dự án cần quét rồi chọn **VNPost: Xuất đặc tả API Java ra Word**. Bạn cũng có thể chạy lệnh này bằng `Ctrl+Shift+P` rồi chọn thư mục.
2. Chọn các Controller cần xuất và vị trí lưu file `.docx`.
3. Nếu Word hỏi có cập nhật mục lục khi mở tài liệu, chọn **Yes**.
4. Xem kênh **VNPost Java API to Word** trong bảng **Output** để biết các kiểu dữ liệu hoặc mapping chưa phân giải được.

Extension tìm `@RestController` và `@Controller`, ghép mapping cấp lớp và cấp phương thức, rồi đọc kiểu của `@RequestBody`, tham số có annotation và kiểu trả về. SDI/SDO được nhận diện bằng kiểu Java tham chiếu trong chữ ký, kể cả khi không dùng hậu tố SDI/SDO. Extension dò các field, record, collection và kiểu bọc phổ biến như `ResponseEntity<T>` trong mã nguồn có trong thư mục.

Tiêu đề nhóm API trong Word lấy từ `description` của `@Tag` trên Controller. Nếu trường này trống hoặc không có, tài liệu dùng tên class.

Quá trình quét diễn ra cục bộ. Bản đầu hỗ trợ mapping dạng chuỗi và hằng số chuỗi có trong mã nguồn, các annotation Spring MVC phổ biến và DTO có mã nguồn. Các quy ước tùy biến như annotation tự định nghĩa, URL lấy từ cấu hình, mapping kế thừa từ interface, kiểu sinh lúc build và logic status khi chạy cần đối chiếu hoặc bổ sung hỗ trợ. Bảng trường lồng giới hạn tối đa 6 cấp.
