> **Căn cứ hiện hành:** đối chiếu mã nguồn `origin/prod` tại commit `827d0b31` (06/12/2026), kế tiếp baseline `85d94511` ngày 05/12/2026. Cập nhật theo yêu cầu người dùng; mô tả code, chưa xác nhận cấu hình/dữ liệu server hoặc kết quả chạy thực nghiệm. Giá trị đã chốt vào Case giữ nguyên. Phần lịch sử và thay đổi ngày cũ chỉ để truy vết.

# 04 · Mô hình trạng thái (State Models)

> **Dự án:** Shared Hub – Thuế thu nhập doanh nghiệp (CIT/TNDN)
>
> **Sửa lần cuối:** 06/12/2026 · Codex cập nhật theo yêu cầu người dùng · Chi tiết và tác giả các lần trước xem Lịch sử thay đổi.
>
> **Bộ tài liệu:** 00 Tổng quan · 01 Luồng nghiệp vụ · 02 Quy tắc nghiệp vụ · 03 Chính sách & bảng quyết định · 04 Mô hình trạng thái · 05 Kịch bản kiểm thử
>
> **Bản gốc:** thư mục [01-business trên Google Drive](https://drive.google.com/drive/folders/1ORAdjc1vXkX3af9__xsOoTIeMCT_JdTD). Sửa nghiệp vụ trực tiếp trên 6 file này; code, diagram và SRS phải theo đúng các file này. Google Doc Shared-Hub-AI-FinanceTax_VN là bản cũ (15/10/2026), không dùng làm căn cứ.

File này mô tả vòng đời của các đối tượng nghiệp vụ, dựng từ các file 01 đến 03. Mỗi đối tượng có danh sách trạng thái và bảng chuyển trạng thái: từ trạng thái nào, do sự kiện hay tác nhân nào, với điều kiện gì, sang trạng thái nào và hệ quả ra sao. SRS, ERD, API và giao diện dùng đúng tên trạng thái ở đây. Tên có ghi (đề xuất) là tên chưa xuất hiện trong file 01 đến 03, được thêm để mô hình đủ các bước.

## 1. Nguyên tắc chung

Review Case, Dispute và hồ sơ đã kết luận không được mở lại. Với Knowledge Version, ARCHIVED là trạng thái ngừng sử dụng có thể mở lại INDEXED bằng sửa metadata có lý do; DELETED là xóa mềm, chưa có API khôi phục. Muốn làm tiếp phải tạo đối tượng mới, ví dụ Review Request mới hoặc Application mới, và liên kết với đối tượng cũ.

Trạng thái của Review Case không thay cho trạng thái thanh toán, quyết toán hay kết quả chuyên môn (BR-M47). VERIFIED và CANNOT_VERIFY là kết quả rà soát (Review Result), không phải trạng thái Case.

Bàn giao trễ không có cờ riêng: trễ trong số giờ khấu trừ hoặc số giờ tối đa chỉ đổi tỷ lệ quyết toán; quá số giờ tối đa thì Case chuyển trạng thái kết thúc DELIVERY_OVERDUE.

Xin gia hạn bàn giao (BR-M58) không phải trạng thái: Case vẫn IN_REVIEW; User đồng ý thì chỉ Delivery Deadline đổi.

Mọi chuyển trạng thái ghi Audit Trail gồm trạng thái cũ, trạng thái mới, tác nhân, thời điểm và lý do. Các thời hạn lấy từ Configuration Catalogue 03 và được khóa vào Case tại REVIEW_REQUEST_CREATED.

## 2. Review Case (hồ sơ rà soát)

Review Case được tạo khi User gửi Review Request và giữ cùng định danh qua thanh toán, rà soát, quyết toán và tranh chấp. Tên trạng thái theo code. Nguồn: 01 Flow 5, 02 nhóm BR-M, 03 mục 9 và 14.

### 2.1 Trạng thái

| Trạng thái | Loại | Ý nghĩa |
|---|---|---|
| AWAITING_PAYMENT | Đang xử lý | User vừa gửi yêu cầu; chờ thanh toán 100% phí bằng chuyển khoản qua payOS trong 15 phút. Expert chưa thấy Case. |
| PENDING_EXPERT_RESPONSE | Đang xử lý | Đã giữ tiền; chờ Expert ACCEPT hoặc DECLINE trong 1 ngày làm việc kể từ lúc thanh toán; chưa chiếm chỗ. |
| IN_REVIEW | Đang xử lý | Expert đang thực hiện T1 đến T6, đồng hồ Delivery Deadline đang chạy; đã chiếm một chỗ của Expert. |
| AWAITING_USER_INFORMATION | Đang xử lý | Chờ User phản hồi Formal Information Request trong số ngày làm việc đã chốt (cài sẵn 3); đồng hồ bàn giao tạm dừng. |
| AWAITING_ACCEPTANCE | Đang xử lý | Expert đã bàn giao VERIFIED hoặc CANNOT_VERIFY; chờ User nghiệm thu trong 1 ngày làm việc (nhắc trong ứng dụng và qua email vài giờ trước hạn). |
| DISPUTED | Đang xử lý | User REPORT_ISSUE trong thời hạn nghiệm thu; tiền giữ nguyên tới khi System Admin quyết định hoặc User rút khiếu nại. |
| COMPLETED | Kết thúc | User ACCEPT, hoặc User rút khiếu nại. |
| AUTO_CONFIRMED | Kết thúc | Hết 1 ngày làm việc sau bàn giao không ACCEPT, không REPORT_ISSUE; quyết toán như COMPLETED. |
| RESOLVED | Kết thúc | Tranh chấp đã có quyết định và được quyết toán. |
| TERMINATED | Kết thúc | User không phản hồi Formal IR đúng hạn (termination_reason USER_NON_RESPONSE); quyết toán ngay theo tỷ lệ đã chốt. |
| DELIVERY_OVERDUE | Kết thúc | Quá Delivery Deadline cộng số giờ trễ tối đa mà chưa bàn giao; hoàn theo NoDeliveryRefundPct đã chốt (mặc định 100%). |
| CANCELLED_UNPAID | Kết thúc | Hết 15 phút mà chưa thanh toán, hoặc User rút yêu cầu khi chưa thanh toán; không quyết toán. Tiền về sau đó được đưa vào hàng chờ hoàn (`USER_REFUND`) (Đã triển khai trên `origin/prod` `85d94511` (commit `098cc5e8` đã gộp).). |
| WITHDRAWN | Kết thúc | User rút yêu cầu đã thanh toán trước khi Expert ACCEPT; hoàn 100%. |
| EXPERT_DECLINED | Kết thúc | Expert từ chối, hệ thống đóng thay Expert (EXPERT_FULL, SERVICE_SUSPENDED), hoặc Expert dừng rà soát sau khi nhận (EXPERT_WITHDREW); hoàn 100%. |
| EXPERT_TIMEOUT | Kết thúc | Expert không ACCEPT hoặc DECLINE trong 1 ngày làm việc kể từ lúc thanh toán; hoàn 100% (theo code hiện hành). |

### 2.2 Chuyển trạng thái

| # | Từ | Sự kiện (tác nhân) | Điều kiện | Đến | Hệ quả |
|---|---|---|---|---|---|
| 1 | (bắt đầu) | Gửi Review Request (User) | Expert đạt Marketplace Eligible và còn chỗ trống; không phải dịch vụ của chính User; tài liệu chưa có Case đang mở (với bất kỳ phiên bản và Expert nào) | AWAITING_PAYMENT | Chốt giá, P%, Quy tắc bàn giao trễ, Quy tắc User không phản hồi, mã dịch vụ và bản ghi giá; khóa phiên bản tài liệu; hạn thanh toán = lúc tạo + 15 phút. |
| 2 | AWAITING_PAYMENT | payOS báo đã nhận tiền, rồi xác nhận thanh toán (User hoặc Hệ thống khi nhận `CaseFeePaidEvent`) | Còn trong hạn; dịch vụ của Expert còn nhận yêu cầu (nếu không: `EXPERT_SERVICE_UNAVAILABLE`) | PENDING_EXPERT_RESPONSE | Tiền được giữ (Escrow HELD) tại Billing, mỗi Case một khoản (workflow/Application/Features/ReviewCases/PayReview.cs:37-46; billing/Application/Common/TopupCrediting.cs:43-52); xác nhận tự động khi nhận sự kiện đã triển khai qua `CaseFeePaidEvent`; hạn phản hồi = lúc thanh toán + 1 ngày làm việc; thông báo Expert. |
| 3 | AWAITING_PAYMENT | Hết hạn thanh toán (Hệ thống) | Chưa xác nhận thanh toán | CANCELLED_UNPAID | Không quyết toán; khoản đã giữ lúc hủy được hoàn bằng chuyển khoản (workflow/Application/Features/ReviewCases/ExpireReviewCase.cs:50-59). |
| 3b | CANCELLED_UNPAID | Tiền payOS về sau hạn (Hệ thống) |  | Giữ nguyên | Đưa vào hàng chờ hoàn `USER_REFUND`. Đã triển khai trên `origin/prod` `85d94511` (commit `098cc5e8` đã gộp). |
| 3a | AWAITING_PAYMENT | Rút yêu cầu (User) | Chưa thanh toán | CANCELLED_UNPAID | Không phát sinh giao dịch. |
| 4 | PENDING_EXPERT_RESPONSE | ACCEPT (Expert) | Trước hạn; còn chỗ trống | IN_REVIEW | Chiếm một chỗ; Delivery Deadline = lúc ACCEPT + 1 ngày làm việc; mở Chat. Nếu đây là chỗ cuối, các Case khác đang chờ Expert này → EXPERT_DECLINED (EXPERT_FULL), hoàn 100%. |
| 5 | PENDING_EXPERT_RESPONSE | DECLINE (Expert) | Trước hạn; có lý do | EXPERT_DECLINED | Hoàn 100% cho User bằng chuyển khoản (lệnh `USER_REFUND`). |
| 6 | PENDING_EXPERT_RESPONSE | Hết hạn phản hồi (Hệ thống) | Expert chưa phản hồi | EXPERT_TIMEOUT | Hoàn 100% cho User bằng chuyển khoản (lệnh `USER_REFUND`). |
| 7 | PENDING_EXPERT_RESPONSE | Tạm ngưng dịch vụ của Expert (System Admin) | Expert chưa ACCEPT | EXPERT_DECLINED (SERVICE_SUSPENDED) | Hoàn 100%. |
| 7a | PENDING_EXPERT_RESPONSE | Rút yêu cầu (User) | Expert chưa ACCEPT | WITHDRAWN | Hoàn 100% cho User bằng chuyển khoản (lệnh `USER_REFUND`); thông báo Expert. |
| 8 | IN_REVIEW | Tạo Formal IR (Expert) | Chưa đủ 2 lần | AWAITING_USER_INFORMATION | Tạm dừng đồng hồ bàn giao; hạn phản hồi = lúc gửi + số ngày làm việc đã chốt (tối đa 3); email cho User. |
| 9 | AWAITING_USER_INFORMATION | Phản hồi (User) | Trước hạn | IN_REVIEW | Delivery Deadline cộng đúng thời gian tạm dừng. User được đính kèm chứng từ (03 mục 14.4), lưu kèm người tải và thời điểm (PR #97). |
| 10 | AWAITING_USER_INFORMATION | Hết hạn phản hồi (Hệ thống) | User chưa phản hồi | TERMINATED (USER_NON_RESPONSE) | Quyết toán ngay: hoàn User tỷ lệ đã chốt, Expert tỷ lệ đã chốt, phần còn lại cho nền tảng; trả chỗ. |
| 11 | IN_REVIEW | Bàn giao (Expert) | Trước Delivery Deadline + số giờ tối đa; có Review Summary; CANNOT_VERIFY có lý do | AWAITING_ACCEPTANCE | Ghi tỷ lệ hoàn do trễ (0%, L% mặc định 20%, hoặc 100% khi vượt giờ khấu trừ nhưng chưa tới giờ hủy; BR-M52); hạn nghiệm thu = lúc bàn giao + 1 ngày làm việc. |
| 12 | IN_REVIEW | Quá Delivery Deadline + số giờ tối đa (Hệ thống) | Chưa bàn giao | DELIVERY_OVERDUE | Hoàn 100%; trả chỗ. |
| 12a | IN_REVIEW, AWAITING_USER_INFORMATION | Dừng rà soát (Expert) | Chưa bàn giao; có lý do | EXPERT_DECLINED (EXPERT_WITHDREW) | Hoàn 100%; trả chỗ; thông báo User trong ứng dụng và qua email. |
| 13 | AWAITING_ACCEPTANCE | ACCEPT (User) | Trong thời hạn nghiệm thu | COMPLETED | Quyết toán theo P% và tỷ lệ trễ đã ghi. |
| 14 | AWAITING_ACCEPTANCE | Hết hạn nghiệm thu (Hệ thống) | Không ACCEPT, không REPORT_ISSUE | AUTO_CONFIRMED | Quyết toán như COMPLETED. |
| 15 | AWAITING_ACCEPTANCE | REPORT_ISSUE (User) | Trong thời hạn nghiệm thu; chưa từng khiếu nại; có mã lý do và mô tả | DISPUTED | Tạo Dispute OPEN; giữ tiền; dừng tự xác nhận; email hộp thư vận hành. |
| 16 | DISPUTED | Quyết định (System Admin) | Chấp thuận hoặc bác bỏ, có ghi chú | RESOLVED | Chấp thuận: tỷ lệ quyết định 50%, hoàn thực tế max(50%, tỷ lệ hoàn trễ), nền tảng giữ phần còn lại, Expert 0. Bác bỏ: quyết toán như ACCEPT, giữ tỷ lệ trễ đã ghi ở dòng 11. Hoàn trễ và hoàn khiếu nại không cộng dồn (03 mục 9.3). |
| 17 | DISPUTED | Rút khiếu nại (User) | Chưa có quyết định | COMPLETED | Quyết toán như khi ACCEPT, gồm tỷ lệ trễ đã ghi ở dòng 11. |

Hành động không hợp lệ: User không CANCEL ở AWAITING_ACCEPTANCE và DISPUTED. Không có khiếu nại cho TERMINATED (USER_NON_RESPONSE). Đổi chuyên gia không đổi Case cũ mà tạo Review Request mới. Sau khi Expert ACCEPT, User không rút hay hủy được Case (không có USER_CANCELLED). Code hiện chưa có TERMINATED với SYSTEM_ERROR.

## 3. Dispute (tranh chấp)

Dispute là đối tượng riêng gắn với một Review Case; mỗi Case tối đa một Dispute, chỉ mở được khi Case ở AWAITING_ACCEPTANCE. Nguồn: 01 Flow 5 Bước 6–7, 03 mục 9.3 và 10.

### 3.1 Trạng thái

| Trạng thái | Loại | Ý nghĩa |
|---|---|---|
| OPEN | Đang xử lý | Chờ System Admin quyết định; hạn quyết định = lúc tạo + 2 ngày làm việc, gia hạn được một lần thêm 2 ngày làm việc tính từ hạn cũ (bắt buộc lý do). Expert gửi một bản giải trình trong 1 ngày làm việc kể từ lúc mở; hai bên nộp thêm tệp bằng chứng tới hạn giải trình, hoặc tới hạn quyết định mới nếu đã gia hạn (quá hạn: DISPUTE_EVIDENCE_CLOSED). |
| RESOLVED | Kết thúc | System Admin đã chấp thuận hoặc bác bỏ khiếu nại; Case chuyển RESOLVED. |
| WITHDRAWN | Kết thúc | User rút khiếu nại; Case chuyển COMPLETED. |

### 3.2 Chuyển trạng thái

| # | Từ | Sự kiện (tác nhân) | Điều kiện | Đến | Hệ quả |
|---|---|---|---|---|---|
| 1 | (bắt đầu) | REPORT_ISSUE (User) | Case AWAITING_ACCEPTANCE, trong thời hạn nghiệm thu; mã lý do DELIVERABLE_INCOMPLETE, OBLIGATION_NOT_MET hoặc PROFESSIONAL_JUDGMENT; mô tả bắt buộc | OPEN | Case → DISPUTED; email hộp thư vận hành. |
| 2 | OPEN | Gửi giải trình (Expert) | Chưa gửi lần nào; chưa hết hạn giải trình (1 ngày làm việc) | OPEN | Lưu một bản giải trình cho System Admin đọc. Hết hạn thì từ chối (DISPUTE_STATEMENT_CLOSED). |
| 2a | OPEN | Nhắc giải trình (Hệ thống) | Chưa có giải trình; còn 3 giờ tới hạn | OPEN | Nhắc Expert trong ứng dụng, một lần. |
| 3 | OPEN | Gia hạn (System Admin) | Chưa gia hạn lần nào; có lý do ≥ 10 ký tự (nếu không: DISPUTE_EXTENSION_REASON_REQUIRED); được cả khi đã quá hạn | OPEN | Hạn quyết định = hạn cũ + 2 ngày làm việc; lưu người, thời điểm, lý do; báo User và Expert hạn mới trong ứng dụng; mở lại hạn nộp bằng chứng tới hạn mới; hạn giải trình không mở lại (PR #125). |
| 4 | OPEN | Quyết định (System Admin, quyền Dispute Resolve) | Đã có giải trình hoặc đã hết hạn giải trình (nếu chưa: DISPUTE_AWAITING_STATEMENT); chấp thuận (tỷ lệ quyết định 50%, hoàn thực tế max(50%, hoàn trễ)) hoặc bác bỏ (tỷ lệ quyết định 0%, giữ hoàn trễ khi quyết toán), có ghi chú | RESOLVED | Quyết toán; Case → RESOLVED; lưu kết quả, tỷ lệ, ghi chú, người quyết định, thời điểm. |
| 5 | OPEN | Rút khiếu nại (User) | Chưa có quyết định | WITHDRAWN | Case → COMPLETED, quyết toán như ACCEPT. |
| 6 | OPEN | Quá hạn quyết định (Hệ thống) | Chưa có quyết định | Giữ nguyên | Cảnh báo trong hàng chờ; email nhắc hộp thư vận hành mỗi 24 giờ cho tới khi có quyết định; lần nhắc đầu của mỗi hạn báo User và Expert trong ứng dụng rằng quyết định đang chậm, tiền vẫn được giữ (theo code `prod` daef6df0); hệ thống không tự quyết định. |

Dispute không tự đổi Review Result; CANNOT_VERIFY không tự thành VERIFIED. Chưa triển khai: chuyển cấp tới Chuyên gia độc lập, lưu danh mục bằng chứng đã xem xét.

## 4. Hồ sơ chuyên gia

Theo BR-E30, Gate 1 được quản lý ở cấp chuyên gia bằng Expert Eligibility Application; Gate 2 và Final Approval được quản lý theo từng cặp chuyên gia và dịch vụ bằng Expert-Service Qualification. Nguồn: 01 Flow 1, 02 nhóm BR-E, 03 mục 3 và POL-EXP-REAPP.

### 4.1 Expert Eligibility Application (Gate 1)

| Trạng thái | Loại | Ý nghĩa |
|---|---|---|
| DRAFT | Đang xử lý | Expert đang khai hồ sơ (tự lưu nháp); chưa ai xét. Tạo ở lần lưu đầu tiên. Chỉ tài khoản đã xác thực email mới tạo và sửa được. |
| SUBMITTED | Đang xử lý | Đã nộp; vào hàng chờ Gate 1 ngay. Kiểm tra theo quy tắc tạo Điểm cần kiểm tra lúc nộp, AI chạy nền (lượt sàng lọc riêng, không đổi trạng thái hồ sơ). Reviewer nhận hồ sơ rồi xét Gate 1. |
| NEED_MORE_INFORMATION | Đang xử lý | Reviewer yêu cầu bổ sung (vẫn giữ hồ sơ); Expert sửa thông tin khai báo, tải thêm minh chứng và/hoặc giải thích trong cùng Application, không có thời gian chờ. Nộp bổ sung tạo bản chụp mới và lượt sàng lọc mới. |
| ELIGIBLE (đề xuất) | Kết thúc | Gate 1 PASS; Expert được đăng ký Expert-Service Qualification. |
| NOT_ELIGIBLE | Kết thúc | Có đủ căn cứ nhưng không đạt; chỉ nộp lại sau tối thiểu 30 ngày (mặc định, cấu hình) bằng Application mới. |

Kết quả từng tiêu chí trong một quyết định Gate 1: PASS, NEED_MORE_INFORMATION, FAIL, hoặc NOT_APPLICABLE (chỉ cho tiêu chí được cấu hình cho phép, hiện là EV-03; bắt buộc ghi lý do; tính như PASS khi suy ra kết quả chung).

| # | Từ | Sự kiện (tác nhân) | Điều kiện | Đến | Hệ quả |
|---|---|---|---|---|---|
| 1 | (bắt đầu) | Tạo hồ sơ (Expert) | Không có Application đang mở. Nếu từng NOT_ELIGIBLE: đã qua 30 ngày và có thay đổi hoặc bằng chứng mới | DRAFT | Liên kết Application trước nếu có (BR-E23). |
| 2 | DRAFT | SUBMIT (Expert) | Đủ minh chứng và cam kết bắt buộc (BR-E02); có lĩnh vực `CORPORATE_INCOME_TAX`; số năm ≥ `MinYearsExperience` (nếu không: `EXPERIENCE_BELOW_MINIMUM`). Nếu là Application sau NOT_ELIGIBLE: có Material Change cho từng tiêu chí đã FAIL (POL-EXP-REAPP) | SUBMITTED | Lưu bản chụp + nguyên văn cam kết; tạo lượt sàng lọc (BR-E38); AI không ra quyết định. |
| 3 | SUBMITTED | Yêu cầu bổ sung (Authorized Reviewer đang giữ hồ sơ) | Chưa đủ căn cứ; đã xử lý hết Điểm cần kiểm tra; còn vòng bổ sung (BR-E40) | NEED_MORE_INFORMATION | Ghi rõ thông tin cần bổ sung; giữ người đánh giá. |
| 4 | NEED_MORE_INFORMATION | Nộp bổ sung (Expert) | Có ít nhất một thay đổi (ghi chú, file mới, thông tin khác bản chụp trước); file/link chỉ cho nhóm Reviewer đã yêu cầu (`EVIDENCE_GROUP_NOT_REQUESTED`), không trùng (`EVIDENCE_DUPLICATE`) | SUBMITTED | Quay lại đúng người đánh giá, tính lại hạn giữ (BR-E05, BR-E39); người đó nhận thông báo (`ExpertApplicationSupplementedEvent`). |
| 5 | SUBMITTED | PASS (Authorized Reviewer đang giữ hồ sơ) | Đạt EV-01 đến EV-06 (NOT_APPLICABLE tính như Đạt); đã xử lý hết Điểm cần kiểm tra | ELIGIBLE | Nhả người đánh giá; tự tạo Qualification PREPARING nếu thỏa BR-E41. |
| 6 | SUBMITTED | NOT_ELIGIBLE (Authorized Reviewer đang giữ hồ sơ) | Đủ căn cứ, không đạt ít nhất một tiêu chí | NOT_ELIGIBLE | Nhả người đánh giá; Earliest Reapply At = lúc quyết định + số ngày chờ đang áp dụng (mặc định 30); tạo Reapplication Guidance (BR-E28). |

Mã trạng thái `AI_SCREENING` không dùng: sàng lọc có trạng thái riêng trên lượt sàng lọc (RUNNING / COMPLETED / FAILED / SKIPPED), không chặn hồ sơ.

### 4.2 Expert-Service Qualification (Gate 2 và Final Approval)

| Trạng thái | Loại | Ý nghĩa |
|---|---|---|
| PREPARING | Đang xử lý | Đã đăng ký; Expert chuẩn bị minh chứng năng lực (gắn file/đường dẫn theo từng năng lực, mô tả ngắn). Chưa vào hàng chờ của Authorized Reviewer. |
| COMPETENCY_REVIEW | Đang xử lý | Authorized Reviewer đánh giá C1 đến C5 cho một dịch vụ. |
| NEED_MORE_INFORMATION | Đang xử lý | Cần thêm Supporting Evidence; tiếp tục trong cùng Qualification. |
| PENDING_FINAL_APPROVAL (đề xuất) | Đang xử lý | Gate 2 PASS; chờ System Admin kiểm tra quản trị (Governance Check), hạn `expert.final_approval_days` (chỉ cảnh báo). Với Expert, COMPETENCY_REVIEW, NEED_MORE_INFORMATION do trả về và PENDING_FINAL_APPROVAL cùng hiện là "Đang xét duyệt năng lực" (BR-E43). |
| APPROVED_FOR_SERVICE | Hoạt động | Được cung cấp dịch vụ này; hiển thị trên Marketplace khi đủ điều kiện BR-M01. |
| SUSPENDED (đề xuất) | Tạm dừng | System Admin đình chỉ (FR-060); không hiển thị trên Marketplace, không nhận yêu cầu mới. |
| FAIL | Kết thúc | Không đạt năng lực cho dịch vụ này; chỉ đăng ký lại sau tối thiểu 90 ngày. |

| # | Từ | Sự kiện (tác nhân) | Điều kiện | Đến | Hệ quả |
|---|---|---|---|---|---|
| 1 | (bắt đầu) | Đăng ký dịch vụ lần đầu (Expert) | Gate 1 ELIGIBLE còn hiệu lực (BR-E24) | PREPARING |  |
| 1a | (bắt đầu) | Tự đăng ký sau Gate 1 (hệ thống) | Gate 1 vừa ra ELIGIBLE, danh mục có đúng một dịch vụ đang mở và Expert chưa từng có Qualification cho dịch vụ đó | PREPARING | Cùng transaction với quyết định Gate 1; không thỏa thì bỏ qua, không ảnh hưởng Gate 1. Ghi chú lịch sử "Tự đăng ký sau khi đủ điều kiện tham gia". |
| 1b | (bắt đầu) | Đăng ký lại sau FAIL (Expert) | Đã qua thời gian chờ (tối thiểu 90 ngày) | NEED_MORE_INFORMATION | Tạo Qualification mới, liên kết Qualification trước (BR-E23). Chỉ vào COMPETENCY_REVIEW (dòng 3) khi mỗi năng lực đã FAIL có ít nhất một minh chứng mới gắn vào nó (BR-E22). Lần mở này không tính là một vòng Cần bổ sung. Khớp code (ExpertServiceQualification.Register). |
| 1c | PREPARING | Nộp để đánh giá (Expert) | Có ít nhất một minh chứng gắn với một năng lực; không bắt buộc đủ 5 năng lực | COMPETENCY_REVIEW | Vào hàng chờ Gate 2; tự giao cho Reviewer đã kết luận ELIGIBLE ở Gate 1 (hết hạn giữ thì về hàng chờ chung) (expert/Domain/Qualifications/ExpertServiceQualification.cs:177-205). File đã nộp ở Gate 1 dùng lại được làm minh chứng (SetEvidenceCompetencies.cs:48-50). |
| 2 | COMPETENCY_REVIEW | Yêu cầu bổ sung (Authorized Reviewer đang giữ hồ sơ) | Chưa đủ căn cứ cho ít nhất một năng lực; chưa dùng hết `expert.max_information_requests` vòng (mặc định 2) cộng số lần bị trả về ở duyệt cuối | NEED_MORE_INFORMATION | Giữ người đánh giá. Hết vòng thì Reviewer phải kết luận PASS hoặc FAIL (cũng áp dụng cho Gate 1). |
| 3 | NEED_MORE_INFORMATION | Nộp bổ sung (Expert) |  | COMPETENCY_REVIEW |  |
| 4 | COMPETENCY_REVIEW | PASS (Authorized Reviewer) | Đã lưu kết quả, bằng chứng và ghi chú cho từng C1 đến C5 (BR-E09) | PENDING_FINAL_APPROVAL |  |
| 5 | COMPETENCY_REVIEW | FAIL (Authorized Reviewer) | Đủ căn cứ, không đạt | FAIL | Earliest Reapply At = lúc quyết định + 90 ngày; tạo Reapplication Guidance. |
| 6 | PENDING_FINAL_APPROVAL | APPROVE (System Admin) | Người duyệt khác người đánh giá Gate 2 (BR-E33) | APPROVED_FOR_SERVICE | Email cho Expert: bước tiếp theo là đặt giá. Nút Nhận yêu cầu mặc định tắt. Không có hủy duyệt (BR-E42). |
| 7 | PENDING_FINAL_APPROVAL | RETURN_FOR_REVIEW (System Admin) | Bắt buộc lý do; kết quả chấm thiếu rõ ràng về hình thức | COMPETENCY_REVIEW | Về đúng người đã chấm Gate 2 (giữ hồ sơ, tính lại hạn), +1 vòng bổ sung; không thông báo Expert. Lỗi thuộc Gate 1 được xử lý bằng Reassessment/Correction (BR-E26). |
| 8 | APPROVED_FOR_SERVICE | Đình chỉ (System Admin) | Có lý do | SUSPENDED | Ẩn khỏi Marketplace; giá giữ nguyên nhưng không đổi được. Yêu cầu khách đã trả tiền, đang chờ Expert nhận → tự hủy, hoàn 100%, gợi ý chuyên gia khác (không ghi lý do tạm ngưng); yêu cầu đang làm, chờ khách bổ sung, chờ nghiệm thu → tiếp tục, quyết toán bình thường. Mở lại không khôi phục yêu cầu đã hủy. |
| 9 | SUSPENDED | Gỡ đình chỉ (System Admin) |  | APPROVED_FOR_SERVICE |  |
| 8a | APPROVED_FOR_SERVICE | Ghi một vi phạm mới (hệ thống) | Tổng điểm 90 ngày từ 9 trở lên, kể cả khi đã được mở lại trước đó (BR-E45; expert/Application/Features/Violations/RecordViolation.cs:18-21,61-65) | SUSPENDED | Tạm ngưng mọi dịch vụ đã duyệt của Expert, ghi lý do số điểm; yêu cầu đang chờ nhận hoàn 100%; email cho Expert. Chỉ System Admin gỡ (dòng 9). |

## 5. Service Offering (giá dịch vụ của Chuyên gia)

Chốt 2026-10-23: không còn Pricing Version và bước duyệt giá. Mỗi Chuyên gia có một Service Offering cho mỗi dịch vụ: giá hiện tại một dòng (Giá) và nhật ký chỉ thêm mỗi lần lưu; lưu là áp dụng ngay cho Request mới. Case đã tạo giữ Giá và P% đã chốt. Thời gian trả kết quả cố định 1 ngày làm việc, không thuộc Service Offering (theo code `prod` e4143d48). Nguồn: 01 Flow 1 Bước 7, 03 mục 8.2.

| Trạng thái | Loại | Ý nghĩa |
|---|---|---|
| NOT_SET (đề xuất) | Chưa có | Chuyên gia chưa đặt giá; chưa hiển thị trên Marketplace. |
| ACTIVE | Hoạt động | Đã đặt giá; dùng cho Request mới khi đủ điều kiện BR-M01. |

| # | Từ | Sự kiện (tác nhân) | Điều kiện | Đến | Hệ quả |
|---|---|---|---|---|---|
| 1 | NOT_SET | Đặt giá (Expert) | Chuyên gia đang hoạt động (BR-E15), dịch vụ đã có P% (BR-E20); Giá trong khung hiện hành (mặc định 500.000–30.000.000 VND bước 10.000) | ACTIVE | Expert xác nhận Thực nhận trước khi lưu; ghi nhật ký. |
| 2 | ACTIVE | Đổi Giá (Expert) | Cùng điều kiện hàng 1 | ACTIVE | Áp dụng ngay cho Request mới; cảnh báo đỏ nếu chênh hơn ngưỡng (không chặn); Case cũ giữ giá đã chốt; ghi nhật ký (cũ → mới, người đổi, thời điểm). |
| 3 | ACTIVE | System Admin lưu khung giá mới (có hiệu lực ngay) | Giá hiện tại nằm ngoài khung mới | ACTIVE (tạm ẩn khỏi Marketplace) | Không báo trước; Expert bị đẩy ra ngoài khung nhận thông báo trong ứng dụng và email (PR #140); thấy lý do "Chưa có giá hợp lệ"; hiện lại khi Expert sửa giá vào khung. Hệ thống không tự sửa giá (theo code `prod` e4143d48). |

## 6. Knowledge Version (phiên bản nguồn tri thức)

Viết lại theo code `prod` 5f645134 (ingestion/Constants/DocumentStatuses.cs:6-13). Chỉ bản INDEXED được RAG truy xuất; APPROVED chưa đồng nghĩa dùng được (BR-K11). Nguồn: 01 Flow 2, 02 nhóm BR-K, 03 mục 4.

| Trạng thái | Loại | Ý nghĩa |
|---|---|---|
| `PENDING` (Chờ rà soát) | Đang xử lý | Đang chờ bóc tách hoặc chờ Knowledge Admin rà soát; ContentJson rỗng thì chưa duyệt được (DOCUMENT_NOT_PARSED). Bóc tách lỗi vẫn ở đây, kèm dấu `PARSE_FAILED` trong nội dung (không phải trạng thái riêng) và không duyệt được (ingestion/Services/KnowledgeDocumentService.cs:37-45). |
| `APPROVED` | Đang xử lý | Đã duyệt; đang phân đoạn và lập chỉ mục. |
| `INDEX_FAILED` | Đang xử lý | Lập chỉ mục lỗi; Knowledge Admin bấm thử lại trên giao diện, tối đa 3 lần (hệ thống không tự thử lại); tìm bằng bộ lọc Lỗi lập chỉ mục (PR #138). |
| `INDEXED` | Hoạt động | RAG được truy xuất. |
| `EXPIRED` (Hết hiệu lực) | Có vector, RAG không dùng làm căn cứ hiện hành | Knowledge Admin đặt qua sửa metadata. |
| `REVOKED` (Bị bãi bỏ) | Có vector, RAG không dùng làm căn cứ hiện hành | Knowledge Admin đặt qua sửa metadata. |
| `ARCHIVED` (Ngừng sử dụng) | Ngừng sử dụng, có thể mở lại | Không được RAG truy xuất; mở lại INDEXED được bằng sửa metadata có lý do. |
| `DELETED` | Xóa mềm | Bản ghi và file còn, vector bị gỡ, ẩn qua query filter; chưa có API khôi phục, hash vẫn kiểm tra trùng. |
| `REJECTED` | Kết thúc | Không đưa vào RAG; giữ bản ghi và lý do. |

Không có PENDING_REVIEW, PARSE_FAILED (trạng thái), REPROCESS_REQUIRED.

| # | Từ | Sự kiện (tác nhân) | Điều kiện | Đến | Hệ quả |
|---|---|---|---|---|---|
| 1 | (bắt đầu) | Crawl theo lịch (hằng tuần, thứ Hai 02:00), Crawl Now hoặc Manual Upload (Hệ thống, Knowledge Admin) | Văn bản mới; trùng SHA-256 của file thì không tạo bản mới (tải lên trùng: `DOCUMENT_DUPLICATE`) | `PENDING` | Bóc tách lỗi thì gắn dấu `PARSE_FAILED` (ingestion/Features/Documents/ImportCrawledDocument.cs:40-44; UploadDocument.cs:29-32,64). |
| 2 | `PENDING` | Xử lý lại (Knowledge Admin) | Chỉ tệp tải lên; bắt buộc lý do | `PENDING` | Văn bản cào về: `REPROCESS_UPLOAD_ONLY` (ingestion/Features/Documents/ReprocessDocument.cs:13-32). |
| 3 | `PENDING` | APPROVE (Knowledge Admin) | ContentJson không rỗng (nếu chưa: DOCUMENT_NOT_PARSED); không có PARSE_FAILED (nếu có: DOCUMENT_PARSE_FAILED); không bắt buộc đánh dấu xem hết Điều/Khoản/Điểm | `APPROVED` | Lưu người duyệt/email/thời điểm; không có ghi chú; lỗi giữ PENDING |
| 4 | `PENDING` | REJECT (Knowledge Admin) | Bắt buộc lý do ≤ 1.000 ký tự | `REJECTED` |  |
| 5 | `APPROVED` | Lập chỉ mục thành công (Hệ thống) |  | `INDEXED` |  |
| 6 | `APPROVED` | Lập chỉ mục lỗi (Hệ thống) |  | `INDEX_FAILED` |  |
| 7 | `INDEX_FAILED` | Thử lại (Knowledge Admin, nút trên giao diện) | Chưa quá 3 lần | `INDEXED` nếu thành công | Quá 3 lần: `INDEX_RETRY_EXCEEDED`, giữ `INDEX_FAILED` (FE/src/features/knowledgeAdmin-review-approval/api/knowledgeApi.ts:260-277). |
| 8 | `INDEXED` | Ngừng sử dụng (Knowledge Admin) | Bắt buộc lý do (≤ 1.000 ký tự) | `ARCHIVED` | Không ở INDEXED: `DOCUMENT_NOT_INDEXED` (PR #136). |
| 9 | `INDEXED`, `EXPIRED`, `REVOKED`, `ARCHIVED` | Sửa metadata (Knowledge Admin) | Ngày hiệu lực hợp lệ; đổi trạng thái thực sự bắt buộc lý do ≤ 1.000 ký tự | Một trong bốn trạng thái đó | Đồng bộ Qdrant; cho mở lại INDEXED, lưu người/thời điểm/lý do trong metadata.reopen; các lần đổi khác lưu metadata.retire (KnowledgeDocumentService.cs). |
| 10 | Mọi trạng thái chưa DELETED | Xóa (Knowledge Admin) | Bắt buộc lý do ≤ 1.000 ký tự | DELETED | Xóa mềm, giữ bản ghi/file, gỡ vector và ẩn qua query filter; hash vẫn được kiểm tra trùng. |

## 7. Câu hỏi AI (`ChatMessage`)

Viết lại theo code `prod` 5f645134. Không có thực thể Chat Request và không có trạng thái OPEN / PROCESSING / CLOSED. Mỗi câu hỏi là một `ChatMessage` của User trong một `Conversation`; kết quả là trạng thái câu trả lời (`AnswerStatus`) của tin AI trả lời nó (workflow/Domain/Workspace/ChatMessage.cs:13-33). Nguồn: 01 Flow 3, 02 nhóm BR-C, 03 mục 5 và 6.

| `AnswerStatus` của tin AI | Loại | Ý nghĩa |
|---|---|---|
| `ANSWERED` (Đã trả lời) | Kết thúc | Có câu trả lời kèm trích dẫn. |
| `NEED_CLARIFICATION` (Cần làm rõ) | Chờ User | Hỏi thêm dữ kiện; hạn trả lời 24 giờ; tối đa 2 vòng cho một câu hỏi (ChatMessage.cs:40,43). |
| `REJECTED` (Từ chối) | Kết thúc | Ngoài phạm vi Thuế TNDN hoặc không đủ căn cứ. |
| `INSUFFICIENT_INFORMATION` (Thiếu thông tin) | Kết thúc | Đóng do User không làm rõ đúng hạn (`USER_DID_NOT_CLARIFY`) hoặc hết 2 vòng (`CLARIFICATION_LIMIT_REACHED`); kèm Missing Information Summary. |

| # | Từ | Sự kiện (tác nhân) | Điều kiện | Đến | Hệ quả Credit (khi bật cờ) |
|---|---|---|---|---|---|
| 1 | (bắt đầu) | Gửi câu hỏi (User) | Giữ được Credit hoặc lượt miễn phí (khi bật cờ) | Gọi AI | Giữ (`RESERVED`). Không giữ được thì không gửi. |
| 2 | Gọi AI | Có câu trả lời (Hệ thống) |  | `ANSWERED` | Trừ (`CAPTURED`). |
| 3 | Gọi AI | Cần làm rõ (Hệ thống) | Chưa đủ 2 vòng | `NEED_CLARIFICATION` | Trả lại (`REFUNDED`). |
| 4 | Gọi AI | Cần làm rõ (Hệ thống) | Đã đủ 2 vòng | `INSUFFICIENT_INFORMATION` (`CLARIFICATION_LIMIT_REACHED`) | Trả lại các khoản giữ của câu hỏi (ChatTurnRunner.cs:61-73,162-180). |
| 5 | Gọi AI | Ngoài phạm vi hoặc không đủ căn cứ (Hệ thống) |  | `REJECTED` | Trả lại. |
| 6 | `NEED_CLARIFICATION` | User trả lời làm rõ | Trong 24 giờ | Gọi AI (dòng 1) | Lượt mới giữ lại từ đầu. |
| 7 | `NEED_CLARIFICATION` | Hết 24 giờ (Hệ thống, quét mỗi phút) | User chưa trả lời | `INSUFFICIENT_INFORMATION` (`USER_DID_NOT_CLARIFY`) | Trả lại (workflow/Infrastructure/Jobs/ChatClarificationExpiryJob.cs:24). |
| 8 | Gọi AI | Lỗi AI/RAG (Hệ thống) |  | Không tạo tin AI | Trả lại (ChatTurnRunner.cs:231). |

| Trạng thái khoản phí AI (`AiUsageState`) | Khi nào |
|---|---|
| `RESERVED` | Đã giữ trước khi gọi AI. |
| `CAPTURED` | Tin AI `ANSWERED` (câu hỏi), hoặc tạo được bản nháp (kể cả NOT_READY). |
| `REFUNDED` | Mọi kết quả khác hoặc lỗi. |

Cách tính (`AiChargeMode`): `FREE` (cờ tắt hoặc giá 0), `QUOTA` (dùng lượt miễn phí), `CREDIT` (trừ ví Credit) (workflow/Domain/Workspace/AiUsage.cs:8-19).


## 8. Trạng thái mẫu và thao tác không đổi trạng thái Case (06/12/2026)

Chỉ chọn mẫu để tạo tài liệu mới khi Template.IsActive = true và có Template Version PUBLISHED. Knowledge Admin (KnowledgeManage) tạm ngưng/kích hoạt bằng POST /api/v1/admin/templates/{id}/deactivate hoặc /activate. Tạm ngưng ẩn mẫu khỏi danh sách khách, không đổi trạng thái phiên bản và không ảnh hưởng tài liệu đã tạo; admin vẫn xem/sửa được. Kích hoạt lại giữ bản PUBLISHED nếu đã có; nếu chưa từng có bản PUBLISHED thì phát hành phiên bản mới nhất cùng lúc kích hoạt (SetTemplateActive.cs; TemplateRepository.Published).

| Từ | Thao tác | Đến | Hệ quả |
|---|---|---|---|
| IsActive=true | Knowledge Admin tạm ngưng | IsActive=false | Phiên bản giữ nguyên; không hiện cho khách chọn mới; tài liệu cũ không đổi |
| IsActive=false | Knowledge Admin kích hoạt | IsActive=true | Nếu chưa có PUBLISHED thì phát hành phiên bản mới nhất; nếu đã có thì giữ bản đã phát hành |

**Tải tệp Case:** Ngoài tranh chấp, User chỉ tải thêm tệp khi Case AWAITING_USER_INFORMATION (Expert đang yêu cầu bổ sung); User không tải thêm ở IN_REVIEW hoặc AWAITING_ACCEPTANCE. Expert tải được ở IN_REVIEW, AWAITING_USER_INFORMATION và AWAITING_ACCEPTANCE. Khi DISPUTED, cả hai bên chỉ tải được trong hạn nộp bằng chứng; quá hạn trả DISPUTE_EVIDENCE_CLOSED. Trạng thái không cho tải trả ATTACHMENTS_CLOSED (ReviewCase.Attachments.cs). Quy tắc này không thay điều kiện chọn tài liệu đầu vào lúc tạo Case. Tải tệp không làm Case đổi trạng thái.

**Collection AI:** Knowledge Admin (KnowledgeManage) xem Collection AI tại /knowledge/collection, qua GET /api/v1/knowledge/documents/collection. Danh sách đọc vector thực tế từ Qdrant qua ai-service, gom theo knowledge_document_id, hiện số hiệu, tên văn bản, số chunk và trạng thái bản ghi tương ứng trong kho. Vector không khớp bản ghi hiện hành có status = null, nhãn Không có metadata và được xếp trước; không có liên kết mở chi tiết kho. Đây là màn đối soát chỉ đọc, không tự nhập/duyệt/xóa hoặc hợp thức hóa nguồn. Có vector không đồng nghĩa đủ điều kiện dùng làm căn cứ RAG; vẫn áp dụng BR-K05/K11 và quy tắc trạng thái/hiệu lực. AI/Qdrant không đáp ứng: AI_SERVICE_UNAVAILABLE, giới hạn chờ listing phía ingestion 30 giây; lỗi hiển thị tại màn collection (ListCollectionDocuments.cs; CollectionPanel.tsx).

## Lịch sử thay đổi

| Ngày | Người sửa | Thay đổi |
|---|---|---|
| 06/12/2026 | Codex (theo yêu cầu người dùng) | Đồng bộ prod 827d0b31: quyền tải tệp theo vai trò/trạng thái; bật/tắt mẫu; chặn duyệt khi chưa bóc tách; Collection AI; giao diện hoàn/chi trả; cập nhật và thêm kịch bản, chưa chạy thực nghiệm. |
| 05/12/2026 | Codex (theo yêu cầu cập nhật theo code) | Đồng bộ origin/prod 85d94511: thanh toán/hoàn riêng Case, chính sách hồ sơ theo thời điểm xử lý, đủ nhánh hoàn trễ, vòng đời tri thức, AI billing, cấu hình và test case; không xác nhận triển khai thực tế. |
| 23/10/2026 | Phạm Lê Hoàng Phúc | Phí nền tảng 20% ghi cứng đổi thành P% chốt vào Case (Review Case, quyết toán theo P%). |
| 30/10/2026 | Phạm Lê Hoàng Phúc | Mục 4 (Hồ sơ chuyên gia) và mục 5 (Service Offering) sửa theo các kế hoạch Flow 1 trong `docs/plans/`. |
| 01/11/2026 | Phạm Lê Hoàng Phúc | Mục 2 Review Case sửa theo thứ tự thanh toán mới (thanh toán khi gửi yêu cầu, ACCEPT là bắt đầu rà soát) và cách giữ chỗ. |
| 01/11/2026 | Phạm Lê Hoàng Phúc | Thanh toán Review Case chốt theo code: trả từ ví Credit (nạp ví qua payOS), hoàn tiền về ví. |
| 01/11/2026 | Huỳnh Quang Trí | Bản Trí gửi: Flow 5 và quy tắc liên quan sửa theo hệ thống đã triển khai; tên trạng thái theo code (`EXPERT_DECLINED`, `EXPERT_TIMEOUT`, `DELIVERY_OVERDUE`, `AUTO_CONFIRMED`). Bản 2: thêm `WITHDRAWN`, giới hạn 72 giờ cho mỗi lần hỏi thêm thay cho bộ đếm 144 giờ, email nhắc tranh chấp quá hạn. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Chuẩn hóa định dạng chung. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | 4.2 dòng 1b: giữ `NEED_MORE_INFORMATION` khi đăng ký lại sau FAIL cho khớp code; bỏ thay đổi sang `PREPARING` sửa nhầm trước đó. |
| 03/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Đối chiếu với code nhánh feature/review-case: 2.2 dòng 16 ghi rõ quyết định tranh chấp hiện bỏ qua khấu trừ trễ (chờ quyết định A1); dòng 17 rút khiếu nại có khấu trừ trễ. |
| 03/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Quyết định nhóm: 2.1, 2.2 thêm Expert dừng rà soát (dòng 12a); dòng 16 quyết định tranh chấp giữ khấu trừ trễ; 3.2 bỏ SLA_BREACH. |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Sửa theo họp với thầy Thức 11/11/2026 (00 mục 3a): phạm vi kỳ 2026 theo Thông tư 89; P mặc định 40%; thời hạn theo ngày làm việc; nghiệm thu 1 ngày làm việc; hoàn 50% một mức; User không phản hồi không được hoàn. |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Nhóm chốt: dùng AI miễn phí, không trừ Credit; User chỉ trả tiền khi thuê chuyên gia. Các quy tắc tính Credit cho AI không áp dụng. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Cảnh báo Credit của AI: AI miễn phí mặc định; khi bật cờ tính phí AI thì trừ ví Credit dùng chung với phí chuyên gia (03 mục 6.0). |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Review Case: hạn phản hồi 1 ngày làm việc, nghiệm thu nhắc trước hạn và tự xác nhận khi hết 1 ngày làm việc; Dispute chỉ chấp thuận (hoàn 50%) hoặc bác bỏ (khớp 03 mục 9.3). |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bỏ 10 lượt AI miễn phí khi bật cờ tính phí AI (nhóm chốt 19/11/2026): trừ Credit ngay từ lần đầu. |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Dòng 11 Review Case: tỷ lệ hoàn do trễ 0% hoặc L% (cài sẵn 20%, đề xuất của thầy Thức 20/11/2026, PR #94). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 1: gia hạn bàn giao không phải trạng thái; 4.2 thêm dòng 8a tạm ngưng do đạt 9 điểm vi phạm (đề xuất của thầy Thức 20/11/2026, PR #93). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Review Case (AWAITING_USER_INFORMATION, dòng 1, 4, 8), Dispute (OPEN, dòng 3), Service Offering mục 5: theo code `prod` e4143d48 (Trí đối chiếu). |
| 22/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Dispute: OPEN, dòng 2, 2a (nhắc giải trình), 4 (chờ giải trình) (theo code `prod` 66aa7272, PR #96). |
| 23/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 23/11, theo code `prod` daef6df0: Review Case dòng 9 đính kèm chứng từ khi trả lời (PR #97); Dispute dòng 6 nhắc mỗi 24 giờ và báo hai bên |
| 25/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo PR #109, theo code `prod` 0b66dddf: AWAITING_CLARIFICATION ghi hiện trạng. |
| 26/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 26/11, theo code `prod` ac8d93a1 (PR #125–#129): Review Case dòng 1: mỗi tài liệu một Case đang mở (PR #128). |
| 26/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 26/11 (phần còn lại), theo code `prod` ac8d93a1: Dispute OPEN, dòng 3 gia hạn có lý do, hạn nộp bằng chứng; Knowledge Version REPROCESS_REQUIRED chưa triển khai, thử lại thủ công. |
| 27/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 27/11, theo code `prod` dc4e6ac5: khung giá có thông báo (PR #140); Knowledge Version RETIRED = `ARCHIVED`, dòng 9 bắt buộc lý do (PR #136), Xử lý lại thay REPROCESS_REQUIRED, bộ lọc Lỗi lập chỉ mục (PR #138). |
| 04/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Bản `-Tri`: đối chiếu code `prod` 5f645134, theo mục **Thay đổi ngày 04/12/2026**. |
| 05/12/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Gộp bản `-Tri` của Huỳnh Quang Trí (04/12/2026) vào bản chuẩn; bỏ dấu đánh dấu chỗ sửa và ghi chú đầu file của bản `-Tri`. |

## Thay đổi ngày 04/12/2026

Bản trước: Drive 27/11/2026 (theo code `prod` dc4e6ac5). Bản này: đối chiếu code `prod` 5f645134.

| # | Mục | Cũ → Mới | Căn cứ |
|---|---|---|---|
| 1 | 1 Review Case (AWAITING_PAYMENT, CANCELLED_UNPAID, dòng 2, 3, 3b, 5, 6, 7a) | Trả và hoàn qua ví → chuyển khoản payOS, hoàn bằng lệnh `USER_REFUND`; tiền đến sau hạn được hoàn (chờ merge) | PayReview.cs:37-46; ExpireReviewCase.cs:50-59; RefundEscrow.cs:9-42 |
| 2 | 4.1 Gate 1 (dòng 2, 4) | Thêm điều kiện SUBMIT và giới hạn nộp bổ sung; thông báo Reviewer | ApplicationRules.cs:29,100-107; ExpertEvents.cs:150 |
| 2b | 4.2 dòng 1c | Tự giao Gate 2 cho Reviewer Gate 1; dùng lại file Gate 1 | ExpertServiceQualification.cs:177-205 |
| 3 | 4.2 dòng 8a | "Lần đầu vượt ngưỡng 9" → mỗi vi phạm mới khi ≥ 9 | RecordViolation.cs:18-21,61-65 |
| 4 | 6 Knowledge Version | Viết lại: `PENDING` thay PENDING_REVIEW; bỏ PARSE_FAILED, REPROCESS_REQUIRED; thêm EXPIRED, REVOKED, sửa metadata, nút thử lại; RETIRED → `ARCHIVED`; ngừng sử dụng có lý do và xóa mềm (chờ code) | DocumentStatuses.cs:6-13,27-28; KnowledgeDocumentService.cs |
| 5 | 7 | "Chat Request" → câu hỏi `ChatMessage` với `AnswerStatus`; Credit `RESERVED`/`CAPTURED`/`REFUNDED`, chỉ trừ khi `ANSWERED` | ChatMessage.cs:13-43; AiUsage.cs:8-19; ChatTurnRunner.cs |

CHƯA XÁC MINH: mục 2 Dispute, 3, 5 Service Offering không đổi từ lần đối chiếu 27/11; `BE/` không đổi từ dc4e6ac5 đến 5f645134 ngoài Dockerfile.
