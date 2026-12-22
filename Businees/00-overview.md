> **Căn cứ hiện hành:** đối chiếu mã nguồn `origin/prod` tại commit `827d0b31` (06/12/2026), kế tiếp baseline `85d94511` ngày 05/12/2026. Cập nhật theo yêu cầu người dùng; mô tả code, chưa xác nhận cấu hình/dữ liệu server hoặc kết quả chạy thực nghiệm. Giá trị đã chốt vào Case giữ nguyên. Phần lịch sử và thay đổi ngày cũ chỉ để truy vết.

# 00 · Tổng quan nghiệp vụ (Business Overview)

> **Dự án:** Shared Hub – Thuế thu nhập doanh nghiệp (CIT/TNDN)

> **Sửa lần cuối:** 06/12/2026 · Codex cập nhật theo yêu cầu người dùng · Chi tiết và tác giả các lần trước xem Lịch sử thay đổi.

> **Bộ tài liệu:** 00 Tổng quan · 01 Luồng nghiệp vụ · 02 Quy tắc nghiệp vụ · 03 Chính sách & bảng quyết định · 04 Mô hình trạng thái · 05 Kịch bản kiểm thử

> **Bản gốc:** thư mục [01-business trên Google Drive](https://drive.google.com/drive/folders/1ORAdjc1vXkX3af9__xsOoTIeMCT_JdTD). Sửa nghiệp vụ trực tiếp trên 6 file này; code, diagram và SRS phải theo đúng các file này. Google Doc Shared-Hub-AI-FinanceTax\_VN là bản cũ (15/10/2026), không dùng làm căn cứ.

**Mục đích:** một tài liệu duy nhất để cả nhóm đọc liền mạch, hiểu cùng một nghiệp vụ; là cơ sở cho Context Diagram, Business Flow, State Model, SRS, ERD và thiết kế hệ thống.

**Phạm vi MVP:** Thuế TNDN (CIT). Dịch vụ chuyên gia cốt lõi: Xác minh bởi chuyên gia (Human Verification).

> **Lưu ý pháp lý.** Cổng 1 (Gate 1\) được thiết kế theo hướng tuân thủ ngay từ thiết kế (compliance-by-design). Xác minh bởi chuyên gia có hoạt động áp dụng quy định Thuế TNDN vào tình huống cụ thể và đưa ra kết luận bằng xét đoán nghề nghiệp, nên MVP áp dụng cổng điều kiện tham gia theo khung quy định hiện hành về dịch vụ làm thủ tục về thuế/tư vấn thuế. Đây là giả định thiết kế cho Capstone, không phải kết luận của cơ quan nhà nước về sản phẩm Shared Hub.

## 1\. Mục tiêu, phạm vi và cách đọc

Tài liệu này thay thế logic nghiệp vụ của các bản trước. Mục tiêu là giải thích liền mạch từ đầu đến cuối: Shared Hub là gì, ai tham gia, dữ liệu nào được dùng, chuyên gia được duyệt ra sao, dịch vụ Xác minh bởi chuyên gia vận hành thế nào, dòng tiền đi qua đâu và kết quả được lưu, truy vết ra sao.

Ba trục nghiệp vụ xuyên suốt:

1. Người dùng, tài liệu và AI.  
2. Chuyên gia, Xác minh bởi chuyên gia và Marketplace.  
3. Tri thức và quản trị RAG.

> **Nguyên tắc đọc.** Từ tiếng Anh chỉ dùng cho tên đối tượng nghiệp vụ (Business Object), trạng thái (State), quy tắc (Rule) hoặc thuật ngữ cần giữ nhất quán cho SRS/diagram. Phần tiếng Việt là định nghĩa nghiệp vụ chính.

| File | Nội dung | Dùng khi |
| :---- | :---- | :---- |
| 00 | Tổng quan, đối tượng nghiệp vụ, nhiệm vụ T1–T6, năng lực C1–C5 | Đọc đầu tiên |
| 01 | 5 luồng nghiệp vụ, từng bước | Thiết kế flow, activity, sequence |
| 02 | Danh mục quy tắc duy nhất: BR-E, BR-K, BR-C, BR-D, BR-M, BR-G | Viết SRS, kiểm tra ràng buộc |
| 03 | Chính sách, bảng quyết định, ma trận quyết toán, Configuration Catalogue (nguồn duy nhất của giá trị cấu hình) | Tra giá trị cấu hình, tỷ lệ tiền |
| 04 | Trạng thái và chuyển trạng thái của từng đối tượng | Thiết kế state machine, ERD, API |
| 05 | Kịch bản kiểm thử nghiệp vụ | Viết test case |

## 2\. Định nghĩa sản phẩm

Shared Hub là nền tảng Web hỗ trợ người dùng (User) xử lý nghiệp vụ Thuế – Kế toán theo mô hình AI xử lý trước (AI-first) kết hợp Xác minh bởi chuyên gia (Human Verification). Trong MVP, AI/RAG và dịch vụ chuyên gia (Expert Service) tập trung vào Thuế TNDN. AI hỗ trợ thu thập, phân tích và tạo kết quả/tài liệu ban đầu; khi User cần hoặc chính sách yêu cầu xét đoán nghề nghiệp (Professional Judgment), User mua dịch vụ Xác minh bởi chuyên gia từ chuyên gia (Expert) đủ điều kiện qua Shared Hub.

Expert không phải nhân viên nội bộ mà là chuyên gia Thuế – Kế toán độc lập (Independent Tax–Accounting Professional). "Độc lập" mô tả quan hệ vận hành với Shared Hub; nó không thay thế tư cách pháp lý cần có để cung cấp dịch vụ chịu điều kiện pháp luật.

MVP hỗ trợ hai loại tài liệu (Supported Document Types):

- Tờ khai quyết toán Thuế TNDN năm – Mẫu 03/TNDN, kỳ tính thuế 2026, mẫu theo Thông tư 89/2026/TT-BTC (phụ lục 03-2, 03-5, 03-8; xem mục 3a).  
- Công văn giải trình chi phí không được trừ khi tính Thuế TNDN.

Đây là hai loại tài liệu, không phải hai dịch vụ chuyên gia khác nhau.

> **Dịch vụ cốt lõi.** Lĩnh vực chuyên môn (Expertise Area) của MVP là Thuế TNDN. Dịch vụ chuyên gia cốt lõi là `HUMAN_VERIFICATION`. Tư vấn chuyên môn rộng hơn (Professional Consultancy) có thể làm sau; không tạo flow riêng trong MVP.

## 3\. Luồng nghiệp vụ đầu – cuối

1. User chọn mẫu (Template) và nhập dữ liệu vào biểu mẫu (Form). Trò chuyện AI (AI Chat) là luồng hỏi đáp riêng, không phải nguồn dữ liệu chính thức.  
2. User xác nhận dữ liệu → hệ thống tạo Confirmed Input Snapshot.  
3. AI \+ Template Version \+ RAG do Shared Hub quản lý → tạo phiên bản tài liệu (Document Version) do AI sinh.  
4. Đánh giá mức độ sẵn sàng (Readiness Assessment): `READY` / `READY_WITH_WARNINGS` / `NOT_READY`. Hiện trạng: BE đánh giá và trả kết quả kèm danh sách vấn đề; giao diện hiện kết quả này (PR \#109, \#118; 01 Flow 4 Bước 5).  
5. Nếu chọn hoặc cần Xác minh bởi chuyên gia → Marketplace → chọn Expert.  
6. Gửi yêu cầu rà soát (Review Request) → tạo hồ sơ rà soát (Review Case) ở `AWAITING_PAYMENT`; chốt giá, P%, Quy tắc bàn giao trễ, Quy tắc User không phản hồi; khóa phiên bản tài liệu.  
7. User thanh toán ngay 100% giá dịch vụ cho Shared Hub bằng chuyển khoản qua mã QR payOS cho Case đó, hạn 15 phút (workflow/Application/Features/ReviewCases/CreateCasePayment.cs:8-14).  
8. Thanh toán hợp lệ → `PENDING_EXPERT_RESPONSE`. Expert ACCEPT trong 1 ngày làm việc; ACCEPT là bắt đầu rà soát → `IN_REVIEW`. DECLINE hoặc quá hạn thì hoàn 100% (theo code hiện hành).  
9. Expert thực hiện 6 nhiệm vụ T1–T6.  
10. Bàn giao `VERIFIED` hoặc `CANNOT_VERIFY` → `AWAITING_ACCEPTANCE` → User ACCEPT → `COMPLETED`, hoặc tự xác nhận sau thời hạn nghiệm thu (1 ngày làm việc, nhắc vài giờ trước hạn, mục 3b) → `AUTO_CONFIRMED`. Nếu User REPORT\_ISSUE → `DISPUTED` → `RESOLVED`.  
11. Quyết toán giao dịch (Settlement) → hoa hồng nền tảng (Platform Commission) \+ khoản chi trả cho Expert (Expert Payout).  
12. User đánh giá Expert (Rating/Feedback).

Nếu Case không thể tiếp tục vì lý do vận hành, Case kết thúc ở trạng thái dừng kèm lý do (ví dụ `TERMINATED` với `USER_NON_RESPONSE`) và không tự tạo kết quả rà soát (Review Result). Review Result chỉ có khi Expert hoàn tất rà soát chuyên môn và xác nhận `VERIFIED` hoặc `CANNOT_VERIFY`.

## 3a. Quy định hiện hành theo code (05/12/2026)

Nguồn ban đầu: buổi họp 11/11/2026 và các cập nhật sau đó. Bảng dưới được chuẩn hóa theo code `origin/prod` `85d94511` ngày 05/12/2026; các quyết định cũ về ví, thời hạn và hoàn trễ đã được thay thế. Nội dung phạm vi thuế/pháp lý giữ theo brief của nhóm, không được xác minh pháp lý trong lần cập nhật này.

| Chủ đề | Hành vi hiện hành |
| :---- | :---- |
| Phạm vi kỳ tính thuế | Giữ phạm vi MVP kỳ 2026 và hai loại tài liệu tại mục 2; phụ lục 03-2, 03-5, 03-8; không làm 03-3A theo brief hiện có. |
| Gate 2 | Giữ đánh giá C1–C5 và bước duyệt cuối; người duyệt cuối khác người chấm Gate 2\. |
| Phí nền tảng | P mặc định 40%; giá trị thực tế theo cấu hình dịch vụ và chốt lúc tạo Case. |
| Expert phản hồi / rà soát / User nghiệm thu | Mỗi giai đoạn 1 ngày làm việc; bỏ thứ Bảy, Chủ nhật và ngày lễ cấu hình. Nhắc trước hạn nghiệm thu; hết 1 ngày làm việc thì AUTO\_CONFIRMED, không đợi ngày thứ hai. |
| User bổ sung thông tin | 1–3 ngày làm việc mỗi Formal IR, mặc định 3; tối đa 2 IR, không dùng 72 giờ lịch. |
| Thanh toán phí Case | Chuyển khoản qua QR payOS riêng cho từng Case trong 15 phút từ lúc tạo Case; không yêu cầu số dư ví Credit. Mã QR hết hạn tại min(lúc tạo mã \+ 15 phút, hạn Case). |
| Tiền đến sau hạn | Không mở lại Case; tạo lệnh USER\_REFUND để nhân viên hoàn bằng chuyển khoản; xử lý qua CaseFeePaidEvent kể cả khi User đóng trang. |
| Hoàn tiền và chi trả | USER\_REFUND chuyển được ngay khi đủ điều kiện tài khoản; EXPERT\_PAYOUT chờ 7 ngày lịch từ khi tạo lệnh, sau khi đủ điều kiện nhân viên có 2 ngày làm việc để chuyển. Không tự chuyển tiền. |
| Bàn giao trễ | Trong giờ khấu trừ: hoàn L% (mặc định 20%); sau ngưỡng khấu trừ và trước ngưỡng hủy: hoàn 100%; hết ngưỡng hủy chưa bàn giao: DELIVERY\_OVERDUE, hoàn theo NoDeliveryRefundPct đã chốt (mặc định 100%). |
| Khiếu nại | Quyết định chấp thuận 50% hoặc bác bỏ 0%; chấp thuận hoàn max(50%, hoàn trễ), Expert 0; bác bỏ/rút giữ quyết toán như ACCEPT. |
| User không bổ sung | Theo tỷ lệ chốt vào Case: mặc định User 0%, Expert 60%, nền tảng 40%; không có khiếu nại cho TERMINATED do USER\_NON\_RESPONSE. |
| Phí AI và ví Credit | AI miễn phí mặc định; ví chỉ dùng cho AI khi bật cờ. Chat chỉ trừ khi ANSWERED; tạo bản nháp trừ cả NOT\_READY; lỗi trả lại. Xuất PDF/DOCX miễn phí. |
| Cấu hình AI | System Admin chỉnh cờ, giá, lượt miễn phí qua GET/PUT /api/v1/admin/ai-billing; có hiệu lực ngay. Lượt miễn phí mặc định tắt, có thể bật cho chat; mặc định 10 lượt. |
| Tri thức | Đổi trạng thái thực sự phải có lý do; ARCHIVED mở lại INDEXED được với lý do. Xóa mềm thành DELETED, giữ bản ghi/file và gỡ vector. |
| Chính sách chuyên gia | Đọc cấu hình hiện hành lúc xử lý, có thể ảnh hưởng hồ sơ đang xét; quyết định đã lưu không tự tính lại. |
| Lịch cào | Hằng tuần, thứ Hai 02:00; cấu hình mặc định tắt. Chưa xác minh server triển khai đã bật hay chưa. |

### Cập nhật nghiệp vụ ngày 06/12/2026

| Chủ đề | Hành vi theo prod 827d0b31 |
| :---- | :---- |
| Template | Chỉ chọn mẫu để tạo tài liệu mới khi Template.IsActive \= true và có Template Version PUBLISHED. Knowledge Admin (KnowledgeManage) tạm ngưng/kích hoạt bằng POST /api/v1/admin/templates/{id}/deactivate hoặc /activate. Tạm ngưng ẩn mẫu khỏi danh sách khách, không đổi trạng thái phiên bản và không ảnh hưởng tài liệu đã tạo; admin vẫn xem/sửa được. Kích hoạt lại giữ bản PUBLISHED nếu đã có; nếu chưa từng có bản PUBLISHED thì phát hành phiên bản mới nhất cùng lúc kích hoạt (SetTemplateActive.cs; TemplateRepository.Published). |
| Điều kiện duyệt tri thức | Văn bản PENDING chỉ duyệt được khi ContentJson không rỗng và không chứa dấu PARSE\_FAILED. Chưa có nội dung bóc tách: DOCUMENT\_NOT\_PARSED; nội dung mang dấu bóc tách lỗi: DOCUMENT\_PARSE\_FAILED. Cả hai giữ PENDING, không chuyển APPROVED/lập chỉ mục (KnowledgeDocumentService.ApproveAsync). |
| Đối soát collection | Knowledge Admin (KnowledgeManage) xem Collection AI tại /knowledge/collection, qua GET /api/v1/knowledge/documents/collection. Danh sách đọc vector thực tế từ Qdrant qua ai-service, gom theo knowledge\_document\_id, hiện số hiệu, tên văn bản, số chunk và trạng thái bản ghi tương ứng trong kho. Vector không khớp bản ghi hiện hành có status \= null, nhãn Không có metadata và được xếp trước; không có liên kết mở chi tiết kho. Đây là màn đối soát chỉ đọc, không tự nhập/duyệt/xóa hoặc hợp thức hóa nguồn. Có vector không đồng nghĩa đủ điều kiện dùng làm căn cứ RAG; vẫn áp dụng BR-K05/K11 và quy tắc trạng thái/hiệu lực. AI/Qdrant không đáp ứng: AI\_SERVICE\_UNAVAILABLE, giới hạn chờ listing phía ingestion 30 giây; lỗi hiển thị tại màn collection (ListCollectionDocuments.cs; CollectionPanel.tsx). |
| Quyền tải bổ sung vào Case | Ngoài tranh chấp, User chỉ tải thêm tệp khi Case AWAITING\_USER\_INFORMATION (Expert đang yêu cầu bổ sung); User không tải thêm ở IN\_REVIEW hoặc AWAITING\_ACCEPTANCE. Expert tải được ở IN\_REVIEW, AWAITING\_USER\_INFORMATION và AWAITING\_ACCEPTANCE. Khi DISPUTED, cả hai bên chỉ tải được trong hạn nộp bằng chứng; quá hạn trả DISPUTE\_EVIDENCE\_CLOSED. Trạng thái không cho tải trả ATTACHMENTS\_CLOSED (ReviewCase.Attachments.cs). Quy tắc này không thay điều kiện chọn tài liệu đầu vào lúc tạo Case. |
| Giao diện hoàn/chi trả | Hàng chờ phân biệt USER\_REFUND (hoàn khách) và EXPERT\_PAYOUT (chi chuyên gia). Khi đang chờ tài khoản nhận được duyệt, giao diện ẩn thao tác chuyển tiền và chỉ cho thao tác giữ theo các điều kiện sẵn có; thông báo thiếu/chưa duyệt tài khoản hoàn tiền gọi đúng tài khoản khách, không gọi tài khoản chuyên gia. Không đổi tỷ lệ, thời hạn giữ hoặc cơ chế chuyển khoản tay (PayoutsTable.tsx; payoutsApi.ts). |
| Kết nối máy chủ | Trang chủ gọi /healthz qua Gateway; khi lỗi kết nối không có HTTP status, hiển thị thông báo Không kết nối được máy chủ. Vui lòng thử lại sau. Không dùng thông báo này thay lỗi nghiệp vụ có HTTP status và không coi kiểm tra liveness là bằng chứng mọi dịch vụ sẵn sàng (HomeLanding.tsx). |

## 3b. Đối chiếu hệ thống (cập nhật 05/12/2026)

Bảng đối chiếu được cập nhật theo origin/prod 85d94511 ngày 05/12/2026; các mốc PR và giá trị cài sẵn cũ chỉ giải thích nguồn gốc. Chi tiết theo service: `docs/02-backend/architecture.md` mục 6; theo API: `docs/02-backend/api-checklist.md`.

| Chủ đề | Hệ thống hiện tại | So với 3a |
| :---- | :---- | :---- |
| Phí nền tảng | Cài sẵn P \= 40% cho `HUMAN_VERIFICATION` (hiệu lực 14/11/2026); System Admin đổi được trong khung 0–50%, có ngày hiệu lực, bắt buộc nhập lý do, xem được lịch sử thay đổi. | Khớp |
| User không bổ sung thông tin | Mỗi lần hỏi, User có 3 ngày làm việc (System Admin đặt 1–3 ngày làm việc theo dịch vụ); hoàn 0%, Expert 60%, nền tảng 40%. | Khớp 3a hiện hành; không dùng 72 giờ lịch |
| Dùng AI miễn phí, cờ tính phí AI | `prod` 5f645134: mặc định tắt, không giữ, không trừ Credit. Cờ đã có trên `prod`; System Admin bật và chỉnh giá, lượt miễn phí qua `/api/v1/admin/ai-billing`; khi bật, câu hỏi chỉ trừ khi `ANSWERED`, bản nháp trừ cả khi NOT\_READY (workflow/Application/Features/AiChat/ChatTurnRunner.cs:142-187; GenerateDraft.cs:276-292). | Theo code hiện hành; NOT\_READY vẫn tính phí, lượt miễn phí là tùy chọn cấu hình |
| Ví Credit và nạp ví | `prod` 5f645134: nạp qua payOS số tiền bất kỳ 10.000–50.000.000 VND, 1 VND \= 1 Credit, chỉ dùng cho phí AI; nút Nạp trên trang Ví đã có (FE/src/pages/client/WalletPage.tsx:104-110). Review Case trả bằng chuyển khoản payOS từng Case, hoàn bằng chuyển khoản (lệnh `USER_REFUND`). Không có gói Credit. | Khớp 3a hiện hành; thay cơ chế ví dùng chung trước đây |
| Thời hạn theo ngày làm việc | Expert phản hồi, Expert rà soát, User nghiệm thu: tính theo ngày làm việc, bỏ thứ Bảy, Chủ nhật và ngày lễ trong cấu hình `WorkCalendar:Holidays` của `workflow`. Hạn User bổ sung thông tin (3 ngày làm việc) và hạn quyết định khiếu nại (2 ngày làm việc) cũng theo ngày làm việc. Khung giờ trễ (số giờ khấu trừ, số giờ trễ tối đa) chỉ đếm giờ thuộc ngày làm việc: mỗi ngày làm việc tính đủ 24 giờ, bỏ trọn thứ Bảy, Chủ nhật, ngày lễ (PR \#125). Ngày lễ hiện gồm 1/1, 30/4, 1/5, 2/9, 24/11; Tết Nguyên đán, Giỗ Tổ Hùng Vương và ngày nghỉ bù ngoài phạm vi MVP (cần màn hình nhập theo năm; nhóm chốt 26/11/2026). | Khớp |
| Bàn giao trễ | Trễ trong khung giờ phạt (mặc định 24 giờ): hoàn User theo mức phạt L (cài sẵn 20%), lấy từ phần của nền tảng; nền tảng giữ max(P − L, 0)%, Expert nhận phần còn lại. Với P \= 40%, L \= 20%: User 20%, nền tảng 20%, Expert 60%. | Đổi theo đề xuất của thầy Thức 20/11/2026, PR \#94 (cách chia ở PR \#91), không còn "Expert không nhận" như họp 11/11/2026 |
| Quá hạn không bàn giao | Hết khung giờ trễ mà chưa bàn giao: Case `DELIVERY_OVERDUE`, hoàn theo mức System Admin đặt (cài sẵn 100% từ 21/11/2026, chốt vào Case lúc đặt), nền tảng giữ phần còn lại. Case đặt từ 14/11 tới trước 21/11/2026 giữ mức 50% đã chốt. | Đổi theo đề xuất của thầy Thức 20/11/2026, PR \#94 (họp 11/11/2026 là 50%) |
| Thời gian trả kết quả | Cố định 1 ngày làm việc kể từ khi Expert nhận, cho mọi Case. Expert không còn chọn; Marketplace không hiện, không lọc, không sắp xếp theo thời gian trả kết quả. | Khớp 3a; tài liệu bỏ phần Expert tự chọn (theo code `prod` e4143d48) |
| Quyết định khiếu nại | 2 ngày làm việc, gia hạn một lần thêm 2 ngày làm việc. | Tài liệu đổi từ 48 giờ (theo code `prod` e4143d48) |
| Đổi khung giá | Có hiệu lực ngay khi System Admin lưu, không báo trước; Expert có giá ngoài khung bị ẩn ngay và thấy lý do; Expert bị ẩn nhận thông báo và email (PR \#140). Chỉ phí nền tảng P% có báo trước N ngày. | Tài liệu ghi theo code `prod` e4143d48 |
| Khiếu nại được chấp thuận | System Admin chỉ chọn chấp thuận (tỷ lệ quyết định 50%, khoản hoàn thực tế max(50%, hoàn trễ), Expert 0%) hoặc bác bỏ. | Theo code: quyết định 50%; hoàn thực tế lấy max(50%, hoàn trễ) |
| Expert từ chối, quá hạn không nhận | Vẫn hoàn 100%. | Chờ thầy xác nhận (câu hỏi 1\) |
| Nghiệm thu, nhắc nhở | 1 ngày làm việc sau bàn giao; nhắc User trong ứng dụng và qua email vài giờ trước khi Case tự xác nhận (`AUTO_CONFIRMED`). | Khớp: nhóm chốt theo hệ thống (19/11/2026), 03 và 05 đã sửa theo; 3a ghi nhắc sau ngày đầu, tự xác nhận sau ngày làm việc thứ hai là cách hiểu cũ, chưa được thầy xác nhận |
| Chi trả cho Expert | Đã có: lệnh `EXPERT_PAYOUT` chờ 7 ngày kể từ quyết toán, nhân viên có 2 ngày làm việc để chuyển khoản tay tới tài khoản ngân hàng đã được duyệt của Expert, thử lại tối đa 3 lần; Expert và User khai tài khoản, nhân viên duyệt (billing/Domain/PayoutTransaction.cs:58-71; billing/Api/Controllers/BankAccountsController.cs:16; AdminBankAccountsController.cs:13). | Khớp hướng 26/11/2026 |

Các dòng trên mô tả code hiện hành; không còn dùng trạng thái chờ xác nhận của bản 11/11 làm quy định vận hành. Chi trả Expert đã có cơ chế chuyển khoản tay.

## 4\. Phần 1 – Điều kiện tham gia của Expert (Gate 1\)

Cổng 1 (Gate 1\) trả lời câu hỏi: "Người này có đủ điều kiện bắt buộc để được Shared Hub cho phép cung cấp dịch vụ Xác minh bởi chuyên gia hay không?". Vì T1–T6 có hoạt động áp dụng quy định Thuế TNDN vào dữ liệu cụ thể, hiệu chỉnh kết luận chuyên môn và đưa ra kết quả xác minh bằng xét đoán nghề nghiệp, Shared Hub áp dụng cổng điều kiện tham gia (Eligibility Gate) theo khung quy định hiện hành về dịch vụ làm thủ tục về thuế/tư vấn thuế.

Nguồn pháp lý dùng để thiết kế Gate 1: Luật Quản lý thuế 108/2025/QH15, Nghị định 252/2026/NĐ-CP và Thông tư 109/2026/TT-BTC (ban hành và có hiệu lực ngày 24/07/2026). Khi triển khai thật, cố vấn pháp lý cần xác nhận cấu trúc hợp đồng và tư cách bên cung cấp dịch vụ của Shared Hub/Expert.

> **Phân biệt bắt buộc.** Yêu cầu pháp lý (Legal Requirement) là điều kiện bắt nguồn từ khung pháp luật. Chính sách Shared Hub là điều kiện Shared Hub tự đặt để bảo đảm chất lượng. Không ghi chính sách Shared Hub thành "pháp luật yêu cầu".

| Mã | Tiêu chí Gate 1 | Loại | Ý nghĩa nghiệp vụ |
| :---- | :---- | :---- | :---- |
| EV-01 | Năng lực pháp lý / điều kiện cư trú khi áp dụng | Yêu cầu pháp lý | Expert đáp ứng điều kiện pháp lý cơ bản của người trực tiếp thực hiện dịch vụ. |
| EV-02 | Năng lực/chứng chỉ chuyên môn về thuế | Yêu cầu pháp lý | Shared Hub kiểm tra bằng chứng chuyên môn, không chỉ tin CV. |
| EV-03 | Cập nhật kiến thức chuyên môn, nghiệp vụ | Yêu cầu pháp lý | Áp dụng khi khung quy định yêu cầu. |
| EV-04 | Đạo đức nghề nghiệp | Yêu cầu pháp lý | Không thông đồng/hỗ trợ vi phạm pháp luật thuế; tuân thủ chuẩn nghề nghiệp. |
| EV-05 | Bảo mật thông tin | Yêu cầu pháp lý | Bảo mật thông tin User/người nộp thuế; chỉ dùng dữ liệu trong phạm vi dịch vụ. |
| EV-06 | Tối thiểu 05 năm kinh nghiệm Thuế – Kế toán | Chính sách Shared Hub | Mức nền do Shared Hub đặt; số năm không tự chứng minh C1–C5. |

Mức nền ≥ 5 năm được kiểm tra trước hoặc đồng thời với Gate 1 nhưng phải ghi rõ là chính sách Shared Hub. CV là thông tin tự khai, không mặc định là bằng chứng độc lập đã xác minh.

> **Tư cách cung cấp dịch vụ.** Expert là chuyên gia độc lập không đồng nghĩa tự động đủ tư cách cung cấp mọi dịch vụ. Với dịch vụ thuộc phạm vi pháp luật điều chỉnh, Shared Hub chỉ duyệt Expert sau khi các điều kiện pháp lý áp dụng đã được xác minh.

## 5\. Phần 2 – Nhiệm vụ của Expert (T1–T6)

Xác minh bởi chuyên gia là dịch vụ có quy trình chuyên môn rõ ràng. Sáu nhiệm vụ dưới đây mô tả Expert thực sự làm gì. T4 và T5 phát sinh khi cần, không bắt buộc ở mọi Case.

| Mã | Nhiệm vụ | Định nghĩa và quy tắc |
| :---- | :---- | :---- |
| T1 | Rà soát thông tin và bằng chứng | Rà soát dữ liệu đã xác nhận và bằng chứng hỗ trợ (Supporting Evidence) gắn với phiên bản nguồn rà soát (Review Source Version) về tính đầy đủ, rõ ràng, nhất quán, phù hợp. Expert không tự sửa dữ liệu User đã xác nhận. Thiếu hoặc mâu thuẫn ảnh hưởng tới rà soát → T4. Không mặc định gồm kiểm tra giả mạo (forensic). |
| T2 | Rà soát kết quả/tài liệu do AI tạo | Đánh giá nội dung chuyên môn của Review Source Version so với dữ liệu đã xác nhận, bằng chứng và phạm vi. Expert rà soát output cụ thể, không kiểm toán toàn bộ hệ thống AI. T2 chỉ áp dụng khi Case rà soát AI Draft; Case dùng tệp khách tải lên (EXTERNAL\_FILE) không có T2. Hiện chỉ giao diện ẩn T2, BE chỉ kiểm tra Expert đã cam kết, không kiểm tra từng mục. |
| T3 | Kiểm tra căn cứ và quy định áp dụng | Xác định, kiểm tra căn cứ chuyên môn và quy định Thuế TNDN phù hợp, rồi đánh giá việc áp dụng vào dữ liệu cụ thể. AI có thể hỗ trợ; Expert đưa ra nhận định cuối. |
| T4 | Yêu cầu bổ sung/làm rõ thông tin | Khi T1–T3 chưa đủ cơ sở, Expert tạo Information Request; Case → `AWAITING_USER_INFORMATION`. User bổ sung/xác nhận → Expert tiếp tục. Chỉ hỏi thông tin trong phạm vi xác minh. |
| T5 | Hiệu chỉnh kết quả/tài liệu | Khi đủ cơ sở nhưng output AI cần sửa, Expert tạo hiệu chỉnh (Expert Revision). Không thay dữ liệu User đã xác nhận, không ghi đè bản AI gốc. |
| T6 | Xác nhận kết quả rà soát | Expert dùng xét đoán nghề nghiệp để xác nhận `VERIFIED` hoặc `CANNOT_VERIFY`. AI không tự quyết kết quả cuối. |

> **Ranh giới RAG.** MVP không có RAG riêng của Expert (Expert Private RAG). Expert dùng kiến thức, kinh nghiệm nghề nghiệp và AI của Shared Hub; AI chỉ dùng kho tri thức (Knowledge Base) do Shared Hub quản trị.

## 6\. Phần 3 – Đánh giá năng lực (Gate 2\)

Cổng 2 (Gate 2\) trả lời: "Một người đã đủ điều kiện tham gia có thực sự đủ năng lực thực hiện Xác minh bởi chuyên gia về Thuế TNDN trên Shared Hub hay không?". C1–C5 là thiết kế nghiệp vụ suy ra từ T1–T6, không phải danh sách do pháp luật quy định. Đây là nguồn định nghĩa C1–C5 cho toàn bộ tài liệu.

| Mã | Năng lực | Truy từ nhiệm vụ |
| :---- | :---- | :---- |
| C1 | Kiến thức Thuế TNDN phù hợp phạm vi dịch vụ | T2, T3 |
| C2 | Rà soát và hiệu chỉnh AI Draft (AI Draft Review & Revision) | T2, T5 |
| C3 | Rà soát thông tin và bằng chứng | T1; hỗ trợ quyết định T4 |
| C4 | Phân tích và áp dụng quy định Thuế TNDN | T3, T5 |
| C5 | Xét đoán nghề nghiệp và đưa ra kết luận xác minh (Professional Judgment & Verification Conclusion) | T2 một phần, T5; trọng tâm T6 |

Gate 2 dùng đánh giá năng lực (Competency Review), không cần hệ thống thi riêng trong MVP. Đầu vào ban đầu là hồ sơ Expert (Expert Profile) \+ CV. Người đánh giá được ủy quyền (Authorized Reviewer) đối chiếu kinh nghiệm/nhiệm vụ đã khai với C1–C5. Chưa đủ cơ sở thì hồ sơ chuyển `NEED_MORE_INFORMATION` và yêu cầu Supporting Evidence; một bằng chứng có thể hỗ trợ nhiều năng lực. AI chỉ trích xuất, gợi ý đối chiếu và đánh dấu khoảng trống; Authorized Reviewer quyết định kết quả Gate 2, sau đó System Admin phê duyệt cuối (Final Approval).

1. Expert Profile \+ CV.  
2. Mức nền ≥ 5 năm.  
3. Gate 1 PASS.  
4. Đánh giá năng lực Thuế TNDN (Competency Review).  
5. Đủ cơ sở? Không → `NEED_MORE_INFORMATION` → bổ sung Supporting Evidence.  
6. Authorized Reviewer đánh giá C1–C5.  
7. PASS → System Admin phê duyệt cuối → `APPROVED_FOR_SERVICE`. FAIL → không đạt, được nộp lại sau tối thiểu 90 ngày.

> **Không tự động đạt.** Số năm kinh nghiệm, từ khóa trong CV hoặc một chứng chỉ đơn lẻ không tự động PASS Gate 2\. ≥ 5 năm là mức nền; C1–C5 mới là năng lực của dịch vụ.

## 7\. Phần 4 – Vòng đời Review Case

Review Request, thanh toán (Payment) và Review Case là ba khái niệm khác nhau. Gửi Review Request là hành động của User; ngay khi gửi, hệ thống tạo Review Case ở `AWAITING_PAYMENT` và giữ định danh này xuyên suốt đặt yêu cầu, rà soát, quyết toán và tranh chấp. Thanh toán có vòng đời riêng (Payment Transaction); trạng thái Case không thay cho trạng thái thanh toán, hoàn tiền hay quyết toán. Expert chỉ thấy và nhận Case khi User đã thanh toán hợp lệ (`PENDING_EXPERT_RESPONSE`); ACCEPT là bắt đầu rà soát.

1. User chọn Expert.  
2. Gửi Review Request → Case \= `AWAITING_PAYMENT`.  
3. User trả Shared Hub 100% giá dịch vụ bằng chuyển khoản qua payOS trong 15 phút.  
4. Thanh toán hợp lệ → `PENDING_EXPERT_RESPONSE` (Expert phản hồi trong 1 ngày làm việc).  
5. Expert ACCEPT \= bắt đầu rà soát.  
6. `IN_REVIEW` ↔ `AWAITING_USER_INFORMATION`.  
7. Bàn giao → `AWAITING_ACCEPTANCE` → `COMPLETED` / `AUTO_CONFIRMED`, hoặc REPORT\_ISSUE → `DISPUTED` → `RESOLVED`. Dừng sớm → `CANCELLED_UNPAID` / `WITHDRAWN` / `EXPERT_DECLINED` / `EXPERT_TIMEOUT` / `TERMINATED` / `DELIVERY_OVERDUE`.

Mỗi Case khóa một Review Source Version cụ thể và các điều kiện dịch vụ có hiệu lực lúc gửi Review Request (`REVIEW_REQUEST_CREATED`). User tạo phiên bản mới trong lúc Expert rà soát không thay bản đang rà soát. Thay đổi định nghĩa dịch vụ về sau không đổi phạm vi của Case cũ.

| Trạng thái | Ý nghĩa |
| :---- | :---- |
| `AWAITING_PAYMENT` → `PENDING_EXPERT_RESPONSE` | Case tạo ngay khi gửi yêu cầu; chốt giá, P%, Quy tắc bàn giao trễ, Quy tắc User không phản hồi và khóa phiên bản tài liệu. Chờ User thanh toán (15 phút), rồi chờ Expert ACCEPT (1 ngày làm việc từ lúc thanh toán); ACCEPT chuyển thẳng `IN_REVIEW`. |
| `IN_REVIEW` | Expert đang thực hiện T1–T6. Bàn giao trễ không gắn cờ; chỉ đổi tỷ lệ quyết toán theo Quy tắc bàn giao trễ đã chốt. |
| `AWAITING_USER_INFORMATION` | Expert đã tạo Information Request, chờ User phản hồi. |
| `COMPLETED` / `AUTO_CONFIRMED` | Expert đã bàn giao (`AWAITING_ACCEPTANCE`) và User ACCEPT hoặc rút khiếu nại (`COMPLETED`), hoặc hết thời hạn nghiệm thu không phản hồi (`AUTO_CONFIRMED`, trạng thái kết thúc riêng, quyết toán như `COMPLETED`). |
| `DISPUTED` → `RESOLVED` | User REPORT\_ISSUE một lần trong thời hạn nghiệm thu (1 ngày làm việc) với một trong ba mã lý do; tiền bị giữ, không tự xác nhận. System Admin chấp thuận (tỷ lệ quyết định 50%; hoàn User max(50%, tỷ lệ hoàn trễ), nền tảng giữ phần còn lại, Expert 0\) hoặc bác bỏ (quyết toán như ACCEPT, giữ hoàn trễ nếu có); Case kết thúc ở `RESOLVED`. |
| `TERMINATED` / `DELIVERY_OVERDUE` | `TERMINATED`: User không phản hồi Information Request (`USER_NON_RESPONSE`), quyết toán ngay. `DELIVERY_OVERDUE`: quá hạn bàn giao \+ số giờ trễ tối đa mà chưa bàn giao, hoàn 100% (đề xuất của thầy Thức 20/11/2026, PR \#94). Không sinh Review Result. |
| `CANCELLED_UNPAID` / `WITHDRAWN` / `EXPERT_DECLINED` / `EXPERT_TIMEOUT` | Case đóng trước khi rà soát bắt đầu: User rút khi chưa thanh toán hoặc quá 15 phút chưa thanh toán (`CANCELLED_UNPAID`, không quyết toán); User rút yêu cầu đã thanh toán (`WITHDRAWN`); Expert từ chối, hết chỗ (`EXPERT_FULL`), dịch vụ bị tạm ngưng (`SERVICE_SUSPENDED`) hoặc không phản hồi trong 1 ngày làm việc (hoàn 100% theo code hiện hành). Ngoại lệ: `EXPERT_DECLINED` với lý do `EXPERT_WITHDREW` xảy ra sau khi rà soát đã bắt đầu, khi Expert dừng rà soát trước khi bàn giao (hoàn 100%). Sau khi Expert ACCEPT, User không rút hay hủy được. Không sinh Review Result. |

Nếu User không phản hồi Information Request trước hạn, Case → `TERMINATED` với lý do `USER_NON_RESPONSE`; không dùng `CANNOT_VERIFY` để biểu diễn sự cố vận hành. Hạn phản hồi và tỷ lệ quyết toán là cấu hình theo dịch vụ (03 mục 8.3), không hard-code trong luồng.

Nếu Expert A không thể tiếp tục, không thay `expert_id` của Case A bằng Expert B. Case A dừng ở `EXPERT_TIMEOUT` (trước ACCEPT); sau ACCEPT, Expert A dừng rà soát (`EXPERT_DECLINED`, lý do `EXPERT_WITHDREW`), hoặc nếu Expert A im lặng thì Case về `DELIVERY_OVERDUE`. Mọi trường hợp User được hoàn 100%. Muốn chọn Expert B, User tạo Review Request mới (Case mới, có thể liên kết Case cũ) và Expert B tự thực hiện rà soát của mình.

> **Trạng thái Case khác kết quả rà soát.** `COMPLETED`/`TERMINATED` mô tả vòng đời Case. `VERIFIED`/`CANNOT_VERIFY` mô tả kết luận chuyên môn. Hai lớp này không gộp thành một state machine.

### 7.1 Expert Revision và Review Result

Expert Revision phải tạo phiên bản mới và giữ nguyên bản AI gốc. Nếu Expert thấy dữ liệu User đã xác nhận cần thay đổi, Expert dùng Information Request để User bổ sung/xác nhận; Expert không được âm thầm sửa dữ liệu nguồn.

| Kết quả | Điều kiện/ý nghĩa | Phiên bản |
| :---- | :---- | :---- |
| `VERIFIED` | Expert hoàn tất rà soát trong phạm vi, đủ cơ sở và không còn vấn đề chặn. | Gắn với phiên bản đã xác minh (Verified Version) cụ thể. **Chưa triển khai**, chờ nhóm quyết định (01 Flow 5 Bước 5). |
| `CANNOT_VERIFY` | Expert hoàn tất rà soát nhưng không đủ cơ sở chuyên môn để xác minh trong phạm vi. Không đồng nghĩa tài liệu chắc chắn sai hoặc Expert thất bại. | Không có Verified Version; bắt buộc lý do \+ tóm tắt rà soát (Review Summary). |

User trả tiền cho dịch vụ Xác minh bởi chuyên gia, không mua cam kết "chắc chắn VERIFIED". Vì vậy `CANNOT_VERIFY` không tự động hoàn tiền và không làm Expert mất quyền nhận payout nếu dịch vụ đã hoàn thành hợp lệ.

### 7.2 Đánh giá Expert và giám sát chất lượng

Sau khi Case kết thúc ở `COMPLETED`, `AUTO_CONFIRMED` hoặc `RESOLVED`, User đánh giá Expert một lần, 1–5 sao kèm nhận xét tùy chọn, không sửa được. Chỉ User của Case đó mới được đánh giá Expert của Case đó. Đánh giá là tín hiệu trải nghiệm/chất lượng dịch vụ; không thay Gate 2, không tự xác định năng lực và không đổi Review Result.

Shared Hub theo dõi đánh giá, số Case hoàn tất, số Case bị dừng, khiếu nại/tranh chấp và vi phạm chính sách để giám sát chất lượng Expert. Không dùng tỷ lệ `VERIFIED` làm chỉ số chất lượng, vì `CANNOT_VERIFY` có thể là một kết luận chuyên môn đúng.

## 8\. Phần 5 – Marketplace, định giá, thanh toán, hoa hồng, payout và hoàn tiền

Marketplace chỉ hiển thị Expert đủ 7 điều kiện của BR-M01: tài khoản đang hoạt động; `APPROVED_FOR_SERVICE` (PASS Gate 1, PASS Gate 2, đã phê duyệt cuối) và không bị tạm ngưng; dịch vụ đang mở; đã đặt giá hợp lệ; đã đặt Sức chứa (1–20; hết chỗ trống vẫn hiển thị nhưng không nhận yêu cầu mới); đang bật Nhận yêu cầu; dưới 6 điểm vi phạm trong 90 ngày (BR-E45). User chọn dựa trên hồ sơ đã xác minh, lĩnh vực chuyên môn, số năm kinh nghiệm, giá, đánh giá, số Case hoàn tất và khả năng nhận việc. Không công khai CV hay bằng chứng dùng nội bộ để xác minh Expert.

Danh mục dịch vụ (Service Catalog) do Shared Hub quản trị; Expert không tự tạo hay đổi phạm vi dịch vụ. Expert tự đặt Giá trong khung System Admin cấu hình (mặc định 500.000–30.000.000 VND, bước 10.000 VND); Thời gian trả kết quả cố định 1 ngày làm việc do hệ thống áp dụng cho mọi Case (Expert không chọn, khách không thấy); không có bước duyệt giá (chốt 23/10/2026), giá lưu là áp dụng ngay cho Request mới. Expert cũng đặt Sức chứa (1–20 Case đồng thời) và bật/tắt Nhận yêu cầu. MVP dùng 1 Review Request \= 1 Expert; chưa có gửi song song, ý kiến thứ hai hay tự ghép Expert.

> **Dòng tiền – bắt buộc nhất quán.** USER → SHARED HUB → EXPERT. User thanh toán 100% giá dịch vụ cho Shared Hub. Shared Hub quản lý giao dịch và quyết toán, giữ hoa hồng nền tảng và chi payout cho Expert. Không mô hình hóa User trả tiền trực tiếp cho Expert.

| Khái niệm | Đã chốt |
| :---- | :---- |
| Giá dịch vụ (Service Price) | Giá User thấy trước khi gửi Request; Expert đặt trong khung giá do Shared Hub quản trị. |
| Giá chốt (Price Snapshot) | Giá ghi thẳng vào Case lúc gửi Request; Expert đổi giá sau đó không ảnh hưởng Case cũ. |
| Hoa hồng nền tảng (Platform Commission) | P% giá dịch vụ. P do System Admin đặt cho từng dịch vụ (khung 0–50%, tạo sẵn 40% theo họp 11/11/2026; Expert nhận phần còn lại); mọi thay đổi có hiệu lực sau ít nhất N ngày (mặc định 7\) và Expert được báo trước; dịch vụ chưa có P thì Expert chưa đặt được giá. Đây là chính sách Shared Hub, không phải quy định pháp luật. |
| P% chốt (Commission Snapshot) | P ghi thẳng vào Case lúc gửi Request; System Admin đổi P sau đó không hồi tố. |
| Payout cho Expert | Bình thường \= (100 − P)% giá dịch vụ, làm tròn xuống, phần lẻ thuộc nền tảng; điều chỉnh theo ma trận quyết toán (03 mục 9). |
| Ví Credit và payOS | payOS dùng cho hai việc: nạp ví Credit (1 VND \= 1 Credit, chỉ cho phí AI, 03 mục 6.0) và trả phí từng Review Case; tiền Case được giữ ở Held Funds (Escrow HELD). Hoàn tiền cho User là chuyển khoản tay (lệnh `USER_REFUND`), không vào ví. |

Thanh toán thành công chưa có nghĩa hoa hồng/payout đã được quyết toán. Sau khi Case kết thúc, quyết toán xác định hoàn tiền, hoa hồng và payout. Giao dịch thanh toán gốc phải giữ lịch sử; hoàn tiền tạo giao dịch hoàn (Refund Transaction) liên kết với thanh toán, không xóa hay ghi đè giao dịch gốc.

| Kết quả | Hoàn tiền / payout |
| :---- | :---- |
| `COMPLETED` \+ `VERIFIED` | Không hoàn; nền tảng ghi nhận hoa hồng, Expert đủ điều kiện nhận payout. |
| `COMPLETED` \+ `CANNOT_VERIFY` | Không hoàn; Expert vẫn đủ điều kiện nhận payout nếu dịch vụ hoàn thành hợp lệ. |
| Bàn giao trễ | Hoàn User 20%, lấy từ phần của nền tảng; Expert vẫn nhận phần của mình (đề xuất của thầy Thức 20/11/2026, PR \#94). Ví dụ giá 2.000.000 VND, P \= 40%: hoàn 400.000, nền tảng 400.000, Expert 1.200.000. |
| `TERMINATED` – `USER_NON_RESPONSE` | Quyết toán ngay, không hoàn (họp 11/11/2026): Expert 60%, nền tảng 40%. Không khiếu nại được quyết định này. |
| `WITHDRAWN` | User rút yêu cầu đã thanh toán trước khi Expert ACCEPT: hoàn 100%. Sau khi Expert ACCEPT không hủy được. |
| `DELIVERY_OVERDUE` / `EXPERT_DECLINED` / `EXPERT_TIMEOUT` | `DELIVERY_OVERDUE`: hoàn 100%, Expert 0, nền tảng 0 (đề xuất của thầy Thức 20/11/2026, PR \#94). `EXPERT_DECLINED`, `EXPERT_TIMEOUT`: hoàn 100% (theo code hiện hành); Expert không nhận payout. Muốn chọn Expert khác thì tạo Review Request mới. |
| `EXPERT_DECLINED` – `SERVICE_SUSPENDED` | System Admin tạm ngưng dịch vụ của Expert khi Case đã thanh toán nhưng Expert chưa ACCEPT: hoàn 100% ngay. Case đã `IN_REVIEW` trở đi vẫn tiếp tục. |
| `EXPERT_DECLINED` – `EXPERT_WITHDREW` | Expert dừng rà soát Case đã nhận, trước khi bàn giao: hoàn 100%, Expert 0, nền tảng 0\. |
| `TERMINATED` – `SYSTEM_ERROR` | Chưa triển khai, chờ nhóm quyết định. |

Quy tắc bàn giao trễ và Quy tắc User không phản hồi được System Admin đặt theo dịch vụ, cùng với phí nền tảng, và được chốt vào Case lúc User gửi Review Request; đổi luật về sau chỉ áp dụng cho Case gửi sau.

Mọi giá trị cấu hình (tỷ lệ hoàn, hạn thanh toán, SLA, thời điểm chi trả, thời hạn khiếu nại, khung giá) được quản lý tập trung ở Configuration Catalogue (03 mục 12). Giá trị chưa chốt ghi TBD và để cấu hình, không hard-code.

Tranh chấp (Dispute) là đối tượng và quy trình riêng, không tự đổi Review Result. Ví dụ User không đồng ý `CANNOT_VERIFY` có thể khiếu nại về dịch vụ/quy trình, nhưng hệ thống không tự đổi kết luận thành `VERIFIED`. Khi User REPORT\_ISSUE trong thời hạn nghiệm thu, Case chuyển `DISPUTED`, tiền tiếp tục được giữ, và kết quả (`RESOLVE_UPHELD`: hoàn User 50% / `RESOLVE_REJECTED`: như ACCEPT) được quyết toán theo ma trận tranh chấp (03 mục 9.3); Case kết thúc ở `RESOLVED`. User được rút khiếu nại trước khi có quyết định (Case → `COMPLETED`). Quyết định `USER_NON_RESPONSE` không khiếu nại được.

## 9\. Phần 6 – Tài liệu, phiên bản, kết quả và nhật ký truy vết

Tài liệu (Document) là hồ sơ nghiệp vụ của User; phiên bản tài liệu (Document Version) là nội dung cụ thể của tài liệu tại một thời điểm. Một tài liệu có thể có nhiều phiên bản do AI sinh, do User xác nhận lại dữ liệu rồi sinh lại, do Expert hiệu chỉnh, hoặc do User tải lên (EXTERNAL\_FILE: PDF, JPEG, PNG, WebP hoặc .docx, tối đa 50 MB, không sửa được; dùng làm nguồn rà soát của Case).

Hội thoại AI không phải dữ liệu chính thức của tài liệu. AI chỉ tạo output chuyên môn từ Confirmed Input Snapshot, Template Version và tri thức RAG do Shared Hub quản lý. Một con số User nói trong chat không tự trở thành dữ liệu đã xác nhận.

| Khái niệm | Quy tắc |
| :---- | :---- |
| Confirmed Input Snapshot | Bộ dữ liệu User đã xác nhận cho một lần sinh; không tự đồng bộ từ chat. |
| Phiên bản do AI sinh | Truy được Confirmed Input Snapshot, Template Version và phiên bản tri thức/RAG đã dùng. |
| Review Source Version | Phiên bản cố định Expert rà soát trong một Case. |
| Expert Revision | Phiên bản mới do Expert tạo trong phạm vi; không ghi đè bản AI, không sửa dữ liệu User đã xác nhận. |
| Verified Version | Phiên bản gắn với kết quả `VERIFIED`; bất biến. **Chưa triển khai**, chờ nhóm quyết định. |
| Latest Version | Phiên bản mới nhất của tài liệu; có thể khác Verified Version. |

> **Mới nhất khác đã xác minh.** Ví dụ V3-E1 được `VERIFIED`, sau đó User tạo V4. Latest Version \= V4 nhưng Verified Version vẫn là V3-E1. V4 không kế thừa `VERIFIED`.

`CANNOT_VERIFY` không có Verified Version. Expert có thể đã tạo Revision trong quá trình rà soát nhưng Revision đó không tự trở thành Verified. Mọi thay đổi sau Verified Version phải tạo phiên bản mới.

Supporting Evidence dùng trong Case phải truy vết được theo bản chụp/tham chiếu tại thời điểm rà soát. User thay file về sau không được làm lịch sử Case cũ trông như Expert đã rà soát file mới.

Template và tri thức cũng phải có phiên bản và nguồn gốc. Output của AI cần truy vết được Template Version và phiên bản nguồn tri thức quan trọng đã dùng. Không cần lưu mọi prompt nội bộ để đáp ứng yêu cầu truy vết.

### 9.1 Nhật ký truy vết (Audit Trail)

Audit Trail không cần ghi mọi cú click; nó ghi các sự kiện nghiệp vụ có ý nghĩa để trả lời: ai làm gì, khi nào, trên đối tượng nào, lý do/tham chiếu nếu cần.

| Nhóm sự kiện | Ví dụ cần truy vết |
| :---- | :---- |
| Dữ liệu/tài liệu | Dữ liệu được xác nhận/thay đổi; Document Version được tạo; phiên bản cha/nguồn. |
| Expert/Request | Quyết định Gate 1, Gate 2, Final Approval; thay đổi giá của Expert và P%; Review Request được tạo/chấp nhận/từ chối/quá hạn. |
| Thanh toán/tài chính | Thanh toán thành công/thất bại; hoàn tiền; quyết toán; hoa hồng; payout. |
| Rà soát | Bắt đầu Case; Information Request/phản hồi; Expert Revision; Review Result; dừng Case. |
| Chất lượng/quản trị | Đánh giá; khiếu nại/tranh chấp; can thiệp của admin; tạm ngưng/hạn chế. |

10\. Ranh giới quản trị tri thức/RAG

Kho tri thức (Knowledge Base) do Shared Hub quản lý là nguồn tri thức cho AI/RAG. Quản trị tri thức (Knowledge Admin) chịu trách nhiệm vòng đời nguồn tri thức: thu thập, kiểm tra, duyệt, cập nhật, ngừng dùng theo quyền được phân công. Chỉ nguồn đã được duyệt mới được AI dùng để đưa ra output chuyên môn.

Tài liệu riêng do Expert tải lên không mặc định vào RAG, và MVP không triển khai Expert Private RAG. Tài liệu User tải lên cho Case là Supporting Evidence của Case, không tự trở thành kho tri thức dùng chung.

> **Nguồn gốc dữ liệu.** Document Version phải truy vết được Confirmed Input Snapshot \+ Template Version \+ phiên bản nguồn tri thức/RAG. Đây là yêu cầu nghiệp vụ để giải thích output lịch sử khi luật, mẫu hoặc tri thức thay đổi.

## 11\. Đối tượng nghiệp vụ chuẩn (Business Objects)

| Đối tượng | Vai trò |
| :---- | :---- |
| User | Người dùng AI và mua dịch vụ Xác minh bởi chuyên gia. |
| Expert | User có hồ sơ năng lực `APPROVED_FOR_SERVICE` cho dịch vụ Xác minh và không bị tạm ngưng ("Chuyên gia đang hoạt động", BR-E15). Đây là vai trò nghiệp vụ do quy trình duyệt quyết định, không phải role hệ thống; trong sơ đồ use case, Expert kế thừa User. |
| Expert Profile | Hồ sơ công khai/nội bộ của Expert. |
| Screening Run / Screening Finding | Mỗi lần nộp Gate 1 có một lượt sàng lọc (`RUNNING` / `COMPLETED` / `FAILED` / `SKIPPED`); điểm cần kiểm tra có nguồn Hệ thống hoặc AI và được Reviewer xử lý (Đã kiểm tra kèm lý do / Dùng làm yêu cầu bổ sung). |
| Expert Eligibility Application | Hồ sơ Gate 1, quản lý ở cấp Expert. |
| Expert-Service Qualification | Hồ sơ Gate 2 và Final Approval; `APPROVED_FOR_SERVICE` ghi theo từng dịch vụ. |
| Expert Service | `HUMAN_VERIFICATION` trong MVP. |
| Hội thoại AI | Ngữ cảnh AI Chat; không phải dữ liệu chính thức. |
| Confirmed Input Snapshot | Dữ liệu User đã xác nhận. |
| Template / Template Version | Cấu trúc tạo một loại tài liệu. |
| Knowledge Source / Version | Nguồn tri thức do Shared Hub quản lý, dùng cho RAG. |
| Document / Document Version | Hồ sơ và lịch sử nội dung. |
| Readiness Assessment | `READY` / `READY_WITH_WARNINGS` / `NOT_READY`; không phải phê duyệt chuyên môn. |
| Review Request | Hành động chọn một Expert; khi gửi sẽ tạo Review Case ở `AWAITING_PAYMENT`. |
| Payment | Giao dịch User → Shared Hub (chuyển khoản qua payOS cho từng Case). |
| Review Case | Một lần thực hiện dịch vụ Xác minh bởi chuyên gia. |
| Information Request | Yêu cầu bổ sung/làm rõ trong Case. |
| Review Result | `VERIFIED` hoặc `CANNOT_VERIFY`. |
| Settlement | Quyết toán hoàn tiền/hoa hồng/payout. |
| Refund Transaction | Shared Hub → User (lệnh `USER_REFUND`, nhân viên chuyển khoản tay tới tài khoản ngân hàng đã duyệt của User) khi đủ điều kiện. |
| Expert Payout | Shared Hub → Expert khi đủ điều kiện. |
| Rating/Feedback | Đánh giá sau `COMPLETED`, `AUTO_CONFIRMED` hoặc `RESOLVED`; tín hiệu chất lượng. |
| Audit Event | Dấu vết sự kiện nghiệp vụ quan trọng. |
| Service Offering | Giá Expert đặt cho một cặp Expert–Service; áp dụng ngay, không cần duyệt; mỗi lần đổi được lưu lịch sử. |
| Platform Fee | P% do System Admin đặt cho từng dịch vụ; mỗi lần đặt được lưu lịch sử. |
| Dispute | Khiếu nại của User sau bàn giao; tiền giữ tới khi có quyết định; không tự đổi Review Result. |

12\. Quy tắc nghiệp vụ

Danh mục quy tắc nghiệp vụ duy nhất nằm ở file 02; file 00 không giữ bộ mã riêng. Các quy tắc nền tảng xuyên suốt (BR-G01–BR-G04) và bảng ánh xạ mã cũ BR-01–BR-18 của file này sang mã trong 02 nằm ở 02 mục 7\.

## 13\. Giá trị chính sách

Mọi giá trị cụ thể (thời hạn, tỷ lệ, khung giá, số lần) chỉ được quản lý ở Configuration Catalogue (03 mục 12). Các file khác có thể ghi giá trị khởi tạo để dễ đọc, nhưng phải khớp với 03 mục 12; khi đổi giá trị thì sửa 03 mục 12 trước.

Những nguyên tắc đã chốt, không phụ thuộc giá trị cụ thể:

- Thời hạn cấu hình được theo dịch vụ; hành vi khi hết hạn đã phân biệt theo từng đối tượng (04).  
- Shared Hub quản trị khung giá và P%; Expert tự đặt giá trong khung; giá, P% và các quy tắc trễ hạn/không phản hồi được chốt vào Case lúc gửi Request.  
- Không tự hoàn tiền vì `CANNOT_VERIFY`; quyết toán theo lý do và ma trận ở 03 mục 9\.  
- `VERIFIED` và `CANNOT_VERIFY` hoàn thành hợp lệ đều đủ điều kiện nhận payout.  
- CV không tự chứng minh điều kiện hay năng lực; Reviewer quyết định dựa trên bằng chứng.  
- MVP áp dụng Gate 1 theo compliance-by-design; cần pháp chế xác nhận cấu trúc hợp đồng trước production.

## 14\. Trạng thái đóng băng và bước tiếp theo

> **Tài liệu nền tảng nghiệp vụ.** Sáu phần ở mục 4–9 đã đóng ở mức logic nghiệp vụ. Các giá trị còn TBD được tách riêng và không đổi luồng cốt lõi. Mọi diagram/SRS/ERD phải truy về tài liệu này; thay đổi nghiệp vụ phải ghi vào Lịch sử thay đổi thay vì sửa ngầm.

Thứ tự tài liệu tiếp theo: Context Diagram → Business Flow/Activity Diagram → State Model cho từng đối tượng → Use Case Model/Specification → SRS (BR/FR/NFR) → ERD/Data Model → Database Schema → API/UI/Implementation. Không nhảy thẳng từ nghiệp vụ sang database vì sẽ mất truy vết.

## 15\. Nguồn và căn cứ

**Nguồn nội bộ dự án:** Shared Hub Business Baseline V1.3; Capstone.docx; BusinessFlow\_StateModel.docx; Shared-Hub-AI-FinanceTax\_VN.docx (bản cũ); các quyết định nhóm đã chốt; bản "Luồng nghiệp vụ – cập nhật theo hệ thống" của Trí (01/11/2026). Đồng bộ với file 01–05 ngày 03/11/2026.

**Nguồn pháp lý dùng cho Gate 1:**

- Luật Quản lý thuế số 108/2025/QH15 – khung quy định hiện hành để phân tích phạm vi dịch vụ thuế.  
- Nghị định số 252/2026/NĐ-CP – hướng dẫn điều kiện liên quan người tham gia kinh doanh dịch vụ làm thủ tục về thuế.  
- Thông tư số 109/2026/TT-BTC của Bộ Tài chính – "Quy định quản lý hoạt động kinh doanh dịch vụ làm thủ tục về thuế", ban hành và có hiệu lực ngày 24/07/2026; Công báo số 469 ngày 13/08/2026.  
- Công báo điện tử Chính phủ: [https\://congbao.chinhphu.vn/van-ban/thong-tu-so-109-2026-tt-btc-470212.htm](https://congbao.chinhphu.vn/van-ban/thong-tu-so-109-2026-tt-btc-470212.htm)

> **Lưu ý.** Tài liệu này là Business Baseline cho Capstone, không phải ý kiến tư vấn pháp lý. Trước production cần xác nhận phân loại pháp lý, hợp đồng và tư cách bên cung cấp dịch vụ.

## Lịch sử thay đổi

| Ngày | Người sửa | Thay đổi |
| :---- | :---- | :---- |
| 06/12/2026 | Codex (theo yêu cầu người dùng) | Đồng bộ prod 827d0b31: quyền tải tệp theo vai trò/trạng thái; bật/tắt mẫu; chặn duyệt khi chưa bóc tách; Collection AI; giao diện hoàn/chi trả; cập nhật và thêm kịch bản, chưa chạy thực nghiệm. |
| 05/12/2026 | Codex (theo yêu cầu cập nhật theo code) | Đồng bộ origin/prod 85d94511: thanh toán/hoàn riêng Case, chính sách hồ sơ theo thời điểm xử lý, đủ nhánh hoàn trễ, vòng đời tri thức, AI billing, cấu hình và test case; không xác nhận triển khai thực tế. |
| 23/10/2026 | Phạm Lê Hoàng Phúc | Phí nền tảng 20% ghi cứng đổi thành P% do System Admin đặt theo dịch vụ, chốt vào Case (BR-09, mục 8). |
| 30/10/2026 | Phạm Lê Hoàng Phúc | Sửa các đoạn về Expert, Marketplace và định giá thuộc Flow 1 theo các kế hoạch trong `docs/plans/`. |
| 01/11/2026 | Phạm Lê Hoàng Phúc | Sửa vòng đời Review Case, thanh toán và hoàn tiền theo thứ tự thanh toán mới (thầy Thức, 24/10/2026). Thanh toán Review Case chốt theo code: trả từ ví Credit (nạp ví qua payOS), hoàn tiền về ví. |
| 01/11/2026 | Huỳnh Quang Trí | Bản Trí gửi: Flow 5 và quy tắc liên quan sửa theo hệ thống đã triển khai; tên trạng thái theo code (`EXPERT_DECLINED`, `EXPERT_TIMEOUT`, `DELIVERY_OVERDUE`, `AUTO_CONFIRMED`). Bản 2: thêm `WITHDRAWN`, giới hạn 72 giờ cho mỗi lần hỏi thêm thay cho bộ đếm 144 giờ, email nhắc tranh chấp quá hạn. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Chuẩn hóa định dạng chung cho 6 file; sửa lỗi chữ do thay từ tự động; Review Request tạo Case ở `AWAITING_PAYMENT`; thêm `WITHDRAWN` vào danh sách dừng sớm; đánh giá sau `COMPLETED`/`AUTO_CONFIRMED`/`RESOLVED`; ghi rõ Verified Version chưa triển khai; BR-10 bỏ Policy Version theo Phụ lục B.1 của Trí. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bỏ nội dung lặp: mục 12 (BR-01–BR-18) chuyển sang 02 mục 7; mục 13 thay bảng giá trị bằng link sang 03 mục 12\. File 00 là nguồn duy nhất của định nghĩa T1–T6 và C1–C5. |
| 03/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Quyết định nhóm: Expert được dừng rà soát Case đã nhận (EXPERT\_DECLINED, lý do EXPERT\_WITHDREW, hoàn 100%) – mục 7, 8\. |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Sửa theo họp với thầy Thức 11/11/2026 (00 mục 3a): phạm vi kỳ 2026 theo Thông tư 89; P mặc định 40%; thời hạn theo ngày làm việc; nghiệm thu 1 ngày làm việc; hoàn 50% một mức; User không phản hồi không được hoàn. |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 3a: không làm phụ lục 03-3A (nhóm chốt). |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Nhóm chốt: dùng AI miễn phí, không trừ Credit; User chỉ trả tiền khi thuê chuyên gia. Các quy tắc tính Credit cho AI không áp dụng. |
| 15/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Thêm mục 3b: đối chiếu quyết định 11/11/2026 với hệ thống; ghi ba điểm còn lệch (bàn giao trễ, quá hạn không bàn giao, ngày làm việc). |
| 18/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 3b: đối chiếu lại với nhánh `prod`; bàn giao trễ, quá hạn không bàn giao, ngày làm việc và lịch sử phí nền tảng đã khớp; ghi điểm lệch nhẹ về nghiệm thu. |
| 18/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bỏ khấu trừ thuế TNCN khi chi trả cho Expert (mục 3a, 3b, 8): Expert nhận đủ (100 − P)%. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 3b: đối chiếu lại `prod` và `feature/admin-knowledge-console`; nghiệm thu chốt theo hệ thống (1 ngày làm việc, nhắc vài giờ trước hạn), bỏ ghi chú lệch nhẹ; 03 và 05 đã sửa cùng ngày. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bổ sung 3a, sửa 3b và mục 8: ví Credit dùng chung cho phí chuyên gia và phí AI khi bật cờ; payOS chỉ để nạp ví, 1 VND \= 1 Credit, không có gói Credit (nhóm chốt 19/11/2026). |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 3 và 7: nghiệm thu nhắc trước hạn; tranh chấp chỉ chấp thuận hoặc bác bỏ, ba mã lý do (khớp 03 mục 9.3, 10). |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bỏ 10 lượt AI miễn phí khi bật cờ tính phí AI (nhóm chốt 19/11/2026): trừ Credit ngay từ lần đầu. Mục 3a bổ sung và 3b: tên nhánh cờ AI đổi thành `feature/ai-flow1-integration`. |
| 20/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 3a bổ sung: ghi chú cấu hình lượt AI miễn phí còn trong code (mặc định tắt, Vương giữ để bật/tắt). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 3b và 9: bàn giao trễ đổi theo quy tắc 20/11/2026 (PR \#91): khoản hoàn lấy từ phần của nền tảng, Expert vẫn nhận phần của mình; ghi chú ở 3a. |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 3a, 3b và 9: theo đề xuất của thầy Thức 20/11/2026, PR \#94, bàn giao trễ hoàn User 20% từ phần của nền tảng (User 20 / nền tảng 20 / Expert 60), quá hạn không bàn giao hoàn 100%. |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục Marketplace: thêm điều kiện thứ 7, dưới 6 điểm vi phạm trong 90 ngày (đề xuất của thầy Thức 20/11/2026, PR \#93). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 3a, 3b, 8, 11: theo code `prod` e4143d48 (Trí đối chiếu): đã chốt các câu hỏi lại thầy; User bổ sung 3 ngày làm việc; quyết định khiếu nại 2 ngày làm việc; Thời gian trả kết quả cố định 1 ngày làm việc; đổi khung giá có hiệu lực ngay. |
| 25/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 24/11 và PR \#109, theo code `prod` 0b66dddf: mục 3 ghi hiện trạng Readiness; mục 5 T2 không áp dụng cho tệp khách tải lên; mục 9 thêm Document Version do User tải lên (PR \#103). |
| 25/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo code `prod` 073e6afa (PR \#118): mục 3, giao diện hiện kết quả Readiness. |
| 26/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 26/11 (phần còn lại), theo code `prod` ac8d93a1: mục 3b khung giờ trễ chỉ đếm giờ ngày làm việc (PR \#125), ngày lễ không gồm Tết, Giỗ Tổ (nhóm chốt 26/11); nạp ví giao diện chưa nối; hướng chi trả cho Expert. |
| 27/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 27/11, theo code `prod` dc4e6ac5: đổi khung giá có thông báo và email cho Expert bị ẩn (PR \#140). |
| 27/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Nhóm chốt phạm vi kỳ (Phúc, Vương): hỏi đáp AI nhận mọi kỳ có căn cứ trong kho; soạn hồ sơ chỉ tạo đúng kỳ của mẫu mới nhất. |
| 04/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Bản `-Tri`: đối chiếu code `prod` 5f645134, theo mục **Thay đổi ngày 04/12/2026**. |
| 05/12/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Gộp bản `-Tri` của Huỳnh Quang Trí (04/12/2026) vào bản chuẩn; bỏ dấu đánh dấu chỗ sửa và ghi chú đầu file của bản `-Tri`. |

Thay đổi ngày 04/12/2026

Bản trước: Drive 27/11/2026 (theo code `prod` dc4e6ac5). Bản này: đối chiếu code `prod` 5f645134. Mục 3a giữ nguyên vì là biên bản quyết định; thay đổi ghi ở đoạn **Bổ sung 04/12/2026**.

| \# | Mục | Cũ → Mới | Căn cứ |
| :---- | :---- | :---- | :---- |
| 1 | 2 (bước 7), 7 (bước 3), bảng thuật ngữ Payment / Refund / Ví | Trả từ ví, hoàn vào ví → chuyển khoản payOS từng Case, hoàn bằng chuyển khoản tay | CreateCasePayment.cs:8-14; RefundEscrow.cs:9-42 |
| 2 | 3a (thêm đoạn Bổ sung 04/12/2026) | Ghi các quyết định và hiện trạng mới: ví chỉ cho AI, chuyển khoản tay, cờ AI qua API, tách tài khoản, cào hằng tuần, ngừng sử dụng có lý do và xóa mềm | Quyết định 04/12; code dẫn trong đoạn |
| 3 | 3b (AI, Ví, Chi trả cho Expert, câu kết) | "cờ chưa gộp", "nút Mua đang khóa", "chi trả chưa làm" → đã có | AdminAiBillingController.cs; WalletPage.tsx:104-110; PayoutTransaction.cs:58-71 |

Lưu trữ biên bản và các bổ sung trước bản 05/12/2026 (không dùng làm quy định hiện hành)

Các nội dung dưới đây được giữ nguyên để truy vết, gồm cả giá trị đã thay thế. Quy định hiện hành xem mục 3a và chính sách tương ứng.

Nguồn: tin nhắn chat và ghi âm buổi họp 11/11/2026 (15:18–16:03). Các mục dưới đây thay cho giá trị cũ trong 01–05; chỗ ghi **(cần xác nhận)** là cách nhóm hiểu, chưa được thầy xác nhận lại.

| Chủ đề | Quyết định |
| :---- | :---- |
| Phạm vi kỳ tính thuế | Làm quyết toán **kỳ tính thuế 2026** (hạn nộp ngày cuối tháng thứ 3 năm 2027), mẫu tờ khai và phụ lục theo **Thông tư 89/2026/TT-BTC**. Mẫu và phụ lục theo thông tư quản lý thuế; kiến thức tính thuế theo luật và thông tư thuế TNDN. Kỳ 2025 (mẫu Thông tư 80/2021) không làm hồ sơ. Hỏi đáp AI nhận mọi kỳ: kho có văn bản đã duyệt còn hiệu lực cho kỳ đó thì trả lời, không có thì gợi ý gửi Chuyên gia. Soạn hồ sơ: mẫu thuộc kỳ nào thì chỉ tạo cho kỳ đó, luôn dùng mẫu mới nhất (hiện chỉ có mẫu kỳ 2026); nhóm chốt 27/11/2026. |
| Phụ lục tờ khai 03/TNDN | 03-2, 03-5, 03-8; Thông tư 89 đã bỏ 03-1A, 03-1C (kết quả kinh doanh lấy từ báo cáo tài chính, chỉ tiêu A1). **Không làm 03-3A** (nhóm chốt 11/11/2026): các ưu đãi DN vừa và nhỏ hay gặp (thuế suất 15%, 17%; miễn thuế doanh thu ≤ 1 tỷ; giảm 30% Nghị quyết 43\) khai trực tiếp trên tờ khai; DN có ưu đãi dự án đầu tư thì AI báo ngoài phạm vi, gợi ý gửi chuyên gia. |
| Gate 2 | **Giữ**. Chấm theo C1–C5 dựa trên CV; duyệt theo năng lực chuyên môn và kinh nghiệm (thầy: "ok, nội dung chấm điểm này"). |
| Phí nền tảng | **P mặc định 40%**, Expert nhận 60%. |
| Cách tính thời hạn | Theo **ngày làm việc**; thứ Bảy, Chủ nhật, ngày lễ không tính, hạn rơi vào ngày nghỉ thì dời sang ngày làm việc tiếp theo. |
| Expert phản hồi | Trong **1 ngày làm việc** kể từ khi User thanh toán, Expert phải phản hồi (ACCEPT hoặc DECLINE); yêu cầu bổ sung thông tin cũng phải gửi trong ngày làm việc đầu tiên. |
| Thời gian trả kết quả | Rà soát tài liệu thuế TNDN: **1 ngày làm việc**. Xác minh câu trả lời của AI: **8 giờ làm việc** (chỉ áp dụng nếu nhóm làm dịch vụ này; MVP hiện chưa có). |
| User bổ sung thông tin | Giữ 72 giờ (thầy nói không dài) **(cần xác nhận)**. Hệ thống hiện tính 3 ngày làm việc, xem mục 3b. |
| Nghiệm thu, khiếu nại | **1 ngày làm việc** sau khi bàn giao. Hết ngày đầu chưa thao tác thì gửi email nhắc một lần; hết ngày làm việc thứ hai thì tự xác nhận (AUTO\_CONFIRMED) **(cách tự đóng cần xác nhận)**. |
| Hoàn tiền khi có sự cố | **Một mức duy nhất: hoàn User 50%**, 50% còn lại là chi phí vận hành nền tảng, Expert không nhận. Áp dụng cho bàn giao trễ, quá hạn không bàn giao và khiếu nại được chấp thuận. Thay các bậc trễ cũ (24 giờ / 30% / 72 giờ). Bàn giao trễ và quá hạn không bàn giao đã đổi theo đề xuất của thầy Thức 20/11/2026, PR \#94, xem mục 3b. |
| User không bổ sung thông tin | **Không hoàn**: nền tảng giữ 40%, Expert nhận 60%. |
| Phí dùng AI | **Miễn phí** (nhóm chốt 11/11/2026): hỏi đáp AI, soạn, tạo lại và xuất bản nháp không trừ Credit và **không giới hạn số lần**. User **chỉ trả tiền khi thuê chuyên gia**; ví Credit (nạp qua payOS) chỉ dùng để trả phí chuyên gia. Không có gói premium, gói tháng (thầy Thức). **Bổ sung 19/11/2026:** xem đoạn dưới bảng. |

**Đã chốt các câu còn hỏi lại thầy:** (1) hoàn 100% khi Expert từ chối hoặc hết hạn không nhận (nhóm chốt 17/11/2026), khi User rút trước khi Expert nhận (nhóm chốt 01/11/2026) và khi Expert đã nhận rồi dừng rà soát (thầy 20/11/2026); (2) khiếu nại được chấp thuận hoàn cố định 50% (nhóm chốt 17/11/2026), System Admin chỉ chọn chấp thuận hoặc bác bỏ. Hệ thống làm đúng các quyết định này (`ReviewCase.Outcome`).

**Bổ sung 19/11/2026 (nhóm chốt, theo yêu cầu của thầy về cờ AI):** ví Credit **dùng chung** cho phí thuê chuyên gia và phí AI. payOS chỉ dùng để nạp ví (1 VND \= 1 Credit, số tiền tự chọn), không trả trực tiếp phí Case hay phí AI. AI vẫn miễn phí mặc định; System Admin bật được cờ tính phí AI: trừ ví ngay từ lần đầu, không có lượt miễn phí (1.000 Credit mỗi câu hỏi, 2.000 Credit mỗi lần tạo bản nháp). Code còn giữ cấu hình lượt miễn phí để bật khi cần (`AiBilling:FreeQuotaEnabled`, mặc định tắt; `InitialFreeQuota`, mặc định 10): chỉ áp dụng cho câu hỏi chat, không áp dụng cho tạo bản nháp, tính trên cả đời tài khoản, không reset; số lượt ghi cho User ở lần chat đầu, đổi cấu hình sau đó không ảnh hưởng User cũ. Chỉ đổi được qua cấu hình triển khai, không có API hay giao diện. Triển khai đúng chính sách: `Enabled=true`, `FreeQuotaEnabled=false`. Chi tiết: 03 mục 6.0.

**Bổ sung 04/12/2026 (theo code `prod` 5f645134 và quyết định nhóm 04/12/2026), thay các điểm tương ứng ở trên:** (1) Phí thuê chuyên gia trả bằng chuyển khoản qua payOS cho từng Case, không qua ví; ví Credit chỉ còn dùng cho phí AI khi bật cờ (billing/Application/Common/TopupCrediting.cs:43-52). (2) Hoàn tiền cho User và chi trả cho Expert là chuyển khoản tay: hệ thống tạo lệnh `USER_REFUND` / `EXPERT_PAYOUT` trong hàng chờ, nhân viên chuyển bằng ứng dụng ngân hàng tới tài khoản đã duyệt (billing/Domain/PayoutTransaction.cs:58-71,144). (3) Cờ tính phí AI, giá và lượt miễn phí do System Admin chỉnh qua `/api/v1/admin/ai-billing`, có hiệu lực ngay (workflow/Api/Controllers/AdminAiBillingController.cs:12-13); câu hỏi chỉ bị trừ khi có câu trả lời (`ANSWERED`). CHƯA XÁC MINH: nhóm chưa chốt lại việc tính phí bản nháp NOT\_READY và có dùng lượt miễn phí hay không. (4) Tài khoản khách và tài khoản chuyên gia tách riêng (đã xác nhận với thầy). (5) Cào văn bản hằng tuần, thứ Hai 02:00, theo thầy Thức. (6) Ngừng sử dụng văn bản tri thức bắt buộc lý do; xóa văn bản là xóa mềm (chờ code, Thịnh).