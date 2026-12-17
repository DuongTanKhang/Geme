# ChatGPT Ads – trạng thái tiếp nhận và SFTP

- Bản phát hành chatgpt-upload-status-20261215T052427Z (UTC).
- Kiểm tra nguồn GEME: SFTP gốc có catalog.csv, 655 dòng hợp lệ về cấu trúc. OpenAI ghi nhận lượt 12:11 hoàn tất 12:18, chấp nhận 655, từ chối 0.
- GEME chuyển sang tải trực tiếp catalog.csv theo hướng dẫn OpenAI. Đã gửi lại cùng nội dung dưới khóa đồng bộ. Chưa xác nhận việc đổi tên tệp là nguyên nhân gây chậm.
- Giao diện hiển thị riêng lượt gửi SFTP và trạng thái OpenAI xử lý.
- Kiểm thử đồng bộ 9/9 đạt, build API và kiểm tra TypeScript Admin đạt. API/Admin/Dashboard khỏe, trang công khai trả 200.
- Đã kiểm tra rollback mới và xóa rollback cũ.