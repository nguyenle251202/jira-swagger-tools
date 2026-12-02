# VNPost Dev Tools

Tiện ích Chrome giúp xuất báo cáo KPI và Giao NV từ Jira ra Excel, đồng thời tạo tài liệu đặc tả API dạng Word từ Swagger/OpenAPI.

Với dự án Java Spring MVC chưa có Swagger, có thể dùng [extension VS Code đọc Controller và DTO](vscode-extension/README.md) để tạo tài liệu Word từ mã nguồn.

## Cài đặt trên Chrome

1. Tải dự án về máy và giải nén nếu tải dưới dạng ZIP.
2. Mở Chrome rồi nhập `chrome://extensions/` vào thanh địa chỉ.
3. Bật **Chế độ dành cho nhà phát triển** (Developer mode).
4. Bấm **Tải tiện ích đã giải nén** (Load unpacked) và chọn thư mục chứa trực tiếp file `manifest.json`.
5. Mở menu **Tiện ích** trên thanh công cụ và ghim **VNPost Dev Tools** để mở nhanh.

Tiện ích có thể nạp trực tiếp từ thư mục đã tải. Khi thay bằng bản mới, bấm **Tải lại** (Reload) trên thẻ tiện ích tại `chrome://extensions/`.

[Hướng dẫn cài tiện ích từ thư mục của Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

## Xuất báo cáo Jira ra Excel

1. Đăng nhập [Jira VNPost](https://jira.vietnampost.vn/) trong cùng hồ sơ Chrome đang cài tiện ích.
2. Mở **VNPost Dev Tools** và chọn tab **Jira → Excel**.
3. Tích một hoặc cả hai loại báo cáo.
   - **KPI** lấy các task được giao cho tài khoản hiện tại, đang ở trạng thái `Done` và có ngày hoàn thành trong tháng hiện tại.
   - **Giao NV** lấy các task `TODO` được giao cho tài khoản hiện tại theo bộ lọc của tiện ích và đặt tên sheet theo tháng kế tiếp.
4. Bấm **Xuất Excel**, chọn nơi lưu rồi mở file `.xlsx`.

Nếu cả hai loại đều có dữ liệu, file chứa hai sheet báo cáo và sheet **Ref**. Nếu một loại trống, tiện ích bỏ qua sheet đó và thông báo trên popup.

## Tạo tài liệu Word từ Swagger

1. Mở trang Swagger UI hoặc URL JSON OpenAPI, ví dụ đường dẫn kết thúc bằng `/v3/api-docs`.
2. Mở **VNPost Dev Tools** và chọn tab **Swagger → Word**. Chọn nguồn OpenAPI mà tiện ích tìm được. Bạn cũng có thể dán URL JSON vào ô nhập tay rồi bấm **Tải**, hoặc bấm **Chọn file .json…** để dùng file có sẵn.
3. Chọn các nhóm API cần xuất. Điền tiêu đề bìa, mã dự án và người thực hiện nếu cần.
4. Trong **Tuỳ chọn nâng cao**, bạn có thể đổi tên file, đặt tên chương theo tag hoặc chọn mẫu Word phù hợp. Mẫu mặc định đi kèm là [temp_vih.docx](template/temp_vih.docx).
5. Bấm **Tạo file Word**. Khi mở file `.docx` trong Word, chọn **Yes** nếu Word hỏi có cập nhật mục lục hay không.

Tài liệu Word viết hoa tên và mã dự án. Tên người thực hiện giữ nguyên cách viết đã nhập.

Ưu tiên dùng JSON **OpenAPI 3.x** để tài liệu trích được cấu trúc request và response. Một số trường trong Swagger 2.0 có thể bị bỏ sót.

## Khi gặp lỗi

- **Chrome báo thiếu manifest.** Mở thư mục vừa giải nén và chọn đúng thư mục chứa `manifest.json`.
- **Jira không lấy được dữ liệu.** Kiểm tra bạn đã đăng nhập Jira trong cùng hồ sơ Chrome và tài khoản có task khớp loại báo cáo đã chọn.
- **Không dò được Swagger.** Mở đúng tab Swagger và bấm **Dò lại tab**. Nếu endpoint yêu cầu xác thực, nhập header **Authorization** trong **Tuỳ chọn nâng cao** rồi thử lại. Nếu vẫn không tải được URL, chọn file OpenAPI JSON đã tải về.
