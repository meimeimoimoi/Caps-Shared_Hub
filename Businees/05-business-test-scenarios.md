> **Căn cứ hiện hành:** đối chiếu mã nguồn `origin/prod` tại commit `827d0b31` (06/12/2026), kế tiếp baseline `85d94511` ngày 05/12/2026. Cập nhật theo yêu cầu người dùng; mô tả code, chưa xác nhận cấu hình/dữ liệu server hoặc kết quả chạy thực nghiệm. Giá trị đã chốt vào Case giữ nguyên. Phần lịch sử và thay đổi ngày cũ chỉ để truy vết.

# 05 · Kịch bản kiểm thử nghiệp vụ (Business Test Scenarios)

> **Dự án:** Shared Hub – Thuế thu nhập doanh nghiệp (CIT/TNDN)
>
> **Sửa lần cuối:** 06/12/2026 · Codex cập nhật theo yêu cầu người dùng · Chi tiết và tác giả các lần trước xem Lịch sử thay đổi.
>
> **Bộ tài liệu:** 00 Tổng quan · 01 Luồng nghiệp vụ · 02 Quy tắc nghiệp vụ · 03 Chính sách & bảng quyết định · 04 Mô hình trạng thái · 05 Kịch bản kiểm thử
>
> **Bản gốc:** thư mục [01-business trên Google Drive](https://drive.google.com/drive/folders/1ORAdjc1vXkX3af9__xsOoTIeMCT_JdTD). Sửa nghiệp vụ trực tiếp trên 6 file này; code, diagram và SRS phải theo đúng các file này. Google Doc Shared-Hub-AI-FinanceTax_VN là bản cũ (15/10/2026), không dùng làm căn cứ.

> ⚠ **Cập nhật ngày 19/11/2026 theo hệ thống** (đối chiếu nhánh `prod` và `feature/admin-knowledge-console`, mức cài sẵn của migration `PlatformFeeAgreedRates`): P = 40%; Expert phản hồi, Expert rà soát và User nghiệm thu đều 1 ngày làm việc (bỏ thứ Bảy, Chủ nhật và ngày lễ trong `WorkCalendar:Holidays`); số giờ trễ tối đa 24; khiếu nại được chấp thuận tỷ lệ quyết định 50%; hoàn User max(50%, tỷ lệ hoàn trễ), nền tảng giữ phần còn lại, Expert 0; theo đề xuất của thầy Thức 20/11/2026, PR #94: quá hạn không bàn giao hoàn User 100%, bàn giao trễ hoàn User 20% lấy từ phần của nền tảng (User 20%, nền tảng 20%, Expert 60%); User không phản hồi trong 3 ngày làm việc thì hoàn 0%, Expert 60%, nền tảng 40%; System Admin có 2 ngày làm việc để quyết định khiếu nại (theo code `prod` e4143d48). Trong các kịch bản thời hạn, T là một buổi sáng thứ Hai của tuần không có ngày lễ, trừ khi ghi khác. Đã chốt: hoàn 100% khi Expert từ chối, hết hạn, dừng rà soát hoặc User rút trước khi Expert nhận; khiếu nại được chấp thuận cố định 50% (00 mục 3a).

Các kịch bản dưới đây kiểm tra quy tắc nghiệp vụ ở file 01 đến 04, không phụ thuộc giao diện hay API cụ thể. Mỗi kịch bản ghi điều kiện ban đầu, thao tác, kết quả mong đợi và quy tắc được kiểm tra. Ví dụ tiền dùng phí dịch vụ 2.000.000 VND; T là thời điểm bắt đầu của kịch bản. Kịch bản đạt khi trạng thái, số tiền và Audit Trail đều đúng như mong đợi.

## 1. Quyết toán

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-SET-01 | Case AWAITING_ACCEPTANCE, kết quả VERIFIED | User ACCEPT | Case COMPLETED; hoàn User 0; Expert 1.200.000; nền tảng 800.000; tạo lệnh chi Expert PENDING (giữ 7 ngày lịch rồi chuyển khoản tay khi đủ điều kiện; xem TS-SET-11) | 03 mục 9.1; BR-M15 |
| TS-SET-02 | Case AWAITING_ACCEPTANCE, kết quả CANNOT_VERIFY, bàn giao lúc T | Không thao tác tới T + 1 ngày làm việc | Case AUTO_CONFIRMED; 0 / 1.200.000 / 800.000; không tự hoàn tiền vì CANNOT_VERIFY | 03 mục 9.1; BR-M14 |
| TS-SET-03 | Case IN_REVIEW | User tìm cách hủy hoặc rút yêu cầu | Hệ thống từ chối (CASE_STATUS_INVALID); sau khi Expert ACCEPT không hủy được | BR-M36 |
| TS-SET-04 | Case AWAITING_USER_INFORMATION | User tìm cách hủy | Hệ thống từ chối; User chỉ trả lời câu hỏi hoặc để hết hạn (USER_NON_RESPONSE) | BR-M36; BR-M33 |
| TS-SET-05 | Case PENDING_EXPERT_RESPONSE (đã thanh toán), Expert chưa ACCEPT | User WITHDRAW | Case WITHDRAWN; hoàn 2.000.000; Expert 0; nền tảng 0; Expert nhận thông báo | BR-M36; 03 mục 9.2 |
| TS-SET-06 | Case IN_REVIEW, Delivery Deadline = D, số giờ trễ tối đa 24 đã chốt | Tới D + 24 giờ Expert vẫn chưa bàn giao | Case DELIVERY_OVERDUE; hoàn 2.000.000; Expert 0; nền tảng 0; trả chỗ | BR-M39; 03 mục 9.2 |
| TS-SET-07 | Case IN_REVIEW | System Admin dừng Case do lỗi hệ thống | Chờ nhóm quyết định: TERMINATED (SYSTEM_ERROR) chưa triển khai, chưa kiểm thử | 03 mục 9.2 |
| TS-SET-08 | Case DISPUTED, bàn giao đúng hạn | System Admin chấp thuận khiếu nại | Case RESOLVED; hoàn 1.000.000; Expert 0; nền tảng 1.000.000 | 03 mục 9.3 |
| TS-SET-09 | Case đã quyết toán | Hệ thống gửi lại lệnh quyết toán (retry) | Không tạo giao dịch hoàn, chi hay phí trùng; chỉ có một Final Settlement Outcome | BR-M17 |
| TS-SET-10 | Mọi dòng của ma trận quyết toán | Cộng ba khoản | Hoàn User + chi Expert + phí nền tảng = 100% số tiền đã thu | 03 mục 9.4 |
| TS-SET-11 | Lệnh EXPERT_PAYOUT tạo lúc T, tài khoản nhận đã duyệt | Theo dõi và thử chuyển trước/sau hạn giữ | Trước T + 7 ngày lịch không chuyển được. Đủ điều kiện: chuyển khoản tay, hạn 2 ngày làm việc từ ReadyAt; ReadyAt là thời điểm muộn nhất giữa hết giữ, tài khoản được duyệt và bỏ giữ thủ công. PENDING không có nghĩa tiền đã chuyển | 03 mục 9.4; PayoutTransaction.TransferableFrom/ReadyAt/DueAt |
| TS-SET-12 | Case IN_REVIEW, Delivery Deadline = D, số giờ trễ tối đa 24, L = 20% đã chốt | Expert bàn giao lúc D + 10 giờ; User ACCEPT | Case COMPLETED; hoàn User 400.000; Expert 1.200.000; nền tảng 400.000 | BR-M52; 03 mục 9.1 |
| TS-SET-13 | Case PENDING_EXPERT_RESPONSE (đã thanh toán), Expert chưa ACCEPT | System Admin tạm ngưng dịch vụ của Expert | Case EXPERT_DECLINED (SERVICE_SUSPENDED); hoàn 2.000.000 ngay; Expert 0; nền tảng 0 | BR-M54 |
| TS-SET-14 | Case IN_REVIEW | System Admin tạm ngưng dịch vụ của Expert | Case tiếp tục IN_REVIEW; Expert không đổi giá được | BR-M54; BR-E15 |
| TS-SET-15 | Case IN_REVIEW, Delivery Deadline = D, số giờ trễ tối đa 24 đã chốt | Expert bàn giao lúc D + 30 giờ | Hệ thống từ chối (CASE_DEADLINE_PASSED); Case đã DELIVERY_OVERDUE từ D + 24 giờ: hoàn User 2.000.000; Expert 0; nền tảng 0 | BR-M39; 03 mục 9.2 |
| TS-SET-16 | Case IN_REVIEW (hoặc AWAITING_USER_INFORMATION) | Expert dừng rà soát, ghi lý do | Case EXPERT_DECLINED (EXPERT_WITHDREW); hoàn 2.000.000; Expert 0; nền tảng 0; trả chỗ; User nhận thông báo và email. Bỏ trống lý do thì bị từ chối | BR-M57 |
| TS-SET-17 | Case AWAITING_ACCEPTANCE | Expert dừng rà soát | Hệ thống từ chối (CASE_STATUS_INVALID); đã bàn giao thì không dừng được | BR-M57 |
| TS-SET-18 | Case giá 2.000.000 VND, P = 40%, L = 20%, Expert bàn giao trễ, User ACCEPT | User và Expert mở trang Case | User chỉ thấy đã thanh toán 2.000.000 và được hoàn 400.000; Expert chỉ thấy thực nhận 1.200.000; không bên nào thấy %, phí nền tảng hay phần của bên kia | BR-M60; 03 mục 9.5 |

## 2. Thời hạn

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-TIME-01 | User thanh toán Case lúc T (PENDING_EXPERT_RESPONSE) | Expert không phản hồi tới T + 1 ngày làm việc | Case EXPERT_TIMEOUT; hoàn 2.000.000; Expert 0; nền tảng 0 | BR-M23; BR-M25 |
| TS-TIME-02 | Case PENDING_EXPERT_RESPONSE (đã thanh toán) | Expert DECLINE kèm lý do | Case EXPERT_DECLINED; hoàn 2.000.000; không có chỗ cần trả; User phải tạo Review Request mới nếu muốn chọn Expert khác | BR-M03; BR-M26 |
| TS-TIME-03 | User gửi Review Request lúc T (AWAITING_PAYMENT) | User chưa thanh toán tới T + 15 phút | Case CANCELLED_UNPAID; không quyết toán; Expert chưa từng thấy Case | BR-M51 |
| TS-TIME-04 | Case AWAITING_PAYMENT, chưa thanh toán | Expert mở danh sách yêu cầu của mình | Expert không thấy Case; thanh toán xong mới thấy và nhận được thông báo | BR-M07 |
| TS-TIME-05 | Expert có Sức chứa = 3, đang làm 2, có Case A và Case B đã thanh toán đang chờ nhận | Expert ACCEPT Case A | Case A IN_REVIEW; Case B EXPERT_DECLINED (EXPERT_FULL), hoàn 2.000.000; Expert vẫn hiển thị trên Marketplace với trạng thái Đã đủ case | BR-M03; BR-M24 |
| TS-TIME-06 | Case PENDING_EXPERT_RESPONSE, thanh toán lúc T (Thời gian trả kết quả cố định 1 ngày làm việc) | Expert ACCEPT lúc T + 5 giờ | Case IN_REVIEW ngay (không có bước START); Review Started At = T + 5 giờ; Delivery Due At = T + 5 giờ + 1 ngày làm việc; giữ một chỗ; chat được mở | BR-M08; 01 Flow 5 Bước 3 |
| TS-TIME-07 | Case IN_REVIEW, Delivery Deadline = D | Thời gian vượt D, Expert chưa bàn giao | Case vẫn IN_REVIEW, không có cờ; Expert còn bàn giao được tới D + 24 giờ | BR-M39 |
| TS-TIME-08 | Case IN_REVIEW, Delivery Due At = D | Expert tạo IR lúc D - 10 giờ; User trả lời sau 30 giờ | Delivery Due At mới = D + 30 giờ (chỉ cộng thời gian tạm dừng thực tế) | BR-M31 |
| TS-TIME-09 | Case đã có 2 Formal IR | Expert tạo IR thứ ba | Hệ thống từ chối; Expert phải kết luận trên dữ liệu hiện có | BR-M42 |
| TS-TIME-11 | Case AWAITING_ACCEPTANCE, bàn giao lúc T | Không thao tác tới T + 1 ngày làm việc | Case AUTO_CONFIRMED; quyết toán như COMPLETED; trước hạn vài giờ User đã được nhắc trong ứng dụng và qua email | FR-070 |
| TS-TIME-12 | Case AWAITING_ACCEPTANCE | User bấm CANCEL | Hệ thống từ chối; chỉ cho ACCEPT hoặc REPORT_ISSUE | BR-M38 |
| TS-TIME-13 | User gửi Case X khi L = 30%, số giờ khấu trừ = 24 | System Admin đổi L thành 40% | Case X vẫn dùng 30%; Case gửi sau mới dùng 40% | BR-M53 |
| TS-TIME-14 | Case IN_REVIEW, bên tải là Expert | Expert đính kèm tệp 51 MB, tệp .zip, hoặc tệp thứ 11 của cùng một bên | Hệ thống từ chối; chỉ nhận PDF, JPEG, PNG, WebP, .docx, tối đa 50 MB mỗi tệp và 10 tệp mỗi bên | BR-M56 |
| TS-TIME-15 | Case PENDING_EXPERT_RESPONSE, hạn phản hồi lúc H | Chờ tới H - 3 giờ, Expert chưa phản hồi | Expert nhận thông báo nhắc phản hồi trong ứng dụng và email (nếu Expert có email liên hệ) | 03 mục 8.3 |
| TS-TIME-16 | Case COMPLETED, User đã đánh giá 4 sao | User đánh giá lại | Hệ thống từ chối; đánh giá không sửa được | BR-M48 |
| TS-TIME-17 | System Admin sửa Quy tắc User không phản hồi | Nhập số ngày phản hồi 4 | Hệ thống từ chối; tối đa 3 ngày làm việc | BR-M40; BR-M42 |
| TS-TIME-18 | User thanh toán Case lúc thứ Sáu 10:00 | Expert chưa phản hồi | Hạn phản hồi là thứ Hai tuần sau 10:00 (bỏ thứ Bảy, Chủ nhật); nếu thứ Hai là ngày lễ trong `WorkCalendar:Holidays` thì dời sang thứ Ba 10:00 | 00 mục 3a |
| TS-TIME-19 | Expert giá 2.000.000 VND, P = 40%, L = 20% | User mở trang gửi yêu cầu | Trên ô đồng ý hiện số tiền hoàn: trễ 400.000, không bàn giao 2.000.000, không trả lời yêu cầu bổ sung 0 (ghi rõ không được hoàn), khiếu nại được chấp thuận 1.000.000; đúng các giá trị chốt vào Case sau khi gửi | BR-M60; 01 Flow 5 Bước 1 |
| TS-TIME-20 | Case AWAITING_USER_INFORMATION, đã có tệp hoa-don-t9.pdf 2 MB | User hoặc Expert tải lại tệp cùng tên và dung lượng | ATTACHMENT_DUPLICATE; số tệp không đổi; đổi tên thì không bị quy tắc trùng tên/dung lượng chặn | BR-M56 |
| TS-TIME-21 | Case IN_REVIEW dùng tệp khách tải lên (EXTERNAL_FILE) | Expert mở màn bàn giao | Chỉ có cam kết T1 và T3, không có T2; tick đủ thì bàn giao được, Case AWAITING_ACCEPTANCE. Case dùng AI Draft thì phải tick cả T2 | 00 mục 5; 01 Flow 5 Bước 5 |
| TS-TIME-22 | Case AWAITING_USER_INFORMATION; User vừa tải tệp lúc T, Expert có tệp nháp từ T − 2 giờ | User thu hồi tệp lúc T+10 phút, thử thu hồi tệp khác lúc T+20 phút; Expert thu hồi tệp nháp | User được trong 15 phút, sau đó ATTACHMENT_NOT_REMOVABLE; Expert được vì chưa bàn giao; không thu hồi tệp của bên kia | BR-M56 |
| TS-TIME-23 | Case IN_REVIEW, Delivery Deadline = thứ Sáu 17:00, số giờ khấu trừ và số giờ trễ tối đa 24, L = 20% | Expert bàn giao thứ Hai 10:00; User ACCEPT | Tính là trễ trong khung khấu trừ (thứ Bảy, Chủ nhật không đếm): hoàn User 400.000; Expert 1.200.000; nền tảng 400.000. Case không bị DELIVERY_OVERDUE trong cuối tuần | BR-M39; BR-M52 |
| TS-TIME-24 | Như TS-TIME-23 | Expert chưa bàn giao tới thứ Hai 17:00 | Case DELIVERY_OVERDUE lúc thứ Hai 17:00 (không phải thứ Bảy 17:00); hoàn 2.000.000 | BR-M39 |
| TS-TIME-25 | Case AWAITING_USER_INFORMATION; User đã tải 10 tệp, Expert chưa tải tệp nào | User tải tệp thứ 11; Expert tải tệp đầu | User nhận ATTACHMENT_LIMIT; Expert tải được; giới hạn tính riêng mỗi bên | BR-M56 |

## 3. User không phản hồi và tranh chấp

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-DSP-01 | Case AWAITING_USER_INFORMATION, IR gửi lúc T (thứ Hai), quy tắc 3 ngày làm việc / 0% / 60% đã chốt | User không phản hồi tới T + 3 ngày làm việc (thứ Năm cùng giờ) | Case TERMINATED (USER_NON_RESPONSE); quyết toán ngay: hoàn User 0; Expert 1.200.000; nền tảng 800.000 | BR-M33; BR-M49 |
| TS-DSP-02 | Case TERMINATED (USER_NON_RESPONSE) | User tìm cách khiếu nại | Không có thao tác khiếu nại cho Case này | BR-M43 |
| TS-DSP-03 | Case IN_REVIEW | Expert gửi Formal IR | User nhận thông báo trong ứng dụng và email | 01 Flow 5 Bước 8 |
| TS-DSP-04 | Case AWAITING_ACCEPTANCE | User REPORT_ISSUE với mã OBLIGATION_NOT_MET nhưng bỏ trống mô tả | Hệ thống từ chối; mô tả bắt buộc | BR-M55 |
| TS-DSP-05 | Case đã có một Dispute (đã rút) | User REPORT_ISSUE lần hai | Hệ thống từ chối; mỗi Case một lần | BR-M55 |
| TS-DSP-06 | Case AWAITING_ACCEPTANCE | User REPORT_ISSUE (DELIVERABLE_INCOMPLETE) trước hạn nghiệm thu (1 ngày làm việc) | Case DISPUTED; Dispute OPEN; dừng tự xác nhận; tiền giữ nguyên; hộp thư vận hành nhận email | BR-M15; BR-M55 |
| TS-DSP-07 | Dispute OPEN tạo lúc T | System Admin gia hạn lúc T + 20 giờ, kèm lý do ≥ 10 ký tự | Hạn quyết định = hạn cũ + 2 ngày làm việc (T + 4 ngày làm việc; không dùng 96 giờ lịch); User và Expert nhận thông báo trong ứng dụng kèm hạn mới; gia hạn lần hai bị từ chối | 03 mục 10 |
| TS-DSP-08 | Dispute OPEN tạo lúc T | Chưa có quyết định tới T + 2 ngày làm việc | Dispute vẫn OPEN; hàng chờ cảnh báo quá hạn; hộp thư vận hành nhận email nhắc, lặp lại mỗi 24 giờ tới khi có quyết định; ở lần nhắc đầu, User và Expert nhận thông báo trong ứng dụng rằng quyết định đang chậm, tiền vẫn được giữ; hệ thống không tự quyết định. Nếu đã gia hạn, hạn mới T + 4 ngày làm việc quá hạn thì lại tính như lần nhắc đầu | 04 mục 3 |
| TS-DSP-09 | Case AWAITING_ACCEPTANCE, kết quả CANNOT_VERIFY | User REPORT_ISSUE (PROFESSIONAL_JUDGMENT) | Case DISPUTED; Review Result vẫn CANNOT_VERIFY; System Admin xét nghĩa vụ dịch vụ | 03 mục 10 |
| TS-DSP-10 | Dispute OPEN | Expert gửi giải trình lần hai | Hệ thống từ chối; chỉ một bản giải trình | 03 mục 10 |
| TS-DSP-11 | Dispute OPEN | User rút khiếu nại | Dispute WITHDRAWN; Case COMPLETED; 0 / 1.200.000 / 800.000 | 03 mục 9.3 |
| TS-DSP-12 | Dispute OPEN | System Admin nhập tỷ lệ hoàn 100% (hoặc bất kỳ tỷ lệ nào khác 0 và 50) | Hệ thống từ chối (DISPUTE_REFUND_INVALID); chỉ chấp thuận (tỷ lệ quyết định 50%, hoàn thực tế max(50%, hoàn trễ)) hoặc bác bỏ (tỷ lệ quyết định 0%, giữ hoàn trễ khi quyết toán) | 03 mục 9.3, 10 |
| TS-DSP-13 | Case bàn giao lúc D + 10 giờ (số giờ trễ tối đa 24, L = 20% đã chốt), User REPORT_ISSUE, Dispute OPEN | User rút khiếu nại | Dispute WITHDRAWN; Case COMPLETED; hoàn User 400.000; Expert 1.200.000; nền tảng 400.000 (như ACCEPT, giữ hoàn trễ) | 03 mục 9.3; BR-M52 |
| TS-DSP-14 | Case AWAITING_ACCEPTANCE, bàn giao trễ | User REPORT_ISSUE với mã SLA_BREACH | Hệ thống từ chối (DISPUTE_REASON_INVALID); bàn giao trễ đã được Quy tắc bàn giao trễ tự hoàn | BR-M55 |
| TS-DSP-15 | Case bàn giao lúc D + 10 giờ (số giờ trễ tối đa 24, P = 40%, L = 20% đã chốt), Dispute OPEN | System Admin bác bỏ khiếu nại | Case RESOLVED; hoàn User 400.000; Expert 1.200.000; nền tảng 400.000 (giữ hoàn trễ) | 03 mục 9.3 |
| TS-DSP-16 | Như TS-DSP-15 | System Admin chấp thuận khiếu nại | Case RESOLVED; hoàn User 1.000.000; Expert 0; nền tảng 1.000.000 (hoàn trễ 20% và hoàn khiếu nại 50% không cộng dồn, lấy mức cao hơn) | 03 mục 9.3 |
| TS-DSP-17 | Dispute OPEN tạo lúc T (thứ Hai), Expert chưa giải trình | System Admin quyết định lúc T + 2 giờ | Hệ thống từ chối (DISPUTE_AWAITING_STATEMENT); chờ giải trình hoặc tới T + 1 ngày làm việc | BR-M59 |
| TS-DSP-18 | Như TS-DSP-17 | Tới T + 1 ngày làm việc − 3 giờ, Expert vẫn chưa giải trình | Expert nhận nhắc trong ứng dụng, một lần | BR-M59 |
| TS-DSP-19 | Như TS-DSP-17 | Expert gửi giải trình sau T + 1 ngày làm việc | Hệ thống từ chối (DISPUTE_STATEMENT_CLOSED); System Admin quyết định được mà không có giải trình | BR-M59 |
| TS-DSP-20 | Case DISPUTED, đã có 5 tệp | User và Expert mỗi bên nộp thêm một tệp PDF | Lưu cả hai tệp; User, Expert và System Admin đều thấy tách theo bên gửi; System Admin thấy dấu nộp khi tranh chấp; bên nào đủ 10 tệp thì bị từ chối, bên kia vẫn nộp được; trên trang Case, bằng chứng hiện trong khung khiếu nại | BR-M56; BR-M59 |
| TS-DSP-21 | Có một Dispute RESOLVED và một Dispute WITHDRAWN | System Admin chọn bộ lọc Đã xử lý trên trang Khiếu nại | Thấy cả hai, đóng mới nhất trước, kèm kết quả, tỷ lệ hoàn, ghi chú quyết định, thời điểm đóng; không có cờ quá hạn | BR-M55 |
| TS-DSP-22 | Dispute OPEN mở lúc T (thứ Hai), chưa gia hạn | Sau T + 1 ngày làm việc, User nộp một tệp; Expert nộp một tệp | Cả hai bị từ chối (DISPUTE_EVIDENCE_CLOSED); trang Case hiện "Đã hết hạn nộp bằng chứng…" | BR-M59 |
| TS-DSP-23 | Như TS-DSP-22 | System Admin gia hạn (có lý do); hai bên nộp tệp trước hạn quyết định mới | Nộp được; tệp hiện trong khung khiếu nại, tách theo bên | BR-M55; BR-M59 |
| TS-DSP-24 | Dispute OPEN | System Admin gia hạn với lý do 5 ký tự hoặc để trống | Từ chối (DISPUTE_EXTENSION_REASON_REQUIRED); hạn không đổi | BR-M55 |
| TS-DSP-25 | Dispute OPEN, hạn quyết định đã qua 1 ngày làm việc | System Admin gia hạn kèm lý do | Gia hạn được; hạn mới = hạn cũ + 2 ngày làm việc; User và Expert nhận thông báo kèm hạn mới | BR-M55 |

## 4. Hủy và ngoại lệ thanh toán

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-CNL-01 | Case PENDING_EXPERT_RESPONSE (đã thanh toán) | User WITHDRAW | Case WITHDRAWN; hoàn 100% | 03 mục 14.1 |
| TS-CNL-02 | Case AWAITING_PAYMENT, chưa thanh toán | User WITHDRAW, hoặc hết 15 phút | Case CANCELLED_UNPAID; không quyết toán | 03 mục 14.1 |
| TS-CNL-03 | Case DISPUTED | User bấm CANCEL | Hệ thống từ chối | BR-M38 |
| TS-CNL-04 | Case CANCELLED_UNPAID; User đã tạo mã thanh toán payOS cho Case | Tiền payOS về sau hạn thanh toán (kể cả khi User đã đóng trang) | Case không mở lại; tạo lệnh `USER_REFUND` trong hàng chờ chi trả để nhân viên chuyển trả. Đã triển khai trên `origin/prod` `85d94511` | BR-M44; 03 mục 15 |
| TS-CNL-05 | Case AWAITING_PAYMENT | User bấm Thanh toán hai lần; payOS cũng báo trùng một giao dịch | Chỉ một khoản giữ tiền cho Case; giao dịch chỉ ghi nhận một lần | BR-M45; TopupCrediting.cs:43-60 |
| TS-CNL-09 | Case tạo lúc T, User tạo mã thanh toán lúc T + 14 phút | User trả lúc T + 20 phút | Mã đã hết hạn lúc T + 15 phút (hạn của Case), payOS không nhận tiền. Đã triển khai trên `origin/prod` `85d94511` | BR-M51 |
| TS-CNL-10 | Case đã thanh toán; User có tài khoản nhận hoàn đã duyệt | Expert DECLINE | Case EXPERT_DECLINED; tạo lệnh `USER_REFUND` 100%, chuyển được ngay; nhân viên chuyển khoản và ghi kết quả; User nhận email khi lệnh đã chuyển | BR-M17; PayoutTransaction.cs:64-65 |
| TS-CNL-11 | Như TS-CNL-10, User chưa có tài khoản nhận hoàn | Expert DECLINE | Lệnh `USER_REFUND` chờ tới khi User khai tài khoản và nhân viên duyệt | BR-M17; PayoutTransaction.cs:139-144 |
| TS-CNL-12 | Case thanh toán xong, dịch vụ của Expert vừa bị tạm ngưng | User xác nhận thanh toán | Từ chối `EXPERT_SERVICE_UNAVAILABLE`; Case hết hạn → CANCELLED_UNPAID, khoản đã giữ được hoàn | BR-M54; PayReview.cs:37-44 |
| TS-CNL-06 | Case AWAITING_PAYMENT còn hạn, ví Credit không đủ phí Case | User tạo mã thanh toán | Không bị chặn bởi số dư ví; tạo mã payOS theo đúng phí Case và hạn Case; không trừ Credit | BR-M04; CreateCasePayment.cs |
| TS-CNL-07 | Phiên bản V2 của tài liệu X đang có Case AWAITING_PAYMENT với Expert A | User gửi V2 cho Expert B; rồi gửi V1 cho Expert B | Cả hai lần bị từ chối (REVIEW_CASE_ALREADY_OPEN); sau khi Case với Expert A kết thúc thì gửi được | BR-G02 |
| TS-CNL-08 | Tài liệu X có 3 phiên bản, chưa có Case nào đang mở | User mở màn gửi yêu cầu, chọn tài liệu X, xem ô chọn phiên bản; chọn V1 rồi gửi | Ba phiên bản, mới nhất đứng đầu và được chọn sẵn, có loại và thời điểm tạo; Case khóa V1 | BR-M05 |

## 5. Hồ sơ chuyên gia và giá dịch vụ

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-EXP-01 | Application NOT_ELIGIBLE lúc T | Expert nộp Application mới lúc T + 20 ngày | Hệ thống từ chối; hiện Earliest Reapply At = T + 30 ngày | BR-E21 |
| TS-EXP-02 | Qualification FAIL lúc T | Expert đăng ký lại dịch vụ lúc T + 91 ngày, có bằng chứng mới | Tạo Qualification mới liên kết bản cũ; kết quả cũ giữ nguyên | BR-E22; BR-E23 |
| TS-EXP-03 | Qualification PENDING_FINAL_APPROVAL, người A đã chấm Gate 2 | Người A bấm APPROVE | Hệ thống từ chối vì người duyệt phải khác người chấm Gate 2 | BR-E33 |
| TS-EXP-04 | Expert có 5 năm kinh nghiệm, CV có đủ từ khóa | Reviewer chưa có bằng chứng cho C3 | Không tự PASS; Qualification chuyển NEED_MORE_INFORMATION | BR-E08; BR-E35 |
| TS-EXP-05 | Expert APPROVED_FOR_SERVICE, dịch vụ có P = 40%, khung giá mặc định | Gửi giá 400.000 VND, hoặc 2.005.000 VND | Hệ thống từ chối: dưới 500.000 VND / không theo bước 10.000 VND | 03 mục 8.2 |
| TS-EXP-06 | Case X tạo lúc Expert có giá 2.000.000 VND | Expert đổi giá thành 2.500.000 VND | Lưu ngay, không cần duyệt; Case X giữ 2.000.000; Marketplace hiện giá mới; nhật ký ghi giá cũ, giá mới, người đổi, thời điểm | BR-E17; BR-E18; BR-E20; BR-M22 |
| TS-EXP-07 | Expert APPROVED_FOR_SERVICE, dịch vụ có P = 40%, giá cũ 2.000.000 VND | Expert nhập giá 3.500.000 VND | Hộp xác nhận hiện khách trả 3.500.000, Thực nhận 2.100.000 (cũ 1.200.000) và cảnh báo đỏ vì chênh hơn 50%; vẫn lưu được | BR-E17 |
| TS-EXP-08 | System Admin đổi P 40% → 45% lúc T | Admin chọn ngày hiệu lực T + 3 ngày (N = 7) | Hệ thống từ chối; chọn từ T + 7 ngày thì lưu được, Chuyên gia nhận thông báo bằng số tiền của chính họ; trước ngày hiệu lực admin hủy hoặc thay được | BR-E20; 03 mục 8.2 |
| TS-EXP-09 | Expert APPROVED_FOR_SERVICE, đã đặt giá, Nhận yêu cầu đang tắt | Expert xem Marketplace và màn của mình | Chưa hiện trên Marketplace; màn Expert liệt kê "Chưa bật Nhận yêu cầu" | BR-M01 |
| TS-EXP-10 | Như trên, Sức chứa = 3 | Expert bật Nhận yêu cầu (lần đầu) | Đây là Kích hoạt; Expert hiện trên Marketplace cho dịch vụ đó | BR-M01; 03 mục 8.1 |
| TS-EXP-11 | Sức chứa 3, Expert đang làm 3 yêu cầu | Khách tìm Expert rồi gửi yêu cầu | Expert vẫn hiển thị với trạng thái Đã đủ case; gửi yêu cầu bị từ chối. Yêu cầu chờ nhận không chiếm chỗ; một Case kết thúc thì nhận yêu cầu mới được | BR-M01; BR-M03; 03 mục 8.1 |
| TS-EXP-12 | Expert đang hiện, có 1 yêu cầu đang làm | Expert tắt Nhận yêu cầu | Expert ẩn khỏi Marketplace, khách không gửi yêu cầu mới được; yêu cầu đang làm giữ nguyên. Yêu cầu đã thanh toán đang chờ nhận giữ nguyên: Expert vẫn ACCEPT hoặc DECLINE được; hết 1 ngày làm việc thì EXPERT_TIMEOUT, hoàn 2.000.000 | BR-M01; 03 mục 8.1 |
| TS-EXP-13 | Application NOT_ELIGIBLE vì EV-02, đã qua 30 ngày | Expert mở Application mới, không sửa gì, bấm Nộp | Từ chối MATERIAL_CHANGE_REQUIRED nêu tiêu chí chứng chỉ chuyên môn; hồ sơ vẫn DRAFT. Tải file nhóm chứng chỉ rồi nộp thì được | BR-E21; POL-EXP-REAPP |
| TS-EXP-14 | Hồ sơ SUBMITTED có 1 link CV, AI đang chạy | Reviewer A nhận hồ sơ, còn 1 Điểm cần kiểm tra mở, bấm kết luận | Bị chặn vì còn điểm cần kiểm tra; A bấm Đã kiểm tra kèm lý do rồi kết luận được; lượt AI chuyển SKIPPED | BR-E38 |
| TS-EXP-15 | Reviewer A đang giữ hồ sơ Gate 1 | Reviewer B gọi kết luận | Từ chối REVIEW_NOT_CLAIMED; B chỉ xem | BR-E39 |
| TS-EXP-16 | Hồ sơ đã 2 vòng Cần bổ sung (tối đa 2) | Reviewer chấm vòng 3 | Không chọn được Cần bổ sung; phải Đạt hoặc Không đạt | BR-E40 |
| TS-EXP-17 | Danh mục có đúng 1 dịch vụ đang mở, Expert chưa có hồ sơ năng lực | Reviewer chấm Gate 1 ELIGIBLE | Tự tạo hồ sơ năng lực PREPARING; chưa vào hàng chờ Gate 2 tới khi Expert nộp ít nhất 1 minh chứng | BR-E41 |
| TS-EXP-18 | Qualification PENDING_FINAL_APPROVAL do Reviewer A chấm, A đã hết vòng bổ sung | System Admin Trả về có lý do | Hồ sơ về COMPETENCY_REVIEW, A giữ hồ sơ, được thêm 1 vòng Cần bổ sung; Expert không nhận thông báo và vẫn thấy "Đang xét duyệt năng lực" | BR-E42; BR-E43 |
| TS-EXP-19 | Qualification chờ duyệt cuối quá 3 ngày | Không ai xử lý | Hồ sơ đánh dấu quá hạn, lên đầu hàng chờ; hệ thống không tự duyệt | BR-E42 |
| TS-EXP-20 | Expert đang hiển thị với giá 600.000 VND | System Admin đổi giá tối thiểu thành 1.000.000 VND | Có hiệu lực ngay: Expert bị ẩn khỏi Marketplace, thấy lý do "Chưa có giá hợp lệ"; nhận thông báo trong ứng dụng và email (PR #140); sửa giá vào khung thì hiện lại | BR-E18 |
| TS-EXP-21 | System Admin sửa quy tắc theo dịch vụ, P = 40% | Nhập L = 60% | Lưu được (không có ràng buộc P + L ≤ 100); Case trễ đặt sau ngày hiệu lực: hoàn User 60%, nền tảng 0%, Expert 40% | BR-M40; BR-M52 |
| TS-EXP-23 | Expert APPROVED_FOR_SERVICE có 1 yêu cầu chờ nhận (khách đã trả tiền) và 1 yêu cầu đang làm | System Admin tạm ngưng dịch vụ | Yêu cầu chờ nhận tự hủy, hoàn 100%, khách được gợi ý chuyên gia khác; yêu cầu đang làm tiếp tục; Expert không sửa được giá | BR-E15; 04 mục 4.2 |
| TS-EXP-24 | Expert có 2 Case IN_REVIEW | System Admin mở hộp thoại Khóa tài khoản | Hiện "còn 2 hồ sơ … (0 với vai trò khách, 2 với vai trò chuyên gia)" và gợi ý tạm ngưng dịch vụ trước; nút khóa vẫn bấm được; khóa không hủy 2 Case | 03 mục 8.1 |
| TS-EXP-25 | `MinYearsExperience` = 5 | Expert khai 3 năm kinh nghiệm rồi bấm Nộp | Từ chối `EXPERIENCE_BELOW_MINIMUM`; hồ sơ vẫn DRAFT | BR-E02; SubmitApplication.cs:53-57 |
| TS-EXP-26 | Hồ sơ NEED_MORE_INFORMATION, Reviewer chỉ yêu cầu bổ sung nhóm EV-02 | Expert tải file nhóm EV-01, rồi tải lại đúng file EV-02 đã nộp | Lần đầu `EVIDENCE_GROUP_NOT_REQUESTED`; lần sau `EVIDENCE_DUPLICATE` | BR-E02; ApplicationRules.cs:100-107 |
| TS-EXP-27 | Reviewer A kết luận Gate 1 ELIGIBLE | Expert nộp hồ sơ năng lực | A tự giữ hồ sơ Gate 2; hết hạn giữ thì hồ sơ về hàng chờ chung | BR-E39; ExpertServiceQualification.cs:177-205 |
| TS-EXP-28 | Tài khoản có dịch vụ APPROVED_FOR_SERVICE | Mở trang dành cho khách (Marketplace, đặt yêu cầu) | Bị đưa về Cổng Chuyên gia; muốn thuê chuyên gia phải dùng tài khoản khách khác | BR-E15; useAuthGate.tsx:22-29 |
| TS-EXP-22 | Expert APPROVED_FOR_SERVICE đang hiển thị | Expert sửa câu giới thiệu, lĩnh vực và thử sửa số năm kinh nghiệm | Giới thiệu và lĩnh vực hiện ngay trên Marketplace, không cần duyệt; giới thiệu quá 1.000 ký tự hoặc quá 10 lĩnh vực bị từ chối; không có ô sửa số năm kinh nghiệm; bản chụp hồ sơ đăng ký không đổi | BR-E11; 03 mục 8.1 |

## 6. Credit, AI Chat và tải bản nháp

> Viết lại theo code `prod` 5f645134: cờ tính phí do System Admin bật qua `/api/v1/admin/ai-billing`; câu hỏi chỉ trừ khi `ANSWERED`, mọi kết quả khác và lỗi trả lại; tạo bản nháp trừ cả khi NOT_READY; xuất miễn phí; ví Credit chỉ dùng cho AI (03 mục 6). Mặc định trong các kịch bản: câu hỏi 1.000, bản nháp 2.000, lượt miễn phí tắt.

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-CRD-01 | Cờ bật, ví 5.000 Credit | Hỏi câu thuộc phạm vi, nhận `ANSWERED` | Trừ 1.000 Credit | 03 mục 6.1; ChatTurnRunner.cs:142-160 |
| TS-CRD-02 | Cờ bật, ví 5.000 Credit | Hỏi câu ngoài phạm vi Thuế TNDN | `REJECTED`; Credit đã giữ được trả lại, không trừ | BR-C27 |
| TS-CRD-03 | Cờ bật, ví 5.000 Credit | Hỏi; AI hỏi lại 2 vòng; User trả lời; nhận `ANSWERED` | Chỉ trừ 1.000 Credit một lần (lượt có câu trả lời); các lượt làm rõ được trả lại | BR-C16; BR-C28 |
| TS-CRD-04 | Cờ bật, câu hỏi đang chờ làm rõ | User không trả lời trong 24 giờ | `INSUFFICIENT_INFORMATION` / `USER_DID_NOT_CLARIFY`; không trừ Credit | BR-C22 |
| TS-CRD-05 | Cờ bật, ví 5.000 Credit | Lỗi AI/RAG khi đang xử lý | Không tạo tin AI; 1.000 Credit đã giữ được trả lại | BR-C25; ChatTurnRunner.cs:231 |
| TS-CRD-06 | Cờ bật, bản nháp V2 | Tải V2 dạng PDF rồi DOCX nhiều lần | Không trừ Credit (xuất miễn phí) | 03 mục 6.2; DocumentController.cs:262-271 |
| TS-CRD-07 | Cờ bật, ví 2.000 Credit | Tạo bản nháp, kết quả NOT_READY | Trừ 2.000 Credit (tính cả khi NOT_READY). Theo hành vi code hiện hành, không phải lỗi sinh bản nháp | 03 mục 6.0; GenerateDraft.cs:276-292 |
| TS-CRD-08 | Cờ tính phí AI tắt, ví 0 Credit | Hỏi AI và tạo bản nháp nhiều lần | Đều chạy; không giữ, không trừ Credit, không giới hạn số lần | 03 mục 6.0 |
| TS-CRD-09 | Cờ bật, lượt miễn phí tắt (mặc định), User chưa dùng AI lần nào, ví 1.000 Credit | Hỏi AI một lần, nhận `ANSWERED` | Trừ 1.000 Credit ngay | 03 mục 6.0 |
| TS-CRD-10 | Cờ bật, ví 1.500 Credit | Hỏi AI một lần (`ANSWERED`) rồi tạo bản nháp | Câu hỏi trừ 1.000 Credit; tạo bản nháp bị từ chối vì còn 500 Credit, không đủ 2.000 | 03 mục 6.0 |
| TS-CRD-11 | Cờ bật, đã giữ 1.000 Credit cho một câu hỏi | AI lỗi | 1.000 Credit được trả lại ví; không trừ | 03 mục 6.0 |
| TS-CRD-12 | Ví 0 Credit | User nạp 2.000.000 VND qua payOS bằng nút Nạp trên trang Ví | Ví nhận 2.000.000 Credit; chỉ dùng cho phí AI khi bật cờ, không dùng trả Case (FE/src/pages/client/WalletPage.tsx:104-110) | 03 mục 6.0 |
| TS-CRD-13 | Cờ bật, System Admin bật lượt miễn phí 10 lượt, User mới | Hỏi câu nhận `REJECTED`, rồi hỏi câu nhận `ANSWERED` | Câu đầu trả lại lượt miễn phí; câu sau dùng 1 lượt, ví không bị trừ | 03 mục 6.0; AiCreditChargeService.cs:182-184 |
| TS-CRD-14 | Cờ tắt | System Admin bật cờ và đổi giá câu hỏi thành 500 qua `PUT /api/v1/admin/ai-billing` | Câu hỏi kế tiếp bị giữ 500 Credit, không cần khởi động lại `workflow`; tài khoản không phải SYSTEM_ADMIN bị từ chối | 03 mục 6.0; AdminAiBillingController.cs:12-13 |
| TS-CHAT-01 | Câu hỏi đã qua 2 vòng làm rõ, vẫn thiếu kỳ tính thuế | User trả lời vòng 2 nhưng vẫn thiếu | Đóng INSUFFICIENT_INFORMATION / CLARIFICATION_LIMIT_REACHED, có Missing Information Summary, không có kết luận thuế | BR-C23 |
| TS-CHAT-02 | AI vừa hỏi lại (vòng 1) | User không trả lời trong 24 giờ | Hệ thống tự đóng INSUFFICIENT_INFORMATION / USER_DID_NOT_CLARIFY; trả lời sau đó bị từ chối | BR-C22 |
| TS-CHAT-03 | Cờ tính phí bật, câu hỏi đang giữ 1.000 Credit chờ làm rõ | Quá 24 giờ không trả lời | Credit đang giữ trả lại ví | BR-C27 |
| TS-DRF-01 | Bản nháp sinh ra có số liệu không có trong Snapshot | Xem bản nháp | NOT_READY, có vấn đề UNAUTHORIZED_NUMBERS (chặn) | BR-D11; 03 mục 7.2 |
| TS-DRF-02 | Không có căn cứ đã duyệt cho kỳ tính thuế | Sinh bản nháp | NOT_READY, có Grounding Issue MISSING_LEGAL_BASIS; AI không tự tạo căn cứ | BR-D12 |
| TS-DRF-03 | Bản nháp đủ trường bắt buộc, thiếu một trường tùy chọn | Xem bản nháp | READY_WITH_WARNINGS, có cảnh báo MISSING_OPTIONAL_FIELD | BR-D17; 03 mục 7.2 |

TS-CHAT và TS-DRF chưa chạy được e2e vì cần ai-service; TS-DRF kiểm qua API hoặc màn xem trước bản nháp (PR #118).

## 7. Điểm vi phạm và gia hạn bàn giao

Theo đề xuất của thầy Thức 20/11/2026, PR #93. Giá 2.000.000 VND, P = 40%, L = 20%.

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-VIO-01 | Expert 0 điểm, Case IN_REVIEW, Delivery Deadline = D | Expert bàn giao lúc D + 10 giờ | Expert 1 điểm (LATE); quyết toán như TS-SET-12 | BR-E45; 03 mục 8.6 |
| TS-VIO-02 | Expert 0 điểm, Case IN_REVIEW | Expert dừng rà soát | Expert 2 điểm (WITHDREW); Case EXPERT_DECLINED, hoàn 2.000.000 | BR-E45; BR-M57 |
| TS-VIO-03 | Expert 0 điểm, Case IN_REVIEW | Tới D + 24 giờ chưa bàn giao | Expert 3 điểm (NO_DELIVERY); Case DELIVERY_OVERDUE, hoàn 2.000.000 | BR-E45; TS-SET-06 |
| TS-VIO-04 | Expert 5 điểm trong 90 ngày, đang hiển thị | Thêm một vi phạm LATE | 6 điểm: ẩn khỏi Marketplace; User gửi yêu cầu tới Expert này bị từ chối; Case đang làm vẫn tiếp tục | BR-E45; BR-M01 |
| TS-VIO-05 | Expert 6 điểm, một vi phạm 2 điểm sắp quá 90 ngày | Vi phạm đó quá 90 ngày | Còn 4 điểm: Expert tự hiện lại trên Marketplace | BR-E45 |
| TS-VIO-06 | Expert 7 điểm, có một yêu cầu đã thanh toán đang chờ nhận | Thêm vi phạm NO_DELIVERY (10 điểm) | Mọi dịch vụ đã duyệt chuyển SUSPENDED; yêu cầu chờ nhận đóng EXPERT_DECLINED (SERVICE_SUSPENDED), hoàn 100%; Expert nhận email; không tự mở lại khi điểm giảm | BR-E45; BR-M54 |
| TS-VIO-07 | Vi phạm xảy ra lúc T | Expert xin miễn lúc T + 1 ngày, có lý do và 2 tệp PDF | Yêu cầu chờ System Admin; hộp thư vận hành nhận email | BR-E46 |
| TS-VIO-08 | Vi phạm xảy ra lúc T | Expert xin miễn lúc T + 3 ngày | Hệ thống từ chối (VIOLATION_EXCUSE_REQUEST_CLOSED) | BR-E46 |
| TS-VIO-09 | Expert đã xin miễn một vi phạm | Expert xin lại lần nữa | Hệ thống từ chối (VIOLATION_EXCUSE_ALREADY_REQUESTED) | BR-E46 |
| TS-VIO-10 | Expert 6 điểm (đang bị ẩn), có yêu cầu xin miễn cho vi phạm 1 điểm | System Admin miễn, ghi lý do | Vi phạm không tính điểm, còn 5 điểm: Expert hiện lại; tiền của Case không đổi | BR-E46 |
| TS-VIO-11 | Expert đã được miễn 2 vi phạm trong 90 ngày | System Admin mở hàng chờ xin miễn rồi miễn vi phạm thứ ba | Dòng đơn hiện "Đã miễn 2/2 lần trong 90 ngày", nút Miễn bị khóa, vẫn Từ chối được; gọi thẳng API vẫn bị từ chối (VIOLATION_EXCUSE_LIMIT) | BR-E46 |
| TS-VIO-12 | Expert có yêu cầu xin miễn | System Admin từ chối | Vi phạm vẫn tính điểm | BR-E46 |
| TS-VIO-13 | Expert đã được miễn 2 vi phạm trong 90 ngày, có vi phạm mới | Expert xin miễn vi phạm mới | Hệ thống từ chối ngay khi gửi (VIOLATION_EXCUSE_LIMIT), không tạo đơn chờ System Admin | BR-E46 |
| TS-VIO-14 | Expert 0 điểm, Case DISPUTED | System Admin chấp thuận khiếu nại (hoàn 50%) | Case RESOLVED; Expert 2 điểm (`DISPUTE_UPHELD`) | BR-E45; ViolationRules.cs:15-23 |
| TS-VIO-15 | Expert 9 điểm, dịch vụ đã bị tạm ngưng rồi được System Admin mở lại | Thêm một vi phạm LATE (10 điểm) | Mọi dịch vụ đã duyệt bị tạm ngưng lại | BR-E45; RecordViolation.cs:18-21,61-65 |
| TS-VIO-16 | Dịch vụ của Expert đang SUSPENDED | System Admin mở lại, để trống lý do | Từ chối `REINSTATE_NOTE_REQUIRED` | BR-E45; ExpertServiceQualification.cs:424-428 |
| TS-EXT-01 | Case IN_REVIEW, Delivery Deadline = D (thứ Ba) | Expert xin gia hạn 2 ngày, có lý do; User đồng ý trước D | Delivery Deadline = thứ Năm; bàn giao thứ Năm không bị tính trễ, không ghi vi phạm | BR-M58 |
| TS-EXT-02 | Như TS-EXT-01 | User từ chối | Delivery Deadline giữ D; bàn giao sau D vẫn tính trễ (hoàn 20%, 1 điểm) | BR-M58 |
| TS-EXT-03 | Như TS-EXT-01 | User không trả lời tới D | Delivery Deadline giữ D | BR-M58 |
| TS-EXT-04 | Expert đã xin gia hạn một lần trong Case | Expert xin lần nữa | Hệ thống từ chối (EXTENSION_ALREADY_REQUESTED) | BR-M58 |
| TS-EXT-05 | Case IN_REVIEW | Expert xin gia hạn 3 ngày | Hệ thống từ chối (EXTENSION_DAYS_INVALID) | BR-M58 |
| TS-EXT-06 | Case IN_REVIEW, đã quá D | Expert xin gia hạn | Hệ thống từ chối (CASE_DEADLINE_PASSED) | BR-M58 |
| TS-EXT-07 | Case IN_REVIEW, chưa xin gia hạn | Expert xin gia hạn 2 ngày làm việc; User từ chối | User nhận thông báo trong ứng dụng và email khi Expert xin; Expert nhận thông báo trong ứng dụng khi User từ chối; hạn giữ nguyên | 03 mục 14.7 |


## 8. Tri thức (Flow 2)

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-KNW-01 | Văn bản đã có trong kho | Knowledge Admin tải lên đúng file đó | Từ chối `DOCUMENT_DUPLICATE` (trùng SHA-256) | BR-K03; UploadDocument.cs:29-32,64 |
| TS-KNW-02 | Văn bản `PENDING` có dấu `PARSE_FAILED` | Knowledge Admin bấm Duyệt | Từ chối `DOCUMENT_PARSE_FAILED`; văn bản vẫn `PENDING` | BR-K04; KnowledgeDocumentService.cs:37-45 |
| TS-KNW-03 | Văn bản `INDEX_FAILED`, đã thử lại 3 lần | Knowledge Admin bấm Thử lại | Từ chối `INDEX_RETRY_EXCEEDED`; giữ `INDEX_FAILED` | BR-K13 |
| TS-KNW-04 | Văn bản `INDEXED` | Knowledge Admin đổi trạng thái sang `EXPIRED` qua sửa metadata, không ghi lý do | Từ chối vì thiếu lý do. Đã có trên origin/prod 85d94511; lỗi STATUS_REASON_REQUIRED | BR-K16 |
| TS-KNW-05 | Văn bản bất kỳ | Knowledge Admin xóa | Phải cung cấp lý do; thiếu thì từ chối. Có lý do: đặt DELETED, ẩn khỏi danh sách/RAG, giữ bản ghi/file; hash vẫn bị kiểm tra trùng. Đã có trên origin/prod 85d94511 | BR-K09 |
| TS-KNW-06 | Lịch cào bật (`Enabled: true`) | Tới thứ Hai 02:00 | Tạo job cào cho `vbpl` và `mof`; job FAILED được thử lại tối đa 3 lần trong tuần | BR-K02; TriggerScheduledCrawl.cs:12-16,23 |


## 9. Kịch bản bổ sung theo prod 05/12/2026 (chưa chạy thực nghiệm)

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-SET-19 | Giá 2.000.000; P=40%; L=20%; giờ khấu trừ=12, giờ hủy=24; D là sáng thứ Hai không có lễ | Bàn giao D+13 giờ, User ACCEPT | AWAITING_ACCEPTANCE rồi COMPLETED; LateRefundPct=100; User 2.000.000, Expert 0, nền tảng 0; không DELIVERY_OVERDUE | BR-M52; ReviewCase.Deliver |
| TS-DSP-26 | Như TS-SET-19, đã bàn giao và mở Dispute đúng hạn | Admin chấp thuận với tỷ lệ quyết định 50 | Case RESOLVED; hoàn thực tế max(100,50)=100%; Expert 0, nền tảng 0 | ReviewCase.Settle |
| TS-EXP-29 | Hồ sơ đã nộp, đang xét; khai 5 năm | Admin tăng ngưỡng lên 6 trước khi Reviewer quyết định | Reviewer quyết định theo ngưỡng hiện hành 6; hồ sơ không giữ ngưỡng 5 tại lần nộp; quyết định mới lưu ngưỡng đã áp dụng | BR-E44; DecideEligibility; ExpertPolicyProvider |
| TS-KNW-07 | Văn bản ARCHIVED | Đổi về INDEXED, có lý do | Cho phép, đồng bộ Qdrant; lưu metadata.reopen kèm người/thời điểm/lý do; thiếu lý do thì từ chối | BR-K16; KnowledgeDocumentService |
| TS-DSP-27 | Mở Dispute sáng thứ Năm tuần không có lễ | Admin gia hạn một lần | Hạn ban đầu thứ Hai, hạn mới thứ Tư cùng giờ; cộng ngày làm việc, không phải 96 giờ từ lúc mở | ReviewDispute.Extend |


## 10. Kịch bản theo prod 827d0b31 ngày 06/12/2026 (chưa chạy thực nghiệm)

| Mã | Điều kiện ban đầu | Thao tác | Kết quả mong đợi | Căn cứ |
|---|---|---|---|---|
| TS-KNW-08 | Văn bản PENDING, ContentJson rỗng | Knowledge Admin duyệt | DOCUMENT_NOT_PARSED; giữ PENDING, không lập chỉ mục | BR-K04; KnowledgeDocumentService |
| TS-KNW-09 | Collection có vector của văn bản có bản ghi và vector không khớp bản ghi hiện hành | Mở Collection AI | Đọc Qdrant thực tế, nhóm theo id, hiện số chunk; dòng không khớp có status null, nhãn Không có metadata, xếp trước và không link chi tiết | BR-K17 |
| TS-KNW-10 | ai-service/Qdrant không đáp ứng | Mở Collection AI | AI_SERVICE_UNAVAILABLE; listing ingestion giới hạn 30 giây; lỗi hiện tại màn, không đổi trạng thái kho | BR-K17 |
| TS-TPL-01 | Mẫu đang hoạt động có bản PUBLISHED và tài liệu đã tạo | Knowledge Admin tạm ngưng | IsActive=false; khách không chọn để tạo mới; admin còn xem/sửa, phiên bản và tài liệu cũ giữ nguyên | BR-D01 |
| TS-TPL-02 | Mẫu bị tạm ngưng, đã có PUBLISHED và bản DRAFT mới hơn | Knowledge Admin kích hoạt | IsActive=true; khách dùng bản PUBLISHED đã có; không tự phát hành DRAFT mới hơn | BR-D01; SetTemplateActive |
| TS-TPL-03 | Mẫu chưa có bản PUBLISHED | Knowledge Admin kích hoạt | Phát hành phiên bản mới nhất và bật mẫu; mẫu xuất hiện cho khách | BR-D01; SetTemplateActive |
| TS-ATT-01 | Case IN_REVIEW hoặc AWAITING_ACCEPTANCE | User tải thêm tệp | ATTACHMENTS_CLOSED; không thêm tệp | BR-M56 |
| TS-ATT-02 | Case AWAITING_USER_INFORMATION, còn hạn trả lời và còn quota tệp | User tải chứng từ rồi trả lời IR | Tải được theo quy định định dạng/số lượng; trả lời hợp lệ chuyển IN_REVIEW, sau đó không tải thêm được | BR-M56 |
| TS-ATT-03 | Case IN_REVIEW, AWAITING_USER_INFORMATION hoặc AWAITING_ACCEPTANCE | Expert tải tệp hợp lệ trong quota | Được thêm tệp; không tự đổi trạng thái Case | BR-M56 |
| TS-ATT-04 | Case DISPUTED | Hai bên tải trong/sau hạn bằng chứng | Trong hạn: nhận nếu hợp lệ và còn quota; quá hạn: DISPUTE_EVIDENCE_CLOSED | BR-M56; BR-M59 |
| TS-PAYUI-01 | USER_REFUND chờ tài khoản khách hoặc tài khoản chưa duyệt | Nhân viên mở hàng chờ | Nêu đúng tài khoản khách; không có thao tác chuyển tiền khi waitingAccount; thao tác giữ theo điều kiện hiện có | PayoutsTable; payoutsApi |
| TS-SYS-01 | Trang chủ không kết nối được Gateway, lỗi /healthz không có HTTP status | Mở trang chủ | Hiện thông báo không kết nối máy chủ; lỗi nghiệp vụ có HTTP status không bị gắn nhãn này | HomeLanding |

## Lịch sử thay đổi

| Ngày | Người sửa | Thay đổi |
|---|---|---|
| 06/12/2026 | Codex (theo yêu cầu người dùng) | Đồng bộ prod 827d0b31: quyền tải tệp theo vai trò/trạng thái; bật/tắt mẫu; chặn duyệt khi chưa bóc tách; Collection AI; giao diện hoàn/chi trả; cập nhật và thêm kịch bản, chưa chạy thực nghiệm. |
| 05/12/2026 | Codex (theo yêu cầu cập nhật theo code) | Đồng bộ origin/prod 85d94511: thanh toán/hoàn riêng Case, chính sách hồ sơ theo thời điểm xử lý, đủ nhánh hoàn trễ, vòng đời tri thức, AI billing, cấu hình và test case; không xác nhận triển khai thực tế. |
| 01/11/2026 | Phạm Lê Hoàng Phúc | TS-SET-05, TS-SET-13, TS-TIME-01 → 06, TS-TIME-13, TS-TIME-15, TS-CNL-01, 02, 05, 06 sửa theo thứ tự thanh toán mới (thanh toán khi gửi yêu cầu, ACCEPT là bắt đầu rà soát). |
| 01/11/2026 | Huỳnh Quang Trí | Bản Trí gửi: Flow 5 và quy tắc liên quan sửa theo hệ thống đã triển khai; tên trạng thái theo code (`EXPERT_DECLINED`, `EXPERT_TIMEOUT`, `DELIVERY_OVERDUE`, `AUTO_CONFIRMED`). Bản 2: thêm `WITHDRAWN`, giới hạn 72 giờ cho mỗi lần hỏi thêm thay cho bộ đếm 144 giờ, email nhắc tranh chấp quá hạn. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Chuẩn hóa định dạng chung; sắp kịch bản theo mã; TS-SET-07 chuyển sang chờ quyết định; sửa TS-EXP-11, TS-EXP-12, TS-TIME-13, TS-DSP-03; bỏ TS-TIME-10 trùng TS-TIME-09. |
| 03/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Đối chiếu với code nhánh feature/review-case: TS-EXP-12 ghi theo hành vi của code (yêu cầu chờ nhận giữ nguyên khi tắt Nhận yêu cầu); thêm TS-DSP-13 rút khiếu nại trên Case bàn giao trễ. |
| 03/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Quyết định nhóm: TS-DSP-04 đổi mã lý do; thêm TS-DSP-14 (SLA_BREACH bị từ chối), TS-DSP-15, 16 (quyết định tranh chấp trên Case trễ), TS-SET-16, 17 (Expert dừng rà soát). |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | TS-TIME-05 và TS-EXP-11: Expert hết chỗ hiện trạng thái Đã đủ case, không hiện số chỗ trống. |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Thêm cảnh báo: số liệu tiền và thời hạn chưa cập nhật theo họp 11/11/2026. |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Nhóm chốt: dùng AI miễn phí, không trừ Credit; User chỉ trả tiền khi thuê chuyên gia. Các quy tắc tính Credit cho AI không áp dụng. |
| 15/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Tính lại số tiền theo mức cài sẵn P = 40%, L = 50%, User không phản hồi 0% / 60%: TS-SET-01, 02, 08, 12; TS-DSP-01, 11, 13, 15, 16; TS-EXP-05, 07, 08. Mốc thời gian chưa đổi; ghi rõ chỗ còn lệch với 03 mục 9. |
| 18/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | TS-DSP-01: bỏ ghi chú thuế TNCN. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Đối chiếu code nhánh `prod` và `feature/admin-knowledge-console`: mốc thời gian theo ngày làm việc (TS-SET-02, TS-TIME-01, 06, 11, TS-DSP-06, TS-EXP-12); số giờ trễ tối đa 24 (TS-SET-06, 15, TS-TIME-07); sự cố và khiếu nại được chấp thuận hoàn 50%, Expert 0 (TS-SET-06, 08, 12, 15; TS-DSP-13, 15, 16); TS-DSP-12 đổi thành kịch bản bị từ chối; TS-SET-11 ghi chưa triển khai; thêm TS-TIME-18 (hạn rơi vào cuối tuần, ngày lễ); thay cảnh báo đầu file. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Cảnh báo mục 6: AI miễn phí mặc định, cờ tính phí AI trừ ví Credit dùng chung; thêm TS-CRD-08 đến 12 (cờ tắt, lượt miễn phí, thiếu số dư, AI lỗi, nạp 1 VND = 1 Credit). |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bỏ 10 lượt AI miễn phí khi bật cờ tính phí AI (nhóm chốt 19/11/2026): trừ Credit ngay từ lần đầu. Sửa TS-CRD-09, 10, 11. |
| 20/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | TS-TIME-14: tệp đính kèm tối đa 10 MB → 50 MB mỗi tệp, khớp hệ thống (`ReviewAttachment.MaxBytes`). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Ghi chú đầu file, TS-SET-12, TS-DSP-13, TS-DSP-15: bàn giao trễ với P = 40%, L = 50% thành hoàn 1.000.000 / Expert 1.000.000 / nền tảng 0 (quy tắc 20/11/2026, PR #91). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Ghi chú đầu file, TS-SET-06, 12, 15, TS-DSP-13, 15, 16: tính lại theo đề xuất của thầy Thức 20/11/2026, PR #94 (L = 20%, quá hạn không bàn giao hoàn 100%). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Thêm mục 7: TS-VIO-01–12 (điểm vi phạm, miễn vi phạm) và TS-EXT-01–06 (xin gia hạn bàn giao) (đề xuất của thầy Thức 20/11/2026, PR #93). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Ghi chú đầu file, TS-TIME-06, 17, TS-DSP-01, 08; thêm TS-EXP-20, 21: theo code `prod` e4143d48 (Trí đối chiếu). |
| 22/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Thêm TS-DSP-17–20: hạn giải trình, nhắc, quá hạn, bằng chứng khi tranh chấp (theo code `prod` 66aa7272, PR #96). |
| 23/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 23/11, theo code `prod` daef6df0: TS-DSP-08 nhắc mỗi 24 giờ và báo hai bên; thêm TS-SET-18, TS-TIME-19, TS-EXP-22, TS-EXT-07 |
| 25/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 24/11 và PR #109, theo code `prod` 0b66dddf: sửa TS-DSP-20, TS-VIO-11; đổi TS-EXP-20 trùng (tạm ngưng dịch vụ) thành TS-EXP-23; thêm TS-TIME-20, 21, TS-DSP-21, TS-CHAT-01–03, TS-DRF-01–03. |
| 25/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo code `prod` 073e6afa: ghi chú TS-DRF (PR #118); thêm TS-TIME-22 thu hồi tệp, TS-VIO-13 hết lượt miễn (PR #119, #120). |
| 26/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 26/11, theo code `prod` ac8d93a1 (PR #125–#129): TS-TIME-14, TS-DSP-20 tối đa 10 tệp mỗi bên; TS-TIME-15 thêm email; thêm TS-CNL-07 mỗi tài liệu một Case đang mở (PR #128). |
| 26/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 26/11 (phần còn lại), theo code `prod` ac8d93a1: sửa TS-SET-01, TS-DSP-07, TS-DSP-20, TS-CRD-12; thêm TS-TIME-23 → 25, TS-CNL-08, TS-DSP-22 → 25, TS-EXP-24. |
| 27/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 27/11, theo code `prod` dc4e6ac5: TS-EXP-20 Expert nhận thông báo và email (PR #140). |
| 04/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Bản `-Tri`: đối chiếu code `prod` 5f645134, theo mục **Thay đổi ngày 04/12/2026**. |
| 05/12/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Gộp bản `-Tri` của Huỳnh Quang Trí (04/12/2026) vào bản chuẩn; bỏ dấu đánh dấu chỗ sửa và ghi chú đầu file của bản `-Tri`. |

## Thay đổi ngày 04/12/2026

Bản trước: Drive 27/11/2026 (theo code `prod` dc4e6ac5). Bản này: đối chiếu code `prod` 5f645134.

| # | Kịch bản | Cũ → Mới | Căn cứ |
|---|---|---|---|
| 1 | TS-TIME-03, TS-CNL-04, 05 | Bỏ "ví không bị trừ"; tiền nạp ví đến trễ → tiền Case đến sau hạn được hoàn (chờ merge); trùng chỉ ghi nhận một lần | TopupCrediting.cs:43-60 |
| 2 | TS-CNL-09 → 12 (mới) | Mã payOS theo hạn Case (chờ merge); hoàn bằng lệnh `USER_REFUND`; chưa có tài khoản nhận hoàn; dịch vụ bị tạm ngưng khi xác nhận | PayoutTransaction.cs; PayReview.cs:37-44 |
| 3 | Mục 6, TS-CRD-01 → 07, 09, 10, 12 | Thiết kế cũ 1 Credit, Capture tại RAG_PROCESSING_ACCEPTED → chỉ trừ khi `ANSWERED`; nháp tính cả NOT_READY; xuất miễn phí; ví chỉ cho AI; nút Nạp đã có | ChatTurnRunner.cs; GenerateDraft.cs; WalletPage.tsx:104-110 |
| 4 | TS-CRD-13, 14 (mới) | Lượt miễn phí; System Admin bật cờ qua API | AiCreditChargeService.cs:182-184; AdminAiBillingController.cs |
| 5 | TS-EXP-25 → 28 (mới) | Số năm tối thiểu khi nộp; giới hạn nộp bổ sung; tự giao Gate 2; tách tài khoản | SubmitApplication.cs:53-57; ApplicationRules.cs:100-107; commit 262bd04a |
| 6 | TS-VIO-14 → 16 (mới) | `DISPUTE_UPHELD`; tạm ngưng lại khi ≥ 9; mở lại cần lý do | ViolationRules.cs:15-23; RecordViolation.cs |
| 7 | Mục 8 (mới) | Kịch bản tri thức TS-KNW-01 → 06 | ingestion |
