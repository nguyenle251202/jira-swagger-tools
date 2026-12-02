# VNPost Java API to Word

Extension VS Code xuất đặc tả Word từ mã nguồn Java Spring MVC. Extension đọc file `.java` trong thư mục người dùng chọn và dùng lại mẫu Word VNPost.

## Cài bản VSIX

Nếu có file `.vsix`, mở **Extensions → … → Install from VSIX…** và chọn file đó. Bạn cũng có thể cài bằng lệnh sau.

```powershell
code --install-extension .\vnpost-java-api-to-word-0.2.4.vsix
```

Để tự tạo gói, chạy từ thư mục gốc của repo với Node.js 18 trở lên. Sau khi tạo gói thành công, lệnh xóa các bản VSIX cũ của tiện ích trong thư mục `vscode-extension`.

```powershell
node .\vscode-extension\package-vsix.cjs
```

## Sử dụng

1. Bấm biểu tượng **VNPost API** trên thanh hoạt động của VS Code. Bảng bên dùng thư mục đang mở làm mặc định. Bấm **Chọn thư mục…** để đổi dự án.
2. Trong **Thông tin tài liệu**, chỉnh **Tên dự án** dùng trên bìa và **Người thực hiện** dùng trong bảng ghi nhận thay đổi. Khi để trống, tiện ích dùng tên thư mục và tên người thực hiện trong mẫu Word.
3. Bấm **Quét API**, đánh dấu các Controller cần xuất rồi bấm **Xuất Word…** để chọn vị trí lưu `.docx`.
4. Nếu Word hỏi có cập nhật mục lục khi mở tài liệu, chọn **Yes**.
5. Nếu có cảnh báo, bấm **Xem cảnh báo quét** để mở kênh **Output** và xem các kiểu dữ liệu hoặc mapping chưa phân giải được.

Bạn cũng có thể bấm chuột phải lên thư mục trong Explorer và chọn **VNPost: Xuất đặc tả API Java ra Word**.

Tiện ích viết hoa tên thư mục được quét để điền **Mã hiệu dự án** và thêm hậu tố `_API` để điền **Mã hiệu tài liệu**. Ví dụ thư mục `C:\MyProjects\SOFFOMS-655\vlp-101` cho hai mã `VLP-101` và `VLP-101_API`.

Trong tài liệu Word, **Tên dự án** được viết hoa và **Người thực hiện** giữ nguyên cách viết đã nhập.

Extension tìm `@RestController` và `@Controller`, ghép mapping cấp lớp và cấp phương thức, rồi đọc kiểu của `@RequestBody`, tham số có annotation và kiểu trả về. SDI/SDO được nhận diện bằng kiểu Java tham chiếu trong chữ ký, kể cả khi không dùng hậu tố SDI/SDO. Extension dò các field, record, collection và kiểu bọc phổ biến như `ResponseEntity<T>` trong mã nguồn có trong thư mục.

Các kiểu được import như `PageInfo` có thể được đọc từ `src/main/java` của module nằm cùng cấp, ví dụ module `general`. Nếu một trường trong SDI dùng lớp khai báo bên trong, tài liệu liệt kê thuộc tính của lớp đó bên dưới trường tương ứng, kể cả khi trường là danh sách.

Tiêu đề nhóm API trong Word lấy từ `description` của `@Tag` trên Controller. Nếu trường này trống hoặc không có, tài liệu dùng tên class.

Quá trình quét diễn ra cục bộ. Bản đầu hỗ trợ mapping dạng chuỗi và hằng số chuỗi có trong mã nguồn, các annotation Spring MVC phổ biến và DTO có mã nguồn. Các quy ước tùy biến như annotation tự định nghĩa, URL lấy từ cấu hình, mapping kế thừa từ interface, kiểu sinh lúc build và logic status khi chạy cần đối chiếu hoặc bổ sung hỗ trợ. Bảng trường lồng giới hạn tối đa 6 cấp.
