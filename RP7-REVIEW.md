# RP7 Shared Hub

[Report 7](https://docs.google.com/document/d/1pOKHLBmvgzJ2Iz694iUfXSupXCeze9knrCL_UBWcMl0/edit) · [Workbook Report 5](https://docs.google.com/spreadsheets/d/1EeI8vbf3pD5wcE8e6cCsqPCO1RFeZNLJ_j81D72VyNI/edit) · [13 ca Pending](#ca-pending)

## 1. Kết quả rà ngày 28/12/2026

- **Bố cục RP7.** Đối chiếu trực tiếp trong Google Docs. Có 407 dòng mục lục, 164 dòng List of Figures và 86 dòng List of Tables. Cả 657 dòng có chấm dẫn và số trang. Tệp RP7 chưa thay đổi kể từ 14:13 ngày 27/12 (ICT) tại thời điểm rà bố cục. Số trang thực tế đã đối chiếu trên bản xuất của lượt chỉnh bố cục trước.
- **Kiểm thử.** Đối chiếu cột Final result của workbook. Có 98 Passed, 1 Failed và 13 Pending trên 112 ca. Tỷ lệ đạt toàn bộ là 87,5%. Trong 99 ca đã chạy, 98 ca đạt (99,0%). Sáu ca mới đạt so với mốc 92/1/19 là TC-F06-02, TC-F10-02, TC-F15-05, TC-F15-06, TC-F15-07 và TC-F17-03. Mười kịch bản staging vẫn Pending, ngoài tổng 112 ca.
- **Log local.** Đã đọc lại các TRX có sẵn. Ingestion 12/12, Billing 4/4 ở bộ kiểm thử trước, Billing 4/4 ở bộ bổ sung và Export 17/17. Các log này là bằng chứng thành phần cho từng hành vi, còn 13 ca bên dưới vẫn theo trạng thái workbook.
- **Schema.** Đã lập [danh sách 108 migration theo dịch vụ](.tmp/rp7-handover-qa/migration-source-baseline.json) tại `ff2d08a3`. Chờ leader cung cấp lịch sử migration đã áp dụng để đối chiếu.
- **Fixture QA.** Đã chuẩn bị và đọc lại [DOCX giả gồm hai Điều](.tmp/rp7-handover-qa/TC-WF02-E2E-synthetic.docx) và [danh sách 100 tài khoản giả cho kế hoạch tải cô lập](.tmp/rp7-handover-qa/TC-NFR-001-fixture-plan.json). Chạy E2E còn cần AI/index và tài khoản QA. Chạy tải còn cần cấu hình tương đương bản bàn giao, danh sách API và dữ liệu đã seed.

## 2. Chờ bạn hoặc người phụ trách hồ sơ

- [ ] **I.11 và Bảng 1.11 · Quyết định BM03**

  **Leader hoặc người phụ trách hồ sơ** · Đã nhận [BM03](https://docs.google.com/document/d/1QBvKw0phc7tZqwRM6Fqk1qOTJCLPsifVdrqrEl069Yg/edit) của FA26SE301, phiên bản 1.0 ngày 08/11/2026, có 5 đề xuất. Mục 3 *Decision at Review 2* còn trống ở cả 5 dòng. Cần bổ sung quyết định Accepted / Adjusted / Rejected từng đề xuất hoặc gửi biên bản Review 2 có các quyết định tương ứng. Nếu có thay đổi sau Review 2, gửi thêm người duyệt, ngày và BR/TC bị ảnh hưởng.

- [ ] **VIII.9.1 và Bảng 8.5 · Nghiệm thu doanh nghiệp**

  **Bạn hoặc người phụ trách nghiệm thu** · Gửi bản scan hoặc link hồ sơ xác nhận quy trình có kết luận, ngày, số văn bản và chữ ký. Gửi biên bản nghiệm thu sản phẩm đã ký, ghi rõ phiên bản và phạm vi.

- [ ] **VIII.9.2 và Bảng 8.6 · Phản hồi hội đồng**

  **Bạn hoặc thư ký hội đồng** · Gửi biên bản hội đồng có ngày, quyết định cuối và bảng phản hồi từng nhận xét, gồm vị trí đã sửa và xác nhận đóng.

- [ ] **II.5 và Bảng 2.8 · Hồ sơ dự án**

  **Bạn hoặc thư ký nhóm** · Gửi link biên bản họp đúng bản bàn giao và xác nhận người nhận mở được cả biên bản lẫn [Weekly Report](https://docs.google.com/spreadsheets/d/12iO9IHqF1zFl-d2RdG_wwjIdA8FTf2ajvdge5zxv5Sk/edit).

- [ ] **References · Duyệt tài liệu học thuật**

  **Bạn hoặc giảng viên** · Gửi phản hồi hoặc bản duyệt của giảng viên cho tài liệu tham khảo [1]–[3].

## 3. Chờ leader, QA hoặc người phụ trách nghiên cứu

- [ ] **VI.4 và Bảng 6.8 · Kiểm thử còn chờ**

  **Nhóm QA** · Chạy hoặc thu thập bằng chứng cho [13 ca Pending](#ca-pending). Với chuyển trạng thái bị cấm, lưu log từ chối và trạng thái sau thao tác. [Workbook Report 5](https://docs.google.com/spreadsheets/d/1EeI8vbf3pD5wcE8e6cCsqPCO1RFeZNLJ_j81D72VyNI/edit).

- [ ] **VI.5.4 · Kiểm thử staging**

  **Leader hoặc phụ trách QA** · Xác nhận nhóm chỉ có production và thống nhất nơi chạy 10 kịch bản DS-01a–DS-05b. Có thể dùng local cô lập nếu đáp ứng tích hợp của từng ca. Cần bảng kết quả có build, vai trò, môi trường thực tế, ngày chạy và người xác nhận.

- [ ] **VI.5.5 và Bảng 6.5 · CI và sổ lỗi**

  **Leader hoặc phụ trách CI** · Gửi Playwright HTML/JSON report có tên và lý do của 11 ca skip, hoặc link lượt chạy có artifact. Gửi sổ lỗi có mã, mức độ, trạng thái Found/Fixed/Open và bằng chứng tái hiện hoặc retest BR-C10, BR-C14.

- [ ] **VII.1 và Bảng 7.1, 7.4 · Bản chạy production**

  **Leader triển khai** · Gửi bản xuất inventory production có SHA/image digest từng dịch vụ, ngày triển khai, cấu hình đã ẩn bí mật và log readiness. [CD](https://github.com/meimeimoimoi/Caps-Shared_Hub/actions/runs/51730555256)

- [ ] **V.3.16 và Bảng 5.15 · API và timeout**

  **Leader backend và nhóm QA** · Gửi bản xuất OpenAPI theo phiên bản bàn giao nếu các endpoint nhạy cảm còn ghi theo nhóm. Gửi cấu hình timeout hiệu lực theo tầng, log lần thử timeout và bằng chứng xử lý yêu cầu gửi lặp.

- [ ] **V.2.1–2.2 và Bảng 5.6 · Schema**

  **Leader triển khai** · Đã thống kê file migration trong repo theo dịch vụ: Auth 14, Billing 11, Expert 34, Ingestion 5, Notification 2 và Workflow 42. Còn cần bản xuất lịch sử migration đã áp dụng và đối chiếu schema môi trường bàn giao, kèm SHA hoặc image digest. Có thể ẩn thông tin kết nối.

- [ ] **VII.2 · Xác minh cài đặt và luồng trả phí**

  **Leader triển khai và phụ trách QA** · Gửi log gateway/backend ngày 23/12 có mốc giờ và thông tin nguyên nhân sự cố. Gửi biên bản cài trên máy sạch (OS, phiên bản, migration, readiness, phân quyền) và kết quả Review Case trả phí kèm đối soát thanh toán/quyết toán.

- [ ] **VII.4.4 và Bảng 7.6 · Khôi phục và crawl**

  **Leader vận hành** · Đã có log drill local cho DB và tệp giả lập. Còn cần biên bản phục hồi cặp DB/kho tệp cùng mốc trên môi trường bàn giao, lịch crawl có hiệu lực và log scheduler/worker kèm kết quả lập chỉ mục. [Log drill local](.tmp/fix05c-tooling/gateway-restore-evidence.json).

- [ ] **IV.6 và VI.5.6 · Xác nhận đánh giá AI**

  **Người phụ trách nghiên cứu và giảng viên** · Gửi đáp án tham chiếu đã được giảng viên xác nhận và báo cáo chạy lại TC-NFR-033 trên bản bàn giao, gồm SHA, môi trường, bộ câu hỏi, cách chấm và kết quả từng câu. Workbook vẫn ghi Failed cho lần đã ghi nhận.

- [ ] **IV.4 và Bảng 4.2, 4.4 · Tái lập thí nghiệm 38 câu**

  **Người phụ trách nghiên cứu** · Gửi thư mục kết quả chạy 38 câu, gồm phiên bản Ollama, bộ câu hỏi, kho nguồn, tham số, lệnh chạy, kết quả từng câu, người chấm, quy tắc xử lý bất đồng và cách tách dữ liệu điều chỉnh khỏi dữ liệu đánh giá.

- [ ] **II.2.3 và Bảng 2.2–2.4 · Coverage, rủi ro và đào tạo**

  **Leader hoặc người phụ trách từng hạng mục** · Gửi báo cáo coverage của bản bàn giao có SHA, phạm vi assembly và số đo để đối chiếu 60%. Gửi danh sách người phụ trách, hạn và bằng chứng xử lý rủi ro, cùng biên bản hoặc log đào tạo/bàn giao.

<a id="ca-pending"></a>

## 4. Thứ tự xử lý 13 ca Pending

Chỉ đọc dữ liệu QA có sẵn trên production. Dùng local cô lập với dữ liệu giả cho kiểm thử tải, đồng thời và giao dịch.

### Đối chiếu production ngay khi có dữ liệu

- [ ] **TC-F18-02**

  **Bạn hoặc nhóm QA** · API production xác nhận hai hồ sơ Client QA có bản gốc AI_DRAFT và lần lượt 4, 2 trường thay đổi trong bản Expert. Màn hình không tải được mẫu, chưa xác nhận hiển thị bản so sánh. [Ảnh production](.tmp/rp7-production-evidence/TC-F18-02-template-blocked.jpg). Cần gửi link Case QA có bản AI và bản Expert khác nhau với mẫu tải được, hoặc xác nhận sau khi sửa file/quyền truy cập mẫu.

- [ ] **TC-F17-02**

  **Leader Billing** · Production đã khớp số lượng và tổng tiền theo trạng thái cho 7 khoản ký quỹ và 7 lệnh chuyển. Để chốt tổng dòng tiền theo tháng, cần bản xuất chi tiết Settlement của Billing có ngày quyết toán, phần Expert, phí nền tảng và tiền hoàn, cùng kỳ giờ Việt Nam với dashboard.

- [ ] **TC-F13-04**

  **Leader Billing hoặc nhóm QA** · Billing production có 2 lệnh hoàn phí có sẵn. Chưa đối chiếu được lệnh nào với QR đã hết hạn và sự kiện PayOS đến muộn của cùng Case. Test Workflow local xác nhận CASE_DEADLINE_PASSED và gọi hoàn tiền một lần. Cần mã Case QA, log PayOS có thời điểm nhận tiền, trạng thái CANCELLED_UNPAID và mã USER_REFUND tương ứng để đối chiếu ledger. [Log chỉ đọc](.tmp/rp7-production-evidence/TC-F13-04-TC-F15-04-readonly.md).

- [ ] **TC-F15-04**

  **Leader Billing hoặc nhóm QA** · Billing production cho thấy một lệnh chi được phép chuyển đúng 7 ngày sau mốc tạo (17:53 ngày 06/12 đến 17:53 ngày 13/12/2026). Hai lệnh hoàn phí có cùng mốc tạo và được phép chuyển (20:36 ngày 13/12/2026). Test Billing local xác nhận chặn trước 7 ngày và tính hạn 2 ngày làm việc. Cần mã lệnh QA, mốc quyết toán và hạn chuyển thực tế, cùng lịch sử từ chối trước mốc giữ. [Log chỉ đọc](.tmp/rp7-production-evidence/TC-F13-04-TC-F15-04-readonly.md).

### Chốt tiêu chí và chuẩn bị chạy local

- [ ] **TC-F06-03**

  **Phụ trách nghiệp vụ Ingestion** · Production nhận DOCX QA trống, giữ PENDING, có LastError và hiện Lỗi bóc tách. [Ảnh production](.tmp/rp7-production-evidence/TC-F06-03-parse-error.jpg). Trên local, ca không có ContentJson bị từ chối bằng DOCUMENT_NOT_PARSED; ca có marker PARSE_FAILED bị từ chối bằng DOCUMENT_PARSE_FAILED. Cả hai giữ PENDING và không lập chỉ mục. Lần rà này chạy lại 12 test KnowledgeDocumentService local, tất cả đạt, gồm chặn duyệt tài liệu chưa bóc tách. [Log Ingestion](.tmp/rp7-pending-qa/pending-ingestion-partial.trx). Cần gửi tiêu chí BR-K04 đã duyệt hoặc fixture tái hiện cùng lúc LastError và mã DOCUMENT_PARSE_FAILED nếu cả hai được yêu cầu cho một lượt.

- [ ] **TC-F11-03**

  **Phụ trách luồng xuất bản** · Cần build đã triển khai chính sách chặn xuất theo từ khóa rủi ro, danh sách từ khóa/điều kiện và bản nháp QA có một từ khóa xác định.

- [ ] **TC-WF02-E2E**

  **Leader backend và người phụ trách AI** · Fixture local đã nhập, rà soát và lập chỉ mục 4 đoạn với PostgreSQL cô lập, Qdrant in-memory và embedding giả. Cần cấp cấu hình local cho crawler, AI/index thật và tài khoản QA Knowledge Admin để chạy toàn bộ qua giao diện với DOCX giả.

- [ ] **TC-NFR-008**

  **Leader backend và nhóm QA** · Cần ma trận kiểm thử quyền sở hữu đã duyệt, hai tài khoản và tài nguyên QA tương ứng trong môi trường kiểm thử, cùng báo cáo đầy đủ theo từng endpoint.

- [ ] **TC-NFR-020**

  **Leader Billing và nhóm QA** · Test local đạt khi quyết toán lặp và khi tạo khóa idempotency cho lệnh chi. [Log Billing](.tmp/rp7-pending-qa/pending-billing-partial.trx). Cần môi trường thanh toán giả lập cô lập và kết quả kiểm thử đồng thời từ CI/staging, kèm đối chiếu ledger chứng minh không ghi trùng.

- [ ] **TC-F14-04**

  **Leader Billing hoặc nhóm QA** · Hai test Billing local đạt: hoàn đủ chỉ tạo lệnh hoàn cho khách; thiếu tài khoản thì lấy tài khoản mặc định hoặc từ chối chuyển. Chưa xác minh trọn luồng PayOS khi Expert từ chối hoặc quá hạn, số dư Credit trước/sau và lệnh giữ chờ tài khoản nhận được duyệt trên cùng Case. Cần Case QA trả phí bằng PayOS thử và lịch sử Billing tương ứng. [Log VSTest](.tmp/rp7-pending-qa/TC-F14-04-partial.trx).

- [ ] **TC-F15-08**

  **Leader Billing hoặc nhóm QA** · Test local ghi nhận người thực hiện khi đổi trạng thái và thông báo Expert một lần cho mỗi kết quả. [Log Billing](.tmp/rp7-pending-qa/pending-billing-partial.trx). Cần hai lệnh đến hạn, một USER_REFUND và một EXPERT_PAYOUT, trên PayOS thử cùng hộp thư hoặc Mailpit để đối chiếu lịch sử và thông báo.

- [ ] **TC-NFR-002**

  **Người phụ trách AI và nhóm QA** · Cần bộ 50 câu benchmark và Gateway local có AI thật hoặc một môi trường tạm có AI do leader cấp để đo p90 thời gian phản hồi đầu tiên và toàn bộ phản hồi qua Gateway.

- [ ] **TC-NFR-001**

  **Leader backend và nhóm QA** · Cần cấu hình local cô lập tương đương bản bàn giao và danh sách API/fixture cho 100 người đồng thời trong 10 phút. Nếu local không tương đương, nhờ leader cấp môi trường tạm được phép chạy tải.

## Chạy lại 13 ca Pending ngày 28/12/2026

Đã chạy lại trên các binary local có sẵn của mốc `ff2d08a3`, dùng PayOS mô phỏng trong test và PostgreSQL tạm trên loopback cho fixture WF-02. Kết quả: [Ingestion 16/16](.tmp/rp7-retest-1228/ingestion.trx), [Billing 70/70](.tmp/rp7-retest-1228/billing.trx), [Workflow 41/41](.tmp/rp7-retest-1228/workflow.trx), [frontend 10/10](.tmp/rp7-retest-1228/frontend.log) và [WF-02 fixture 1/1](.tmp/rp7-retest-1228/wf02-local.log). Các tổng này đếm bài test tự động đã chạy. Workbook vẫn có 13 ca Pending.

| Ca | Kết quả lần này | Điều kiện để đóng |
|---|---|---|
| TC-F06-03 | Ingestion chặn duyệt tài liệu chưa bóc tách. | Một lượt tích hợp xác nhận đồng thời PENDING, LastError và DOCUMENT_PARSE_FAILED. |
| TC-F11-03 | Chưa chạy. | Build, chính sách và mẫu QA có từ khóa rủi ro đã xác nhận. |
| TC-F13-04 | Workflow từ chối khoản đến quá hạn và gọi hoàn một lần. | Đối chiếu cùng Case với trạng thái CANCELLED_UNPAID và lệnh USER_REFUND thực tế trong stack mô phỏng. |
| TC-F14-04 | Workflow hoàn đủ khi Expert từ chối hoặc quá hạn. Billing xác nhận hoàn qua ngân hàng và quy tắc tài khoản nhận. | Một Case nối được các bước, kiểm tra số dư Credit và lệnh giữ khi tài khoản nhận chưa duyệt. |
| TC-F15-04 | Chặn chuyển trước hạn giữ và tính hạn theo ngày làm việc đạt ở test thành phần. | Chạy hai phía mốc 7 ngày trên cùng lệnh EXPERT_PAYOUT và đối chiếu USER_REFUND chuyển ngay trong môi trường QA. |
| TC-F15-08 | Test Billing kiểm tra người thực hiện trong lịch sử và thông báo Expert. | Hai lượt chuyển USER_REFUND và EXPERT_PAYOUT với đối soát hộp thư QA. |
| TC-F17-02 | Test xuất chi trả xác nhận kỳ Việt Nam, khoản phí và người xác nhận. | Đối chiếu dashboard và Settlement ledger trên cùng kỳ, cùng dữ liệu. |
| TC-F18-02 | Test export phiên bản Expert và điều kiện tải trước/sau nghiệm thu đạt. | Mở màn hình so sánh bằng Case QA có mẫu tải được và đối chiếu trường thay đổi. |
| TC-WF02-E2E | PostgreSQL tạm và Qdrant in-memory xác nhận nhập PENDING, duyệt, lập chỉ mục 4 đoạn, chống nhập trùng và truy xuất theo kỳ. | Chạy Playwright qua giao diện và stack có AI/index thật. |
| TC-NFR-001 | Chưa chạy tải. | Stack cô lập tương đương bản bàn giao, API và tài khoản QA đã seed để chạy 100 người trong 10 phút. |
| TC-NFR-002 | Chưa đo. | 50 câu benchmark và Gateway với AI thật để đo p90 theo tiêu chí. |
| TC-NFR-020 | Các bài chạy lại thanh toán và quyết toán lặp đạt. | Phát lại 10 sự kiện đồng thời và đối chiếu ledger để xác nhận 0 bản ghi trùng. |
| TC-NFR-008 | Các bài kiểm tra phạm vi Case và quyền tải bản nháp đã chạy đạt. | Đối chiếu đầy đủ ma trận endpoint bằng hai tài khoản QA trên stack kiểm thử. |

## 5. Kiểm tra bản bàn giao cuối sau khi chèn ảnh

- [ ] Sau khi chèn ảnh, rà trực tiếp chấm dẫn, liên kết và số trang của Table of Contents, List of Figures và List of Tables. Xuất PDF khi người dùng yêu cầu.

