# Kế hoạch bảo vệ dữ liệu nhạy cảm — Shared Hub

Ngày lập: 14/12/2026. Cập nhật: 15/12/2026. Trạng thái: **FIX-01 và FIX-02 đã triển khai/kiểm chứng trong phạm vi ghi bên dưới; FIX-02 đã áp dụng môi trường local bằng khóa riêng, chưa áp dụng production; FIX-03 đã kiểm chứng 03-A/03-B/03-C/03-D và 03-E1/03-E2 trong mã và fixture local, 03-F đã nghiệm thu quét đồng bộ trên đủ 10 service trong stack local cô lập, nghiệm thu phát hành vẫn mở; chưa phê duyệt phát hành production**.

## Bảng điều khiển để tiếp tục giữa các phiên

- Giao diện theo dõi: [SECURITY-DASHBOARD.html](SECURITY-DASHBOARD.html) — bộ lọc, công việc đóng/mở và điều kiện phát hành. Khi cập nhật kế hoạch, đồng bộ bản chụp trong HTML; không chỉnh trạng thái chỉ trên giao diện rồi coi là đã nghiệm thu.
- Giao diện có nút Việt/English và phần dễ hiểu “Nguy cơ → Việc sẽ làm → Khi nào coi là xong”. Bằng chứng/file/dòng nằm trong chi tiết kỹ thuật đóng sẵn, giữ bản gốc tiếng Việt; chuyển ngôn ngữ không thay trạng thái hoặc quyết định.
- Chuyển ngôn ngữ nhanh: `Ctrl + Q` hoặc nút cố định góc dưới bên phải; giữ vị trí cuộn khi đổi ngôn ngữ.
- Mục tiêu: bảo vệ CCCD, chứng chỉ, hồ sơ chuyên gia, tài liệu thuế, dữ liệu doanh nghiệp và tài chính trong toàn bộ vòng đời.
- Task hiện tại: **Chuông cảnh báo 04-D đã đạt qua Gateway và Chrome local.** [Nhật ký xem và tải hồ sơ nhạy cảm](#fix-04d-proposal) · [Kết quả 04-C](#fix-04c-results).
- Đã thực hiện: FIX-01 và FIX-02 đã sửa/kiểm chứng trong phạm vi; FIX-02 gồm policy theo prefix, compose, generator và provisioning; giữ nguyên lịch sử kiểm tra SEC-01…10. [Backlog](#sec-10-backlog) · [Phương án/kết quả FIX-01](#fix-01-proposal) · [Điều kiện phát hành](#sec-10-release).
- Quét lại file cũ và chuyển bộ chữ ký đã triển khai trong mã và kiểm chứng trên stack cô lập (156 kiểm tra). [Phương án](#fix-03f-operations-plan) · [Kết quả](#fix-03f-operations-results). Còn nghiệm thu nguồn chữ ký thật, cấu hình vận hành và phát hành.
- Môi trường kiểm tra: 10 service .NET trên stack cô lập với DB, broker, cache, kho và scanner riêng. Môi trường đang dùng và production giữ cấu hình hiện hành.
- Câu lệnh tiếp tục: `Đọc SECURITY-PLAN.md và AGENTS.md, tiếp tục task tiếp theo, cập nhật kết quả vào kế hoạch.`

Tài liệu này theo dõi công việc, không thay thế AGENTS.md. Mỗi phiên đọc hai file trước khi làm; không cần đọc lại toàn bộ hội thoại.

## Phạm vi và giới hạn

- Security audit = rà soát/đánh giá bảo mật. Audit log/trail = nhật ký/lưu vết hoạt động.
- Kế hoạch gồm kiểm tra → xác nhận rủi ro → sửa từng nhóm nhỏ → kiểm tra lại → chuẩn bị triển khai.
- Các task bên dưới là **hạng mục cần kiểm tra**, không mặc nhiên là lỗi đã tồn tại.
- Không dùng CCCD, hồ sơ hay dữ liệu tài chính thật cho test. Dùng dữ liệu giả, tối thiểu hai người dùng, hai doanh nghiệp và các vai trò cần kiểm tra.
- Không đưa bí mật hoặc nội dung hồ sơ vào báo cáo, log hay hội thoại. Với dịch vụ AI, xác định chính xác dữ liệu được gửi và cơ chế hạn chế trước khi thay đổi.
- Không gọi OSV, registry hoặc dịch vụ ngoài khác trong phạm vi hiện được phép. Không chạy PoC. Kiểm thử hành vi ở local bằng dữ liệu giả cần nằm trong phạm vi được người dùng cho phép.
- Không tự commit, push, triển khai production, áp migration hoặc xóa dữ liệu. Tuân thủ các điểm cần xác nhận trong AGENTS.md; dùng lại phê duyệt còn phù hợp, không hỏi lặp lại.

## Quy trình cho mỗi task

1. Đọc mã/config liên quan; ghi đường dữ liệu và các kiểm soát thực sự đang có.
2. Với nghi vấn, chỉ rõ actor, điều kiện, tài nguyên bị ảnh hưởng, file/dòng và các guard đã kiểm tra. Phân biệt lỗi xác nhận, cần xác minh và cải tiến phòng vệ.
3. Đề xuất bản sửa nhỏ nhất, tác động nghiệp vụ và cách kiểm chứng. Không thay chính sách nghiệp vụ bằng suy đoán.
4. Khi được yêu cầu triển khai, sửa đúng phạm vi; thêm test hành vi có ý nghĩa, nhất là trường hợp bị từ chối.
5. Chạy kiểm tra phù hợp. Đánh dấu hoàn tất chỉ khi có bằng chứng; bị môi trường chặn thì ghi rõ.
6. Cập nhật bảng tiến độ, nhật ký và task tiếp theo ngay trong file này trước khi kết thúc phiên.

Trạng thái dùng thống nhất: **Chưa làm / Đang kiểm tra / Chờ quyết định / Sẵn sàng sửa / Đang sửa / Đã xác minh / Bị chặn**. Mỗi lần ưu tiên một task; không gộp thay đổi không liên quan.

## Tiến độ tổng thể

| ID | Ưu tiên | Hạng mục | Phụ thuộc | Trạng thái |
|---|---|---|---|---|
| SEC-01 | P0 | Bản đồ dữ liệu, nơi lưu và ma trận quyền | — | Chờ quyết định |
| SEC-02 | P0 | Cô lập dữ liệu người dùng/doanh nghiệp và quyền tải file | SEC-01 | Chờ quyết định |
| SEC-03 | P0 | Object storage, URL tải, DB và bản sao lưu | SEC-01 | Chờ quyết định |
| SEC-04 | P0 | Upload và xử lý file an toàn | SEC-01 | Chờ quyết định |
| SEC-05 | P0 | Rò rỉ qua API, AI, log, email, realtime và trình duyệt | SEC-01 | Chờ quyết định |
| SEC-06 | P1 | Tài khoản đặc quyền và lưu vết truy cập | SEC-02, SEC-05 | Chờ quyết định |
| SEC-07 | P1 | Thời hạn lưu, thu hồi chia sẻ và xóa dữ liệu | SEC-01, SEC-03 | Chờ quyết định |
| SEC-08 | P1 | Kiểm tra hồi quy các bản sửa auth/session trước đây | — | Chờ quyết định |
| SEC-09 | P1 | Cấu hình triển khai và ứng phó sự cố | SEC-03, SEC-06 | Chờ quyết định |
| SEC-10 | P0 trước phát hành | Kiểm tra tổng hợp và quyết định phát hành | SEC-02…09 | Chờ quyết định |

P0: cần giải quyết hoặc có quyết định rõ trước khi tiếp nhận dữ liệu nhạy cảm thật. P1: hoàn thiện kiểm soát vận hành; lỗi nghiêm trọng phát hiện trong bất kỳ task nào được nâng ưu tiên ngay.

## Chi tiết các task

### SEC-01 — Bản đồ dữ liệu và ma trận quyền

- [x] Liệt kê từng loại dữ liệu; phân biệt trường CCCD chuyên biệt với giấy tờ nằm trong file minh chứng.
- [ ] Lần theo đầy đủ đến backup/xóa: đã ghi đường chính trong code; môi trường thực tế, bản sao và thời hạn còn chưa xác minh.
- [x] Ghi chủ sở hữu, phạm vi doanh nghiệp hiện có và điều kiện quyền đọc chính; ghi rõ chỗ chưa có chính sách kết thúc quyền.
- [x] Đối chiếu quyền đọc chính của khách hàng, chuyên gia, reviewer, admin và tác vụ nền. Chưa kiểm chứng mọi endpoint hoặc runtime, thuộc SEC-02.
- [x] Ghi các quyết định chính sách còn thiếu bên dưới; chưa tự áp chính sách mới.

Nghiệm thu: có bảng `loại dữ liệu | nơi lưu | API | ai được xem | điều kiện | thời hạn | bên nhận ngoài hệ thống`, không chép dữ liệu thật.

#### Kết quả SEC-01 — bản đồ tĩnh ngày 14/12/2026

**Phạm vi bằng chứng:** mã nguồn working tree nhánh `fix/google-pending-account`, HEAD `6bac3309`, có các sửa đổi chưa commit từ những lượt trước. HEAD không đại diện đầy đủ nội dung đang kiểm tra. Không đọc secret, không gọi API/DB/storage, không chạy script dự án, test hoặc dịch vụ ngoài. Đây là bản đồ để tiếp tục kiểm tra, không phải chứng nhận bảo mật.

Tên bucket dưới đây là giá trị mặc định trong lớp options, không khẳng định cấu hình runtime. Các đường API dành cho client đi qua gateway theo kiến trúc; tính đúng đắn của toàn bộ route/proxy sẽ kiểm tra ở SEC-02/09.

| Loại dữ liệu | Nơi lưu / đường xử lý trong code | API chính / bên được xem | Điều kiện và phạm vi hiện tại | Thời hạn / xóa | Bên nhận ngoài service sở hữu |
|---|---|---|---|---|---|
| Danh tính, liên hệ người dùng | auth: `identity.users`; email, họ tên, điện thoại; token/phiên ở bảng riêng | `/api/v1/users/me` và các controller quản trị người dùng; chưa rà hết DTO quản trị | Danh tính người dùng hiện tại; quyền quản trị phải đối chiếu sâu SEC-02 | Chưa xác minh quy trình xóa tài khoản và toàn bộ bản sao | Các service nhận claim/event cần thiết; luồng email cần rà nội dung và provider ở SEC-05 |
| Hồ sơ doanh nghiệp | auth: `identity.business_profile`; tên công ty, mã số thuế, địa chỉ, liên hệ | `/api/v1/users/me/business-profile`; `BusinessRead`/`BusinessWrite` | Một hồ sơ theo tài khoản (`UserId`), chưa phải mô hình tenant với thành viên công ty độc lập trong các model đã đọc | Chưa xác minh thời hạn | Ngữ cảnh ngành/quy mô doanh thu có thể đi theo chat; chưa chứng minh toàn bộ hồ sơ auth được gửi AI |
| Hồ sơ chuyên gia, ngày sinh, liên hệ, lịch sử xét duyệt | expert: `expert_profile`, `expert_application`, qualification/event/snapshot trong schema `expert` | `/api/v1/experts/me/application`, `/me/profile`, `/me/qualifications`; `/api/v1/admin/experts/applications` và qualification review/approval | Chủ hồ sơ; `ExpertReview` đọc hồ sơ Gate 1/Gate 2; `ExpertApprove` trên các đường phê duyệt/quản trị tương ứng | Không thấy thời hạn thống nhất trong phạm vi đọc; có snapshot và lịch sử cần tính vào vòng đời | notification/outbox; kết quả sàng lọc; public marketplace chỉ có DTO công khai riêng |
| CCCD và chứng chỉ dưới dạng file minh chứng | expert: metadata `expert_evidence`, file qua `IObjectStorage`; mặc định bucket `caps-expert-evidence`, key chứa user/application/qualification/evidence ID | `/api/v1/experts/me/application/evidence/{id}/file`; `/api/v1/admin/experts/applications/{id}/evidence/{evidenceId}/file`; qualification tương tự | Chủ sở hữu dùng `FindOwnedAsync`; reviewer có permission và ràng buộc file với hồ sơ. Quyền đọc reviewer không bị giới hạn bởi claim nhận xử lý ở các handler đã đọc | Xóa file chưa thuộc lần nộp khi domain cho phép; xóa object best effort sau commit. Chưa có kết luận về TTL, bản sao, file mồ côi | Worker chỉ chọn `EvidenceType == CV` để gửi nguyên file tới ai-service; không suy rộng mọi minh chứng đều được gửi |
| Văn bản CV và kết quả trích xuất | Worker expert đọc storage → multipart `/api/v1/cv/extract` → Python ai-service, trích text trực tiếp/OCR → Ollama; kết quả serialize vào dữ liệu sàng lọc/evidence | Người có quyền đọc hồ sơ nhận kết quả mô tả hồ sơ; cần rà từng DTO ở SEC-05 | Filter chỉ CV; cấu hình vision ảnh hưởng việc đọc tài liệu. Không thấy cơ chế che thông tin trước lời gọi LLM trong đường đã đọc | Chưa xác minh lưu giữ ở AI, log/model host, tạm/OCR hoặc backup | Ollama theo `OLLAMA_BASE_URL`; mặc định localhost trong source, có thể override. Chưa biết runtime là máy nội bộ hay bên thứ ba |
| Tài liệu thuế khách hàng, số liệu tài chính biểu mẫu, bản nháp | workflow: `workspace.document`, `input_snapshot` (Data JSON), `document_version`; file upload ở storage mặc định `caps-review-attachments`, key `documents/{documentId}/{versionId}` | `/api/v1/documents`, snapshot, generate-draft, version download/file | `OwnerUserId`; phiên bản/snapshot phải thuộc đúng document. Phân quyền hiện dựa người dùng; không suy ra mọi người cùng công ty có quyền | Xóa document bị chặn nếu có review case, kể cả đã đóng; nếu được xóa thì xóa DB và gọi xóa file best effort. Chưa xác minh TTL/backup | Generate draft gửi snapshot JSON, template/schema/ngữ cảnh và kỳ thuế tới `/api/v1/drafting/generate` của ai-service |
| File nguồn, file đính kèm, báo cáo, tin nhắn vụ việc | workflow: schema `review` (case, attachment, report, case_message, history/outbox); source tham chiếu document version | `/api/v1/review-cases/{caseId}`, `/source-file`, `/attachments`, messages; admin dispute/messages qua controller riêng | Requester được xem; expert được xem nếu đúng `ExpertUserId` và status không thuộc nhóm unpaid. Các đường admin tương ứng dùng `DisputeResolve`, `UserManage`, một số quản trị case dùng `PayoutManage`; không đồng nghĩa mọi admin có mọi quyền | Quyền xem không tự hết chỉ vì case đóng theo `EnsureVisibleTo`; upload/xóa có điều kiện trạng thái riêng. Chưa có thời hạn lưu thống nhất | Hai bên vụ việc; staff có permission tương ứng; notification. Chưa thấy bằng chứng mọi file case tự động đi AI |
| Hội thoại AI và file gửi kèm chat | workflow: `workspace.conversation`, `chat_message`; request có question, clarification, history, kỳ thuế, ngành/quy mô doanh thu và file base64 | `/api/v1/chat/conversations`, messages/stream/citations; `BusinessRead`/`BusinessWrite` | `conversation.UserId` kiểm soát đọc lịch sử/citation trong handler đã kiểm tra. Cần rà toàn bộ write/delete và đường attachment ở SEC-02/05 | Có use case xóa hội thoại; chưa kết luận cách xóa bản sao, file đính kèm hoặc dữ liệu bên xử lý AI | workflow → rag-query → ai-service; nội dung attachment được xử lý thành prompt. Chưa xác minh đầy đủ nơi lưu trung gian và endpoint model của từng nhánh |
| Ngân hàng, ví, giao dịch, escrow, payout | billing: `bank_account`, `credit_wallet`, `credit_ledger`, payment/escrow/settlement/payout trong schema `billing`; số tài khoản qua ASP.NET Data Protection, HMAC và last4 | `/api/v1/billing/bank-accounts`, `/wallet`, ledger/payout; `/api/v1/admin/billing/bank-accounts` dùng `PayoutManage` + session check | Theo `UserId`; số dư/số tiền thuộc tài khoản/vụ việc. Phải kiểm tra sâu DTO staff và reveal/payout ở SEC-02/05 | BankAccount có `DeletedAt`; chưa xác minh chính sách lưu hồ sơ giao dịch, key ring và backup | PayOS nhận số tài khoản đích, mã ngân hàng, số tiền, reference/description khi chi hộ; chưa gọi PayOS trong lượt này |
| Thông báo và audit log | notification: `notification.user_notification`, `audit_log`; email/realtime là các bản phát sinh cần tính vào bản đồ | `/api/v1/notifications/me`; `/api/v1/admin/audit-logs` yêu cầu `UserManage` | Thông báo query theo `UserId`; quyền xem audit riêng. Chưa chứng minh mọi lượt xem/tải file nhạy cảm đều đã được ghi log | Chưa xác minh TTL và bản sao email/log | Trình duyệt nhận realtime, bên gửi/nhận email theo cấu hình; không khẳng định provider production |

**CCCD:** tìm có mục tiêu ở domain expert và FE đăng ký không thấy trường số CCCD hoặc loại dữ liệu CCCD riêng. Có nhóm minh chứng EV-01…EV-05, CV, bổ sung và competency. Vì vậy phải coi file minh chứng có thể chứa CCCD; chưa khẳng định sản phẩm đã có quy trình thu CCCD riêng, bóc tách số hay che mặt trước/sau.

#### Ma trận quyền đọc chính đã đối chiếu

| Vai trò / đối tượng | Quyền từ code đã đọc | Giới hạn / quyết định cần làm rõ |
|---|---|---|
| Khách chưa đăng nhập | Marketplace expert công khai có DTO riêng (tên, chức danh, công ty, bio, lĩnh vực, giá, rating…) | Không có CV/file minh chứng trong DTO này; vẫn cần rà mapping và endpoint khác ở SEC-02/05 |
| Chủ tài khoản khách hàng | Hồ sơ doanh nghiệp của mình, tài liệu/snapshot/version, hội thoại và vụ việc của mình | Mô hình hiện thấy là ownership theo user; chưa có bằng chứng thành viên doanh nghiệp được phân quyền riêng |
| Ứng viên/chuyên gia | Hồ sơ và file minh chứng của mình; vụ việc đúng expert sau điều kiện thanh toán | Sau đóng case chưa tự mất quyền xem theo guard đã đọc; cần chính sách cụ thể |
| Người có `ExpertReview` | Đọc hồ sơ/file Gate 1/Gate 2 theo ID; không truyền reviewer ID vào query đọc | Claim nhận xử lý phục vụ quyết định; không phải giới hạn đọc ở các handler này. Chưa gọi đây là lỗi khi chính sách chưa chốt |
| Người có `ExpertApprove` | Các API quản trị/phê duyệt expert, qualification và hồ sơ liên quan theo controller | Không nên gộp với mọi admin; cần kiểm tra tập permission cấp thực tế |
| Người có `DisputeResolve` / `UserManage` / `PayoutManage` | Từng controller dispute, messages/audit, billing/case tương ứng | Phải kiểm tra quyền đọc trường/file cụ thể, không suy ra một permission cho mọi dữ liệu |
| Worker/service nội bộ | Đọc file CV pending, ghi trích xuất; chuyển dữ liệu AI/payment/notification theo use case | Chưa xác minh danh tính runtime, role DB thực tế, mạng, key và dữ liệu log |

#### Bằng chứng để mở lại đúng vị trí

- Ownership doanh nghiệp: `BE/auth/Domain/Business/BusinessProfile.cs:6`; API `BE/auth/Api/Controllers/BusinessProfileController.cs:12`.
- Expert: `BE/expert/Infrastructure/Persistence/ExpertDbContext.cs:237`; evidence owner `BE/expert/Application/Features/Applications/OpenEvidence.cs:18`; reviewer đọc `BE/expert/Api/Controllers/ApplicationReviewsController.cs:15` và `BE/expert/Application/Features/Reviews/GetApplicationForReview.cs:11`; qualification tương tự `GetQualificationForReview.cs:11`.
- File/AI: `BE/expert/Domain/Applications/ApplicationRules.cs:18`; `BE/expert/Infrastructure/Ai/EvidenceScreeningWorker.cs:46` và `:146`; `BE/expert/Infrastructure/Ai/AiCvScreeningClient.cs:17`; `BE/ai-service/app/modules/cv_screening/extractor.py:135`; `BE/ai-service/app/config.py:32`.
- Tài liệu: `BE/workflow/Infrastructure/Persistence/WorkflowDbContext.cs:275`; `BE/workflow/Application/Features/Documents/DocumentExportHelper.cs:29`; `GetInputSnapshot.cs:25`; `BE/workflow/Domain/Workspace/Document.cs:112`; `BE/workflow/Application/Features/Documents/DeleteDocument.cs:31`.
- Vụ việc: `BE/workflow/Domain/Review/ReviewCase.cs:273`; `BE/workflow/Application/Features/Attachments/OpenSourceFile.cs:24`; `BE/workflow/Api/Controllers/AdminDisputesController.cs:16`.
- Chat/draft: `BE/workflow/Infrastructure/Clients/RagQueryClient.cs:190` (history, context, file base64); `AiDraftingClient.cs:71` (snapshot); `BE/rag-query/Services/ChatAiClient.cs`; `BE/ai-service/app/modules/rag/attachment_processor.py`.
- Ngân hàng/chi hộ: `BE/billing/Domain/BankAccount.cs:21`; `BE/billing/Infrastructure/Security/AccountNumberProtector.cs:43`; `BE/billing/Infrastructure/Payments/PayOsPayoutClient.cs:34`.
- FE tải file qua API: `FE/src/features/expert-registration/api/applicationApi.ts:189`; reviewer `FE/src/features/expert-vetting/api/adminApi.ts:203`; qualification `qualificationApi.ts:226`.
- Thông báo/audit: `BE/notification/Features/Notifications/NotificationsController.cs:29`; `BE/notification/Features/AuditLogs/AuditLogsController.cs:11`; schema `BE/notification/Data/NotificationDbContext.cs:15`.

Các số dòng là mốc tại thời điểm kiểm tra, có thể dịch chuyển sau bản sửa; mở lại theo tên class/method khi cần.

#### Quyết định và xác minh còn mở

| ID | Cần chốt / xác minh | Hiện trạng, hướng xử lý tiếp |
|---|---|---|
| SEC-01-D01 | Reviewer đọc mọi hồ sơ hay chỉ hồ sơ được giao? | Code hiện đọc theo permission toàn cục; cần chủ sản phẩm chốt trước khi siết. SEC-02 kiểm tra claim, phân công và tập permission thực tế |
| SEC-01-D02 | Sau đóng/hủy vụ việc, chuyên gia còn được tải tài liệu bao lâu? | Guard hiện không có hạn tự hết theo thời gian; cần chủ sản phẩm chốt quyền lịch sử và thu hồi chia sẻ |
| SEC-01-D03 | Thời hạn lưu CCCD, minh chứng bị từ chối, hồ sơ thuế, chat và bản sao | Chưa có kết luận từ phạm vi đọc; chốt với chủ sản phẩm và người phụ trách nghĩa vụ lưu giữ ở SEC-07, không tự đặt thời hạn pháp lý |
| SEC-01-D04 | Dữ liệu nào được gửi AI và nơi model chạy được phép | CV, chat/file kèm và snapshot có đường gửi rõ trong code; SEC-05 xác minh cấu hình thực, thông báo/đồng ý cần thiết, giảm dữ liệu và lưu giữ. Không mặc định Ollama luôn local |
| SEC-01-V01 | Storage/DB/backup/runtime provider và key ring | Chưa kiểm tra live; tìm file tên backup/retention/purge trong BE không có kết quả, không chứng minh hệ thống không backup. SEC-03/09 cần bằng chứng môi trường đã lược bỏ secret |
| SEC-01-V02 | Ranh giới doanh nghiệp | Mô hình đọc được là một business profile theo user; nếu cần nhiều nhân viên/công ty thì phải xác định yêu cầu trước khi thiết kế tenant, không tự thêm schema |
| SEC-01-V03 | Bản sao khi xóa | Xóa file dùng best effort, tài liệu có case bị chặn xóa; log/email/model host/backup chưa có kết luận. Chuyển SEC-03/07, chưa coi thao tác xóa DB là xóa hết dữ liệu |

**Kết luận SEC-01:** bản đồ nguồn và ma trận quyền đọc chính đã được lập. Chưa có phát hiện lỗ hổng mới được xác nhận trong task lập bản đồ; các quyền rộng và việc gửi AI là hiện trạng cần đối chiếu chính sách. Chưa đánh dấu toàn task “Đã xác minh” do còn backup/vòng đời và các quyết định trên. Có thể tiếp tục phần đọc mã SEC-02 mà không sửa hoặc tự quyết chính sách.

### SEC-02 — Quyền truy cập và cô lập dữ liệu

- [ ] Kiểm tra list/detail/search/export/download/update/delete, không chỉ giao diện hoặc endpoint tải file.
- [x] Với các đường hồ sơ/tải file trong bảng SEC-02: xác minh UserId từ danh tính, ràng buộc ID cha/con và owner ở handler/repository. Chưa tương đương kiểm chứng runtime hoặc mọi API trong repo.
- [ ] Kiểm tra phân công reviewer, thành viên vụ việc, chuyển người phụ trách, thu hồi quyền, trạng thái đóng/hủy và các đường admin bỏ qua owner check.
- [ ] Kiểm tra quyền ở cả gateway và service, tác vụ nền, realtime, phân trang, bộ đếm và thông báo.

Nghiệm thu: test dữ liệu giả chứng minh A không đọc/sửa/tải dữ liệu B; đổi ID cha/con không vượt quyền; người mất quyền bị từ chối; các luồng hợp lệ vẫn chạy. Chính sách quyền phải có nguồn hoặc quyết định rõ.

#### Kết quả SEC-02 — hồ sơ và tải file, rà soát tĩnh 14/12/2026

**Phạm vi lượt này:** expert application/qualification và file minh chứng, file giải trình vi phạm, document detail/version/snapshot/download/export, review case detail/list/source/attachments và một số đường chat liên quan. Đã đọc các lớp bảo vệ từ HTTP tới truy vấn, không chỉ dựa mô tả endpoint. Chưa kiểm tra toàn bộ update/delete/search, tài khoản ngân hàng, tác vụ nền, realtime, mọi DTO công khai hoặc mọi route/config override. Không chạy test, PoC, API hay truy vấn DB. Working tree vẫn có thay đổi chưa commit từ trước.

**Kết luận:** chưa xác nhận thêm lỗi truy cập chéo người dùng hoặc tráo ID cha/con trong các đường đã lần theo. Đây là kết quả đọc mã có giới hạn, không phải kết quả test hay kết luận toàn repo không có lỗi. Ba quyền rộng P01…P03 dưới đây cần quyết định; chưa gắn mức độ lỗ hổng khi chưa xác định chính sách bị vi phạm.

##### Các lớp kiểm soát chung

- `BE/common/Security/JwtAuth.cs:19`: `ICurrentUser.UserId` đọc claim `sub` từ principal; các controller người dùng đã kiểm tra không nhận owner ID từ body/query để mở file.
- `JwtAuth.cs:116`: default policy đòi xác thực và `account_status=ACTIVE`; `AuthSession` chỉ đòi xác thực. Các API `/experts/me` dùng AuthSession để ứng viên còn có thể đọc hồ sơ của mình; không được diễn giải AuthSession là kiểm tra ACTIVE. Tính đúng đắn của thu hồi phiên toàn hệ thống thuộc SEC-08.
- `BE/common/Security/RequirePermissionAttribute.cs:15`: permission kiểm tra claim `permission`; `BE/auth/Application/Common/PermissionMatrix.cs:40`: `ExpertReview` thuộc `AUTHOR_REVIEWER`; `ExpertApprove`, `DisputeResolve`, `UserManage`, `PayoutManage` thuộc `SYSTEM_ADMIN` theo code. Chưa kiểm tra role/permission thực tế trong DB hoặc phiên đã phát hành.
- Đã đọc riêng tên route/path/policy/cluster trong `BE/gateway/appsettings.json`, không in endpoint đích hay credential. Các nhóm admin-expert, review-case, admin-review-case, chat, document dùng AuthSession tại gateway; permission chi tiết ở service. Không coi thiếu permission cụ thể ở gateway là bypass khi service vẫn kiểm tra. Route expert tổng quát có policy trống nhưng controller service vẫn có bảo vệ; chưa kiểm tra mọi override/deployment.

##### Ma trận đường đọc và ràng buộc dữ liệu

| Đường / dữ liệu | Chuỗi bảo vệ đã xác minh từ mã | Đánh giá tĩnh / giới hạn |
|---|---|---|
| Hồ sơ application của mình | `ApplicationsController` dùng `Applicant.From(currentUser)`; `GetMyApplicationHandler` → `FindByUserAsync(UserId)` → application mới nhất theo profile đó | Không chọn application người khác bằng ID ở request; repository profile lọc UserId |
| Qualification của mình | `QualificationsController.cs:44` → `GetMyQualification.cs:24` → `Repositories.cs:251` lọc `qualification.Id` và `ExpertProfile.UserId` | Qualification khác chủ trả not found; ID qualification không tự cấp quyền |
| Tải minh chứng của mình, gồm file qualification | `ApplicationsController.cs:122` truyền `RequireUserId()` → `OpenEvidence.cs:18` → `Repositories.cs:170` lọc evidence ID và profile có UserId tương ứng; từ chối evidence dạng link | Không phụ thuộc việc UI ẩn nút; không dùng tên file/URL tùy ý do client đưa vào để mở storage |
| Reviewer đọc application/file | `ApplicationReviewsController.cs:15` có `ExpertReview`; detail dùng `GetApplicationForReview`; file dùng `OpenApplicationEvidence` → `Repositories.cs:159` lọc evidence ID + application ID + QualificationId null | Chặn tráo file khác application và file Gate 2; không yêu cầu reviewer đang giữ claim. Xem P01 |
| Reviewer/admin đọc qualification/file | Controller tương ứng yêu cầu `ExpertReview` hoặc `ExpertApprove`; `OpenQualificationEvidence` load qualification rồi `QualificationEvidenceRepository.Usable` (`Repositories.cs:404`) | Chỉ dùng file gắn qualification đó hoặc file Gate 1 của application gốc; việc tái sử dụng Gate 1 là chủ đích trong repository. Không yêu cầu claim người xem; xem P01 |
| File giải trình vi phạm | `/me/violations` → `OpenMyExcuseFile` lấy profile theo UserId → `OpenExcuseFile`; đường admin có `ExpertApprove`; lookup theo profile ID + case ID rồi tìm FileId trong ExcuseFiles | FileId đơn lẻ không mở được file thuộc profile/case khác. Chưa chạy test query DB |
| Danh sách/detail/version/snapshot tài liệu | List: `DocumentRepository.cs:24` lọc OwnerUserId trước count/page. Detail: `GetDocumentSummary`, `GetDocumentVersions`, `GetDocumentVersionDetail` kiểm tra owner; version/snapshot kiểm tra DocumentId tương ứng | Không thấy đường metadata bỏ qua owner trong nhóm đã đọc; chưa kiểm chứng phân trang qua HTTP |
| Download descriptor và tải/export bytes | `DocumentController` truyền UserId; `DownloadDocumentVersion` và `OpenDocumentVersionFile` cùng dùng `DocumentExportHelper.cs:29` kiểm tra owner, `:35` kiểm tra version thuộc document | DownloadUrl là đường API được xác thực lại, không phải URL công khai có bearer token. `ExpiresAt` trên descriptor là metadata, không phải bằng chứng URL tự hết hạn. Endpoint file có `nosniff` và `private, no-store` |
| Gắn source vào vụ việc | `RequestReview.cs:43` → `DocumentRepository.OwnsVersionAsync` (`DocumentRepository.cs:64`) kiểm tra đồng thời UserId, DocumentId, VersionId trước lưu case | Client không thể tự gắn version của người khác qua các tham số này theo source; chưa chạy test DB/concurrency |
| Case list/detail, source-file và attachment list/file | `ReviewCaseRepository.ListForUserAsync` lọc requester hoặc expert đã qua unpaid; detail/file/list gọi `EnsureVisibleTo` (`ReviewCase.cs:273`); `OpenAttachment` → `Repositories.cs:241` lọc attachment ID + case ID; source dùng version đã lưu trên case | Người ngoài không được đọc; expert trước thanh toán bị chặn ở nhóm này. Sau đóng case vẫn có quyền theo guard hiện tại; xem P02 |
| Admin list/file/source của case | `AdminDisputesController.cs:16` yêu cầu `DisputeResolve`; controller truyền UserId null để bỏ guard thành viên; repository vẫn ràng buộc file với case | Client không tự truyền null vào query server. Không có điều kiện case phải đang tranh chấp hoặc staff được giao ở các đường này; xem P03 |
| Lịch sử chat vụ việc liên quan | `ListCaseMessages.cs:31` gọi `ParticipantRoleOf`; chỉ requester/expert; khác `EnsureVisibleTo` là không kiểm tra nhóm unpaid | Chưa có bằng chứng rò nội dung trước thanh toán: gửi tin mới có guard trạng thái `EnsureChatOpen`. Chưa rà trọn cursor, realtime, unread/admin chat; không kết luận tương đương quyền source-file |

##### Các điểm cần quyết định trước khi sửa

| ID | Hiện trạng / điều kiện | Tác động và phương án nhỏ nhất để xem xét |
|---|---|---|
| SEC-02-P01 (liên kết D01) | Người có `ExpertReview` biết ID hồ sơ có thể đọc detail/file dù chưa claim, claim đã hết hạn hoặc hồ sơ do reviewer khác giữ. Query đọc không nhận reviewer ID. `GetApplicationForReview` còn mô tả rõ đọc mọi trạng thái | Đây là quyền đọc rộng của vai trò đã được cấp quyền, chưa chứng minh vượt chính sách. Nếu chỉ cho người được giao xem: truyền reviewer identity vào query detail/file và kiểm tra grant/claim thống nhất; phải xử lý queue preview, hết hạn, chuyển người, lịch sử và quyền supervisor. Không chỉ ẩn nút FE hoặc chỉ chặn file mà để detail lộ kết quả trích xuất |
| SEC-02-P02 (liên kết D02) | Đúng expert của case vẫn qua `EnsureVisibleTo` ở các trạng thái không thuộc unpaid, không có thời hạn sau đóng; list và file cùng dùng mô hình này | Nếu yêu cầu thu hồi/hết hạn: tập trung chính sách quyền đọc vào domain/service dùng chung trong workflow và áp cho cả detail, list, source, attachment, chat liên quan; định nghĩa riêng quyền xem lịch sử với quyền tải file. Chưa tự chọn thời hạn |
| SEC-02-P03 | Người có `DisputeResolve` có thể gọi các endpoint admin attachment/source với case chưa tranh chấp; handler chỉ load case rồi bỏ membership khi UserId null | Có thể là quyền hỗ trợ toàn cục của SYSTEM_ADMIN, chưa xác nhận lỗi. Nếu chỉ người xử lý tranh chấp được xem: thêm kiểm tra case/dispute và phân công trước cả list/detail/file; giữ ngoại lệ hỗ trợ có cấp quyền và lưu vết nếu sản phẩm yêu cầu. Không xóa nhánh admin khi chưa chốt nghiệp vụ |

P01/P02/P03 là **cần xác minh chính sách**, không phải ba lỗ hổng đã xác nhận. Các rủi ro storage truy cập trực tiếp không đi API vẫn còn ngoài bằng chứng này, cần SEC-03.

##### Kiểm tra hiện có và khoảng trống kiểm chứng

- Chỉ đọc test, **không chạy**: `BE/tests/Caps.Workflow.UnitTests/AttachmentHandlerTests.cs:78` kiểm tra người ngoài bị từ chối list; `:96` kiểm tra bên tham gia mở file; `DocumentExportTests.cs:92` có nhánh từ chối user khác; `BE/tests/Caps.Expert.UnitTests/OpenMyExcuseFileTests.cs:15` kiểm tra chuyển tiếp profile của chính người gọi.
- `AttachmentHandlerTests.cs:115` có tên file của case khác nhưng input thực tế là `Guid.NewGuid()` không gắn file thật vào case thứ hai. Nó kiểm tra file không tồn tại, **chưa chứng minh** query không nhầm giữa hai case có dữ liệu. Fake repository cũng không chứng minh hành vi EF/DB thật.
- Chưa tìm được bộ test bao phủ trọn HTTP authorization + EF cho tất cả đường tải expert trong phạm vi tìm có mục tiêu; không khẳng định toàn repo hoàn toàn không có test đó.
- Khi được phép triển khai/kiểm thử: cần fixture hai user/hai profile, hai application, hai qualification (có file Gate 1 dùng lại), hai document/version và hai case có file thật giả lập. Kiểm tra A→B, tráo ID cha/con, anonymous, thiếu permission, đúng quyền, trước thanh toán, sau đóng, hết/chuyển claim và các trạng thái policy được chốt. Chỉ dùng dữ liệu giả local; không chạy PoC hay tải hồ sơ thật.
- Không nâng trạng thái task thành “Đã xác minh”: chưa có bằng chứng runtime, chính sách chưa chốt, chưa bao phủ trọn update/delete/search, thu hồi quyền và các kênh phụ. Phần tiếp theo có thể là chốt P01…P03 hoặc SEC-03 chỉ đọc; không tự chuyển sang sửa.

### SEC-03 — Bảo vệ nơi lưu dữ liệu

- [ ] Kiểm tra bucket/object có truy cập ẩn danh, ACL/policy hoặc cổng storage bị công khai không; phân biệt local với production.
- [ ] Kiểm tra mọi đường tải: API xác thực hoặc URL ký ngắn hạn, quyền cấp URL, khả năng thu hồi, cache và header tải file nhạy cảm.
- [ ] Kiểm tra TLS, mã hóa DB/object/backup, nơi giữ và quyền truy cập khóa, cách xoay khóa. Không coi tên file ngẫu nhiên là kiểm soát quyền.
- [ ] Kiểm tra DB role theo service, quyền quản trị, bản sao/export, volume và khôi phục backup; không in connection string.

Nghiệm thu: có bằng chứng cấu hình theo môi trường; không đọc được file riêng tư khi ẩn danh; không có đường công khai bỏ qua API; có phương án backup/khóa và khôi phục. Thiếu quyền kiểm tra production phải ghi là chưa xác minh.

#### Kết quả SEC-03 — storage, database và backup, đọc mã 14/12/2026

**Giới hạn:** chỉ đọc adapter, cấu hình mẫu/compose, SQL/shell khởi tạo, wiring mã hóa và workflow triển khai. Không chạy script, Docker, SQL, HTTP hay cloud CLI; không đọc nội dung hồ sơ, database, object, key ring, `.env`, user-secrets hoặc private key. Không đọc giá trị credential trong `seaweedfs/s3.json`; chỉ đọc mẫu và logic sinh file. Giá trị cấu hình nhạy cảm được bỏ khỏi output. Không thể kết luận IAM, bucket policy, firewall, mã hóa đĩa, TLS hoặc backup đang có hiệu lực trên máy thật từ source.

**Kết luận:** có một thiếu sót phân quyền credential storage xác định trong cấu hình triển khai ở repo (C01), một cấu hình phát triển cần hạn chế phơi bày (C02) và các khoảng trống cần bằng chứng môi trường V01…V05. Chưa xác nhận có ai đọc trái phép dữ liệu hoặc storage production đang công khai. Task chưa đạt nghiệm thu runtime.

##### Các biện pháp đang có và bằng chứng

| Hạng mục | Bằng chứng từ mã/cấu hình | Kết luận có giới hạn |
|---|---|---|
| File tải qua service | Adapter S3 của expert/workflow/ingestion dùng bucket từ config và key lưu phía server; `GetObjectAsync` trả stream. Các API file đã đọc ở SEC-02 kiểm tra quyền và có `private, no-store`, `nosniff` | Không thấy presigned URL hoặc phát object công khai trong các adapter đã đọc. Không chứng minh không có đường storage/Filer khác bỏ qua API |
| Cấu hình storage startup | `ExpertStorageSetup.cs:17`, `WorkflowStorageSetup.cs:17`, `IngestionStorageSetup.cs:16`: yêu cầu credential và cấm CreateBucket ngoài Development; compose prod đặt CreateBucket false | Kiểm tra credential có mặt, không kiểm tra scope IAM, HTTPS, ACL hoặc mã hóa. Bucket prod do init container tạo, không thấy bước áp encryption/policy trong đoạn init |
| Network production | `BE/docker/docker-compose.prod.yml:31` Postgres và `:92` SeaweedFS không có ports publish; gắn `caps_network` bridge; Caddy chỉ proxy `/api/*` tới gateway và FE | Tốt hơn expose trực tiếp, nhưng cùng bridge không phải phân đoạn riêng từng service. Chưa kiểm tra cấu hình Docker hợp nhất, host firewall, VPS/hybrid hoặc truy cập từ container khác |
| Cấu hình S3 secret file | `BE/docker/scripts/init-vps.sh:21` thư mục secrets mode 700, `:52` S3 config mode 600; compose mount config read-only | Không thay thế quyền tối thiểu theo bucket, bảo vệ key ring, mã hóa ổ đĩa hoặc kiểm tra ACL thực tế của host |
| DB role/service | `BE/docker/postgres/db/database.sql:10` thu hồi quyền database từ PUBLIC; `service-role.sql:8` tạo role LOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, sở hữu schema được chỉ định | Auth→identity, expert→expert, billing→billing, workflow→workspace/review, ingestion→knowledge, notification→notification theo init/sync scripts. Không dùng superuser làm danh tính ứng dụng theo wiring compose prod |
| DB migrations | `BE/common/Persistence/ServiceDatabase.cs:68`: tự migrate chỉ Development; prod CD chạy migrator riêng rồi khởi động service | Service role vẫn sở hữu schema để chạy migration, có quyền DDL trong schema đó; chưa tách role migrator khỏi role runtime. Không mặc nhiên là vượt quyền nhưng tăng thiệt hại khi service bị chiếm |
| Số tài khoản ngân hàng | `BE/billing/Infrastructure/Security/AccountNumberProtector.cs:43`: Data Protection ciphertext + HMAC-SHA256 chống dò hash đơn giản + last4; `BillingSecretsSetup.cs:19` đặt application name và yêu cầu key path ngoài Development | Có mã hóa ở lớp ứng dụng cho trường số tài khoản; không suy ra toàn DB, tên chủ tài khoản, CCCD/file hoặc backup được mã hóa |
| Email outbox auth | `BE/auth/Infrastructure/Email/AuthEmailOutboxWriter.cs:26` protect payload; `AuthSecretsSetup.cs:18` Data Protection và yêu cầu đường dẫn key ngoài Development | Có bảo vệ payload ở DB; bảo vệ phụ thuộc key ring và quyền máy chủ |
| Lưu bền vững | Compose prod: `postgres_data`, `seaweedfs_data`, `auth_keys`, `billing_keys`; key path và mount tại `:212/:220`, `:279/:292` | Volume bền vững không phải backup. Mất key ring có thể làm mất khả năng giải mã số tài khoản/outbox dù DB còn nguyên |

##### Thiếu sót cấu hình và phạm vi tác động

**SEC-03-C01 — Dùng chung credential storage có quyền rộng giữa các service.**

- Xác định từ source: compose prod `:247–248` (expert), `:325–326` (workflow), `:366–367` (ingestion) cùng tham chiếu cặp biến `SEAWEEDFS_ACCESS_KEY` / `SEAWEEDFS_SECRET_KEY`. `BE/docker/scripts/init-vps.sh:38–47` sinh một identity với actions `Admin`, `Read`, `Write`, `List`, `Tagging` không giới hạn bucket; file mẫu `BE/docker/seaweedfs/s3.json.example` cũng vậy. Bucket khác tên không tạo cách ly credential.
- Điều kiện tác động: nếu triển khai theo wiring này và một service/credential bị chiếm, kẻ tấn công có thể dùng danh tính S3 rộng để tiếp cận bucket ngoài nhiệm vụ của service, thay vì chỉ bucket của service đó. Không cần giả định người dùng HTTP bình thường biết credential; chưa có PoC hoặc bằng chứng credential bị lộ.
- Phân loại: thiếu sót least privilege trong cấu hình repo, không phải bằng chứng tải trộm CCCD qua API. Mức độ sự cố thực tế còn phụ thuộc runtime policy và khả năng chiếm service; ưu tiên xử lý trước dữ liệu thật.
- Sửa tối thiểu để đề xuất sau: identity/credential riêng theo service, quyền chỉ bucket/prefix cần dùng; tách credential bootstrap tạo bucket khỏi runtime, bỏ Admin khỏi runtime; sửa logic sinh config/mẫu và wiring đồng bộ, có kế hoạch xoay credential cũ. Phải kiểm tra cú pháp policy của đúng phiên bản SeaweedFS trước khi sửa, không bịa policy. Không tự thêm package hoặc xoay secret trong task này.
- Nghiệm thu sau này: fixture local dùng file giả chứng minh expert không đọc/ghi/list bucket workflow/knowledge, workflow/ingestion tương tự; hoạt động hợp lệ của từng service và bootstrap vẫn thành công. Không dùng dữ liệu thật để kiểm tra.

**SEC-03-C02 — Compose phát triển publish Postgres, S3 và Filer trên mọi địa chỉ host theo port mapping.**

- `BE/docker/docker-compose.yml:22` có `5432:5432`; `:92` có `8333:8333`; `:93` có `8899:8888` (Filer). Không chỉ định loopback trong mapping; chưa kiểm tra firewall hoặc container có chạy thực tế hay không.
- Filer là mặt truy cập riêng ngoài API kiểm tra owner của ứng dụng và ngoài endpoint S3; không được suy ra S3 credential cũng bảo vệ Filer. Chưa kiểm tra cơ chế xác thực Filer của phiên bản đang chạy, không khẳng định anonymous download đã thành công.
- Production compose đọc riêng không publish các cổng này. Nếu ghép base dev + prod, compose có thể giữ port từ file base: phải kiểm tra cấu hình hợp nhất thực tế; không chạy `docker compose config` để tránh xuất secret.
- Sửa tối thiểu để đề xuất: dev bind loopback những cổng thật sự cần; bỏ publish Filer nếu không cần, nếu cần truy cập từ xa thì dùng kiểm soát mạng/xác thực rõ. Không đưa dữ liệu thật vào môi trường dev hiện chưa kiểm chứng.

##### Các điểm chưa xác minh, không gắn nhãn lỗ hổng đã khai thác

| ID | Bằng chứng / giới hạn | Cần làm hoặc bằng chứng cần có |
|---|---|---|
| SEC-03-V01 — Mã hóa khi lưu | PutObjectRequest ở ba adapter không đặt SSE/KMS; init bucket không bật encryption; compose dùng named volume, không thể hiện mã hóa disk. Các mapping expert/workflow lưu thông tin/snapshot/file metadata thông thường | Xác nhận cơ chế mã hóa host/volume/provider cho DB, object và backup; nếu đã có thì ghi bằng chứng cấu hình đã lược secret. Thiếu SSE trong request không chứng minh file không được mã hóa bởi tầng dưới |
| SEC-03-V02 — Bảo vệ key ring | Auth/Billing gọi PersistKeysToFileSystem, không thấy ProtectKeysWith… trong setup; prod mount volume key riêng. Chưa biết disk encryption/ACL/runtime identity. Dockerfile.service không khai báo USER; không xác minh base image effective user trong task này | Xác minh ai đọc volume key, key có bảo vệ độc lập và backup/rotation không. Khi chỉ định persist path, không mặc định key luôn được mã hóa; sao lưu DB và key cùng quyền truy cập có thể làm mất lợi ích tách khóa |
| SEC-03-V03 — TLS | Caddy config có domain và HSTS; service→S3 dùng `http://seaweedfs:8333`; connection string prod wiring không chỉ định chế độ xác thực TLS của Postgres. ServiceDatabase không ép SSL/TLS riêng | Không coi chữ ký S3 là mã hóa nội dung; kiểm tra ranh giới mạng tin cậy, TLS và xác thực cert cho traffic nhạy cảm theo môi trường. Chưa xác minh HTTPS/cert thực tế; TLS từ trình duyệt không bảo vệ mọi hop nội bộ |
| SEC-03-V04 — Hiệu lực quyền DB/storage | SQL role script không thể chứng minh ACL/membership/grant có sẵn đã được thu hồi; init chỉ chạy khi tạo volume, CD có sync script. Không đọc pg_roles/grants, bucket ACL/policy hoặc config identity runtime | Sau khi được phép kiểm tra môi trường: lấy báo cáo quyền đã lược secret, kiểm tra cross-schema, PUBLIC schema, membership, superuser/BYPASSRLS, default privileges và các bucket/Filer. Không khẳng định role isolation hoàn toàn chỉ từ tên role |
| SEC-03-V05 — Backup và khôi phục | Tìm có mục tiêu ở README, BE/docker, BE/scripts và .github không thấy quy trình pg_dump/pg_restore, PITR/WAL hoặc backup DB/object/key và restore drill; “restore” NuGet trong CI không phải restore dữ liệu. CD được đọc có sync roles/migrate/start, không thấy backup trước migration ở đoạn triển khai | Có thể backup do hạ tầng ngoài repo thực hiện; chưa có bằng chứng, không khẳng định không tồn tại. Cần chốt RPO/RTO, lịch, retention, nơi lưu độc lập, mã hóa/quyền, backup key, tính nhất quán DB↔object và thử khôi phục bằng dữ liệu giả ở môi trường cô lập |

##### Kế hoạch hoàn thiện SEC-03 trước khi nghiệm thu

1. Ưu tiên C01: thống nhất mô hình credential theo bucket/service và bootstrap; khi được yêu cầu sửa mới cập nhật cấu hình, không sửa secret thật trong repo.
2. Xác định đúng tổ hợp compose/môi trường đang dùng; xác minh port, IAM, TLS, ACL và key bằng bằng chứng cấu hình tối thiểu không chứa secret. Chưa yêu cầu truy cập dữ liệu thật.
3. Lập runbook backup/restore DB + file + key, chốt RPO/RTO và thời hạn; lưu bản backup độc lập với host, hạn chế quyền và mã hóa với quản lý khóa rõ ràng. Không coi copy volume trên cùng máy là đáp ứng đủ.
4. Khi có phạm vi kiểm thử riêng: xác minh ẩn danh bị chặn ở cả S3/Filer/API, cross-bucket/cross-schema bị chặn và restore fixture giả thành công; không chạy trong lượt chỉ đọc này.

Trạng thái SEC-03: **Chờ quyết định** về phương án cấu hình và backup; chưa kiểm chứng các điều kiện nghiệm thu live. SEC-01-V01/V03 được bổ sung bằng chứng source ở đây nhưng vẫn mở về môi trường, backup và vòng đời xóa.

### SEC-04 — Upload và xử lý file

- [x] Đối chiếu tĩnh request/file, định dạng, tên và key trên các đường chính trong bảng dưới; chưa phải kiểm chứng mọi endpoint/runtime.
- [x] Lần đường xử lý chính DOCX/ZIP, PDF, ảnh, OCR/export; ghi giới hạn đang có và thiếu ở từng parser, không suy rộng kiểm soát giữa các service.
- [ ] Kiểm tra cách ly file chưa kiểm tra, malware scanning nếu cần; đánh giá giải pháp trước khi đề xuất package/dịch vụ mới.
- [ ] Kiểm tra file lỗi, upload dở, file mồ côi, quota theo tài khoản và lỗi xử lý có làm lộ dữ liệu không.

Nghiệm thu: file hợp lệ hoạt động; file sai định dạng/oversize bị từ chối; giới hạn xử lý được kiểm chứng bằng fixture an toàn, không chạy PoC; file chưa đạt điều kiện không được phân phối.

#### Kết quả SEC-04 — upload và xử lý file, đọc mã 14/12/2026

**Phạm vi:** API/domain/handler upload avatar, minh chứng và qualification expert, file giải trình, tài liệu khách hàng, attachment vụ việc, mẫu Word admin, tài liệu ingestion; parser AI dùng cho CV/chat; parser upload của crawler; exporter OpenXML/LibreOffice workflow. Không mở file khách hàng, không sinh hoặc chạy fixture/PoC, không chạy parser/test, không cài package hay tra registry/advisory. Chỉ đọc source và cập nhật kế hoạch. Các con số dưới là hằng số/default trong source, không chứng minh cấu hình thực tế.

**Kết luận:** có kiểm soát dung lượng và định dạng ở nhiều lớp; parser DOCX của AI có bảo vệ đáng kể. Tuy nhiên, các đường xử lý không đồng đều: crawler dùng parser khác thiếu giới hạn giải nén tương đương, OCR chưa có ngân sách pixel/RAM và deadline có thể không dừng công việc đang chạy, file lưu thông thường chưa có bước cách ly/quét trước phân phối. Ghi C01…C04 là thiếu sót/điểm cần kiểm chứng; không xác nhận DoS, RCE, SSRF hoặc file độc đã được phát tán.

##### Ma trận upload và kiểm soát

| Đường | Giới hạn / nhận diện / quyền | Lưu và xử lý sau upload |
|---|---|---|
| Avatar | `UserAvatar.cs:10`: 2 MiB, JPEG/PNG/WebP theo magic; `ProfileController.cs:54` giới hạn multipart + 64 KiB | Lưu bytea DB; endpoint avatar công khai có chủ đích. Chưa thấy tái mã hóa ảnh/xóa EXIF hoặc xác minh kích thước pixel; không đưa giấy tờ nhạy cảm vào avatar |
| Expert application/qualification | `ApplicationRules.cs:41/:89/:119`: file 10 MiB, PDF/JPEG/PNG, tối đa 20 file/application; controller application/qualification có request limit; verified applicant và trạng thái nghiệp vụ | Server tạo key theo user/profile/application/qualification/evidence; SafeName dùng Path.GetFileName. Applicant lock tuần tự hóa thao tác application; phát hiện trùng bằng hash. Worker chỉ CV sang AI. Chưa có kết luận quota tổng byte/tài khoản hoặc tất cả lần tái đăng ký |
| Giải trình vi phạm expert | `MyViolationsController.cs:30/:42` tổng request khoảng 50 MiB + 64 KiB; domain tối đa 5 file; handler dùng ValidateContent cho từng upload | Key `violations/{caseId}/{Guid}`; tên qua Path.GetFileName. Controller buffer các file trước domain check; cần đánh giá peak memory/concurrency, không coi tổng request là quota lưu trữ lâu dài |
| Tài liệu khách hàng / attachment case | `ReviewAttachment.cs:9/:12/:60`: 50 MiB/file; PDF/JPEG/PNG/WebP hoặc DOCX có word/document.xml; request + 64 KiB; tên được tách basename, giới hạn 255 | Tài liệu key do server tạo; attachment tối đa 10 mỗi bên/case, trạng thái và membership kiểm tra domain; handler lock case trước đếm/thêm. File có thể được tải khi lưu thành công, chưa thấy quarantine gate |
| Mẫu Word admin | `AdminTemplatesController.cs:13/:140` dùng `KnowledgeManage`, giới hạn 50 MiB + 64 KiB; `TemplateVersion.AttachFile` chỉ DOCX và bản Draft | Key templates/template/version/GUID.docx; không ghi đè key cũ. Người dùng export sẽ dùng mẫu này qua OpenXML và có thể LibreOffice, xem C03. Đầu vào mẫu là staff, không phải mọi người dùng |
| Ingestion tài liệu pháp luật | `KnowledgeDocumentsController` yêu cầu KnowledgeManage; `DocumentFiles.cs:9` 20 MiB PDF/DOCX, kiểm tra bytes/ZIP cấu trúc | Key knowledge/ID; SHA256 và unique file_hash chống trùng; publish DocumentParseRequested. **Crawler** xử lý file, không tự được hưởng giới hạn của parser AI; xem C01 |
| File kèm chat | `ai-service/app/config.py:65`: mặc định 3 file, 5 MiB/file, 10 MiB tổng, 10 trang text/5 trang OCR, 6.000 ký tự; attachment_processor kiểm tra base64 hợp lệ, type bằng parser | JSON/base64 truyền workflow→rag-query→AI; không có tên file làm đường dẫn ghi disk trong processor đã đọc. Giới hạn byte kiểm tra sau decode; DTO .NET/Python chưa chặn độ dài base64 riêng, xem V01. Không coi nhãn ephemeral là bằng chứng mọi tầng không lưu |

**Magic byte không phải kiểm tra toàn vẹn hay quét mã độc:** `BE/common/Domain/FileSignature.cs:23` kiểm tra tiền tố; DOCX ở ReviewAttachment/DocumentFiles chỉ kiểm tra ZIP và có word/document.xml. Điều này ngăn nhiều loại sai định dạng nhưng không chứng minh PDF/ảnh/Word an toàn khi mở. Không phát hiện việc dùng filename khách hàng để chọn executable hoặc đường object trong các luồng trên.

##### Các parser và biện pháp đã có

- **AI DOCX:** `BE/ai-service/app/core/document_extractor.py:25` giới hạn 256 entry, mỗi XML được đọc tối đa 2 MiB, tổng XML được xét 10 MiB, ratio 100; chỉ xét document/header/footer XML. Tại `:268` trở đi kiểm tra metadata và bounded read; chặn DTD/entity trước ET.fromstring. Không extract ZIP ra thư mục nên chưa thấy zip-slip trong nhánh này. Không suy ra mọi entry/nhánh khác cũng được kiểm tra.
- **AI PDF/ảnh/OCR:** có page limit, OCR page limit và truncate text; các lỗi corrupt được chuyển thành kết quả lỗi. `document_extractor.py:362` tạo Pixmap ảnh trực tiếp; `:416` lấy text rồi mới cắt; `:436` render nhiều trang thành list trước OCR. Page count và giới hạn ký tự đầu ra không tự giới hạn peak RAM/pixel/CPU.
- **LibreOffice:** `BE/workflow/Infrastructure/Documents/DocxToPdfConverter.cs:11/:48/:52` timeout 30 giây và kill process tree, executable từ cấu hình admin hoặc danh sách cố định, UseShellExecute=false. Thư mục/profile tạm riêng GUID, finally cleanup best effort. Không gọi shell với tên file do khách hàng cung cấp. Timeout này không bao phủ bước OpenXML trước đó.
- **Cleanup:** UploadDocument, AddAttachment, AddEvidence, UploadTemplateFile và ingestion UploadDocument có xóa object mới khi save/commit lỗi; đổi template xóa key cũ sau save. Xóa dùng best effort, thiếu bằng chứng janitor/retry xử lý object mồ côi. Các lần PutAsync thất bại/dở giữa chừng và nhiều file giải trình cần kiểm tra sâu riêng; chưa chứng minh mọi partial upload được dọn.

##### Thiếu sót và phương án tối thiểu để đề xuất

| ID | Điều kiện / bằng chứng / tác động chưa kiểm chứng | Hướng sửa và nghiệm thu sau này |
|---|---|---|
| SEC-04-C01 — Parser crawler thiếu giới hạn DOCX tương đương AI | `crawler/worker.py:211–215`: ZipFile → package.read(word/document.xml) toàn bộ → ET.fromstring; ingestion chỉ giới hạn file nén 20 MiB và sự tồn tại entry. Caller handle_parse nhận file upload của KnowledgeManage. Có đường giải nén/phân tích không chặn kích thước XML/ratio/số entry tại đây; chưa chạy file nén bất thường, chưa xác nhận DoS hoặc XXE. Không coi quyền staff upload là nguồn hoàn toàn tin cậy | Ưu tiên giới hạn entry/ratio/tổng byte, bounded read và từ chối DTD/entity trước parse; áp chính sách nhất quán với AI nhưng không import chéo service tùy tiện. Test fixture giả an toàn cho từng giới hạn và hồi quy tài liệu hợp lệ; kiểm tra thêm timeout/concurrency worker. Không chỉ sửa hàm nhận diện upload |
| SEC-04-C02 — Giới hạn tài nguyên OCR/parser chưa đầy đủ | AI tạo Pixmap/render PDF không có pixel cap trong nhánh đã đọc; deadline ở `attachment_processor.py:59/:139` kiểm tra trước/sau file, không cắt ngang lời gọi extract_document_text/OCR. CV endpoint `routes.py:577/:585` async đọc toàn file rồi gọi extractor đồng bộ; timeout HTTP .NET/LLM không chứng minh việc OCR đã bị dừng. Crawler PDF `src/storage.py:29` đọc text các trang; `src/ocr.py:59` có giới hạn số trang nhưng chưa có timeout mỗi lời gọi image_to_string trong đoạn đọc | Kiểm tra kích thước ảnh/trang trước render, cap tổng pixel/bộ nhớ, xử lý từng trang; chạy parser/OCR trong worker/process có timeout dừng được và giới hạn concurrency/CPU/RAM. Không chỉ dùng cancellation client hoặc chặn số trang. Test bằng fixture nhỏ và mô phỏng timeout, không chạy PoC gây cạn tài nguyên |
| SEC-04-C03 — Mẫu DOCX được xử lý trong ngữ cảnh service | `TemplateVersion.cs:36` chấp nhận DOCX qua kiểm tra cấu trúc đơn giản; `DocxTemplateFiller.cs:59` mở bằng OpenXML không có OpenSettings giới hạn riêng trong call; exporter `DocumentFileExporter.cs:31/:42` đưa mẫu đã điền vào LibreOffice. Không thấy loại bỏ external relationships/embedded content hoặc sandbox network/filesystem/CPU/RAM trong converter; chưa phân tích hành vi chính xác của thư viện/LibreOffice phiên bản cài | Chỉ xét nguy cơ khi mẫu do staff đưa vào hoặc nguồn mẫu bị chiếm; chưa khẳng định macro chạy, external fetch, SSRF, XXE hay đọc file host. Đề xuất validate allowlist package/relationships, bound XML trước fill, worker chuyển đổi cô lập, không quyền đọc secret/mạng ngoài, giới hạn output/temp. Giữ timeout đã có; kiểm chứng parser/version trong phạm vi được phép, không tự fetch package |
| SEC-04-C04 — Chưa có bước kiểm dịch trước phân phối | Trong handler/domain/API đã đọc không thấy AV/quarantine state hoặc download gate dựa kết quả scan. Tìm có mục tiêu mã malware/quarantine/clamav/antivirus không có kết quả liên quan. Kiểm tra signature không thay thế quét; kết quả trích xuất AI cũng không phải verdict sạch | Đây là thiếu kiểm soát phòng vệ trong phạm vi source, chưa phải bằng chứng file chứa mã độc hay lỗ hổng parser. Chốt chính sách: pending→clean/rejected/error, file pending/error không phát cho bên khác; scan local/worker nếu phù hợp, timeout/retry/fail policy, bảo vệ file tạm. Phải đánh giá package/schema/chi phí và xin xác nhận theo AGENTS.md khi triển khai; không tự gửi CCCD đến dịch vụ quét công cộng |

##### Những điểm còn cần kiểm tra

- **SEC-04-V01 — Trước khi decode/buffer:** controller multipart có cap, nhưng tạo MemoryStream và ToArray làm nhiều bản sao; chat DTO `AiChatRequests.cs:12`, Python `chat_dto.py:84` không có max length base64 riêng. Processor kiểm tra file/tổng bytes sau b64decode; cần chặn độ dài encoded/request và số file sớm. Không khẳng định request vô hạn: Kestrel/proxy có thể có default limit; chưa kiểm tra tất cả lớp/runtimes.
- **SEC-04-V02 — Quota và song song:** đã thấy count theo application/case, không đủ kết luận quota tổng storage theo user/doanh nghiệp hoặc số job OCR/export. Compose prod tìm có mục tiêu chưa thấy mem_limit/pids/CPU rõ cho các đường này; chưa xác minh orchestration ngoài repo. Rate limit request không thay thế quota bytes/job.
- **SEC-04-V03 — File lỗi, tạm và trình xem:** cleanup best effort và private/no-store đã có ở các API file. Cần đánh giá quyền thư mục temp, file lưu sau crash, retry cleanup, EXIF, FE Blob preview và nội dung chủ động; chưa kết luận an toàn toàn bộ preview hoặc XSS. Avatar được public/cache dài có chủ đích nên phải tránh sử dụng để chứa giấy tờ.
- **SEC-04-V04 — Kiểm chứng:** chỉ đọc `BE/ai-service/tests/unit/test_document_extractor.py:244` có case DOCX corrupt/DTD/ratio/entry/size, không chạy test. Test các parser khác, boundary HTTP thực, scan failure, timeout và cleanup giữa các lần ghi vẫn chưa được xác minh.

**Trạng thái SEC-04: Chờ quyết định.** C01/C02 cần ưu tiên lập bản sửa giới hạn xử lý; C03/C04 cần chốt kiến trúc cách ly/kiểm dịch. Không đánh dấu nghiệm thu chỉ vì kiểm tra extension, magic hoặc có timeout ở một nhánh. Không thay đổi code/config/schema/package và không thử mở file thật trong task này.

### SEC-05 — Hạn chế rò rỉ dữ liệu

- [x] Đọc DTO/API marketplace, ngân hàng user/staff và kết quả hồ sơ chính; đối chiếu gateway no-store. Chưa bao phủ mọi endpoint/field mapping.
- [x] Đọc log lỗi, debug trace AI, email/auth/notification và realtime chính; ghi điểm còn cần xác minh, không coi việc đã đọc là đã khắc phục.
- [ ] Hoàn tất mọi luồng AI/OCR/screening và chính sách bên nhận/lưu giữ: đã có bản đồ source, chưa xác minh runtime/provider, consent và mọi bản sao.
- [ ] Hoàn tất FE render/cache và logout: đã đọc auth/token/query cache, storage chính và realtime; chưa kiểm chứng toàn bộ component state, preview, HTTP cache hoặc mọi thư viện render.

Nghiệm thu: tài liệu hóa bên nhận và dữ liệu được gửi; output/log/cache kiểm tra bằng dữ liệu giả không lộ trường không cần thiết; giữ nguyên chức năng được phép.

#### Kết quả SEC-05 — các kênh rò rỉ dữ liệu, đọc mã 14/12/2026

**Giới hạn:** chỉ đọc mã DTO/handler/middleware, AI client/parser/trace, một số email consumer/template, realtime và FE storage/cache. Không đọc log đang chạy, email thật, browser profile/storage, hồ sơ, DB hoặc traffic. Không gọi AI/SMTP/analytics, không chạy ứng dụng/test. Không đọc secret. Không xác nhận người ngoài đã nhận dữ liệu hoặc có sự cố rò rỉ thực tế.

##### Ma trận kênh và kiểm soát

| Kênh | Dữ liệu / kiểm soát có trong source | Kết luận và phần còn mở |
|---|---|---|
| API marketplace công khai | `BE/expert/Application/DTOs/Responses/MarketplaceResponses.cs:15`: DTO riêng chỉ tên/chức danh/công ty/vị trí/bio/lĩnh vực/rating/giá… không chứa CV, file evidence, email, số tài khoản hay ngày sinh | Bio/Highlights do người dùng nhập vẫn có thể chứa thông tin riêng tư; chưa kiểm tra mọi mapping và API public. Không đánh đồng public profile với public hồ sơ xét duyệt |
| API ngân hàng user và staff | `BankAccountResponse.cs` trả last4; `ListBankAccountsForReview.cs` gọi protector.Reveal cho cả trang, DTO staff có full number/chủ tài khoản/email; `AdminBankAccountsController.cs:14` yêu cầu PayoutManage + RequireSessionCheck | Full number ở staff là chủ đích được ghi trong remarks, chưa phải vượt quyền. Cần chốt có thể masked mặc định và reveal theo từng hồ sơ hay không; ghi ai đã reveal ở SEC-06. Không áp dụng câu “chỉ last4 ra khỏi service” của DTO user cho mọi endpoint |
| Hồ sơ expert/reviewer | `ReviewDescriber.cs` có snapshot, lịch sử và kết quả trích xuất CV; quyền reviewer rộng đã ghi SEC-02-P01 | Siết file mà không siết detail/history/extraction vẫn không đủ nếu chính sách giới hạn theo phân công. Chưa kết luận mọi trường đều cần cho mọi trạng thái/vai trò |
| Cache/header API | `BE/gateway/Security/SecurityHeadersMiddleware.cs:17`: nosniff, DENY, no-referrer; API đặt no-store nếu upstream chưa đặt CacheControl. File riêng ở SEC-02 đặt private,no-store | Không ghi thiếu cache header chỉ vì controller ngân hàng không tự đặt. Chưa kiểm chứng route thực, CDN, service bị gọi trực tiếp, FE asset CSP hoặc proxy override. Header không thu hồi file đã tải về máy người dùng |
| AI: CV, chat và drafting | CV bytes→ai-service→text/OCR→Ollama; chat gửi question/history/context/file base64; drafting gửi snapshot JSON. `BE/ai-service/app/core/models.py:26/:41` dùng OLLAMA_BASE_URL cho embedding/chat; CV client HTTP riêng cũng dùng setting này | Chưa thấy bước che thông tin cá nhân trước tất cả nhánh model. Truncate số ký tự không phải ẩn danh. Model host mặc định local không chứng minh runtime nội bộ; việc upload/chọn sinh nháp không tự chứng minh có chính sách đồng ý/chuyển dữ liệu phù hợp |
| Log ứng dụng và upstream error | `RagQueryClient.cs:56/:123`, `AiDraftingClient.cs:111`, `BE/rag-query/Services/ChatAiClient.cs:67/:129` log nguyên error body; common exception handler log AppException.Message và exception chi tiết | C01 bên dưới. Không thấy blanket HTTP request-body logging trong phạm vi tìm có mục tiêu ở common, nhưng không thể kết luận không có tại proxy/agent/hạ tầng |
| Debug AI | `api/dependencies.py:38` chỉ bật X-Debug-Trace=1 khi internal key cấu hình không rỗng và so sánh đúng; `core/debug_trace.py:134` giữ raw_output tối đa 4.000 ký tự, rewritten question/chunks/verdict/log trong response khi bật | Không phải debug công khai tự do. Cần hạn chế scope internal key, ai bật, nơi giữ artifact và môi trường prod. Trong client .NET đã đọc chưa thấy forward debug header từ người dùng; chưa chứng minh đường bypass |
| Email và bản sao message | Auth consumer gửi tới m.Email và bỏ message hết hạn; template auth có OTP/link; template quyết định có note/reason, thông báo payout có dữ liệu số tiền. SmtpEmailSender dùng TLS theo option EnableSsl, mặc định true, gửi riêng một người nhận, các consumer đã đọc đính kèm logo | Nội dung nhạy cảm trở thành bản sao ngoài DB chính (broker/outbox, SMTP/mailbox). HTML templates đã đọc dùng HtmlEncoder, không thấy đính kèm CCCD/file hồ sơ trong các consumer này. Chưa kiểm tra mọi template, retention, DLQ, địa chỉ cũ, provider runtime hoặc TLS thực |
| Realtime | `RealtimeChangedConsumer.cs:22` chỉ gửi Topic; `NotificationPush.cs:35` chỉ Id/Type, nội dung refetch qua REST. `NotificationConnections.cs` chọn UserIds hoặc permission, kiểm tra expiry/revocation và fail closed trước gửi | Không gửi raw hồ sơ/file trong hai loại payload này. Session expiry/revocation có bảo vệ trong working tree; vẫn cần kiểm tra thay đổi quyền và regression SEC-08. Topic/nhịp sự kiện chỉ là metadata, không phải nội dung hồ sơ |
| WebSocket token | SignalR FE accessTokenFactory; server chỉ nhận query access_token trên hub path (`RealtimeSetup.cs`, `JwtAuth.cs:66`) | Cơ chế browser cần dùng cho WebSocket, không mặc định là lỗi. Token trong URL có thể lọt access log/telemetry nếu hạ tầng ghi query; chưa có bằng chứng logs thực. Cần redaction và HTTPS end-to-end theo SEC-03/09 |
| Browser auth/cache | `authStore.ts:57/:87`: token chỉ memory, persisted user/isAuthenticated; BroadcastChannel chia sẻ session cùng origin. `query-client.ts:10` cancel/clear queries khi logout/đổi user; refresh cookie HttpOnly, SameSite Strict, Secure theo config (`RefreshCookie.cs:46`) | Memory token vẫn có thể bị script cùng origin/XSS tiếp cận; không gọi đây là phòng chống XSS đầy đủ. User persisted gồm email/name/phone/roles…; chi tiết C02. Chưa test logout/tab race/component state |
| Browser dữ liệu khác | `credits/hooks/paymentSession.ts:5/:63` lưu Topup vào localStorage theo user+scope, hạn đọc 24h; `reviewer/queueContext.ts:16` lưu filter/search vào sessionStorage; crosscheckDraft lưu ID/check state | Có dữ liệu còn lưu sau logout vì clearPrivateQueries không xóa các key này. Không thấy lưu raw CCCD/file chat vào localStorage trong phạm vi tìm có mục tiêu. Chưa chứng minh không có bản sao ở memory, download, cache/extension hoặc thư viện ngoài source |

##### Các điểm cần giảm dữ liệu / xác minh trước khi sửa

**SEC-05-C01 — Ghi nguyên error body từ AI vào log.**

- Chuỗi nguồn→sink có trong code: file chat có tên do người dùng đặt; `BE/ai-service/app/modules/rag/attachment_processor.py` tạo HTTPException detail kèm tên file khi invalid base64/oversize/unreadable; rag-query đọc rawError và log, workflow cũng log ErrorBody khi upstream thất bại. Các nhánh drafting tương tự log nguyên body thay vì error code.
- Nếu tên file hoặc error response chứa thông tin thuế/CCCD/tài chính, dữ liệu đó đi vào log; chưa đọc log thật và chưa kiểm chứng body lỗi cụ thể qua runtime. Không khẳng định mọi nội dung file hay password bị log. Lỗi validation có thể echo input tùy framework/version: cần kiểm tra an toàn riêng, chưa gắn nhãn đã xác nhận base64 toàn file bị log.
- `BE/common/Api/GlobalExceptionHandler.cs:26` log mã và AppException.Message; unexpected response 500 chung, không trả stack trace cho client, nhưng server log giữ exception. `BE/ai-service/app/api/exception_handlers.py` trả message chung cho unexpected error, vẫn log exception. Bảo vệ response không đồng nghĩa log đã sạch.
- Hướng sửa tối thiểu: allowlist status/error code/trace ID, bỏ raw body khỏi log vận hành; không log input/filename tự do hoặc exception chứa payload, giới hạn độ dài chỉ là lớp phụ. Xem lại validator lỗi và phân quyền/retention log. Có thể kiểm tra với dữ liệu giả gắn marker, assert marker không ra log; chưa chạy ở lượt này.

**SEC-05-C02 — Dữ liệu cá nhân/thanh toán lưu bền vững trên trình duyệt.**

- `FE/src/features/auth/store/authStore.ts:87` partialize lưu toàn object User (type có email, name, phone, roles/permissions…), không lưu access token. `clearSession` xóa user state và query cache; payment record riêng vẫn còn.
- `FE/src/features/credits/hooks/paymentSession.ts:63` lưu payment gồm amount, checkoutUrl, qrCode, ID/thời hạn. read kiểm tra tuổi 24h và key theo user, nhưng không phải mã hóa hay xóa vật lý tự động; điều kiện hết hạn không chứng minh key đã bị remove. `reviewer.queueContext` có search có thể chứa tên/email người được tìm, chưa thấy gắn namespace user ở key.
- Điều kiện rủi ro: người có quyền đọc browser profile/local storage hoặc script cùng origin có thể xem các bản sao này. Không tự tạo quyền đọc API của tài khoản khác; chưa chứng minh account-switch UI thực sự hiển thị dữ liệu cũ. Không coi ID người dùng trong key là ACL.
- Hướng sửa tối thiểu cần chốt: persist ít trường UI nhất, tránh phone/email nếu không cần, đưa payment recovery sang memory/session hoặc xóa có scope khi logout; kiểm kê và dọn sessionStorage chứa search lúc đổi user. Cân nhắc yêu cầu khôi phục thanh toán giữa các tab/reload; không phá UX bằng xóa mọi localStorage không phân loại.

**SEC-05-P01 — Nội dung được phép đi AI, email và debug.**

- Giữ liên kết SEC-01-D04: cần bảng allowlist theo use case, nơi model/provider chạy, quyền truy cập prompt/response, retention và cơ chế giảm/che dữ liệu. Không mặc định gửi toàn hồ sơ thuế là cần cho mọi tác vụ.
- Email notes/reasons là free text: có thể chứa thông tin cá nhân dù template HTML encode đúng. Đề xuất email thông báo trạng thái/link đăng nhập, để chi tiết nhạy cảm trong hệ thống khi phù hợp; OTP/link reset vẫn phải gửi theo đúng mục đích. Không chỉ thay format HTML và coi dữ liệu đã an toàn.
- Staff API trả full number trên cả trang là hành vi có chủ đích; cân nhắc masked mặc định/reveal riêng và audit theo SEC-06, không gọi là lỗi vượt quyền đã xác nhận.
- Debug trace có kiểm tra key và giới hạn output, nhưng giới hạn ký tự không phải redaction. Chốt tắt/giới hạn quyền debug ở production và retention artifact; không thêm kênh debug cho client thông thường.

##### Phần chưa kiểm chứng và tiêu chí tiếp theo

- **SEC-05-V01:** quyền/retention/scrubbing log thực tế, access log URL access_token, broker/DLQ/outbox email/AI debug, SMTP/provider và key scope. Không mở các nguồn dữ liệu thật trong task này.
- **SEC-05-V02:** mọi DTO public/internal, audit-log payload tự do, notification template/message khác và phản hồi lỗi của framework. Việc đã kiểm tra một DTO không chứng minh tất cả dữ liệu được che.
- **SEC-05-V03:** FE tìm có mục tiêu không thấy dangerouslySetInnerHTML/innerHTML/rehypeRaw ở source đã tìm; không chứng minh không có XSS, parser preview an toàn hoặc script bên thứ ba không đọc được DOM. Chưa rà hết dependency, CSP frontend, script động, extension hoặc analytics cấu hình ngoài repo; không gọi registry.
- **SEC-05-V04:** chưa chạy test marker giả cho log/email/realtime/cache, chưa kiểm tra 2 user/2 tab/logout/relogin/in-flight request, download Blob cleanup và component state. Query cache clear không bảo đảm mọi bản sao đã biến mất.
- Khi được yêu cầu triển khai/kiểm thử: dùng marker giả thay CCCD/tài chính, đối chiếu payload từng kênh với allowlist; assert không có marker ở log hoặc payload không cần thiết; kiểm tra unauthorized refetch, cache/logout và debug thiếu/sai key bị từ chối. Không gửi marker hay tài liệu thật tới dịch vụ ngoài trong phạm vi hiện tại.

**Trạng thái SEC-05: Chờ quyết định.** Chưa xác nhận một sự cố lộ dữ liệu hay bypass mới; C01 có đường log dữ liệu lỗi rõ trong source, C02 là bản sao bền vững cần giảm theo chính sách. Chưa sửa code, không test và chưa đạt toàn bộ nghiệm thu.

### SEC-06 — Đặc quyền và lưu vết

- [ ] Hoàn tất cấp/thu hồi vai trò và MFA: đã đọc permission/session và các use case quản trị, chưa xác minh cấp quyền vận hành/IdP thực tế.
- [x] Đối chiếu sự kiện audit hiện có với nhu cầu lưu vết đọc/tải nhạy cảm; ghi khoảng trống và danh sách cần bổ sung, chưa triển khai.
- [x] Đọc contract/entity/consumer audit và các callsite có mục tiêu; ghi trường có/thiếu và dữ liệu free text cần giảm.
- [ ] Kiểm tra quyền đọc/sửa log, thời hạn lưu, cảnh báo tải hàng loạt và giới hạn tải/export.

Nghiệm thu: truy được ai đã truy cập gì; người thường không đọc/sửa log; kiểm soát đặc quyền có test và kế hoạch khôi phục tài khoản.

#### Kết quả SEC-06 — tài khoản đặc quyền và audit trail, đọc mã 14/12/2026

**Phạm vi:** permission matrix, danh tính trong JWT, đăng ký/phát/refresh phiên, khóa/mở khóa/reset do admin, controller staff liên quan, audit writers/outbox/consumer/entity/API/migration và guard phiên. Không đọc tài khoản, audit log, grants DB hay broker thực tế. Không chạy test, gọi API/IdP, sửa role/secret/config hoặc source. Các cơ chế có trong working tree chưa được kiểm chứng lại ở lượt này.

##### Những kiểm soát đã có

| Kiểm soát | Bằng chứng | Giới hạn kết luận |
|---|---|---|
| Permission theo vai trò | `BE/auth/Application/Common/PermissionMatrix.cs:40`: AUTHOR_REVIEWER có ExpertReview; SYSTEM_ADMIN có UserManage/PayoutManage/ExpertApprove/DisputeResolve/PricingManage; KnowledgeAdmin riêng. `RequirePermissionAttribute.cs:15` kiểm tra claim | Không coi người đăng nhập là staff; không xác minh tài khoản nào đang có role trên DB thật |
| Đăng ký không chọn role staff | `Register.cs:39`, `GoogleLogin.cs:78` thêm USER; `UserRepository.cs:43` gắn role qua repository; tìm có mục tiêu controller/DTO admin không thấy API cấp staff role tùy ý | Không kết luận không thể cấp staff ở công cụ/vận hành khác. Quy trình bootstrap, phê duyệt cấp quyền, thu hồi và tài khoản khẩn cấp vẫn chưa xác minh |
| Quyền khi phát/refresh token | `SessionIssuer.cs:26` gọi profile reader để lấy Roles/Permissions trước phát JWT; refresh đi qua IssueAsync | Quyền trong token là snapshot. Nếu thay role trực tiếp trong DB mà không tăng token version/thu hồi phiên, chưa có bằng chứng mọi token đang sống đổi quyền tức thì. Không có API đổi role được xác nhận trong phạm vi đọc để kết luận lỗi cụ thể |
| Khóa tài khoản | `SuspendUser.cs:34–53`: lock DB row, domain cấm tự khóa (`User.cs:187`), yêu cầu reason, revoke all + durable revocation outbox, account status event, audit trong transaction và publish revocation sau commit | Có bảo vệ hành động và lưu vết; chưa chạy regression hoặc mô phỏng Redis outage. Self-lock guard không chứng minh có bảo vệ tài khoản admin cuối cùng |
| Thao tác nhạy cảm có session check | Admin lock/unlock/keep-lock/password-reset, reassign reviewer, admin bank account controller… dùng RequireSessionCheck; `SessionRevocationCheck.cs:55` chặn khi không kiểm tra được revocation | Session check không phải MFA, không kiểm tra auth_time hoặc bắt nhập lại mật khẩu. Không suy rộng thuộc tính này tới mọi GET tải file |
| Admin reset password | `SendUserPasswordReset.cs:27` yêu cầu reason, khóa user, gửi reset về email của user, ghi audit; controller RequireSessionCheck | Không thấy admin đặt password tùy ý hoặc nhận reset token trong response ở đường đã đọc; cần kiểm tra kênh recovery và người có quyền email riêng |
| Audit thao tác thay đổi | Auth/expert AuditTrailWriter và BillingAudit đưa AuditRecordedEvent vào outbox cùng unit of work; callsite lock, quyết định hồ sơ, đổi policy, bank verify/reject… | Có audit cho nhiều thao tác staff; không suy ra tất cả thao tác hoặc read/download đều được ghi. Workflow có lịch sử nghiệp vụ riêng, tìm có mục tiêu chưa thấy dùng AuditRecordedEvent trong source workflow |
| Audit consumer/read API | `AuditRecordedConsumer.cs:16` dedupe theo ID và insert; `AuditLogsController.cs:15` UserManage, chỉ GET, filter theo actor/entity/action/time, page tối đa 100 | Không có HTTP sửa/xóa log trong controller đã đọc. Kiểm tra tồn tại rồi insert chưa phải bằng chứng mọi race/độ bền đều được kiểm chứng; chưa xem DLQ/retry vận hành |
| Giảm dữ liệu audit ngân hàng | `ReviewBankAccount.cs:101` audit bank name/last4/holder/reason, không full account number | Có PII/free text; phải có allowlist và retention, không coi JSON Detail là vô hại |

##### Các khoảng trống và hướng xử lý

**SEC-06-C01 — Chưa lưu vết đủ hành vi xem/tải dữ liệu nhạy cảm.**

- Trong handler đã đọc: OpenEvidence, OpenApplicationEvidence, OpenQualificationEvidence, OpenExcuseFile, OpenDocumentVersionFile, OpenAttachment/OpenSourceFile và ListBankAccountsForReview không phát audit event ghi người xem/tải/reveal. Access log tổng quát, nếu có, không tự chứng minh ai đã xem file nào và với quyền nào.
- `BE/common/Contracts/AuditEvents.cs` và `BE/notification/Entities/AuditLog.cs` có event ID, service/entity/resource ID, action, actor và thời gian; chưa có trường outcome/correlation ID chuyên biệt. Detail tùy ý có thể chứa chúng nhưng chưa có contract/ngữ nghĩa bắt buộc. Không có bằng chứng mọi lần từ chối truy cập được đưa vào audit trail có actor/resource.
- Hệ quả: hiện chưa đủ cơ sở đáp ứng “ai đã xem/tải CCCD hay số liệu công ty” từ audit pipeline này. Đây là thiếu độ bao phủ lưu vết trong source, không phải bằng chứng API đã bị vượt quyền.
- Hướng sửa tối thiểu để chốt: sự kiện riêng cho view sensitive detail, request download/export, reveal bank number và denied attempt đáng chú ý; actor từ principal, resource ID/version, action/outcome, UTC/correlation ID và lý do/quyền truy cập tối thiểu. Không log bytes, CCCD, token hoặc full bank number. Nếu ghi khi mở stream, gọi là yêu cầu tải được chấp nhận, không khẳng định client tải hoàn tất.
- Cần quyết định: nếu audit sink lỗi thì từ chối đọc hay xếp hàng bền vững; tránh ghi đồng bộ DB trong middleware, tôn trọng Application abstraction/AGENTS.md. Đổi contract/schema/common cần phê duyệt đúng phạm vi; không thực hiện ở lượt này.

**SEC-06-C02 — Một số API đọc nhạy cảm vẫn có thể cho qua khi Redis không xác minh được phiên.**

- `BE/common/Security/SessionRevocationCheck.cs:41` khi store trả null đánh dấu unchecked, không reject JWT; chỉ RequireSessionCheck mới trả 503.
- GET file ở ApplicationsController, ApplicationReviewsController, QualificationReviewsController, ReviewCaseAttachmentsController và source/attachment admin dispute đã đọc không gắn RequireSessionCheck ở class/action. DocumentController có RequireSessionCheck cho generate-draft nhưng không phải mặc định mọi GET file. Admin bank account controller ngược lại có bảo vệ ở class.
- Điều kiện rủi ro: người giữ JWT còn hạn và đủ owner/permission, nhưng phiên thực tế đã bị thu hồi hoặc cần thu hồi trong lúc Redis không kiểm tra được, có thể qua các guard đọc này. Không phải người ngoài tự đọc bằng ID; không chạy mô phỏng outage, chưa kết luận runtime đang gặp tình trạng đó. Đây là hành vi fail-open có chủ đích ở lớp chung, cần phân loại các API chứa CCCD/tài liệu thuế là nhạy cảm hay không.
- Hướng sửa tối thiểu đề xuất: gắn fail-closed cho đúng read/detail/file/export nhạy cảm, không chỉ thao tác ghi; thống nhất với SEC-02-P01/P02/P03. Kiểm tra outage/khôi phục bằng fake revocation store và dữ liệu giả sau khi được phép triển khai/test. Không đổi toàn hệ thống sang fail-closed thiếu đánh giá availability.

**SEC-06-C03 — Chưa thấy MFA/step-up cho vai trò đặc quyền trong source được kiểm tra.**

- Tìm có mục tiêu MFA/TOTP/TwoFactor/WebAuthn/amr/auth_time ở auth/common không thấy implementation phù hợp; endpoint quản trị kiểm tra bearer permission/session nhưng chưa yêu cầu yếu tố thứ hai hay xác thực lại gần đây. Google sign-in không tự chứng minh IdP đã áp MFA bắt buộc cho staff.
- Đây là khoảng trống phòng vệ khi tài khoản/phiên staff bị chiếm, không phải chứng minh vượt xác thực. Chưa biết chính sách IdP/VPN/SSO vận hành bên ngoài repo.
- Cần chốt phương án MFA staff, lúc nào step-up (đổi quyền, reveal/export hàng loạt, payout/recovery), thiết bị/phiên tin cậy, recovery và tài khoản khẩn cấp. Không tự thêm package, migration hoặc chặn toàn bộ tài khoản hiện có. Không coi email verification OTP là MFA đăng nhập.

**SEC-06-C04 — Audit log mới append-only theo code, chưa có bằng chứng chống sửa ở tầng lưu trữ.**

- Entity private setter, consumer chỉ insert và HTTP GET không ngăn DB owner sửa/xóa. Mapping/migration audit đã đọc tạo bảng/index, chưa thấy trigger/grant cấm UPDATE/DELETE hoặc bản sao độc lập; theo script SEC-03, service notification sở hữu schema của mình.
- Nếu service notification/DB owner bị chiếm, chưa có bằng chứng log được bảo toàn độc lập. Không khẳng định có ai đã sửa log; không gộp app admin đọc log với DB owner có quyền ghi.
- Đề xuất tách role ghi audit chỉ INSERT và role đọc theo nhu cầu, giới hạn DB owner/migration, bản sao bảo toàn độc lập/tamper evidence theo yêu cầu; xác minh retention, backup, quyền operator và cảnh báo mất luồng audit. Cần thiết kế quyền đúng vì owner có thể vượt grant trên bảng mình sở hữu; chỉ private set không giải quyết.

##### Các quyết định và bằng chứng còn thiếu

- **SEC-06-V01 — Vòng đời quyền staff:** danh sách vai trò thực tế, ai có quyền cấp/thu hồi, có hai người phê duyệt không, tách tài khoản thường/staff, offboarding, bảo vệ admin cuối cùng, key/IdP recovery. Chỉ cần bằng chứng quy trình đã lược dữ liệu; không truy vấn danh sách user thật trong task này.
- **SEC-06-V02 — Giám sát truy cập hàng loạt:** gateway rate limiter có default 300 request/phút API và 30/phút auth (`GatewayRateLimitSetup.cs:13`); không thấy giới hạn byte/export riêng hoặc cảnh báo tải nhiều hồ sơ trong phần code được đọc. Request rate limit không thay audit/anomaly detection; chưa xác minh policy route và hệ thống giám sát ngoài repo.
- **SEC-06-V03 — Nội dung/độ bền audit:** Detail JSON có reason/note/holder name; reader trả nguyên Detail cho UserManage. Cần allowlist, redaction, độ dài, retention, phân quyền riêng người xem audit nhạy cảm; kiểm tra outbox backlog, broker/DLQ, duplicate/race, thứ tự và mất message bằng fixture giả. Chưa chạy test.
- **SEC-06-V04 — Nghiệm thu cần dữ liệu giả:** staff/non-staff; thiếu permission; token revoked; store unavailable; role bị thu hồi; failed step-up; view/download/reveal/export/denied tạo đúng event và không chứa marker PII; app runtime không sửa/xóa log; mọi hoạt động hợp lệ vẫn chạy. Chưa thực hiện bất kỳ bước runtime nào.

**Trạng thái SEC-06: Chờ quyết định.** Có bằng chứng source về khoảng trống read audit và khác biệt fail-open/fail-closed; chưa chứng nhận audit trail đầy đủ hoặc tài khoản staff đã được bảo vệ bằng MFA. C01/C02 cần ưu tiên trước khi tiếp nhận dữ liệu nhạy cảm thật, dù nhóm SEC-06 ban đầu xếp P1. Không sửa code, contract, schema hoặc quyền thực tế.

### SEC-07 — Vòng đời và xóa dữ liệu

- [ ] Chốt thời hạn lưu theo từng loại hồ sơ và nhu cầu nghiệp vụ; không tự đặt thời hạn pháp lý.
- [x] Đọc các đường remove/delete chính, trạng thái hồ sơ đã nộp và case đóng; ghi rõ chưa tìm thấy quy trình xóa tài khoản end-to-end trong phạm vi đọc.
- [x] Liệt kê dữ liệu còn lại và các tầng bản sao cần xử lý trong bảng SEC-07; chưa thiết kế/triển khai chính sách cuối cùng.
- [ ] Hoàn tất thu hồi chia sẻ và kiểm chứng xóa: đã ghi guard/quy trình hiện có, chưa test retry/idempotency/restore hoặc đối chiếu runtime.

Nghiệm thu: có chính sách được duyệt và kiểm tra bằng dữ liệu giả; không xóa dữ liệu thật; không tuyên bố xóa hoàn toàn khi bản sao chưa được xử lý.

#### Kết quả SEC-07 — vòng đời, chia sẻ và xóa dữ liệu, đọc mã 14/12/2026

**Phạm vi:** use case xóa chat/tài liệu/attachment/evidence/avatar/bank account, soft-delete ingestion, guard trạng thái domain, EF mapping liên quan, outbox publisher và tìm có mục tiêu các tác vụ retention/cleanup. Không chạy SQL, job xóa, restore, API hoặc test; không đọc dữ liệu thật. Chưa đối chiếu nghĩa vụ lưu giữ pháp lý hoặc cam kết sản phẩm; không tự chọn số ngày lưu.

##### Ma trận vòng đời thực tế từ source

| Dữ liệu / hành động | Điều kiện và cách xóa đang có | Dữ liệu còn lại / giới hạn |
|---|---|---|
| Chat AI: xóa một hoặc tất cả hội thoại | `DeleteConversation.cs:33` kiểm tra owner; DeleteAllConversations lấy các conversation theo UserId; remove + SaveChanges. `WorkflowDbContext.cs:155` chat_message FK cascade | AiUsage được detach ConversationId/QuestionId, **vẫn giữ UserId và số liệu tính phí**, không phải ẩn danh. Chưa có lệnh phối hợp xóa prompt/model log/debug, vector, email/backup hoặc các bản nháp đã chuyển từ chat |
| Tài liệu thuế khách hàng | `Document.cs:112` chỉ owner, không InReview/Verified và không có review case nào; `DeleteDocument` xóa DB rồi DeleteQuietly từng file version | Chỉ cần case từng tồn tại, kể cả đóng, là không được xóa qua đường này. Snapshot/version thuộc document nằm trong quan hệ EF; chưa kiểm thử cascade DB thực. File xóa lỗi có thể còn dù metadata đã mất |
| Attachment vụ việc | `ReviewCase.Attachments.cs:65` undo của uploader, trạng thái cho phép; expert trước delivery có ngoại lệ, còn lại trong 15 phút; `RemoveAttachment.cs:31` xóa record rồi object | Không phải API yêu cầu xóa dữ liệu sau vụ việc; case đóng/disputed không xóa qua undo. Bên kia có thể đã tải một bản, không thu hồi được bản đó bằng xóa object |
| Evidence application | `ExpertApplication.cs:205`: CanEdit hoặc bổ sung mới sau SubmittedAt; RemoveEvidence kiểm tra application hiện tại/ownership, lock, commit rồi xóa file best effort | Hồ sơ đã nộp và lịch sử không phải dữ liệu người dùng tự xóa tùy ý. ProfileSnapshot, kết quả sàng lọc/ParsedMeta và event có thể giữ bản sao thông tin; không thấy TTL thống nhất trong phạm vi đọc |
| Evidence qualification | `Domain/Qualifications/ExpertServiceQualification.cs:131`: chỉ file gắn qualification đó, đang được nhận evidence và sau mốc SubmittedAt; RemoveQualificationEvidence kiểm tra owner | File Gate 1 tái sử dụng không bị xóa bằng remove Gate 2. Cần phân biệt bỏ liên kết competency với xóa file gốc; chưa có workflow xóa hồ sơ bị từ chối theo thời hạn |
| Avatar | `Profile/Avatar.cs:58` gọi ExecuteDeleteAsync theo UserId trong ProfileRepositories.cs:29 | Bytes DB bị xóa nhưng avatar public có cache 5 phút, hoặc 1 năm với URL có v (`AvatarsController.cs:35`). Không thể suy rằng xóa DB làm bản cache/download biến mất ngay |
| Bank account | `RemoveBankAccount.cs` tìm trong tài khoản của user, chuyển default và `BankAccount.Delete` (`:93`) chỉ đặt DeletedAt | Ciphertext, hash, last4, holder và các liên hệ/lịch sử vẫn còn trong DB; loại khỏi danh sách thông thường không đồng nghĩa xóa vật lý hoặc ẩn danh |
| Ingestion knowledge document | `KnowledgeDocumentService.cs:185`: có thể xóa vectors trước, đặt status Deleted và metadata lý do; query filter ẩn | Comment và code giữ row + file cho audit; file_hash vẫn chống upload trùng. Không có bảo đảm TTL hoặc purge storage ở đường này. Đây là tài liệu KnowledgeManage, không tự suy ra mọi tài liệu khách hàng dùng cùng chính sách |
| Khóa tài khoản / phiên hết hạn | SuspendUser thu hồi phiên và thay trạng thái; token có expires/revoked semantics | Khóa không xóa user/hồ sơ/file. Hết hạn access/refresh/reset token không chứng minh record/token hash/outbox đã được purge. Chưa tìm được use case đóng/xóa tài khoản liên service trong nhóm auth đã đọc |
| Outbox và thông báo | `AuthEmailPublisher.cs:44` không gửi email hết hạn, sau xử lý đặt SentAt và ProtectedPayload rỗng; AccountEventPublisher đã đọc đánh dấu SentAt | Đây là điểm giảm payload có thật ở email auth, không áp dụng tự động cho các outbox khác. Chưa thấy thời hạn tổng thể cho event/audit/notification đã gửi hoặc backlog; các bản sao ở broker/mailbox vẫn cần chính sách riêng |

##### Thu hồi chia sẻ và hết quyền

- Các đường file hiện dùng quyền owner/permission/membership tại request, không thấy grant chia sẻ có TTL riêng trong nhóm đã đọc. Download descriptor trả API URL được kiểm tra lại; mốc ExpiresAt trong descriptor không tự vô hiệu hóa đường API (xem SEC-02).
- `ReviewCase.EnsureVisibleTo` vẫn cho requester và đúng expert không thuộc unpaid; đóng/hết hạn nghiệp vụ không tự thu hồi quyền source/attachment. `ExpireReviewCase` chuyển trạng thái/ghi event, không phải job purge file. D02/SEC-02-P02 vẫn cần quyết định.
- Reviewer claim hết hạn/chuyển người cũng không tự thu hồi permission đọc toàn cục; xem SEC-02-P01. Không thể giải quyết bằng chỉ đổi nút giao diện hoặc xóa cache.
- Thu hồi phiên có thể chặn lần gọi tiếp theo nếu kiểm tra revocation thành công, nhưng không thu lại file đã tải, ảnh chụp hoặc email. Giới hạn khi Redis lỗi đã ghi SEC-06-C02, không lặp thành phát hiện khác.

##### Các khoảng trống cần giải quyết

**SEC-07-C01 — Xóa object chưa có bảo đảm hoàn tất và retry bền vững trong đường đã đọc.**

- DeleteDocument, RemoveAttachment và RemoveEvidence/RemoveQualificationEvidence commit xóa metadata trước rồi gọi DeleteQuietlyAsync; adapter bắt exception và ghi warning. Không thấy deletion outbox/ledger/janitor đối chiếu object mồ côi trong phạm vi tìm có mục tiêu.
- Nếu storage lỗi hoặc process dừng sau commit, file có thể còn mà không còn metadata để điều hướng xóa lại. Khi object riêng tư, điều này chưa tự tạo đường đọc trái phép; vẫn là vấn đề thời hạn lưu và khả năng chứng minh xóa. Comment “orphan chỉ tốn chỗ” không đủ chứng minh không có rủi ro dữ liệu nhạy cảm.
- Đề xuất tối thiểu sau khi chốt chính sách: ghi yêu cầu xóa bền vững cùng transaction metadata, giữ key/ID tối thiểu và trạng thái pending/completed/failed, retry có backoff; storage delete missing coi là thành công theo adapter/provider thực tế. Chỉ ghi hoàn tất khi xác minh đủ tầng cần xóa; không log nội dung file. Cần duyệt schema/contract/package nếu phát sinh khi triển khai.

**SEC-07-C02 — Chưa có chính sách thực thi vòng đời thống nhất cho dữ liệu nhạy cảm.**

- Tìm có mục tiêu ở auth/expert/notification/cronjob và các use case trên chưa thấy job retention end-to-end cho CCCD/evidence bị từ chối, hồ sơ không hoàn tất, file mồ côi, log/audit và tài khoản đóng. Không chứng minh không có job vận hành ngoài repo.
- Các thao tác hiện tại là undo/soft-delete/bảo toàn lịch sử nghiệp vụ; không thay thế xử lý yêu cầu xóa/ẩn danh hoặc lịch purge. Không gọi việc giữ hồ sơ tính phí/tranh chấp là sai pháp luật khi chưa đối chiếu chính sách.
- Cần bảng được duyệt: loại dữ liệu, mục đích, sự kiện bắt đầu tính hạn, thời hạn, người quyết định, legal hold/ngoại lệ, bên nhận/bản sao và bằng chứng hoàn tất. Chốt D03 trước khi tự động xóa; không tự đặt hạn pháp lý cho hồ sơ thuế/tài chính.

##### Bản sao cần đưa vào thiết kế xóa và kiểm chứng

1. **DB nghiệp vụ:** user/profile, event ProfileSnapshot, ParsedMeta/extraction, input snapshot, version/report/message; FK Restrict/Cascade khác nhau theo bảng, không dùng cascade tổng quát để xóa xuyên service.
2. **Storage:** object gốc, file template đã thay, object mồ côi, multipart/tạm và version cũ nếu provider bật versioning. Chưa xác minh versioning/lifecycle policy thực tế.
3. **Dữ liệu phát sinh:** AiUsage còn UserId, giao dịch/escrow/payout/bank soft-delete, audit/outbox/notification, broker retry/DLQ, email đã gửi. Phải giữ phần tối thiểu có lý do, không gọi detach chat là anonymization.
4. **AI/OCR/vector/temp:** input/output/debug, model host, crawler tempfile, LibreOffice profile/temp và cleanup sau crash; chưa chứng minh đều ephemeral hoặc không bị lưu bên nhận. Không xóa vector pháp luật công khai để xử lý dữ liệu cá nhân mà chưa xác định sự liên quan.
5. **Browser/cache/download:** cache avatar public, localStorage payment/user và state từ SEC-05, blob/download trên máy người nhận. Có thể dọn bản nền tảng quản lý, không hứa xóa được bản người khác đã sao chép.
6. **Backup:** snapshot/dump/replica/object backup và key ring. Cần thời hạn hết vòng backup và cách áp lại deletion/tombstone khi restore để tránh phục hồi dữ liệu đã xóa; không tự xóa key ring dùng chung vì sẽ làm hỏng dữ liệu còn phải giữ. Bằng chứng backup runtime vẫn mở ở SEC-03-V05.

##### Bước tiếp theo và nghiệm thu chưa thực hiện

- Chốt D02/D03: quyền đọc sau case đóng, retention và legal hold; làm rõ sản phẩm có yêu cầu xóa tài khoản/doanh nghiệp hoặc chỉ xóa từng hồ sơ.
- Lập workflow yêu cầu xóa có owner/permission, trạng thái theo từng service/bản sao, idempotency, retry, audit tối thiểu, xử lý các khoản tiền/tranh chấp còn mở; không xóa trực tiếp DB hàng loạt theo UserId.
- Dùng fixture giả: hai user, nhiều version/case, file Gate 1 tái sử dụng, hồ sơ đã nộp/từ chối, storage timeout, process crash, retry lặp, backup restore. Chứng minh không xóa nhầm B, không gãy billing/lịch sử phải giữ và không báo completed khi file còn.
- Chưa chạy bất kỳ kiểm thử hoặc xóa/restore nào; bảng này là đối chiếu source, chưa nghiệm thu khả năng xóa hoàn toàn.

**Trạng thái SEC-07: Chờ quyết định.** Các điều kiện hiện tại đã rõ hơn; thời hạn và ngoại lệ phải được chủ sản phẩm/người phụ trách nghĩa vụ lưu giữ duyệt. Không xác nhận sự cố lộ dữ liệu, không tự thay chính sách hoặc xóa dữ liệu thật.

### SEC-08 — Hồi quy auth/session đã sửa

- [x] Đọc lại diff, file mới và nội dung test tương ứng cho Google/password/refresh/logout/outbox/expert/gateway/realtime/FE. Không chạy test; không đánh đồng đọc test với test pass.
- [ ] Xác nhận migration auth/expert đã áp ở local từ DB thực tế; không suy ra production đã có.
- [ ] Ghi rõ test unit, integration và smoke nào đã chạy; giải quyết cấu hình integration còn thiếu khi triển khai được yêu cầu.

Nghiệm thu: hành vi quan trọng có kết quả test hiện tại. Các kết quả phiên trước chỉ là lịch sử, không thay thế kiểm tra khi mã/môi trường thay đổi.

#### Kết quả SEC-08 — đối chiếu bản sửa và test, đọc mã 14/12/2026

**Phạm vi được phép:** chỉ đọc source, git diff/stat, các file mới chưa commit và test. Không chạy dotnet/node/npm/test/build/EF/Docker; không xem log test cũ, DB, Redis hoặc dữ liệu thật. Những bản sửa từ các lượt trước vẫn có trong working tree; git diff chỉ bao gồm tracked changes nên đã mở thêm file mới outbox/realtime/test. Không commit/push, không sửa code.

**Kết luận:** các hành vi sửa chính còn được thể hiện trong code và có test tương ứng. Chưa thấy qua lần đọc này bản sửa nào đã bị bỏ hoặc đảo ngược; chưa chứng minh tất cả hành vi chạy đúng hiện tại. Test unit/fake và test host nhẹ không thay thế tích hợp PostgreSQL/Redis/broker, concurrency hoặc E2E browser.

##### Ma trận bản sửa → test đang có

| Nhóm | Hành vi source đã đối chiếu | Bằng chứng test đọc được / giới hạn |
|---|---|---|
| Google nhận tài khoản pending | `GoogleLogin.cs`: Google email phải verified; pending chuyển ACTIVE thì LinkGoogle xóa PasswordHash cũ (`User.cs:128`), revoke sessions trước IssueAsync, commit rồi publish version; tài khoản verified giữ password | `GoogleLoginHandlerTests.cs:19/:43/:59`: assert hash null, refresh cũ revoked trước phát phiên, version mới, token cũ bị guard từ chối; verified giữ password; commit lỗi không publish. Fixture dùng fake Google/users/sessions/UoW; chưa kiểm tra hash/password login thật, unique race hoặc transaction rollback DB |
| Logout token xoay vòng | `Logout.cs`: refresh token theo đúng user, token chưa hết hạn có successor thì revoke-all; bình thường revoke device; jti được ghi outbox trước commit rồi publish sau commit | `LogoutHandlerTests.cs:19/:43`: chuỗi successor bị thu hồi, normal logout giữ thiết bị khác; `:80` null/missing/foreign không thu hồi phiên tài khoản khác; `:97` failed commit không publish. Fake token repository không chứng minh query/lock thật |
| Token hết hạn không kích hoạt replay revoke-all | `RefreshSession.cs` từ chối token hết hạn trước nhánh revoked/successor; `Logout.cs` điều kiện IsExpired false trước revokeAll | `LogoutHandlerTests.cs:59` dùng token expiresAt=Now và successor, kiểm tra refresh bị từ chối, logout không tăng version/thu hồi phiên mới. Chưa bao phủ mọi biên clock/concurrency |
| Đổi password chống thử sai và vô hiệu reset cũ | `ChangePassword.cs:36` kiểm tra lockout trước hash; nhánh sai tăng attempts rồi Save/Commit trước throw; đúng thì clear attempts, đổi hash, invalidate ResetPassword token, revoke/issue mới trong transaction | `PasswordSecurityTests.cs:19/:35`: ba lần sai commit và lock không gọi hasher thêm; thành công clear attempts, invalidate reset purpose, revoke/publish sau commit. Fake hasher/session/token; chưa chứng minh PBKDF2 hoặc token invalidation SQL với DB |
| Durable revocation outbox | `SessionIssuer.RevokeAllAsync` tăng version, ghi outbox và revoke refresh; Logout ghi jti. `DependencyInjection.cs:35` đăng ký writer/dispatcher/worker; publisher đọc pending bằng FOR UPDATE SKIP LOCKED, mark delivered chỉ khi dispatcher xác nhận | `SessionSecurityTests.cs:14/:33`: fake Redis write/readback null/false giữ pending về mặt kết quả dispatcher; true mới ack; expired không ghi cache. **Không chạy publisher qua DB**, chưa chứng minh hàng outbox persist/rollback, nhiều worker, process crash hoặc retry scheduler |
| Expert trạng thái theo thứ tự | `ExpertProfile.RecordAccountStatus` chuẩn hóa microseconds, bỏ event cũ, timestamp bằng nhau ưu tiên trạng thái hạn chế; overload token snapshot không ghi đè trạng thái authoritative. Consumer khóa profile row và transaction trước apply | `AvailabilityTests.cs:172`: suspension không bị ACTIVE cũ/bằng timestamp hoặc token snapshot undo; ACTIVE mới hơn được nhận. Test domain, chưa kiểm tra PostgreSQL timestamp roundtrip, row lock hay consumer song song |
| Gateway rate limiter | `gateway/Program.cs` UseRouting rồi CommonApi callback; `CommonApiExtensions` authentication → rate limiter callback → authorization | `GatewayRateLimitTests.cs:17` dựng web host nhẹ, anonymous endpoint có limiter và authorize, assert bị từ chối vẫn tiêu quota. Có AddProblemDetails trong host. Không phải test toàn YARP/routes/proxy hoặc cấu hình production |
| Realtime phiên revoked/expired/không xác minh được | NotificationPush/RealtimeChangedConsumer dùng AuthorizedAsync; NotificationConnections check expiry/revocation và abort; đăng ký singleton; `notification/Program.cs:59` CloseOnAuthenticationExpiration true | `SessionSecurityTests.cs:54/:80`: fake store true/null không nhận push, expired và unrelated không nhận. Chưa kết nối SignalR thật, nhiều instance, reconnect hoặc permission group selection đầy đủ |
| FE logout với bearer hết hạn / lỗi mạng | api-client cho refresh trên /auth/logout; hook chỉ clear/navigate sau logout server thành công. SessionsController đọc cookie + jti/expiry từ danh tính rồi clear cookie sau handler thành công | `FE/tests/auth-logout.test.mjs` có 4 case: 401 retry với fresh token; reload khôi phục bearer; login sai không refresh; logout server lỗi không clear/navigate. Test transpile source và chạy VM với axios/router/store mock, không phải browser E2E hoặc cookie thật. `FE/package.json:12` test script bao gồm tests/*.test.mjs |

Các vị trí là mốc tại thời điểm đọc; các file test còn có fake/helper không được coi là case kiểm chứng độc lập. Số case không đồng nghĩa độ bao phủ toàn bộ state space.

##### Migration và kết quả lịch sử

- Đã đọc file `BE/auth/Infrastructure/Persistence/Migrations/20261214080753_DurableSessionRevocations.cs`: tạo identity.session_revocation_outbox và index pending; expert `20261214080756_AccountStatusEventOrdering.cs`: thêm account_status_changed_at, backfill CURRENT_TIMESTAMP cho profile không ACTIVE. Đã đối chiếu consumer/domain dùng cột này.
- Lịch sử hội thoại trước có báo áp cả hai migration local, build/test/smoke đã pass trong phạm vi lượt đó; không kiểm tra lại DB hoặc chạy lệnh trong lượt này. Không đổi checklist migration hiện tại thành hoàn tất chỉ dựa lịch sử. Production chưa được xác minh.
- **Chưa chạy ở SEC-08:** build, unit test BE/FE, integration DB, E2E, migration status/pending model, smoke health/readiness. Không có kết quả pass/fail mới, và cũng không ghi “fail” vì chưa thực hiện.

##### Khoảng trống ưu tiên trước khi nghiệm thu hồi quy

1. **SEC-08-V01 — Transaction/query thực:** pending Google claim + refresh/logout đồng thời; sai mật khẩu commit lockout; reset-token SQL invalidation; phiên cũ không được nâng quyền; kiểm tra FK/schema và SQL lock bằng PostgreSQL fixture giả. Failed fake commit không chứng minh rollback dữ liệu thực.
2. **SEC-08-V02 — Outbox/Redis lifecycle:** service dừng trước/sau commit/publish, Redis ghi mất/readback, nhiều worker, retry sau restart, TTL/jti/version và clock boundary. Đặc biệt Redis mất dữ liệu **sau khi outbox đã delivered** là tình huống khác Redis ghi thất bại trước ack; test dispatcher hiện có chưa chứng minh khôi phục trường hợp này. Chưa kết luận có lỗi cụ thể khi chưa xem toàn bộ persistence/cache recovery policy.
3. **SEC-08-V03 — Mất quyền và read nhạy cảm:** kết hợp role change/suspend/reinstate, Redis unavailable với các file API chưa RequireSessionCheck (SEC-06-C02), consumer cũ trễ, realtime reconnect và nhiều notification instance. Không coi bản sửa realtime đã giải quyết fail-open mọi HTTP API.
4. **SEC-08-V04 — FE E2E/cookie:** refresh rotation cùng logout, nhiều tab, mạng chập chờn/503, cookie hết hạn và reload, in-flight query sau đổi account; kiểm tra kết quả UI/server thống nhất. VM mock không chứng minh HttpOnly/SameSite/Secure/CSRF hoặc browser cache hoạt động đúng.
5. **SEC-08-V05 — Môi trường test và migrations:** khi được phép, dùng cấu hình DB/Redis test riêng và dữ liệu giả; xác nhận schema/migration, không tái dùng DB chứa hồ sơ thật. Integration test trước đây chưa được chạy đầy đủ không được báo đã pass.

**Trạng thái SEC-08: Chờ quyết định** về bước kiểm chứng được phép tiếp theo; phần đọc lại hoàn thành theo yêu cầu hiện tại, task hồi quy chưa đạt nghiệm thu chạy thật. Không xác nhận thêm lỗi mới hoặc tuyên bố các bản sửa đã được test lại. Có thể tiếp tục SEC-09 chỉ đọc mà không thay đổi quyền thực thi.

### SEC-09 — Triển khai và ứng phó sự cố

- [x] Rà source TLS/CORS/Swagger/internal key/network/compose/CD theo phạm vi bên dưới; chưa xác minh cấu hình vận hành.
- [x] Ghi rõ chưa tra CVE/registry/dịch vụ ngoài; không coi dependency đã được kiểm toán.
- [x] Lập checklist ứng phó dự thảo, chưa diễn tập hoặc thực thi; cần người phụ trách duyệt.
- [ ] Chốt rollout/rollback và bằng chứng backup/restore; đã ghi khoảng trống CD/migration, chưa triển khai.

Nghiệm thu: checklist cấu hình có bằng chứng, người chịu trách nhiệm và các mục chưa xác minh; không gọi môi trường production là an toàn chỉ từ cấu hình local.

#### Kết quả SEC-09 — triển khai và ứng phó sự cố, đọc mã 14/12/2026

**Giới hạn:** đọc compose prod/dev/hybrid, Caddy, shared/gateway security setup, AI/internal guards, Dockerfile migrator/service và workflow CD. Không chạy Docker/compose config, build, deploy, SSH, migration, rollback, scan, network probe hay test. Không đọc `.env`, secret, key, log hoặc dữ liệu thật; không kết nối production/local services. Source HEAD `6bac3309` và working tree có bản sửa chưa commit; không coi HEAD là toàn bộ nội dung đã đọc.

##### Kiểm soát và cấu hình đã đối chiếu

| Hạng mục | Bằng chứng | Đánh giá / chưa xác minh |
|---|---|---|
| Edge HTTPS/header | `BE/docker/caddy/Caddyfile`: domain site, HSTS, proxy /api tới gateway; `SecurityHeadersMiddleware.cs` no-referrer/nosniff/DENY/no-store API | Source hướng tới HTTPS ở edge; chưa kiểm tra DNS/cert/redirect, CDN hoặc TLS nội bộ. Header CSP cho API không chứng minh HTML frontend đã có CSP phù hợp |
| CORS | `BE/common/Api/CommonApiExtensions.cs:35`: WithOrigins từ AllowedOrigins, credentials; compose prod gateway/notification đặt origin https theo APP_DOMAIN | Không phải wildcard origin tùy ý; fallback localhost cần tránh cấu hình thiếu trên production. CORS không phải authentication và không chặn client ngoài browser |
| Swagger .NET / tài liệu AI | CommonApiExtensions chỉ UseSwagger/UI trong Development; các service prod đọc được đặt Production. AI main tạo FastAPI không override docs/openapi URLs | AI docs có thể vẫn tồn tại trên listener nội bộ; router nghiệp vụ có internal-key dependency, docs không tự đồng nghĩa bypass. Chưa thấy route edge tới AI trực tiếp; không gọi là docs công khai đã xác nhận |
| API nội bộ | `RequireInternalKeyAttribute.cs`: key rỗng/sai bị từ chối, FixedTimeEquals; billing/expert/ingestion internal controllers có attribute. AI `api/routes.py:57` dependency verify_internal_key; `main.py` fail startup khi bắt buộc mà thiếu key | Guard .NET shared và ingestion riêng đều được đọc; chưa kiểm tra mọi internal route/caller. Shared secret cấp cho service đích chưa có scope danh tính riêng mỗi caller; không coi mạng nội bộ là đủ thay key |
| Môi trường AI | `config.py:29` default APP_ENV dev; compose prod `:516` REQUIRE_INTERNAL_API_KEY=true | Cờ prod hiện vẫn bắt buộc key dù APP_ENV default dev; không báo nhầm prod AI bỏ xác thực. Cần chốt APP_ENV và debug/doc theo môi trường rõ ràng; override thực tế chưa xác minh |
| Network | Prod chỉ edge publish theo compose đọc riêng, storage/DB/broker trên bridge; hybrid `docker-compose.tailscale-be.yml:19` publish gateway 5190:8080 | Điểm C01 bên dưới. Redis/RabbitMQ/S3 key và quyền storage còn theo SEC-03, không kiểm tra hoạt động thực |
| Proxy headers | `GatewayForwardedHeadersSetup.cs:17` xử lý X-Forwarded-For/Proto, bổ sung KnownProxies từ cấu hình; hybrid có proxy VPS và bridge gateway | Chưa chứng minh forwarded IP không giả mạo ở mọi topology; phải đối chiếu IP mạng thực và proxy chain, không tự trust mọi proxy. Rate limit theo IP chịu ảnh hưởng cấu hình này |
| Startup/migration | Shared chỉ migrate Development khi được bật; Docker migrator chạy EF bundle tuần tự bằng role từng service, set -eu; placeholder build/migration không phải credential production | Development trong container migrator phục vụ design/startup riêng, không suy ra API prod chạy Development. Các migration service trước có thể đã commit khi service sau thất bại; không có rollback xuyên service tự động |
| CD | `.github/workflows/cd.yml:19` concurrency không hủy deploy đang chạy; deploy environment production; set -eu, pull, wait infra, sync roles, init storage/model, run migrator rồi up apps | Environment name không chứng minh GitHub required reviewers đã bật. CI build image có tag SHA nhưng compose app/migrator dùng latest; xem C02 |

##### Khoảng trống cần khắc phục / xác minh

**SEC-09-C01 — Ranh giới truy cập hybrid chưa được enforce trong port binding.**

- Gateway hybrid mapping `5190:8080` không bind riêng Tailscale/loopback; comment mong muốn proxy qua Tailscale không tự tạo ACL. Nếu host reachable trên interface khác và firewall cho phép, có thể truy cập gateway ngoài edge Caddy/HTTPS; chưa kiểm tra firewall, không khẳng định endpoint thực đang public.
- Đề xuất: xác định topology, bind đúng địa chỉ nếu phù hợp, host firewall/Tailscale ACL chỉ cho nguồn edge cần thiết; bảo vệ Ollama host endpoint và cổng nội bộ tương tự. Kiểm tra trust proxy và TLS từng hop. Không sửa/publish cổng trong task này. Liên kết dev ports SEC-03-C02, không đếm trùng thành sự cố khác.

**SEC-09-C02 — Deploy bằng mutable tag và thiếu quy trình rollback/kiểm tra sau rollout rõ trong đoạn CD.**

- Compose production dùng latest cho app/migrator, một số hạ tầng dùng tag rộng/latest; CI cũng tạo SHA tag nhưng deploy không chọn manifest bất biến theo release. Có thể khó tái tạo đúng tập image khi điều tra/rollback, nhất là build từng component có thay đổi.
- Đoạn `.github/workflows/cd.yml:413–419` wait infra, chạy migrator rồi up ứng dụng; chưa thấy post-deploy smoke/ready gate cho toàn bộ service, backup trước schema change hoặc automatic rollback. Có healthcheck trong compose cho một số service; không nhầm healthcheck tồn tại với rollout đã kiểm chứng thành công.
- Đề xuất: release manifest theo digest/SHA cho từng component (kể cả component không rebuild), lưu manifest trước/sau, post-deploy readiness và smoke bảo mật tối thiểu. Chốt rollback app có tương thích schema hay cần roll-forward; backup/restore đã kiểm chứng theo SEC-03 trước migration nhạy cảm. Không tự downgrade DB hay coi rollback image là rollback dữ liệu.

**SEC-09-V01 — Secret, quyền runtime và incident readiness chưa có bằng chứng môi trường.**

- Chưa xác minh IAM/ACL/firewall, secret store/rotation, permission key ring, người có SSH/Docker/DB quyền cao, provider log/backup hoặc secret masking trong workflow thực. File cấu hình placeholder không chứng minh có secret thật trong repo; không quét/in secret giá trị trong lượt này.
- Runtime Dockerfile.service không khai báo USER trong phần đã đọc, chưa kiểm tra effective base-image user hoặc orchestrator override. Chưa thấy hardening read-only/capability/resource limits đầy đủ trong compose; liên kết SEC-04, không kết luận container escape.
- Không tra OSV, registry, changelog/CVE hoặc tải package/image. Không đánh giá phiên bản framework/package/image là an toàn hoặc có CVE cụ thể chỉ từ tên/tag; dependency review vẫn chưa thực hiện. Tìm có mục tiêu workflow chưa có bằng chứng một cổng scan dependency/SBOM bao phủ toàn repo; hệ thống ngoài repo có thể tồn tại.

##### Bản nháp ứng phó khi nghi lộ CCCD/tài liệu thuế (chưa thực thi)

| Bước | Việc người phụ trách cần quyết định/thực hiện | Bằng chứng tối thiểu và giới hạn |
|---|---|---|
| 1. Tiếp nhận và phân công | Chỉ định incident lead, người phụ trách hệ thống/dữ liệu và kênh liên lạc được phép; xác định thời điểm/phạm vi nghi vấn | Lưu incident ID, UTC timeline, service/release/resource ID; không gửi CCCD hoặc dump vào chat/email thông thường. Chưa có tên người phụ trách được chỉ định |
| 2. Bảo toàn bằng chứng | Giữ log/audit/outbox liên quan, manifest image/config đã lược secret và snapshot theo quy trình được duyệt | Hạn quyền, ghi chain of custody/hashes, tránh xóa/rotate làm mất bằng chứng. Có PII thì giữ trong nơi kiểm soát, không sao chép tràn lan |
| 3. Khoanh vùng | Chặn đúng route/tài khoản/credential/chia sẻ bị nghi lộ; có thể tạm dừng download/reveal rủi ro, không mặc định dừng toàn hệ thống | Chọn người duyệt/tác động availability; audit hành động khoanh vùng. Fail-open Redis của các API nhạy cảm SEC-06-C02 cần tính vào kế hoạch |
| 4. Thu hồi và xoay | Thu hồi phiên/token bằng cơ chế ứng dụng; xoay credential S3/internal/DB/JWT đúng loại bị ảnh hưởng, triển khai đồng bộ caller/callee | Không chỉ flush Redis: có thể mất trạng thái revocation. JWT signing-key rotation phải tính cache JWKS và token cũ; Data Protection key không xóa tùy tiện vì mất khả năng giải mã dữ liệu còn phải giữ |
| 5. Xác định phạm vi dữ liệu | Đối chiếu actor/resource/file version/timestamp, bucket/DB/log/AI/mailbox/backup và các bên đã nhận | SEC-06 thiếu read audit làm giới hạn điều tra; không suy “không có log” thành “không ai truy cập”. Chỉ truy cập dữ liệu thật sau phạm vi được phê duyệt |
| 6. Khắc phục và phục hồi | Sửa nguyên nhân, kiểm tra bằng fixture giả ở môi trường cô lập, rollout release xác định, restore khi có quyết định và backup đã kiểm chứng | Đảm bảo restore không khôi phục quyền/dữ liệu đã thu hồi/xóa; xác minh readiness, quyền file, outbox và không có bản sao không cần thiết |
| 7. Thông báo và theo dõi | Người phụ trách xác định nghĩa vụ thông báo với người dùng/cơ quan/đối tác, nội dung và thời hạn theo căn cứ áp dụng | Chưa nghiên cứu pháp lý trong task này, không tự đặt thời hạn pháp luật; không tự gửi thông báo. Theo dõi dấu hiệu tái diễn và lưu postmortem không chứa secret/PII thừa |

##### Điều kiện để nghiệm thu SEC-09

- Có chủ sở hữu và người duyệt topology/firewall/secret/backup, bản cấu hình vận hành đã lược secret; không yêu cầu dump người dùng để chứng minh.
- Có release manifest, kế hoạch forward/rollback tương thích schema, backup/restore drill và post-deploy gate; chưa thực hiện bất kỳ bước nào trong lượt chỉ đọc.
- Chốt runbook trên, quyền kích hoạt và diễn tập tabletop bằng tình huống giả; thử thu hồi/restore/rotation chỉ ở môi trường cô lập khi được phép.
- Tách dependency review thành phạm vi riêng nếu sau này được phép mạng; không tự gọi dịch vụ hoặc mở rộng quyền.

**Trạng thái SEC-09: Chờ quyết định.** Đã hoàn thành phần đọc mã và bản nháp ứng phó trong phạm vi yêu cầu; chưa chứng minh production/hybrid đang an toàn hoặc có khả năng rollback/ứng phó đã diễn tập. SEC-10 chỉ có thể tổng hợp phần có bằng chứng và những việc còn mở, không tự đánh dấu phát hành đạt.

### SEC-10 — Kiểm tra tổng hợp trước phát hành

- [ ] Đối chiếu lại ma trận quyền SEC-01 với các bản sửa; test cả cho phép và từ chối trên dữ liệu giả.
- [ ] Nếu sửa BE: `dotnet build Caps.sln`; nếu sửa FE: `npm run build`; chạy test theo phạm vi, theo AGENTS.md. Không chạy lại vô ích khi không có thay đổi liên quan.
- [ ] Trước push/PR thực hiện các kiểm tra bổ sung mà AGENTS.md yêu cầu; không tự push.
- [x] Tổng hợp hiện trạng, nguồn bằng chứng, ưu tiên và hạn chế. Chưa có rủi ro nào được chủ sản phẩm chấp nhận trong lượt tổng hợp; chưa có bản sửa mới theo SEC-01…10.
- [ ] Chỉ đề xuất tiếp nhận dữ liệu thật sau khi các rủi ro P0 có kết luận và người phụ trách duyệt.

Nghiệm thu: báo cáo có bằng chứng kiểm tra, giới hạn rõ ràng và quyết định phát hành riêng; không cam kết an toàn tuyệt đối.

#### Kết quả tổng hợp SEC-10 — 14/12/2026

**Quyết định đề xuất: CHƯA PHÊ DUYỆT phát hành/tiếp nhận thêm dữ liệu nhạy cảm thật dựa trên cuộc rà soát này.** Lý do là các kiểm soát quan trọng còn thiếu hoặc chưa có bằng chứng nghiệm thu, không phải đã chứng minh production bị xâm nhập. Không thay đổi trạng thái hệ thống đang chạy, không ra lệnh dừng dịch vụ hoặc xóa dữ liệu. Phần đọc mã/tổng hợp đã xong trong phạm vi được yêu cầu; kiểm tra tổng hợp chạy thật và quyết định phát hành vẫn chưa hoàn tất.

##### Cách hiểu bằng chứng

- **Thấy trong source/config:** có thể mô tả điều kiện và hành vi từ code, ví dụ credential S3 dùng chung, raw upstream error được log, API không fail-closed khi Redis không kiểm tra được phiên, delete object best effort. Không đồng nghĩa có bằng chứng bị khai thác trên hệ thống thật.
- **Cần quyết định chính sách:** reviewer toàn cục, quyền sau đóng case, phạm vi admin dispute, full bank number staff, dữ liệu gửi AI/email và thời hạn giữ hồ sơ. Không gọi đây là lỗi vượt quyền khi chưa có chính sách đối chiếu.
- **Cần xác minh môi trường/hành vi:** anonymous storage/Filer, mã hóa đĩa/TLS/IAM/backup, MFA tại IdP, quyền DB thực, test tích hợp, sandbox parser, trạng thái migration. Không dùng “không thấy trong repo” để khẳng định “không tồn tại”.
- P0/P1 dưới đây là **ưu tiên xử lý theo nguy cơ dữ liệu của sản phẩm**, không phải CVSS hoặc mức độ khai thác đã chứng minh. Không cộng các mục cùng nguyên nhân thành nhiều sự cố; các ID cũ là nguồn chi tiết, FIX là nhóm công việc, không phải phát hiện mới.

##### Những bảo vệ đã có và cần giữ khi sửa

Owner/membership và ràng buộc ID cha/con ở nhiều API file; permission riêng cho staff; DTO marketplace tách khỏi evidence; số tài khoản user dùng last4 và ciphertext ở DB; file riêng/no-store API; realtime payload tối thiểu; token FE memory và query cache clear; parser AI DOCX có giới hạn; outbox cho nhiều hành động audit và revocation. Các bản sửa auth/session trước kế hoạch vẫn có trong working tree và có test tương ứng, nhưng không chạy lại trong các lượt chỉ đọc. Không coi các điểm tốt này là bảo đảm toàn repo đã an toàn.

<a id="sec-10-backlog"></a>

##### Backlog khắc phục theo thứ tự đề xuất

**FIX-01 đã xác minh trong phạm vi kiểm tra ghi bên dưới; FIX-02 đã kiểm chứng repo/storage cô lập và áp dụng môi trường local, chưa production; FIX-03 đã kiểm chứng 03-A/03-B/03-C/03-D và 03-E1 local, E2/03-F và rollout verification còn mở; FIX-04…07 và VERIFY-01 chưa làm.** Trạng thái của SEC-01…10 chưa đổi thành nghiệm thu toàn bộ. Mọi triển khai tiếp theo cần yêu cầu riêng; bảng này không tự phê duyệt thêm hành động.

| Thứ tự / ID | Ưu tiên | Công việc và nguồn phát hiện | Phụ thuộc / quyết định | Bằng chứng hoàn tất cần có |
|---|---|---|---|---|
| 1 — FIX-01 | P0 | **Đã xác minh trong phạm vi**: bảo vệ 46 action đọc/download descriptor thuộc 17 controller; thiếu store cũng bị chặn ở endpoint được đánh dấu; làm sạch lỗi AI HTTP/stream/log/exception. Nguồn SEC-06-C02, SEC-05-C01 | Không đổi owner/permission nghiệp vụ; không đổi schema/package/route; chưa production/DB thật | Build BE 0 warning/error; 612 test BE và 5 FE mock pass. Giới hạn và kết quả chi tiết ở mục FIX-01; không coi đã đạt mọi release gate |
| 2 — FIX-02 | P0 | **Đã áp dụng local, chưa production**: ba runtime key theo bucket/prefix và bootstrap riêng; policy/listener/mount local đã nạp mới. Nguồn SEC-03-C01/C02, SEC-09-C01 | Giữ nguyên volume/bucket/object key; chỉ thao tác file giả, không đọc/list tài liệu thật. Production/topology hybrid cần lượt riêng | Repo: 4 nhóm test + build BE sạch. Local S3: 42 allow/deny, 6 file giả đã xóa; khóa cũ bị từ chối. API fixture: 45 kiểm tra cơ bản (14/12) và 104 kiểm tra mở rộng qualification/attachment/template-export (15/12) đạt; file/DB/broker fixture đã dọn. Chưa toàn bộ E2E hoặc nghiệm thu release |
| 3 — FIX-03 | P0 | **03-A…E đạt local. 03-F đạt trên đủ 10 service .NET cô lập** | File cũ thiếu kết quả trả 403. Scanner dừng thì upload mới trả 503. Gửi lại sau khi scanner phục hồi thì thành công | 156 kiểm tra trong lượt quét lại và chuyển chữ ký. [Kết quả 03-F](#fix-03f-results) · [Kết quả vận hành cô lập](#fix-03f-operations-results) |
| 4 — FIX-04 | P0 | **04-A đến 04-C đã có kiểm tra API local. Chuông cảnh báo 04-D đạt qua Gateway và Chrome local.** | Ghi ở Expert, Workflow và các API Billing đã chọn. Tra cứu riêng dành cho System Admin được giao và xác minh lại bằng passkey | [Phương án 04-D](#fix-04d-proposal) · [Kết quả 04-C](#fix-04c-results) |
| 5 — FIX-05 | P0 | Xác minh mã hóa DB/object/backup và bảo vệ key ring; runbook backup/restore, manifest release cố định, gate sau deploy và rollback tương thích schema. Nguồn SEC-03-V01…V05, SEC-09-C02/V01 | Người phụ trách hạ tầng chốt RPO/RTO, khóa, môi trường, release và quyền triển khai. Không tự restore/rotate/rollback | Bằng chứng cấu hình đã lược secret; restore fixture cô lập thành công; release cũ/mới tái tạo được; rollback hoặc roll-forward khả thi mà không mất dữ liệu |
| 6 — FIX-06 | P0 chính sách; triển khai theo hạn đã duyệt | Allowlist dữ liệu AI/email/debug, giảm PII/payment browser; thời hạn và legal hold; deletion outbox/retry, xử lý bản sao khi restore. Nguồn SEC-05-C02/P01, SEC-07-C01/C02 | D03/D04, nghĩa vụ lưu tài chính/thuế và các bên nhận; không tự đặt số ngày hoặc xóa hồ sơ đã nộp | Không báo xóa hoàn tất khi object còn; retry/idempotency và không xóa nhầm; bản sao/browser/AI/backup có chính sách và bằng chứng theo thời hạn đã duyệt |
| 7 — FIX-07 | P1, nâng P0 nếu thiếu kiểm soát tương đương | Bảo vệ audit log ở tầng DB/host, quản trị cấp/thu hồi staff, cảnh báo tải nhiều hồ sơ, lưu giữ log. Nguồn SEC-06-C04/V01…V03 | Chỉ định owner audit/incident, quyền DB ghi/đọc/migration và threat model | Runtime không được sửa/xóa audit tùy ý; có kiểm soát độc lập, log không chứa hồ sơ nguyên bản; cảnh báo và quyền operator được đối chiếu |
| 8 — VERIFY-01 | P0 trước phát hành, xen kẽ từng FIX | Hồi quy auth/session và kiểm chứng tất cả FIX bằng dữ liệu giả. Nguồn SEC-08-V01…V05 và nghiệm thu SEC-02…09 | Cần yêu cầu cho phép chạy kiểm tra local cô lập; cấu hình DB/Redis test riêng; dependency/network scan là phạm vi khác | Có kết quả hiện tại của test cần thiết, integration/concurrency, browser và migration; không lấy số pass lịch sử hoặc nội dung test làm kết quả mới |

<a id="fix-01-proposal"></a>

##### Phương án FIX-01 và kết quả triển khai

Ngày lập phương án và triển khai: 14/12/2026. **Trạng thái hiện tại: đã triển khai, kiểm chứng trong phạm vi; chưa production.** Các đoạn thiết kế bên dưới giữ lý do và kế hoạch trước sửa; hiện trạng mới nằm ở “Kết quả triển khai FIX-01”. FIX-01 không đổi chính sách ai được xem hồ sơ (FIX-04), không thay credential/DB/schema hay triển khai production.

**Phần A — Không mở hồ sơ nếu không kiểm tra được phiên đăng nhập.**

- **Nguy cơ dễ hiểu:** một người giữ “vé đăng nhập” còn hạn nhưng vé đã bị hệ thống thu hồi. Bình thường Redis giúp các service biết vé đó không còn dùng được. Khi Redis lỗi, một số API vẫn tin vé cũ; người đó có thể tiếp tục xem/tải tài liệu nếu vẫn thỏa các điều kiện quyền trong vé. Đây không phải ai nhập ID bất kỳ cũng lấy được file.
- **Việc sẽ làm:** khi mở dữ liệu nhạy cảm, chỉ cho tiếp tục nếu xác minh được phiên chưa bị thu hồi. Không xác minh được thì tạm báo dịch vụ chưa sẵn sàng, không gửi hồ sơ/file. Khi kiểm tra được trở lại, người dùng hợp lệ có thể thử lại. Bảo vệ owner/permission hiện có vẫn phải chạy.
- **Đánh đổi:** khi Redis lỗi, người dùng hợp lệ cũng tạm chưa xem được dữ liệu nhạy cảm. Đây là lựa chọn bảo vệ dữ liệu; không trả lỗi giả “sai mật khẩu” hoặc tự đăng xuất tất cả. Không tăng quyền của reviewer/admin và không áp quy tắc mới cho trang công khai.

**Thiết kế kỹ thuật A1 — khép trường hợp thiếu bộ kiểm tra phiên:** `BE/common/Security/SessionRevocationCheck.cs:22` hiện GetService<ISessionRevocationStore>() null thì return, không đánh dấu UncheckedItem. `SessionRevocationSetup.cs:27` không đăng ký store khi thiếu connection Redis. Đề xuất thay nhánh null thành đánh dấu phiên “chưa kiểm tra được” rồi return, cùng ngữ nghĩa store trả null; RequireSessionCheck hiện có sẽ trả 503 cho endpoint được đánh dấu. Endpoint không nhạy cảm vẫn giữ chính sách cũ. Không gọi DB từ middleware, không thêm dependency/package. Đây là thay đổi BE/common nên khi triển khai phải đối chiếu quyền common đã được cấp và AGENTS.md; hiện chỉ lập phương án.

**Thiết kế kỹ thuật A2 — phạm vi endpoint đề xuất:** gắn `[RequireSessionCheck]` tại từng action đọc nhạy cảm và POST trả download descriptor dưới đây, dùng namespace/import mẫu sẵn. Không gắn cả controller chứa endpoint công khai hoặc các action khác rồi vô tình đổi phạm vi. Rà action/filter kế thừa trước khi sửa để tránh gắn lặp.

| Nhóm | File controller / action hoặc route cần bảo vệ | Vì sao có trong phạm vi |
|---|---|---|
| Hồ sơ ứng viên | expert ApplicationsController: GET application, GET evidence/{id}/file; QualificationsController: GET danh sách của mình và GET {id}; ProfileController: GET hồ sơ của mình | Chi tiết/liệt kê có thể chứa dữ liệu hồ sơ hoặc đường tham chiếu file; không chỉ bảo vệ bytes |
| Xét duyệt expert | ApplicationReviewsController: GET list/detail/evidence file; QualificationReviewsController: GET list/detail/evidence file; QualificationApprovalsController: các GET trả hồ sơ/list/detail/evidence, kiểm tra counts riêng chỉ nếu chứa dữ liệu cần bảo vệ | Không để API detail/extraction/history hoặc queue item trở thành đường đọc thay thế khi file đã bị chặn |
| Giải trình vi phạm | MyViolationsController và AdminExpertViolationsController: GET danh sách và GET file giải trình; AdminExcuseRequestsController: GET danh sách hồ sơ giải trình | Có lý do/giấy tờ riêng tư, cần kiểm tra phiên ở cả owner/staff |
| Tài liệu khách hàng | workflow DocumentController: GET list/detail/snapshot/versions/version detail/file; POST versions/{versionId}/download | Bảo vệ dữ liệu form/số tiền, nội dung version và descriptor. Generate-draft đã có thuộc tính, giữ nguyên |
| Vụ việc và file | ReviewCasesController: GET list/detail/source-file; ReviewCaseAttachmentsController: GET list và GET file; AdminDisputesController: GET trả nội dung báo cáo/tranh chấp/list file/source/attachment | File và chi tiết vụ việc đều chứa thông tin khách hàng; GET terms không nằm trong phần thay đổi này |
| Tin nhắn liên quan hồ sơ | ReviewCaseMessagesController và AdminReviewCaseMessagesController: GET nội dung messages; ChatController: GET conversation list/messages/citations trong phạm vi cần dữ liệu cá nhân | Không để cùng dữ liệu xuất hiện qua tin nhắn trong lúc đường file bị chặn. Chỉ đánh dấu các action đọc đã phân loại; metadata unread/profile công khai phải kiểm tra DTO trước khi quyết định |
| Ngân hàng staff | AdminBankAccountsController đã có RequireSessionCheck cấp class | Giữ nguyên và thêm case kiểm tra hồi quy, không gắn trùng |

Danh sách là **phạm vi triển khai đề xuất**, không phải xác nhận mọi DTO ở từng route đã kiểm toán hoàn toàn. Khi bắt đầu A2, kiểm kê route/action/DTO thực để chốt action cụ thể đúng tên và ghi diff trước sửa. Các đường quản trị khác trả cùng hồ sơ (ví dụ AdminManagedExperts/AdminUserCases/AdminReviewCases) phải được đối chiếu tại bước này; thêm nếu trả dữ liệu cùng loại, ghi rõ lý do, không tự mở rộng sang toàn repo. Public marketplace, avatar, health, login/refresh và internal machine-to-machine không bị gắn thuộc tính người dùng chỉ vì nằm gần các route này. Chính sách thu hồi nội bộ/role còn thuộc task riêng.

**Hành vi trả về cần giữ:** phiên hợp lệ + đủ quyền → trả dữ liệu; token đã thu hồi → bị từ chối xác thực; thiếu/sai token → từ chối như hiện tại; phiên không kiểm tra được/thiếu store trên endpoint được đánh dấu → 503 SESSION_CHECK_UNAVAILABLE và không có bytes/metadata nhạy cảm trong body. Sai owner/permission không được trở thành truy cập thành công. Thứ tự filter có thể khiến phản hồi lỗi cụ thể khác nhau khi đồng thời nhiều điều kiện lỗi; kiểm tra theo HTTP host khi được phép test. FE hiện xử lý refresh chủ yếu trên 401; xác nhận 503 không xóa phiên/refresh-loop. Không thay hợp đồng lỗi nếu không cần; chỉ sửa hiển thị FE nếu kiểm tra thực tế chứng minh cần, và tách thành phần riêng.

**Phần B — Không đưa nội dung riêng tư vào log lỗi AI.**

- **Nguy cơ dễ hiểu:** người dùng đặt tên file có tên công ty hoặc thông tin cá nhân; AI báo lỗi kèm tên đó, rồi hệ thống chép nguyên lỗi vào nhật ký. Bản sao có thể tồn tại ở nơi nhiều người vận hành được xem và có thời hạn lưu khác hồ sơ gốc.
- **Việc sẽ làm:** log chỉ ghi service, loại thao tác, HTTP status, mã lỗi an toàn và mã lần gọi để tìm sự cố. Không chép tên file, câu hỏi, nội dung tài liệu, bản nháp hay nguyên phản hồi AI vào log hoặc exception.
- **Đánh đổi:** log ít chi tiết nội dung hơn; bù bằng mã lần gọi và mã lỗi. Người dùng vẫn được báo lỗi hữu ích như file quá lớn/không đọc được/dịch vụ tạm lỗi, không cần lặp lại tên file hoặc thông tin gốc. Không gửi dữ liệu tới dịch vụ log/quét ngoài.

**Thiết kế kỹ thuật B1 — ba client đang có đường raw error:**

| File / vị trí | Thay đổi tối thiểu đề xuất |
|---|---|
| `BE/rag-query/Services/ChatAiClient.cs:66/:128` | Bỏ rawError khỏi message/template/args log ở cả query và stream; không đưa raw response vào exception message hoặc InnerException. `CreateUpstreamException` tại :249 và ExtractErrorDetail hiện fallback raw text/chi tiết tự do: thay bằng thông báo an toàn theo status/code được cho phép |
| `BE/workflow/Infrastructure/Clients/RagQueryClient.cs:53/:120/:264` | Tương tự ở query/stream; không chuyển detail/message tự do hoặc raw fallback vào WorkflowErrors.InvalidChatAttachment, vì GlobalExceptionHandler cũng log AppException.Message. Giữ error code/type hiện có nếu phù hợp, chỉ đổi message chứa dữ liệu |
| `BE/workflow/Infrastructure/Clients/AiDraftingClient.cs:109` | Không cần đọc nguyên error body để log; status + document ID/mã lần gọi và lỗi chung DraftGenerationFailed đủ cho nhánh này. Mã định danh chỉ dùng cho tra cứu nội bộ, không coi ID là ẩn danh tuyệt đối |

**Thiết kế kỹ thuật B2 — không chỉ xóa một dòng logger:** kiểm tra cả error/non-JSON/validation/stream error và exception truyền ngược. Phản hồi 400/413/422 được ánh xạ thành nhóm thông báo an toàn cố định; chỉ parse mã lỗi machine-readable có allowlist nếu upstream thực sự có. Hiện upstream có `detail` tự do, không bịa trường code rồi giả định đã có. Ưu tiên thông báo chung theo status khi chưa có code ổn định; mở rộng contract nếu thật cần là thay đổi riêng. Không dùng regex che một vài số CCCD rồi giữ nguyên toàn payload, không chỉ cắt ngắn body.

Không sửa logger chung trong BE/common nếu có thể chặn dữ liệu ngay tại ba adapter và exception factory. Rà catch hiện có có log exception parser/upstream để không giữ payload trong exception message/args/inner exceptions; lỗi timeout/hủy không chứa input được giữ ngữ nghĩa phù hợp. Phần debug AI, log bên Python, email/broker và PII browser vẫn thuộc SEC-05/FIX-06; FIX-01 không tuyên bố dọn hết log lịch sử hoặc các bản sao đã có.

**Trình tự thực hiện đề xuất — mỗi bước chưa bắt đầu:**

1. Chốt kiểm kê action A2, ghi danh sách file sẽ đổi và trường hợp 503/owner/permission; đối chiếu lại AGENTS.md và phê duyệt common hiện có. Không yêu cầu thay policy D01/D02 để làm session-check đúng.
2. A1: sửa nhánh thiếu store trong hook chung; A2: gắn thuộc tính cho action nhạy cảm được chọn. Không đổi schema, route YARP, package hoặc Redis secret.
3. B1/B2: làm sạch log và exception tại cả ba client, query lẫn stream; giữ error code và HTTP semantics đủ cho FE. Nếu xuất hiện nhu cầu đổi contract hay nội dung FE, báo đúng phạm vi trước triển khai.
4. Khi được phép chạy kiểm tra: thực hiện ma trận dưới bằng fake store và payload giả, rồi build BE theo AGENTS.md. Chỉ chạy FE build nếu thực sự đổi FE. Integration DB không cần cho thay đổi attribute/log thuần túy, trừ khi có thay đổi persistence hoặc test hẹp không đủ giải quyết vấn đề phát sinh; không dùng DB local chứa hồ sơ thật.
5. Cập nhật kết quả thực tế ở Markdown/HTML. Deploy/rotation/migration không thuộc FIX-01 này và không tự thực hiện sau khi test pass.

**Ma trận nghiệm thu sẽ chạy sau, chưa chạy ở lượt lập phương án:**

| Kiểm tra | Kết quả cần thấy |
|---|---|
| Store trả false, JWT hợp lệ, đúng owner/permission | Luồng đọc được chọn vẫn hoạt động, dữ liệu/file đúng; không ảnh hưởng marketplace/avatar/health |
| Store trả true, token thiếu/sai/hết hạn | Không đọc được; không đổi thành bypass do thuộc tính mới |
| Store trả null / không đăng ký store | Action nhạy cảm trả 503, handler/storage không được gọi, không có hồ sơ/file trong response. Action không đánh dấu giữ chính sách đã thiết kế |
| Redis/kiểm tra phục hồi | Request mới hợp lệ đọc được; không lặp refresh hoặc buộc logout chỉ do 503 |
| Owner/permission không đúng | Vẫn từ chối; kiểm tra cả metadata/detail, bytes và download descriptor, cả staff/owner |
| AI trả 400/413/422/500 hoặc body JSON lỗi/non-JSON | HTTP/error semantics an toàn theo thiết kế; marker giả đặt ở filename/detail/input/body không xuất hiện trong log message, structured args, exception/inner chain hoặc lỗi public |
| Query và stream | Cả hai đường được kiểm tra; giữ timeout/cancellation, không bắt đầu/tiếp tục phát payload lỗi nhạy cảm khi stream chưa/đã bắt đầu |
| Lỗi payload rất lớn / không đọc được | Không đọc nguyên body chỉ để chẩn đoán; nếu cần parse mã lỗi thì có giới hạn byte và đường fallback an toàn; không tạo thêm log chứa body |
| Kiểm tra cấu hình action | Có case kiểm kê/metadata cho endpoint cần RequireSessionCheck và host test cho filter; test helper đơn thuần không đủ chứng minh attribute đã gắn đúng |

**Khi nào coi FIX-01 xong:** các file được phép đã sửa tối thiểu; không còn trường hợp thiếu store làm lọt action nhạy cảm đã phân loại; cả log và exception của các nhánh AI trong phạm vi đều không mang marker giả; hành vi cho phép/từ chối/503 được kiểm tra; build/test được phép có kết quả mới; cập nhật bằng chứng và phần chưa bao phủ. Không đánh dấu xong chỉ vì thêm attribute hoặc xóa chuỗi ErrorBody. Hoàn thành FIX-01 không đồng nghĩa đạt phát hành toàn nền tảng.

**FIX-01 nằm ở flow nào? — Đã đối chiếu tài liệu dự án**

- Nguồn chính: `docs/01-business/01-business-flows.md`, “01 · Luồng nghiệp vụ”, sửa lần cuối 06/12/2026, tài liệu ghi baseline origin/prod `827d0b31`. Đã đọc qua junction docs trỏ tới thư mục tài liệu dự án; chỉ đọc file nghiệp vụ, không đọc test-accounts hoặc dữ liệu người dùng. Code đang kiểm tra là working tree riêng, không khẳng định cùng baseline với tài liệu.
- Tài liệu chính thức có **5 flow**: 1 Xác thực & Onboarding Chuyên gia; 2 Quản trị Tri thức & RAG; 3 AI Chatbot Tư vấn Thuế; 4 AI Workspace & Tạo bản nháp tài liệu; 5 Marketplace, đặt yêu cầu, rà soát & quyết toán. Mốc tiêu đề: dòng 19, 96, 140, 180, 216.
- `review-flow-questions.html:958` tự cảnh báo cách đánh số khi trình bày khác tài liệu nghiệp vụ. Bảng này dùng số **chính thức**, không dùng cách gộp Flow 4 “AI soạn nháp → chuyên gia review” ở bản trình bày cũ.

| Flow chính thức | Phần A: chặn đọc khi không xác minh được phiên | Phần B: không đưa lỗi AI chứa dữ liệu vào log | Bằng chứng để đối chiếu |
|---|---|---|---|
| **Flow 1 — Xác thực & Onboarding Chuyên gia** | **Có**: Bước 2 xem hồ sơ/minh chứng; Bước 4 Gate 1, Bước 5 Gate 2 và Bước 6 phê duyệt khi staff mở hồ sơ/file. Phần A bảo vệ lần đọc, không sửa logic quyết định đạt/trượt hay đăng ký tài khoản | **Không sửa trực tiếp client AI của Flow 1 trong phần B hiện tại**: CV screening dùng AiCvScreeningClient riêng, đã báo lỗi HTTP chung thay vì log raw body ở đoạn đã đọc. Không gộp “mọi AI” thành cùng một client | Tài liệu :27/:42/:46/:56; ApplicationsController, QualificationsController, ApplicationReviewsController, QualificationReviews/ApprovalsController; `BE/expert/Infrastructure/Ai/AiCvScreeningClient.cs` |
| **Flow 2 — Quản trị Tri thức & RAG** | **Không nằm trong phạm vi FIX-01 hiện đề xuất** cho kho văn bản pháp luật và API KnowledgeManage | Không sửa ingestion/crawler/indexing ở phần B này; việc Chatbot sử dụng RAG không có nghĩa toàn Flow 2 bị thay đổi | Tài liệu :96–138. Parser crawler/knowledge upload thuộc FIX-03; không nhầm với FIX-01 |
| **Flow 3 — AI Chatbot Tư vấn Thuế** | **Có**, ở việc mở danh sách/lịch sử hội thoại, tin nhắn và trích dẫn liên quan quá trình nhận câu hỏi/trả lời. Đây là các thao tác đọc hỗ trợ Bước 1/Bước 6, không phải thêm bước nghiệp vụ mới | **Có trực tiếp**: lỗi file đính kèm/đầu vào, gọi AI trong truy xuất/tạo trả lời ở Bước 4/Bước 6; cả query và stream. Không đổi giữ/trừ/hoàn Credit | Tài liệu :140/:146/:160/:170; ChatController → workflow RagQueryClient → rag-query ChatAiClient |
| **Flow 4 — AI Workspace & Tạo bản nháp tài liệu** | **Có**: đọc dữ liệu nhập/snapshot Bước 2–3, phiên bản và xem trước/xuất PDF/DOCX Bước 6. Generate-draft đã có session check, không gọi đây là thiếu kiểm tra mới | **Có trực tiếp**, Bước 4 sinh nháp: AiDraftingClient không log nguyên phản hồi lỗi AI. Không thay dữ liệu tính thuế hoặc kết quả bản nháp | Tài liệu :190/:194/:198/:210; DocumentController, DocumentExportHelper, AiDraftingClient |
| **Flow 5 — Marketplace, đặt yêu cầu, rà soát & quyết toán** | **Có trực tiếp**: Bước 3 chuyên gia đọc tài liệu/chat/file; Bước 4 chứng từ bổ sung; Bước 5 đọc kết quả liên quan; Bước 7 admin đọc file/chat/bằng chứng tranh chấp. Marketplace công khai, thanh toán và quy tắc quyết toán không tự bị sửa | **Không có client AI cần sửa trực tiếp ở phần thẩm định của Flow 5** trong FIX-01. Một tài liệu có thể được AI tạo trước đó ở Flow 4, nhưng chuyên gia đọc/thẩm định ở Flow 5 không đồng nghĩa đang gọi AI | Tài liệu :216/:232/:236/:240/:252; ReviewCasesController, ReviewCaseAttachmentsController, AdminDisputesController, case messages |

Đối với danh sách/detail hỗ trợ, tài liệu không luôn đặt tên một bước riêng cho từng API; bảng phân biệt thao tác đọc quanh bước nghiệp vụ với chính bước chuyển trạng thái. Các GET giải trình vi phạm trong phạm vi A được bảo vệ theo nhóm quản trị chuyên gia/vi phạm, nhưng không tự bịa thêm flow hoặc số bước riêng khi tài liệu chưa đánh số rõ cho mỗi endpoint.

**Tình huống giả định dễ hình dung — Flow 5, đọc tài liệu để thẩm định**

Mọi tên, công ty và file dưới đây đều hư cấu, chỉ dùng giải thích; không lấy từ dữ liệu thật và chưa chạy thử.

1. Công ty **Demo An Bình** gửi file báo cáo thuế cho chuyên gia **Minh**. Minh được phân công vụ việc này nên tài khoản của Minh có quyền tải file — đây là quyền hợp lệ.
2. Giả sử máy Minh bị chiếm và kẻ gian đã sao chép được vé đăng nhập còn hạn cùng đường dẫn file mà Minh từng mở. Kẻ gian không có quyền đọc mọi công ty, nhưng vé này mang quyền của Minh đối với vụ việc đó.
3. Minh đăng xuất để thu hồi phiên. Đúng lúc này bộ phận kiểm tra phiên (Redis) không truy cập được. Hệ thống có thể đã ghi yêu cầu thu hồi để thử lại, nhưng service tải file chưa xác minh được yêu cầu đó.
4. Với hành vi hiện tại của endpoint chưa bắt buộc kiểm tra phiên, service vẫn tin vé còn hạn; các điều kiện owner/participant cũng đúng với Minh. Vì vậy kẻ gian **có thể tiếp tục lấy file trong điều kiện này**, chứ không phải cứ biết ID file là tải được.
5. Sau phần A của FIX-01, endpoint này phải tạm từ chối mở file khi chưa xác minh được phiên (503). Khi kiểm tra hoạt động lại, vé đã thu hồi bị từ chối; người có phiên hợp lệ có thể thử lại. Tác dụng là ngăn tải tiếp, **không thu hồi được bản file kẻ gian đã sao chép trước đó**.

Tình huống đòi hỏi đồng thời vé bị chiếm còn hạn, quyền đọc đúng vụ việc, kiểm tra thu hồi không khả dụng và endpoint đang cho qua khi không kiểm tra được. Chưa có bằng chứng những điều kiện này đã xảy ra trên môi trường thật.

**Ví dụ ngắn cho phần B — Flow 3/Flow 4:** người dùng gửi file giả định tên `SoLieuThue_DemoAnBinh.pdf`; AI trả lỗi kèm tên file hoặc chi tiết đầu vào. Nếu chép nguyên lỗi vào log, một bản sao thông tin có thể tới người/công cụ đọc log, dù API hồ sơ vẫn kiểm tra quyền đúng. Sau phần B, log chỉ giữ loại lỗi, trạng thái và mã lần gọi; không đưa tên file/nội dung đầu vào vào cả log lẫn exception. Đây là hạn chế bản sao không cần thiết, không khẳng định log đang công khai hoặc có người ngoài đã đọc được.

Có thể làm các phần độc lập sau khi được yêu cầu, nhưng FIX-04/06 không được tự chọn chính sách; FIX-05 không tự truy cập production; kiểm tra FIX-01 được phép không tự mở rộng sang toàn bộ VERIFY-01 hoặc dữ liệu thật. Không tự spawn reviewer/agent nếu không có yêu cầu áp dụng.

**Kết quả triển khai FIX-01 — 14/12/2026, sau yêu cầu cho phép sửa/test dữ liệu giả**

- **Phần A đã sửa:** `BE/common/Security/SessionRevocationCheck.cs` đánh dấu không kiểm tra được phiên cả khi ISessionRevocationStore chưa đăng ký; endpoint có RequireSessionCheck trả 503. Không thay mặc định các endpoint không đánh dấu. Bổ sung chú thích cấu hình trong SessionRevocationSetup.
- **46 action / 17 controller:** bảo vệ GET nhạy cảm ở expert Applications, Qualifications, ApplicationReviews, QualificationReviews, QualificationApprovals (gồm counts), MyViolations, AdminExpertViolations, AdminExcuseRequests, AdminManagedExperts; workflow Document, ReviewCases (trừ GET terms), ReviewCaseAttachments, AdminDisputes, ReviewCaseMessages, AdminReviewCaseMessages, AdminReviewCases và Chat. POST document download descriptor cũng được bảo vệ. ProfileController thực tế chỉ có PUT trong file đã đối chiếu nên không sửa; AdminUserCases chỉ count vụ việc, không mở nội dung hồ sơ, không thêm thay đổi ở đó. AdminBankAccounts đã có guard cấp class nên giữ nguyên.
- **Phần B đã sửa:** ChatAiClient (rag-query), RagQueryClient và AiDraftingClient (workflow) không đọc error body để log; dùng ResponseHeadersRead và dispose response/request. Error message theo status cố định, không chuyển raw detail/body vào exception. HTTP lỗi 400/413/422 vẫn được phân loại InvalidChatAttachment tại workflow với code hiện có, không đổi contract. SSE error giữ status nhưng bỏ message/detail tự do. Transport/JSON exception không log lại nội dung payload hoặc giữ inner exception từ đầu vào; caller cancellation ở workflow được giữ. Log incomplete-response không ghi các trường status tự do từ payload.
- **Quyền đã có được dùng:** phê duyệt sửa common từ hội thoại trước và yêu cầu triển khai FIX-01 hiện tại; không thêm package, migration/schema, contract message hoặc route YARP. Bảo toàn thay đổi auth/session/skills có sẵn. Không sửa diagram hoặc file tài liệu nghiệp vụ gốc.

| Kiểm tra đã chạy | Kết quả | Phạm vi / điều kiện |
|---|---|---|
| CSharpier trên các file C# thuộc thay đổi | Pass | Tool đã có, không restore/cài package |
| `dotnet build Caps.sln --no-restore --configuration Release -m:1 -warnaserror -p:OutDir=...` | **Pass, 0 warning, 0 error** | OutDir riêng `BE/.tmp/fix01-validation/`, không ghi đè DLL service đang mở. Không khởi động ứng dụng/migrate |
| Caps.Architecture.Tests | **81 pass, 0 fail/skip** | Gồm 27 case mới: 10 session/metadata, 17 privacy. JWT ký bằng key giả; Kestrel loopback cổng tạm, fake revocation store; không DB/Redis thật |
| Caps.Workflow.UnitTests | **463 pass, 0 fail/skip** | Hồi quy cả lỗi input/Credit/suggested actions; cập nhật kỳ vọng message từ raw sang thông báo an toàn theo status |
| Caps.RagQuery.UnitTests | **31 pass, 0 fail/skip** | HTTP handler giả; timeout, query và streaming hiện có |
| Caps.Auth.UnitTests | **37 pass, 0 fail/skip** | Hồi quy auth đang có; repository/UoW giả |
| `node --test tests/auth-logout.test.mjs` | **5 pass, 0 fail** | Axios/router/store mock; bổ sung 503 không refresh/retry hoặc xóa bearer. Không đổi source FE nên không chạy build ứng dụng FE |
| Kiểm tra diff whitespace và đồng bộ tài liệu | Pass trong phạm vi thay đổi | Không commit/push; Markdown là nguồn, HTML giữ bản chụp cùng trạng thái |

**Bằng chứng mới:** `BE/tests/Caps.Architecture.Tests/SensitiveReadSessionTests.cs` kiểm tra HTTP 200/401/403/404/503, thiếu store, Redis giả không khả dụng rồi phục hồi, handler không chạy khi bị chặn, public route vẫn hoạt động và metadata guard của controller thật. `AiErrorPrivacyTests.cs` dùng error body giả không cho đọc để kiểm tra không buffer/log payload lỗi, giữ status, làm sạch SSE, exception transport và thành công bình thường. `FE/tests/auth-logout.test.mjs` kiểm tra hành vi client với 503.

Lượt test đầu có kỳ vọng raw message cũ, fixture dùng sai casing JSON và architecture không tìm Caps.sln do output ngoài BE; đã sửa **test/đường output**, chạy lại workflow và architecture đều pass. Các cảnh báo code mới đã xử lý; build cuối tuần tự tránh tranh chấp copy vào output chung và sạch warning. Không che thất bại ban đầu hoặc dùng kết quả đó làm kết quả cuối.

**Giới hạn còn lại:** không integration DB, Redis thật, nhiều instance, production smoke, E2E browser hoặc chứng minh recovery khi Redis mất dữ liệu sau delivered. Không xóa log lịch sử; không sửa provider AI/email/broker, thiếu sót storage/parser/audit/MFA/retention của FIX khác. Test HTTP dùng fixture và metadata của controller thật, không tải file thật qua toàn YARP/service stack. Không tuyên bố tất cả API ngoài danh sách đã fail-closed. Các GET protected tạm trả 503 khi thiếu Redis là thay đổi có chủ đích; cấu hình môi trường phải được chuẩn bị trước rollout.

**Nghiệm thu FIX-01: Đã xác minh trong phạm vi trên.** Build/test cần thiết cho thay đổi đã pass với dữ liệu giả; chưa đạt quyết định phát hành toàn nền tảng. Chuyển sang lập phương án FIX-02 khi được yêu cầu; không tự triển khai production hay truy cập dữ liệu thật.

##### Các quyết định cần chốt, tập trung tại một nơi

<a id="fix-02-proposal"></a>

###### Phương án cụ thể FIX-02 — tách quyền kho file, chưa triển khai

Ngày lập: 14/12/2026. **Trạng thái tại lúc lập phương án: chỉ lập phương án.** Phần này giữ lịch sử; xem [kết quả triển khai FIX-02](#fix-02-results) bên dưới để biết hiện trạng, kiểm chứng và giới hạn. Không thay kết quả FIX-01.

**Nguy cơ dễ hiểu:** hãy coi expert, workflow và ingestion là ba bộ phận có ba tủ hồ sơ. Cấu hình hiện tại đưa cho cả ba cùng một chìa khóa tổng. Nếu một bộ phận bị chiếm và lộ chìa khóa, kẻ gian có thể tìm cách đọc/ghi kho của bộ phận khác, dù các API ứng dụng vẫn kiểm tra người dùng đúng. Đây là rủi ro sau khi service/credential bị chiếm, không có nghĩa người bình thường chỉ biết URL là đọc được mọi file; chưa có bằng chứng dữ liệu đã bị lấy.

**Việc sẽ làm:** mỗi bộ phận dùng chìa khóa riêng, chỉ đọc/ghi/xóa file trong tủ của mình. Chìa khóa tạo/quản trị tủ dành cho bước khởi tạo, không đưa vào service chạy hằng ngày. Đồng thời khóa các cửa đi thẳng vào kho mà không qua API theo topology từng môi trường. Quyền xem từng hồ sơ của khách hàng/reviewer vẫn do API kiểm tra; key riêng theo service không thay thế quyền theo từng user.

**Ví dụ hư cấu:** nếu ingestion bị chiếm, key của ingestion chỉ dùng được kho văn bản pháp luật. Kẻ gian không được dùng key đó để tải hồ sơ chuyên gia hay tài liệu thuế khách hàng. Dữ liệu trong chính kho ingestion vẫn có thể bị ảnh hưởng; FIX-02 giảm phạm vi thiệt hại, không bảo đảm một service bị chiếm sẽ vô hại.

**Bằng chứng hiện trạng đã đọc:** compose prod cấp cùng cặp biến SEAWEEDFS_ACCESS_KEY/SEAWEEDFS_SECRET_KEY cho expert, workflow, ingestion và seaweedfs-init. `BE/docker/scripts/init-vps.sh:32–52` sinh một identity quyền Admin/Read/Write/List/Tagging không giới hạn bucket; `s3.json.example` giống vậy. Ba adapter StorageOptions tách tên bucket nhưng không tự hạn chế quyền credential. Image storage được khai báo `chrislusf/seaweedfs:3.97`. Chưa đọc giá trị `.env`, s3.json thật hoặc secret runtime.

**Ma trận quyền mục tiêu — mô tả yêu cầu, chưa phải cú pháp policy đã xác minh:**

| Danh tính | Kho được phép | Thao tác cần cho code hiện tại | Phải từ chối |
|---|---|---|---|
| expert runtime | caps-expert-evidence: experts/... và violations/... | GetObject, PutObject, DeleteObject cho upload/download/cleanup; quyền đọc metadata/bucket probe tối thiểu chỉ khi SDK thực sự cần và đã kiểm tra | Đọc/ghi/xóa/list kho workflow hoặc knowledge; tạo/xóa bucket, đổi policy/ACL, quản trị toàn hệ thống |
| workflow runtime | caps-review-attachments: documents/..., review-cases/..., templates/... | GetObject, PutObject, DeleteObject cho tài liệu/case/template và cleanup | Kho expert/knowledge; tạo/xóa bucket hoặc quản trị quyền. Các prefix trong cùng kho chưa được tách thành service khác ở bản sửa tối thiểu |
| ingestion runtime | caps-knowledge: knowledge/... | GetObject, PutObject, DeleteObject cho file pháp luật và cleanup khi upload lỗi | Kho expert/workflow; quản trị bucket hoặc quyền toàn hệ thống |
| Bootstrap/provisioning riêng | Ba bucket được chỉ định | HeadBucket/CreateBucket và quyền tối thiểu cần cho khởi tạo; nếu phiên bản đòi quyền quản trị rộng, chỉ cấp cho tác vụ khởi tạo tách biệt | Không mount key này vào app runtime hoặc browser; không dùng làm key dự phòng khi quyền service sai |
| Browser, gateway, notification, auth, AI, crawler | Không cấp S3 key chỉ vì cần file | Browser qua API đã xác thực; crawler nhận file knowledge qua ingestion internal API (`crawler/worker.py:240`, InternalIngestController) | Không truyền storage key ra FE, URL, JWT, log hoặc cấp thêm key S3 cho AI/crawler không có nhu cầu trực tiếp được chứng minh |

DeleteObject cần giữ vì code hiện xóa object khi save lỗi, xóa tài liệu hoặc thay template. Không giữ Admin/Tagging/global List chỉ để “chắc là chạy”; không mặc định quyền Write có nghĩa chỉ PutObject hoặc đã bao gồm DeleteObject. Cần xác minh nghĩa thao tác đúng bản 3.97. Runtime không cần ListBuckets từ code adapter đã đọc; nếu probe startup/SDK cần HeadBucket/ListBucket trong bucket riêng thì kiểm tra và cấp tối thiểu có bằng chứng.

**Chốt kỹ thuật trước khi viết policy:** xác minh policy/identity/action scoping được SeaweedFS **3.97** hỗ trợ, gồm bucket-level/object-level, DeleteObject, HeadBucket, ListBuckets/ListObjects, create và sai chữ ký. Không đưa ví dụ cấu hình chưa được kiểm tra vào môi trường thật; không mặc định AWS IAM JSON áp y nguyên lên SeaweedFS. Chỉ đọc tài liệu/source đúng version sẵn có và test cô lập khi được cho phép. Nếu cần mạng/tải source/image ngoài phạm vi được phép, nêu thiếu bằng chứng và xin đúng phạm vi, không tự gọi registry hoặc nâng image. Nếu 3.97 không đủ cách ly yêu cầu, dừng phương án policy và trình lựa chọn storage/upgrade riêng, không trả lại quyền tổng cho runtime.

**Thay đổi repo dự kiến — chỉ khi có yêu cầu triển khai:**

| File/nhóm | Thay đổi tối thiểu dự kiến |
|---|---|
| `BE/docker/seaweedfs/s3.json.example` | Mẫu gồm identity expert/workflow/ingestion và bootstrap riêng, scope theo ma trận đã xác minh, tất cả là placeholder. Không sửa/copy s3.json thật để làm mẫu |
| `BE/docker/scripts/init-vps.sh` | Đọc biến riêng và sinh config nhiều identity, giữ mode thư mục 700/file 600. Không echo secret; kiểm tra thiếu key/cặp trùng nhau; sinh file tạm, validate rồi thay atomically. Script hiện ghi lại config khi chạy, nên phải có cách ngăn ghi đè làm mất identity đang dùng khi chuyển tiếp; không tự chạy script trên VPS |
| `BE/docker/.env.example` | Thêm tên biến dự kiến cho key pair từng service và bootstrap; placeholder, không credential thật. Ví dụ tên đề xuất `SEAWEEDFS_EXPERT_ACCESS_KEY` và `SEAWEEDFS_EXPERT_SECRET_KEY`, tương tự WORKFLOW/INGESTION/BOOTSTRAP; đây là biến **mới dự kiến**, chưa tồn tại trong hệ thống |
| `BE/docker/docker-compose.prod.yml` | Mỗi app nhận đúng cặp key của mình qua Storage__AccessKey/SecretKey; bucket giữ nguyên; CreateBucket=false. seaweedfs-init chỉ nhận bootstrap key; thay chờ `s3 ls` global bằng probe được phép phù hợp; giữ idempotent và điều kiện hoàn tất khởi tạo trước app |
| `BE/docker/docker-compose.yml` và tài liệu dev | Tránh runtime key tạo bucket khi CreateBucket=true: chuẩn bị bucket bằng bootstrap riêng, app CreateBucket=false; cấu hình dev dùng identity giả riêng đã kiểm chứng, không lấy key prod. S3/Postgres chỉ bind loopback nếu cần truy cập từ host; Filer không publish mặc định nếu không cần |
| `BE/docker/docker-compose.tailscale-be.yml` | Xác định địa chỉ/interface dành cho gateway và nguồn edge được phép trước khi đổi port binding. Không tự hardcode IP cá nhân hoặc bind loopback làm hỏng đường VPS→PC. Nếu cần firewall/Tailscale ACL bên ngoài repo, ghi runbook và yêu cầu thực hiện riêng |
| `BE/docker/README.md`, hướng dẫn triển khai và CD liên quan | Hướng dẫn init/dev/runtime key riêng, chuyển tiếp/rollback, cấm shared key fallback. Đối chiếu `.github/workflows/cd.yml` để không tái sinh mẫu/cấp key cũ khi deploy; không in nội dung secret hoặc chạy deploy ở bước sửa repo |
| Ba adapter S3 và controller | Mặc định **không cần sửa**: đã nhận credential/bucket từ config và dùng server-generated key. Chỉ thay code nếu fixture chứng minh SDK cần điều chỉnh, báo rõ lý do trước mở rộng |

Không đổi tên bucket, object key, DB FileUrl/StorageKey/FileKey, cấu trúc thư mục hoặc migrate/copy/xóa file cũ. Dữ liệu giữ đúng vị trí giúp thay credential mà không phải đụng hồ sơ. Không thêm package, service nghiệp vụ, migration hay route YARP trong phương án tối thiểu. Thay đổi compose không đồng nghĩa đã thay quyền trên môi trường đang chạy.

**Ranh giới mạng:** prod compose đọc riêng không publish S3/Filer/Postgres; dev đang publish 8333, 8899→8888 và 5432 trên host; hybrid gateway publish 5190. Khi triển khai repo phải kiểm kê **tổ hợp compose** thực dùng, không suy từ một file. Filer là cửa riêng cần bảo vệ độc lập, không suy S3 auth bảo vệ Filer. Mạng bridge chung vẫn cho container khác chạm storage endpoint; key hẹp và phân đoạn mạng bổ sung có vai trò khác nhau. Không chạy compose config xuất secret, mở cổng hoặc probe host trong lượt lập phương án.

**Lộ trình chuyển đổi môi trường thật — chỉ là runbook đề xuất, cần yêu cầu riêng:**

1. Người phụ trách xác nhận topology, policy/version, backup cấu hình/quyền được bảo vệ và nơi giữ key. Không gửi key vào chat/repo/log; không cần đọc file người dùng để kiểm tra quyền.
2. Chuẩn bị identity mới theo service và bootstrap; nếu có giai đoạn chồng lấp để không gián đoạn, giữ shared key cũ trong thời gian ngắn có người chịu trách nhiệm/hạn kết thúc, không coi đây là trạng thái hoàn tất. Chưa xác minh hot reload identity của 3.97, nên không hứa chuyển không downtime; lên maintenance window nếu phải restart storage.
3. Khởi tạo/probe bucket bằng identity bootstrap; đổi cấu hình từng service sang key mới, xác minh đúng environment/mount và restart/rollout theo kế hoạch được duyệt. Dùng file kiểm tra **giả riêng**, không tải hồ sơ có thật; xác minh cả upload/read/delete và denied cross-bucket.
4. Sau khi tất cả caller hợp lệ chuyển xong, loại bỏ credential chung cũ khỏi cả cấu hình identity storage và nơi service còn giữ; xác minh key cũ không còn dùng được. Chỉ đổi biến app không tự vô hiệu hóa key ở storage. Bootstrap key không ở app runtime và bị giới hạn vận hành đúng mục đích.
5. Rollback ưu tiên khôi phục cấu hình/identity **vẫn theo service** đã biết hoạt động; không tự trả lại Admin/shared key. Nếu chưa xác minh policy hoặc có lỗi sau thu hồi key cũ, dừng rollout và dùng maintenance window/phê duyệt xử lý, không nới quyền để che lỗi. Không đổi/xóa object hoặc DB khi rollback credential.

Nếu nghi shared key đã bị lộ, không kéo dài thời gian chồng lấp chỉ để giữ availability; xử lý theo runbook sự cố SEC-09 và quyết định của người phụ trách. Không chỉ rotate Redis/JWT vì đây là credential storage khác.

**Ma trận nghiệm thu đề xuất — chưa chạy:**

| Nhóm kiểm tra trên storage cô lập, file giả | Kết quả cần thấy |
|---|---|
| Mỗi key runtime đọc/ghi/xóa object trong bucket đúng | Thành công; tên/prefix cũ không đổi; thiếu key/sai chữ ký bị chặn |
| expert→workflow/knowledge, workflow→expert/knowledge, ingestion→expert/workflow | Get/Put/Delete/List bị từ chối cho tất cả cặp, không chỉ GET. Không coi response che danh sách là bằng chứng không thể đọc object đã biết key |
| Create/Delete bucket, đổi policy/ACL/tagging/global list từ runtime | Bị từ chối ngoài quyền tối thiểu đã chốt; không vô tình kế thừa Admin từ identity khác/default anonymous |
| Bootstrap tạo bucket và chạy lại | Thành công/idempotent bằng quyền riêng, bucket đã có không bị ghi đè/xóa; app không cần bootstrap secret. Nếu 3.97 đòi quyền rộng, chứng minh credential chỉ ở tác vụ provisioning |
| Không credential: S3, Filer, đường tải ứng dụng | Không đọc được file riêng tư; app vẫn kiểm tra owner/permission/session theo FIX-01. Filer kiểm tra riêng, không chỉ thử S3 |
| Upload/download/cleanup của app với key hẹp | Minh chứng, qualification, giải trình, tài liệu, attachment/template và knowledge hoạt động với file giả; lỗi save vẫn gọi delete đúng bucket |
| Cấu hình sai, thiếu key, dùng trùng key, script sinh file lỗi | Fail rõ, không fallback shared/Admin, không ghi nửa file config, không in secret vào stdout/stderr/exception; bản config hợp lệ trước đó không bị phá |
| Thu hồi credential cũ | Key cũ bị từ chối, key mới từng service vẫn hoạt động; không bỏ sót dev override/CD/caller. Quyền runtime có hiệu lực không chỉ trong mẫu config |
| Tổ hợp compose và mạng | Cổng chỉ reachable từ nguồn/interface được chốt; không còn Filer/DB/S3 vô tình công khai, hybrid edge còn hoạt động. Kiểm tra mạng thực cần quyền riêng |

Kiểm thử xác thực S3 phải dùng SeaweedFS đúng version/cấu hình cô lập hoặc bằng chứng tương đương; HTTP mock/client unit test chỉ chứng minh app dùng đúng key, **không chứng minh server thực thi policy**. Không kéo image hoặc thêm tool tự động khi chưa được cho phép. Build/test ứng dụng theo AGENTS.md chỉ cần nếu thực sự sửa BE/FE; thay tài liệu/compose thuần không được coi là đã kiểm chứng policy qua build.

**Khi nào coi là xong:** policy đúng version đã được kiểm chứng, repo/config mẫu/script wiring dùng key riêng và không có fallback tổng, các kiểm tra giả cho phép/từ chối/cleanup/init đạt, runbook rollout/rotation/rollback có người phụ trách. Nếu mới sửa repo và test cô lập thì ghi **“đã kiểm chứng repo/local, chưa áp dụng môi trường”**. Chỉ đánh dấu cách ly có hiệu lực ở môi trường sau khi được cho phép triển khai và có bằng chứng key cũ đã bị thu hồi. Hiện chưa đạt các điều kiện này, chưa sửa hoặc thử nghiệm.


<a id="fix-02-results"></a>

###### Kết quả triển khai FIX-02 — đã áp dụng local, chưa production

Ngày: 14/12/2026. Mục phương án bên trên là lịch sử trước sửa; **kết quả và giới hạn dưới đây là trạng thái hiện tại**.

**Nguy cơ → Việc đã làm → Kết quả:** ba service trước đây nhận cùng bộ khóa rộng; nay cấu hình mẫu cấp ba cặp khóa riêng, mỗi cặp chỉ thao tác file ở các prefix hiện có trong kho của mình. Bộ khóa bootstrap chỉ ở tác vụ chuẩn bị ba bucket, không đưa vào app runtime. Không đổi tên kho/object key, di chuyển/xóa file thật hoặc thay schema.

| Thành phần đã sửa | Kết quả trong repo |
|---|---|
| `BE/docker/seaweedfs/s3.json.example`, `scripts/render-s3-config.sh` | expert: Read/Write ở experts/* và violations/*; workflow: documents/*, review-cases/*, templates/*; ingestion: knowledge/*. Không cấp quyền root bucket/List/Tagging/Admin cho runtime. Bootstrap Admin scope đúng ba bucket, không global Admin |
| `BE/docker/.env.example`, compose prod/dev | Bốn cặp biến riêng EXPERT/WORKFLOW/INGESTION/BOOTSTRAP; thiếu biến dừng rõ, không fallback shared. App CreateBucket=false; init nhận bootstrap; expert dev chờ init hoàn tất |
| `scripts/render-s3-config.sh`, `scripts/init-vps.sh` | Chặn thiếu/trùng/placeholder/ký tự không hỗ trợ và độ dài quá ngắn; validate trước ghi, file tạm mode 600 rồi atomic replace. Có --check; --replace bắt buộc khi ghi đè. Init giữ JWT đã có, so khớp config cũ thay vì tự ghi đè; không in credential |
| `scripts/init-storage.sh` | HeadBucket/CreateBucket đúng ba kho, chạy lại không tạo lại kho đã có; tối đa 30 lần retry/kho, không global s3 ls hoặc vòng lặp vô hạn |
| `.github/workflows/cd.yml` | Luôn init/check trước deploy, chặn legacy config hoặc env lệch thay vì âm thầm giữ quyền rộng. Chỉ sửa file workflow, không kích hoạt CD |
| Compose dev / `BE/docker/README.md` | Cả dev/prod: -ip=127.0.0.1 -ip.bind=127.0.0.1, chỉ S3 bind 0.0.0.0; dev S3/Postgres publish host 127.0.0.1, bỏ publish Filer. Runbook cấu hình host-run, chuyển đổi maintenance/remount và thu hồi key cũ. Không sửa hybrid gateway binding khi chưa biết interface/ACL |

**Chi tiết quan trọng đã phát hiện qua kiểm chứng:** `Write:bucket/*` vẫn quá rộng cho mục tiêu chặn cấu hình bucket vì root object có thể là `/`. Bản cuối thu hẹp theo prefix thực tế, kiểm tra cả Put/Delete policy và ACL, kể cả query prefix giả. DeleteObject dùng quyền Write; giữ quyền xóa file để cleanup hoạt động. Runtime không cần HeadBucket trong adapter khi CreateBucket=false; không cấp bucket Read chỉ để probe. Chưa mở thêm prefix mới.

Đối chiếu source SeaweedFS commit `76452ab59`: [authorization](https://github.com/seaweedfs/seaweedfs/blob/76452ab59/weed/s3api/auth_credentials.go), [route actions](https://github.com/seaweedfs/seaweedfs/blob/76452ab59/weed/s3api/s3api_server.go). Image cục bộ báo version `3.97 76452ab59`, image ID `sha256:bb05d66d2963b1cc48073190781c3dd29e2c4c88a2ae2986bf58e38c86d89c6e`. Không nâng/pull image hoặc thêm package. Chỉ truy xuất source công khai, không gửi mã nguồn hay dữ liệu dự án ra ngoài.

| Kiểm tra đã chạy | Kết quả | Phạm vi |
|---|---|---|
| `python BE/docker/scripts/test-storage-isolation.py` | **4 nhóm pass** | Generator; provisioning dùng AWS giả; mô hình compose; ma trận S3 thật trong container riêng. Sau đó chạy lại riêng compose pass với biến giả khác nhau, rồi S3 + compose pass sau thay đổi bind listener; có kiểm tra Filer không reachable dù test publish cổng |
| Ma trận S3 với keys/file giả | **Pass** | Get/Put/Head/Delete đúng mọi prefix; 6 cặp chéo bị 403 cho Get/Put/Delete/List; prefix ngoài allowlist bị chặn; không create/delete bucket, đổi policy/ACL/tagging. ListBuckets không lộ kho (403 hoặc danh sách lọc rỗng). Anonymous/key không tồn tại/chữ ký sai bị từ chối |
| Generator | **Pass** | Thiếu/trùng/placeholder/JSON injection bị từ chối, file cũ nguyên vẹn, --replace/--check hợp lệ; không in dummy credential vào lỗi. Mẫu và generator có cùng actions |
| Provisioning với AWS giả | **Pass** | Init ba kho, chạy lần hai idempotent; sai quyền bị dừng sau 30 retry. Không gọi AWS thật; aws-cli image chưa có trên máy và không tải thêm |
| Compose dev/prod/prod+tailscale | **Pass** | Dùng env giả riêng, không đọc .env thật; đúng key từng service, bootstrap không trong runtime, CreateBucket=false, S3/Filer exposure trong mô hình đúng. Chưa chứng minh firewall/network thực |
| `bash -n` ba shell script; `git diff --check` phần thay đổi | **Pass** | Cú pháp shell/whitespace |
| `dotnet build Caps.sln --no-restore --configuration Release -m:1 -warnaserror -p:OutDir=...` | **Pass, 0 warning/error** | Output riêng `BE/.tmp/fix02-validation/`; lần đầu bị sandbox ghi cache obj, chạy lại với quyền filesystem phù hợp thành công; không chạy app/migration |

Các lần thử container ban đầu lỗi publish/bind, dung lượng volume giả và policy root quá rộng đã được chẩn đoán/sửa trước kết quả cuối. Container cuối dùng tmpfs 512 MB, volume nhỏ, mạng riêng và cổng S3 loopback ngẫu nhiên; không mount volume thật. Test dọn container/network của chính nó. Không restart service đang chạy.

**Giới hạn còn mở, không đánh dấu đã bảo vệ môi trường thật:**

- Không đọc/sửa `.env`, s3.json đang dùng, user-secrets hoặc credential thật; chưa tạo/thu hồi key thật, khởi tạo kho thật, đổi config host-run, rollout production hay commit/push. Dummy key cũ/không tồn tại bị từ chối **không phải** bằng chứng shared key của môi trường thật đã bị thu hồi.
- Chưa chạy E2E upload/download/cleanup qua API hoặc integration toàn stack; test S3 chứng minh thao tác object/policy, không thay thế kiểm tra từng flow ứng dụng. Chưa chạy AWS CLI container init thật vì image chưa có; logic script được kiểm tra bằng AWS giả.
- Đã bind listener nội bộ về loopback trong container ở compose dev/prod, chỉ S3 nhận kết nối từ mạng container. Test thực xác minh S3 hoạt động và Filer không reachable qua cổng giả publish. Chưa kiểm tra từng cổng gRPC/volume/master trong môi trường thật; cần xác minh merged config/listener khi rollout. Người có quyền root Docker/host hoặc chiếm chính storage container vẫn ngoài ranh giới bảo vệ; không coi tách khóa giải quyết mọi dạng compromise.
- Dev không publish Filer và S3/DB chỉ loopback trong repo; chưa áp dụng cổng/firewall thực. Hybrid gateway/ACL giữ nguyên, cần quyết định topology. G02/G06 vẫn chưa đạt.
- Khi được yêu cầu áp dụng môi trường: chuẩn bị key thật trong secret store, maintenance, render explicit --replace, recreate storage để remount file atomic, provision rồi recreate service, kiểm tra file giả và **thu hồi khóa chung tại storage**. Không dùng shared Admin để khắc phục lỗi quyền. Runbook chi tiết ở Docker README.

**Nghiệm thu FIX-02:** đã kiểm chứng phần repo/storage cô lập; **chưa nghiệm thu vận hành hoặc phát hành**, không nâng các SEC/release gate thành hoàn tất. Bước tiếp theo: FIX-03 khi có yêu cầu.


**Cập nhật áp dụng môi trường local — 14/12/2026 (Asia/Bangkok)**

Theo yêu cầu riêng của người dùng, đã thực hiện bước local sau phần sửa repo. Các ghi nhận “chưa đổi khóa thật/chưa áp dụng môi trường” phía trên mô tả thời điểm trước bước này; **production vẫn chưa được chạm tới**.

- Tạo ngẫu nhiên bốn cặp credential local độc lập: expert, workflow, ingestion và bootstrap. Access key 128 bit (32 ký tự hex), secret key 256 bit (64 ký tự hex), dùng bộ sinh ngẫu nhiên mật mã. Không ghi giá trị vào source/chat/log/đối số CLI.
- Lưu vào `BE/docker/.env` và `BE/docker/secrets/seaweedfs-s3.json` — đều được Git bỏ qua; quyền Windows chỉ tài khoản hiện tại và SYSTEM. Bản cấu hình cũ được backup trong thư mục riêng bên dưới `BE/docker/secrets/`, cùng ACL bảo vệ; không tự phục hồi key quyền rộng.
- Cập nhật `Storage:AccessKey/SecretKey`, endpoint local, bucket riêng và CreateBucket=false vào user-secrets của `caps-shared-hub-expert`, `caps-shared-hub-workflow`, `caps-shared-hub-ingestion`. Bootstrap không cấp cho ba service. Đây là cấu hình local riêng, không chỉnh appsettings/source hoặc file mẫu chứa khóa thật.
- Xác minh Docker endpoint local và container thuộc compose dev trước thao tác. Recreate duy nhất `caps_seaweedfs`, nạp mount config mới; giữ đúng volume cũ `docker_seaweedfs_data`, không pull image hoặc dùng production compose. S3 chỉ publish host 127.0.0.1:8333; Filer không còn publish.
- Dùng bootstrap kiểm tra HEAD đúng ba bucket, chỉ tạo bucket nếu chưa có; không list object hoặc tải file sẵn có. Kiểm tra tạo/đọc file giả trên đủ 6 prefix, 6 hướng truy cập chéo bị chặn cả GET/PUT/DELETE/List; runtime không đổi policy, anonymous bị chặn. **42 kiểm tra allow/deny pass**, cộng kiểm tra bộ credential cấu hình local trước đó bị 403 trên file giả. Bộ khóa local chung cũ không còn được storage chấp nhận; file cấu hình dev cũ trong source không được mount vào container nữa.
- **6 file giả có UUID đã xóa và xác minh GET trả 404**; không đọc/list file người dùng, không sửa/di chuyển/xóa object sẵn có. Không PoC với dữ liệu cá nhân hoặc gọi AI/dịch vụ ngoài.
- Dừng/khởi động lại đúng ba process expert/workflow/ingestion local để nạp cấu hình, giữ binary hiện có; `Database__ApplyMigrations=false` khi startup. `/healthz` của cả ba trả **HTTP 200**. Không gọi `/readyz`, API hồ sơ hoặc DB để xem dữ liệu. Các service khác không bị restart.
- Kiểm tra config/key khớp trong bộ nhớ, mount/volume và gitignore; log restart riêng được bảo vệ ACL và không đưa nội dung vào báo cáo. Cấu hình/user-secrets là file local được bảo vệ quyền hệ điều hành, không tuyên bố mã hóa at-rest.

**Giới hạn sau áp dụng local:** healthz chứng minh process sống, không chứng minh toàn bộ flow upload/download qua API, worker hoặc nghiệp vụ DB hoạt động. Chưa chạy E2E có người dùng giả qua gateway; chưa kiểm tra production, Tailscale/firewall thực hoặc mọi gRPC/volume port. G02/G06 và toàn bộ release gates vẫn chưa nghiệm thu. Không migration, thay package, commit/push hoặc triển khai production. Nhật ký thao tác chỉ chứa kết quả tại `BE/.tmp/fix02-local/verification.json`, không chứa credential.


<a id="fix-02-api-results"></a>

**Kiểm chứng upload/download qua Gateway/API local — 14/12/2026**

Theo yêu cầu kiểm tra tiếp bằng dữ liệu giả, đã chạy binary BE/Gateway hiện có từ bản build FIX-02 trên **cổng loopback riêng**. DB Postgres/pgvector, Redis và RabbitMQ dùng container fixture riêng, không dùng connection/schema/broker của local đang vận hành. Migrations chỉ chạy trên database riêng `fix02_api_test` trong container fixture, không thay source/migration hoặc DB thật. Không build/restore/pull image hoặc thêm package ở lượt này.

Các API fixture nhận **đúng cặp khóa runtime local của service mình**, qua environment, không nhận bootstrap key. Token RS256 được ký bằng khóa thử riêng và chỉ các API fixture tin cậy; có 5 danh tính giả (owner, người khác, thiếu permission, knowledge admin, chưa xác minh). Không đọc khóa ký auth thật, đăng ký tài khoản hoặc gán quyền trên DB thật. Tất cả request phía client đi qua Gateway fixture; chỉ đường internal crawler được gọi thẳng theo thiết kế. Cấu hình AI/RAG/billing của fixture trỏ về endpoint loopback không phục vụ; screening worker tắt, broker riêng không có crawler thật, không chạy OCR/AI hay gửi file ra ngoài.

| Đường kiểm tra | Allow — phải thành công | Deny — phải bị chặn | Kết quả |
|---|---|---|---|
| Expert application evidence: `PUT /api/v1/experts/me/application`, `POST .../evidence`, `GET .../evidence/{id}/file` | Tạo draft giả, upload PDF giả, owner tải đúng byte; chính key expert đọc đúng object `experts/{fakeUser}/{fakeApplication}/{fakeEvidence}` | Người khác GET 404; anonymous upload/download 401; tài khoản chưa xác minh upload 403; giả PDF không hợp lệ 400 | **Pass**; nosniff + private/no-store được kiểm tra; DELETE evidence 200, API GET 404 và object S3 404 sau xóa |
| Workflow document: `POST /api/v1/documents/upload`, `GET /api/v1/documents/{id}/versions/{versionId}/file` | Owner upload PDF kỳ thuế giả, tải đúng byte; chính key workflow đọc đúng object `documents/{fakeDocument}/{fakeVersion}` | Người khác không lấy được file (403/404); anonymous upload/download 401; thiếu BusinessWrite upload 403; file không hợp lệ 400 | **Pass**; no-store được kiểm tra; DELETE document 200, API GET 404 và object S3 404 sau xóa |
| Knowledge: `POST /api/v1/knowledge/documents/upload`, `GET /api/v1/knowledge/documents/{id}/file` | Danh tính có KnowledgeManage upload PDF pháp luật giả và tải đúng byte; chính key ingestion đọc đúng object `knowledge/{fakeId}` | User thiếu KnowledgeManage upload/download 403; anonymous 401; file không hợp lệ 400 | **Pass**; không gọi approve/index/OCR; object giả được dọn trực tiếp bằng key ingestion, DB fixture bỏ sau test |
| Crawler internal: `GET /internal/documents/{fakeId}/file` | Internal key fixture đúng tải đúng byte qua ingestion fixture | Thiếu/sai internal key 401; Gateway không route internal URL (404) | **Pass**; không dùng internal key thật hoặc worker thật |

**Kết quả cuối: 45 kiểm tra API đạt, 0 kiểm tra thất bại** trong lượt cuối `run-ee04bc6161`. Đây là **45 kiểm tra API khác với 42 kiểm tra S3** của bước áp dụng local trước đó. Byte file được so sánh chính xác; không chỉ coi HTTP 200 là đủ. S3 GET trước xóa xác minh đúng đường dẫn object vừa tạo và đúng credential service, rồi xác nhận GET 404 sau dọn. Không gọi ListDocuments, ListPending, ListObjects hay đọc bất kỳ ID/file có sẵn của người dùng.

Lượt đầu gặp lỗi tên hàm HTTP trong harness, được sửa trong thư mục `.tmp` trước khi chạy thành công; không sửa code ứng dụng. Lượt thành công ban đầu có 36 kiểm tra; bổ sung đối chiếu object bằng key thật và upload ẩn danh đạt 42; lượt cuối bổ sung 3 assertion xác nhận bản ghi upload nằm đúng DB fixture, đạt 45. ConnectionStrings/JWT được override bằng environment ưu tiên cao để cách ly không phụ thuộc cách giải quyết user-secrets. Không cộng các lần chạy thành số test duy nhất.

**Dọn fixture:** lượt cuối 3 object S3 giả đều được xác nhận xóa; expert/workflow được xóa qua API rồi kiểm tra S3, knowledge được dọn trực tiếp. Dừng cả 4 process fixture (expert/workflow/ingestion/gateway); xóa 3 container fixture và volume tạm của chúng, bao gồm DB/broker chỉ có dữ liệu giả. Không restart hoặc thay cấu hình các service local đang chạy. Harness/log/report riêng được giới hạn ACL; báo cáo không chứa token/credential. Bằng chứng: `BE/.tmp/fix02-api/latest-report.json`, harness `BE/.tmp/fix02-api/run.py` (Git ignored).

**Giới hạn vẫn mở:** đây là kiểm chứng tích hợp HTTP qua Gateway → API → DB fixture + S3 local với credential thật, chưa phải toàn bộ E2E trên DB/app đang dùng hoặc FE. Chưa kiểm tra đăng ký/đăng nhập/OTP thật, mọi tình huống thu hồi phiên, Redis mất kết nối, rollback khi save DB lỗi, concurrent upload; Qualification, attachment và template/export đã được kiểm tra thêm ngày 15/12 theo mục bên dưới; violation excuse, case chat và API staff xử lý tranh chấp vẫn chưa kiểm tra. Chưa chạy parser/OCR/indexing, review lifecycle hoặc production/Tailscale. Quyền KnowledgeManage là quyền quản trị kho pháp luật, không được coi là quyền sở hữu file cá nhân. G02/G06/G07 và quyết định phát hành vẫn chưa đánh dấu đạt.


<a id="fix-02-api-extended-results"></a>

**Kiểm chứng API mở rộng: qualification, attachment, template/export — 15/12/2026**

**Nguy cơ → Việc đã kiểm tra → Kết quả:** tách khóa có thể làm lỗi các đường file ít dùng hoặc để sai quyền người xem. Đã kiểm tra đủ ba nhóm theo yêu cầu qua Gateway/API fixture, đối chiếu byte file với object do đúng key service đọc được, quyền owner/participant/admin, trạng thái khóa sửa/xóa và cleanup. **Không phát hiện lỗi quyền trong phạm vi đã kiểm tra; không sửa code ứng dụng.**

**Môi trường:** tiếp tục dùng binary từ bản build FIX-02 đã kiểm chứng; mã nguồn .cs liên quan không mới hơn binary tại lúc kiểm tra. Gateway + expert/workflow/ingestion fixture chạy trên cổng loopback riêng; Postgres/Redis/RabbitMQ riêng, connection và JWT được override ưu tiên cao. Chỉ migration/seed trong DB `fix02_api_test` của container fixture. Token RS256 và các danh tính đều là giả, không lấy khóa ký auth thật hoặc gán quyền cho tài khoản thật. API fixture dùng đúng credential runtime S3 local, không dùng bootstrap/Admin key. Docker Desktop ban đầu đang tắt, đã khởi động lại local và dùng image đã có; không pull, thêm package hay triển khai production. Không đổi key/config của app local đang dùng trong lượt này.

Các bước dựng trạng thái được tách rõ khỏi hành vi đang kiểm tra: Gate 1 ELIGIBLE được seed trực tiếp trên application giả; review case giả được seed có source document/version hợp lệ, client và expert giả; bản AI_DRAFT phục vụ export được seed trong DB fixture sau khi tạo document và snapshot qua API. **Không coi các seed này là đã kiểm chứng xét duyệt Gate 1, booking/thanh toán hoặc AI generation.** Broker fixture không có crawler thật; AI/billing/RAG không được gọi.

| Nhóm | Kiểm tra đạt | Allow / deny đã quan sát |
|---|---:|---|
| Qualification — chứng chỉ chuyên gia | **23** | Đăng ký service sau Gate 1 giả; upload competency C1 và tải đúng byte qua evidence API; key expert đọc đúng prefix `experts/{fakeUser}/qualifications/{fakeQualification}/{fakeEvidence}`. Người khác upload/download/remove 404, anonymous 401, file/competency sai 400. Owner xóa file chưa nộp thành công và S3 404; sau submit, upload/remove 409, owner vẫn đọc được evidence đã nộp. Download có nosniff/no-store |
| Attachment — file của case | **29** | Client và expert được giao upload/read đúng byte trong `review-cases/...`; outsider upload/read/remove 404, anonymous 401, file sai 400, duplicate 409. Bên còn lại không được xóa file của uploader (409); uploader xóa đúng cửa sổ cho phép trả 204 và S3 404. Case đóng chặn upload/remove 409; quyền đọc của participant được ghi nhận riêng bên dưới. Download có nosniff/no-store |
| Template và export DOCX/PDF | **51** | Admin upload/read draft DOCX; user thường bị 403 ở API quản trị, anonymous 401, PDF bị từ chối ở endpoint DOCX (400). Draft không đọc được qua public route (404); thay file tạo key mới và xóa object cũ. Sau publish, user đã đăng nhập đọc mẫu chung được; overwrite published bị 409, byte không đổi. Draft N+1 không sửa byte của bản đã phát hành và vẫn không public; template/version không khớp 404. Export DOCX có giá trị company giả và marker đúng **bản published được pin**, không dùng draft mới; PDF trả 200 và byte PDF không rỗng. Descriptor trỏ về API cần xác thực; owner export được, người khác 403, anonymous 401; nosniff/no-store |
| Guard môi trường local | **1** | Docker endpoint local, không remote context |
| **Tổng lượt cuối** | **104** | 103 assertion hành vi trong ba nhóm + 1 guard; không cộng các lần thử lại |

Đường API chính: `POST /api/v1/experts/me/qualifications`, `POST/DELETE .../{id}/evidence`, `GET /api/v1/experts/me/application/evidence/{id}/file`; `POST/GET/DELETE /api/v1/review-cases/{caseId}/attachments...`; `POST /api/v1/admin/templates`, `PUT .../{id}/file`, `POST .../{id}/publish`, `GET .../{id}/versions/{versionId}/file`, `GET /api/v1/templates/versions/{versionId}/file`; `POST /api/v1/documents/{id}/versions/{versionId}/download` và `GET .../file?format=docx|pdf`. Chỉ dùng UUID fixture vừa tạo, không list hoặc đọc ID/file có sẵn của người dùng.

**Hành vi cần chốt chính sách, không tự đổi:** participant của case COMPLETED vẫn GET attachment **200**, outsider **404**; case đóng chỉ khóa upload/xóa trong các kiểm tra này. Đây là quyền lưu lịch sử hiện có, chưa được coi là lỗ hổng hay đã được chủ sản phẩm phê duyệt. D02/SEC-07 vẫn cần quyết định thời hạn đọc/thu hồi/xóa sau khi đóng case. Mẫu đã phát hành là tài nguyên dùng chung cho user đăng nhập, không áp quy tắc owner của tài liệu khách hàng lên mẫu chung.

**PDF và thời gian chờ:** lượt đầu qualification/attachment và DOCX đạt, nhưng client fixture timeout 20 giây khi tải PDF. Code converter hiện chờ tối đa 30 giây trước khi fallback; đã tăng **timeout harness** lên 50 giây và chạy lại, PDF đạt. Không sửa code converter, cài LibreOffice hoặc package. Bài kiểm tra xác nhận response/format/quyền, chưa chứng minh PDF giữ nguyên layout, đã dùng nhánh LibreOffice hay fallback, hoặc đạt yêu cầu hiệu năng/cách ly parser. Những phần đó vẫn thuộc FIX-03/VERIFY-01.

**Bằng chứng và cleanup:** lượt cuối `run-extended-51502b2108`, report `BE/.tmp/fix02-api/latest-extended-report.json`, harness `extended.py` + `extended-cases.py` trong cùng thư mục Git ignored và giới hạn ACL. **104 đạt, 0 thất bại; cả 8 object giả xác nhận xóa/GET 404; 4 process fixture dừng, 3 container fixture và volume tạm của chúng được dọn.** Các object gồm qualification, tài liệu nguồn case, attachment và ba bản file mẫu; file export được kiểm tra trong bộ nhớ. Kiểm tra sau chạy không còn container fixture mở rộng hoặc process renderer mang profile fixture. Không dọn volume local thật, đọc file cá nhân, sửa source, commit/push hoặc production. Các log/report fixture được giữ riêng, không chứa khóa/token trong Markdown/HTML.

**Phạm vi chưa kiểm chứng:** FE, đăng ký/đăng nhập/OTP, quyền reviewer/staff xử lý tranh chấp, violation excuse, case chat, dispute evidence window/retention/revocation toàn vòng đời, upload lớn/đồng thời, DB-save failure/cleanup retry, OCR/AI/indexing, parser sandbox, PDF layout và production/Tailscale/firewall. Không mở lại các nhóm đã đạt chỉ để tăng số test. Release gates vẫn chưa đánh dấu đạt; task tiếp theo đề xuất lập phương án FIX-03 khi có yêu cầu.


<a id="fix-03-proposal"></a>

##### Phương án FIX-03 — nhận và xử lý file an toàn

Ngày lập: **15/12/2026**. Phần dưới giữ phương án ban đầu; **03-A, 03-B, 03-C và 03-D sau đó đã được triển khai và kiểm chứng local** theo [kết quả 03-A](#fix-03a-results), [kết quả 03-B](#fix-03b-results), [kết quả 03-C](#fix-03c-results) và [kết quả 03-D](#fix-03d-results). 03-E/03-F và rollout verification chưa hoàn tất. Không coi kết quả FIX-01/FIX-02 hoặc 03-A là nghiệm thu toàn bộ FIX-03.

###### Nguy cơ dễ hiểu

FIX-02 trả lời “bộ phận nào được mở kho nào”. FIX-03 trả lời “file được gửi vào có thể làm hại máy xử lý hoặc người nhận không”. Một file mang đuôi PDF/Word đúng và nhỏ vẫn chưa chắc an toàn.

**Ví dụ giả định:** Công ty Demo gửi một file Word 5 MB. Word thực chất chứa nhiều phần nén; khi mở, phần bên trong có thể lớn hơn rất nhiều. Nếu backend đọc và giải nén toàn bộ cùng lúc, máy có thể cạn RAM, khiến người dùng khác cũng không tải hay xử lý tài liệu được. Tương tự, ảnh CCCD có độ phân giải rất lớn có thể làm OCR nặng dù số MB còn trong giới hạn. Đây là tình huống minh họa, không phải sự cố hoặc PoC đã chạy.

Một nguy cơ khác: file có thành phần nhúng hoặc liên kết ngoài không cần thiết được đưa cho bộ mở Word/PDF hay gửi tiếp cho chuyên gia. Kiểm tra đuôi file/magic byte và quét mã độc đều chỉ là các lớp phòng vệ, không bảo đảm file an toàn tuyệt đối. Chưa có bằng chứng file độc đã phát tán, mã độc đã chạy hoặc dữ liệu đã bị lấy.

###### Việc sẽ làm — hình dung bằng một luồng

**Nhận có giới hạn → lưu riêng tư ở trạng thái chờ → kiểm tra cấu trúc/quét trong nơi cô lập → đạt chính sách mới cho tải/chia sẻ/OCR/AI/export.** File lỗi, vượt giới hạn hoặc chưa kiểm tra xong bị giữ lại/từ chối rõ ràng; không âm thầm chuyển tiếp. Bộ kiểm tra file được đọc file cho chính công việc đó, nhưng không được mang khóa kho, khóa JWT, kết nối DB hoặc quyền mạng ra ngoài.

Ba lớp phải làm cùng nhau: (1) chặn công việc quá lớn trước khi bắt đầu, (2) dừng được process đang xử lý khi quá hạn/tốn quá tài nguyên, (3) chỉ phân phối file có kết quả kiểm tra phù hợp. Chỉ thêm timeout HTTP hoặc chỉ cài antivirus là chưa đủ. Quyền owner/participant/admin và kiểm tra phiên từ FIX-01 vẫn phải được giữ sau khi file đủ điều kiện.

###### Hiện trạng đã đọc và phần cần sửa

| Điểm trong mã hiện tại | Nguy cơ / phần phải bổ sung |
|---|---|
| `crawler/worker.py:211–215` mở ZipFile rồi `package.read("word/document.xml")`, ET.fromstring; `:230–263` nhận file ingestion và chuyển text/OCR | DOCX crawler chưa có chặn giải nén tương đương AI; response.content và XML có thể được giữ toàn bộ. Cần bound cả nhận byte, giải nén, parse và đầu ra |
| `BE/ai-service/app/core/document_extractor.py:25–28/:259–311` có 256 entries, 2 MiB/XML được đọc, 10 MiB tổng XML xét, ratio 100 và chặn DTD/entity | Là mẫu kiểm soát đã có, không bỏ đi hoặc nhân bản lỗi. Không suy mọi entry/part đã được kiểm tra hoặc caller crawler tự được hưởng giới hạn này |
| Cùng file `:362/:416/:435–440` tạo Pixmap, lấy text rồi cắt, render list trang OCR; `crawler/src/ocr.py:59–77` render rồi image_to_string | Giới hạn MB/trang đầu ra không bảo vệ peak RAM/pixel; cần kiểm tra kích thước trước render, xử lý từng trang và dừng được process OCR |
| `BE/ai-service/app/modules/rag/attachment_processor.py:57/:76/:109/:139`, `app/schemas/chat_dto.py:84–87`, `BE/workflow/Api/DTOs/Requests/AiChatRequests.cs:8–19` | Có kiểm tra deadline trước/sau nhưng chưa cắt ngang extractor; base64 cần chặn độ dài/số file/tổng request trước decode, không chỉ sau khi cấp RAM |
| `BE/ai-service/app/api/routes.py:576–586` CV đọc `await file.read()` rồi gọi extractor | Cần bound streaming/internal upload trước đọc hết, không chỉ dựa API .NET đã kiểm tra. Không mặc định đường internal luôn nhận file đáng tin |
| `BE/workflow/Domain/Review/ReviewAttachment.cs`, `BE/ingestion/Features/Documents/DocumentFiles.cs`, `BE/expert/Domain/Applications/ApplicationRules.cs`, `BE/auth/Domain/Users/UserAvatar.cs` | Giữ giới hạn và kiểm tra bytes hiện có; bổ sung full structural/pixel validation đúng loại. Không dùng tên/MIME do client gửi làm bằng chứng |
| `BE/workflow/Infrastructure/Documents/DocxTemplateFiller.cs:59`, `DocumentFileExporter.cs`, `DocxToPdfConverter.cs:11–78` | OpenXML chạy trong service; timeout 30 giây chỉ ở converter. Cần giới hạn mọi part được mở và đưa cả fill/convert/fallback vào ranh giới tài nguyên, không chỉ kill LibreOffice |
| Ingestion `UploadDocument.cs:99–104` lưu rồi publish parse; handlers evidence/attachment/template lưu xong có thể cho tải; template publish cho user dùng | Chưa có safety-state gate trong những đường đã đọc. Phải ngăn parse/chia sẻ/export sớm và kiểm tra cả đường internal tải file. Xóa best effort chưa phải retry/janitor đáng tin cậy |

Không đọc `.env`, s3.json thật, user-secrets hoặc file khách hàng trong lượt này. Không tra package/registry/advisory và không kết luận phiên bản parser hiện cài có CVE nào.

###### Thứ tự triển khai đề xuất — không làm tất cả trong một bản sửa

| Bước | Việc sẽ làm tối thiểu | Khi nào coi bước đó xong |
|---|---|---|
| **03-A — Đã kiểm chứng mã/fixture** ([kết quả](#fix-03a-results)) | Sửa parser upload của crawler bằng helper phù hợp trong `crawler/src/`/worker hiện có: giới hạn số entry, byte XML thực đọc, tổng byte, ratio, text đầu ra; từ chối entry trùng/tên bất thường, archive hỏng/mã hóa và DTD/entity. Dùng bounded read, không đọc toàn XML rồi mới kiểm tra. Không extract toàn ZIP ra disk | Fixture nhỏ chứng minh chặn từng loại vượt ngưỡng, đọc không vượt budget; Word hợp lệ vẫn trích đúng text. Không đổi API/message/schema/package ở bước mặc định; chưa coi hoàn tất sandbox/quét |
| **03-B — Đã kiểm chứng mã/fixture** ([kết quả](#fix-03b-results)) | Giữ cap upload theo từng flow; chặn số file và raw encoded length/tổng request ở workflow→rag-query→AI, cả send và clarify; kiểm tra lại số byte sau decode. CV/ingestion internal dùng đọc có ngưỡng, không tin Content-Length hoặc cap của caller. Không refactor streaming mọi service nếu guard nhỏ đủ, nhưng tính các bản sao MemoryStream/ToArray vào concurrency budget | Thiếu Content-Length/khai sai kích thước/base64 sai/quá số lượng bị từ chối trước allocation lớn. Bộ request hợp lệ trong cap cũ vẫn qua; không nói request vô hạn khi proxy đã có default cap |
| **03-C — Đã kiểm chứng mã/fixture** ([kết quả](#fix-03c-results)) | Kiểm tra width×height, kích thước trang và scale trước decode/render nặng; cap pixel mỗi trang và tích lũy, xử lý một trang rồi giải phóng; bound text trong quá trình đọc. Avatar xem xét xác thực pixel, tái mã hóa/xóa metadata trong phạm vi riêng nếu cần. Giữ page limit phù hợp CV/chat; crawler văn bản pháp luật cần budget riêng, không tự áp cap chat lên luật dài | Fixture nhỏ/mocked metadata chứng minh ảnh lớn/trang lớn bị dừng trước render, không tạo list mọi Pixmap. Không âm thầm truncate rồi coi đã xử lý đủ tài liệu; trả trạng thái rõ khi chỉ trích được một phần |
| **03-D — Đã kiểm chứng mã/worker local** ([kết quả](#fix-03d-results)) | Đưa parser/OCR và toàn bộ fill/convert/fallback export vào process/worker giới hạn CPU/RAM/time/concurrency. Parent cấp input/output riêng từng job, không truyền toàn bộ env/credential; kill cả process tree khi timeout/cancel, drain stdout/stderr có cap, luôn trả slot và dọn temp. Queue hữu hạn thay vì tạo vô hạn Task/Thread. Giữ contract API hiện có nếu worker hoàn thành trong request budget; nếu cần async/202/queue contract mới, trình riêng trước đổi | Chứng minh process con bị dừng thật bằng mock/subprocess giả an toàn, không chỉ HTTP trả timeout; service chính và job kế tiếp vẫn hoạt động. Worker không đọc được file bí mật ngoài job, không truy cập mạng ngoài/DB/S3 trực tiếp, có kiểm chứng cấu hình hệ điều hành/container |
| **03-E — E1 local đạt, E2 chưa làm** ([kết quả E1](#fix-03e1-results)) | Validate cấu trúc toàn package mà OpenXML sẽ mở: entry/XML budgets, quan hệ ngoài, macro/OLE/ActiveX/package nhúng và phần lạ theo allowlist được chốt. Chặn thành phần nguy hiểm thay vì âm thầm sửa nội dung pháp lý; liên kết web hiển thị thông thường cần quyết định riêng, không tự cấm mọi hyperlink. Cả staff upload vẫn là đầu vào chưa tin cậy | Mẫu hợp lệ giữ được fields/anchor và layout DOCX; thành phần ngoài allowlist bị từ chối trước fill/LibreOffice. Published version không bị thay; snapshot pin đúng phiên bản như bằng chứng FIX-02. PDF layout cần kiểm chứng riêng, không chỉ kiểm tra `%PDF-` |
| **03-F — Kiểm dịch trước phân phối** | Sau khi duyệt scanner local và lưu trạng thái, upload đi vào vùng riêng tư chờ kiểm tra, job structural/scan ra verdict, mọi download/AI/OCR/index/export kiểm tra verdict đúng object/hash/policy. Có retry hữu hạn và fail-closed khi scanner không hoạt động; dọn orphan có nhật ký, không xóa theo đường client | Pending/error/rejected không được phát raw file cho client/party khác/crawler hoặc đưa AI. Scanner sạch theo chính sách + cấu trúc hợp lệ mới READY. Kết quả scan cũ không mở khóa object mới; restart/job trùng không bỏ qua gate. Chưa đạt 03-F thì không tuyên bố upload đã có kiểm dịch |

03-A/B có thể là bản sửa hẹp trước; 03-C/D/E cần phối hợp nhưng vẫn chia theo hành vi. 03-F là bản thay đổi nghiệp vụ/lưu trạng thái riêng, **không nhét migration/scanner vào một bản vá giới hạn DOCX**. Sau từng bước chỉ cập nhật đúng trạng thái bước, không đánh dấu cả FIX-03 xong.

###### Ngân sách và giới hạn — đề xuất để kiểm chứng sau này

- **Giữ cap bytes theo flow đã có**: avatar 2 MiB, expert 10 MiB, ingestion 20 MiB, workflow/attachment/template 50 MiB; chat 3 file, 5 MiB/file, 10 MiB tổng theo source. Không tăng cap để né lỗi hoặc giảm đồng loạt làm hỏng nghiệp vụ mà chưa đánh giá.
- **DOCX crawler điểm xuất phát đề xuất:** 256 entries, 2 MiB cho một XML cần đọc, 10 MiB tổng XML xét, ratio 100 như parser AI. Đây chưa phải thông số đã áp dụng cho crawler hay toàn bộ ZIP. Các part ảnh/nhúng cũng cần tổng unpacked/entry budget riêng; không để Word renderer mở part không có budget. Phải dùng fixture hợp lệ để phát hiện ngưỡng làm hỏng tài liệu bình thường, không nới rộng vô hạn.
- **Base64:** bound độ dài raw request và từng chuỗi trước decode, dựa `4 × ceil(binary_bytes / 3)` + allowance DTO, số file và tổng dữ liệu; vẫn validate và đếm decoded bytes sau đó. Không bỏ qua cap bằng whitespace/prefix/header hoặc gọi decode rồi mới xét length.
- **Ứng viên để đo bằng fixture, chưa chốt cấu hình:** tối đa 12 triệu pixel/ảnh hoặc trang render, 60 triệu pixel tổng/job; xử lý từng trang. Worker một job đồng thời, một CPU, RAM 512 MiB, temp 256 MiB, deadline toàn pipeline 60 giây, trong đó converter tối đa 30 giây. Queue, output/text và số trang phải có giới hạn theo use case trước bật. Các con số này **không phải capacity đã được chứng minh**, có thể cần điều chỉnh có bằng chứng; cap RAM không tự bảo đảm mọi Word/PDF hợp lệ chạy được.
- Caller/gateway timeout phải bao gồm thời gian chờ queue hữu hạn + deadline worker + cleanup. Timeout harness 50 giây ở lượt FIX-02 chỉ để kiểm tra API, không phải bản sửa tài nguyên hoặc SLA production. Timeout/kết quả một phần phải báo rõ; không giả vờ export thành công bằng file lỗi.

###### Cách ly worker và bảo vệ dữ liệu

Worker nên là process/container chạy tài khoản không đặc quyền, input chỉ đọc của **một job**, output/temp riêng có quota và đường dẫn do server tạo. Không mount user profile, repo, Docker socket, secret, JWT key hoặc cả bucket. Parent giữ khóa S3 theo FIX-02 và chuyển bytes/file job cho child; không cấp lại một khóa tổng cho scanner “để tiện đọc cả ba kho”. Runtime nhiều service dùng chung cần thiết kế port nhỏ, không copy code kỹ thuật dùng chung tùy tiện.

Chặn network cho parser/renderer; nếu thực sự cần liên lạc, chỉ parent/transport được chốt nhận dữ liệu và trả verdict, không cho tải tài nguyên từ hyperlink trong file. Image/process phải có CPU/RAM/PID/temp/output limit thực, không suy `Task.Run`, cancellation hoặc semaphore trong một process là sandbox. Windows local cần cơ chế tương đương có kiểm chứng; không tự coi timeout trên host Windows giống giới hạn container Linux.

Chỉ ghi job ID, resource ID cần thiết, loại lỗi và số đo tổng hợp; không đưa nội dung tài liệu, base64, exception thô hoặc đường dẫn cá nhân vào log. Temp dùng ID ngẫu nhiên, ACL riêng; cleanup/retry/janitor chỉ tác động job được ghi nhận, xác minh absolute path trong root temp trước xóa. Không đọc file thật để “thử sandbox”. Bằng chứng test sandbox phải dùng secret/canary **giả** bên ngoài job và endpoint giả local, không thử lấy secret hoặc gọi địa chỉ thật.

###### Trạng thái file và thay đổi cần duyệt trước triển khai 03-F

**Tên trạng thái đề xuất, chưa có trong code:** PENDING (chờ), CHECKING (đang kiểm tra nếu cần lease), READY (đạt chính sách tại thời điểm kiểm tra), REJECTED (không đạt), CHECK_ERROR (chưa kiểm tra được). READY không có nghĩa “không bao giờ có mã độc”. Kết quả cần gắn immutable object key/version + hash + policy/scanner version; callback/job cũ không được đổi trạng thái của lần upload mới. Không coi extraction text thành công hoặc staff nhấn Publish là verdict sạch.

Mặc định đề xuất: người upload xem metadata/trạng thái của mình, **không tải raw file PENDING/ERROR**, người khác cũng không được tải. Nếu muốn cho uploader tải lại hoặc staff preview file pending, phải chốt ngoại lệ riêng và xem ở môi trường cô lập, không để raw download lách gate. Virus scanner timeout/unavailable → CHECK_ERROR, retry/backoff có trần, không tự READY hoặc bỏ gate khi tắt scanner. Chưa chọn sản phẩm, package hoặc image scanner; ưu tiên xử lý trong hạ tầng được kiểm soát, **không gửi CCCD/tài liệu thuế tới dịch vụ quét công cộng**.

Phải gắn gate vào mọi đường lấy bytes: evidence/qualification/excuse, avatar nếu áp dụng chính sách tương ứng, document/version/export descriptor, attachment/client/expert/admin dispute, template admin/public/publish và export, ingestion admin/internal crawler. Chat ephemeral áp kiểm tra đồng bộ tương ứng trước parser/LLM, không mặc định phải lưu lâu thêm vào DB. Scanner đọc file kiểm tra trong sandbox là ngoại lệ kỹ thuật cần thiết; không được biến thành endpoint tải file chưa kiểm tra cho người dùng.

File cũ chưa có verdict không tự chuyển READY. Khi được phép áp dụng dữ liệu thật sau này, cần chọn backfill/re-scan có kiểm soát và cách tạm xử lý file chưa kiểm tra; không tự khóa toàn hệ thống hoặc mở bypass ngầm. Error/pending không đồng nghĩa xóa ngay hồ sơ pháp lý. Đổi retention/backup/lịch sử thuộc FIX-06/SEC-07 và cần chính sách riêng. Không di chuyển/xóa file cũ hoặc đổi tên bucket/object key trong lượt lập phương án.

| Nhóm file/cấu hình dự kiến | Giới hạn phạm vi / điều kiện |
|---|---|
| `crawler/worker.py`, helper thích hợp trong `crawler/src/`, tests crawler hiện có | Ưu tiên 03-A bằng stdlib sẵn có; không import AI service làm thư viện hoặc tự thêm package |
| `BE/ai-service/app/core/document_extractor.py`, `app/modules/rag/attachment_processor.py`, `app/schemas/chat_dto.py`, `app/api/routes.py`, `app/config.py`; `crawler/src/ocr.py`, `src/storage.py` | Guard bytes/pixel/text, sequential pages, parent/child deadline và cấu hình theo use case; không sửa prompt/model hoặc gửi dữ liệu thật |
| `BE/workflow/Api/DTOs/Requests/AiChatRequests.cs`, pipeline rag-query liên quan sau đối chiếu DTO | Chặn encoded size/count ở các hop, giữ contract hiện có nếu đủ; không bịa tên endpoint hoặc package |
| `BE/workflow/Infrastructure/Documents/DocxTemplateFiller.cs`, `DocxToPdfConverter.cs`, `DocumentFileExporter.cs` và renderer liên quan | Validator và worker boundary cho cả pipeline; không refactor tài liệu thuế/logic tính tiền hoặc tự đổi sang API async |
| `BE/common/Domain/FileSignature.cs` hoặc abstraction kỹ thuật chung **nếu thực sự cần ≥2 service** | Phải xác nhận trước sửa common theo AGENTS.md; nếu chỉ một service dùng, để tại service đó. Không coi quyền sửa common của bản auth trước tự bao phủ thay đổi mới này |
| Models/storage handlers/DTO/permission gates trong từng service cho 03-F; schema/migration/outbox nếu cần | Phải duyệt schema/migration và message contract mới trước làm; không có migration hoặc thay state trong kế hoạch hiện tại. Dùng pattern outbox hiện có nếu phù hợp, không FK chéo service |
| `BE/docker/docker-compose.prod.yml`, dev/hybrid và Dockerfile/worker liên quan nếu cần | Resource/network/filesystem/identity controls phải kiểm chứng; thêm service/image/package, đổi cấu trúc thư mục hoặc route YARP cần xác nhận đúng mục trước làm. Không chạy deployment |
| `.env.example`/tài liệu vận hành và FE hiển thị trạng thái nếu 03-F cần | Chỉ tên biến và placeholder. Các thông báo trạng thái/lỗi là hợp đồng đề xuất, chưa có error code/route mới được khẳng định tồn tại |

###### Các quyết định chưa chốt — không cần trả lời để hoàn thành lượt lập phương án này

1. Chấp thuận triển khai phần nào: 03-A trước là mặc định đề xuất; common/package/schema/contract chỉ xin đúng lúc bản sửa cần đụng tới, không tự mở rộng.
2. Scanner local và cách vận hành/độ sẵn sàng; có cho phép thêm worker/image và cơ chế giới hạn tài nguyên tương ứng Windows/Linux không. Chưa chọn tool/version hoặc tải dependencies.
3. Mức budget theo loại tài liệu, hành vi từ chối hay kết quả một phần, quota bytes/job và queue cho user/doanh nghiệp. Những con số ở trên chưa phải quyết định sản phẩm.
4. Chính sách pending/error, preview ngoại lệ, file cũ chưa scan và thời điểm bật chặn phân phối; người chịu trách nhiệm xử lý khi scan lỗi. Mặc định đề xuất giữ riêng tư, không fail-open.

###### Cách kiểm chứng sau khi được yêu cầu triển khai — chưa chạy

| Kiểm tra bằng fixture nhỏ hoặc mock | Kết quả cần thấy |
|---|---|
| DOCX bình thường, XML đúng ngưỡng; entry/ratio/XML budget vượt bằng fixture nhỏ có trần | File hợp lệ giữ text; vượt ngưỡng bị chặn trước đọc vượt budget. Không tạo zip bomb gây cạn tài nguyên |
| DOCX XML có DTD/entity, part/relationship/embedded thành phần ngoài allowlist | Từ chối trước parse/fill/convert; không cần chạy macro, tải URL hoặc payload khai thác |
| Ảnh/trang với metadata kích thước quá ngưỡng bằng mock, render nhiều trang | Không gọi renderer nặng khi đã vượt cap; xử lý từng trang/giải phóng, output không tăng vô hạn |
| Raw body/base64/count/total vượt cap, request không có Content-Length | Chặn sớm ở đúng hop và vẫn có decoded-byte check; giới hạn không chỉ do FE; không log payload |
| Extractor/renderer giả treo, timeout/cancel/worker crash, nhiều job bằng mock | Parent dừng process tree thật, trả slot, queue hữu hạn, dọn temp; service sống và job sau chạy. Không PoC DoS lên service đang dùng |
| Canary secret giả và endpoint giả local, file temp của job khác | Worker bị từ chối ngoài ranh giới; không thử file/secret/user profile thật và không gọi dịch vụ ngoài |
| Scan ready/reject/error/timeout, kết quả cũ/job lặp, restart | Không giải phóng file chưa đạt; verdict gắn đúng object/hash/policy; retry có trần và không fail-open |
| Gate trên mọi download/internal/export/AI và dữ liệu legacy giả | Có quyền người dùng vẫn chưa đủ khi file pending; READY vẫn phải kiểm tra owner/permission/session. Không tự coi legacy sạch |
| Hồi quy các đường FIX-02 bằng fixture | Evidence/qualification/attachment/template, DOCX/PDF và knowledge còn hoạt động đúng, byte/phiên bản/quyền giữ nguyên. Kết quả 45 + 104 trước đó không thay thế kiểm tra sau sửa |
| Deployment metadata + resource limits trong môi trường test được duyệt | Chứng minh CPU/RAM/network/temp limits có hiệu lực, không chỉ tồn tại trong compose. Build BE/FE và test đúng phần sửa theo AGENTS.md |

**Khi nào coi FIX-03 xong:** các bước được chọn có guard + hard isolation phù hợp, file không đạt chính sách không bị phân phối/xử lý tiếp, đường hợp lệ được kiểm chứng hồi quy, trạng thái/ngoại lệ/legacy được duyệt, có bằng chứng timeout/crash/cleanup và giới hạn triển khai. Nếu mới hoàn tất 03-A thì chỉ ghi “03-A đã kiểm chứng”, các bước còn lại vẫn mở. **Hiện tại: 03-A/B/C/D và E1 đã kiểm chứng mã/fixture local; E2/03-F và deployment verification vẫn mở, không thay release gate thành đạt.**


<a id="fix-03a-results"></a>

###### Kết quả 03-A — giới hạn DOCX crawler, 15/12/2026

**Nguy cơ → Việc đã làm → Kết quả:** crawler trước đây đọc toàn bộ `word/document.xml` rồi parse. Nay metadata vượt cap bị từ chối trước khi đọc entry; XML thực đọc có trần, DTD/entity bị chặn, cây XML và text đầu ra bị giới hạn. Word giả hợp lệ giữ text/trang dòng/tab như trước. Không cắt ngắn nội dung rồi coi thành công.

| File | Thay đổi trong phạm vi 03-A |
|---|---|
| `crawler/src/docx_reader.py` (mới, stdlib) | Helper không đọc file/env/network; giới hạn archive, entries/name, XML size/ratio/total, đọc bounded, tree depth/node và output. Chặn tên bất thường/trùng/case alias, encrypted flag, codec không hỗ trợ, DTD/entity và XML lỗi. Lỗi parse/encoding/CRC được chuẩn hóa bằng mã cố định, không echo filename/encoding từ file |
| `crawler/worker.py` | Import `docx_text` từ helper, thay hàm cũ và bỏ đúng import/constant chỉ phục vụ hàm cũ. Giữ tên hàm worker đang dùng, callback ingestion, đường PDF/OCR, messaging và logic crawl không đổi |
| `crawler/tests/test_docx_reader.py` (mới) | 41 case fixture nhỏ/mocks; không import worker/config/dotenv. Kiểm tra cap trước mở entry, actual bounded read khi metadata sai, XML/malformed/CRC/encoding/DTD, boundary và hồi quy text |
| `crawler/tests/test_worker.py` | Thêm 2 case handle_parse: valid DOCX tạo parsed content, unsafe DOCX chỉ POST error cố định, không POST content. 11 case có sẵn tiếp tục đạt |

**Ngưỡng đã cài trong helper (khác với các đề xuất cho bước chưa làm):**

| Giới hạn | Giá trị / hành vi |
|---|---|
| Byte archive truyền vào helper | Tối đa **20 MiB**, từ chối trước ZipFile nếu vượt; không phải streaming guard của HTTP |
| Số entry / độ dài tên entry | **256** / **1.024 byte UTF-8**; tên có traversal, backslash, absolute/drive/NUL/segment bất thường hoặc trùng/case alias bị từ chối; không extract ra disk |
| XML theo metadata | Tối đa **2 MiB/entry XML**, **10 MiB tổng entry XML**, ratio tối đa **100**; kiểm tra cả XML không được trích text |
| XML thực đọc | Chỉ `word/document.xml`; tối đa đọc **2 MiB + 1 byte** để phát hiện vượt, kiểm tra lại độ dài thực so với metadata. Không đọc mọi part của ZIP |
| Encoding/DTD/entity | Giữ UTF-8/UTF-16 hợp lệ trong fixture; pre-check cả biểu diễn NUL của UTF-16/32, XML parser target cũng từ chối DOCTYPE. Encoding không hỗ trợ trả lỗi cố định, không tự giải mã tùy ý |
| Cây XML | Tối đa **64 mức**, **100.000 element**, chặn ngay trong TreeBuilder khi parse. Chưa phải hard CPU/RAM sandbox |
| Đầu ra | Tối đa **1.000.000 ký tự**, tính cả tab/ngắt dòng; vượt → error, không truncate thành kết quả thành công |
| Nén được hỗ trợ | ZIP stored/deflate; encrypted flag hoặc codec khác bị từ chối. Không có package mới |

**Kiểm chứng cuối:** `crawler/.venv/Scripts/python.exe .tmp/fix03a/run-worker-tests.py` → **54 passed** (helper 41 + worker 13). Runner riêng nằm trong `.tmp` bị Git bỏ qua: config có root temp giả, dotenv không load `.env`, socket connect/create_connection bị chặn; test callback ingestion và crawl pipeline dùng mock. Chỉ hai file test liên quan được chạy, không chạy test cần văn bản đã crawl hoặc kết nối dịch vụ. Không cài pytest/dependency — dùng venv đã có.

Các fixture đều nhỏ, tạo trong bộ nhớ; khi cần kiểm tra ngưỡng lớn, giảm hằng số bằng monkeypatch hoặc mock stream/metadata, không sinh zip bomb gây cạn RAM. Có đối chiếu giữ dấu tiếng Việt, runs, bảng, tab/ngắt dòng; kiểm tra đúng ngưỡng vẫn qua. Các lỗi fixture Windows chuẩn hóa backslash và pytest root/temp ban đầu đã được sửa ở test/runner trước kết quả cuối, không phải lỗi xử lý tài liệu thật. `git diff --check` phần crawler đạt. Không sửa BE/FE nên không chạy build .NET/FE; không khởi động crawler hoặc service thật.

**Giới hạn còn lại:**

- ZipFile phải đọc central directory trước khi đếm entries; cap 20 MiB không phải hard memory cap cho metadata hoặc toàn process. HTTP download của worker vẫn có response.content trước helper; chặn trước buffer thuộc 03-B, hard resource isolation thuộc 03-D.
- Tổng XML/ratio được xét qua metadata; chỉ main document XML được mở và kiểm tra nội dung. Không giải nén/quét tất cả part ảnh/embedded/relationships, không AV/quarantine, không chứng minh file an toàn để chia sẻ. Phần mẫu OpenXML/LibreOffice thuộc 03-E/03-D và không sửa ở đây.
- OCR/PDF/ảnh, pixel budgets, timeout/concurrency, network/filesystem sandbox, scanner/gate và cleanup retry chưa triển khai. Các guard mới không thay thế quyền theo FIX-01/FIX-02.
- Ngưỡng có thể từ chối DOCX hợp lệ nhưng lớn/phức tạp; chưa đánh giá trên dữ liệu thật và không tự nới cap. Không có benchmark/cam kết chống mọi DoS.
- Chưa chạy luồng API → broker → crawler → ingestion với worker thật; tests callback là mock. Chưa restart worker/container đang dùng, rebuild image hoặc deploy; tiến trình đang chạy chỉ nạp helper mới khi được khởi động lại theo code/image mới. Không tự áp vào production.

**Nghiệm thu:** riêng **03-A đã sửa và kiểm chứng mã/fixture**, không đánh dấu toàn FIX-03 hoặc release gate đạt. Tại thời điểm hoàn tất 03-A, 03-B…03-F chưa làm; cập nhật tiếp ở kết quả 03-B bên dưới. 03-A không thay package/common/schema/contract/route, đọc secret/dữ liệu thật, scanner, commit/push hoặc production.


<a id="fix-03b-results"></a>

###### Kết quả 03-B — chặn trước decode/buffer, 15/12/2026

**Nguy cơ → Việc đã làm → Kết quả:** trước đây có đường chỉ kiểm tra sau khi decode/đọc toàn file. Nay request body bị chặn theo byte nhận, chat kiểm tra count/encoded length/tổng byte dự kiến trước decode, CV giới hạn multipart và read, crawler dùng streaming có trần. **Không làm scanner, pixel/OCR budget, process sandbox hoặc các bước 03-C…03-F.**

**Phê duyệt:** người dùng cho phép riêng “thêm helper trong common cho 03-B”; helper kỹ thuật thực sự được workflow và rag-query dùng. Không thêm package, migration, message contract hoặc đổi route YARP. Không đưa logic nghiệp vụ vào common.

| Đường vào | Giới hạn đã cài / thời điểm kiểm tra |
|---|---|
| Workflow send, stream và clarify; rag-query query và stream | **16 MiB raw JSON/body** tại RequestSizeLimit trước model binding. DTO/common kiểm tra **3 file**, **5 MiB/file**, **10 MiB tổng**, tối đa **6.990.508 ký tự base64/file**. Tính decoded-byte dự kiến từ độ dài và padding, kể cả thêm 1 byte vẫn cùng độ dài encoded; không decode ở .NET. Count/budget bị chặn trước handler/forward |
| Python chat query/stream | ASGI đếm raw bytes **16 MiB**, không tin Content-Length. Schema pre-validator kiểm tra count/budget trước dựng các attachment model; processor kiểm tra toàn bộ batch trước decode/extract, giữ decoded-byte checks cũ làm dự phòng. Dùng settings file-count/bytes hiện có, mặc định 3/5 MiB/10 MiB. Không đưa raw base64 vào response khi schema báo vượt budget |
| Python CV extract | Raw multipart body **10 MiB + 64 KiB**; parser nhận tối đa **1 file / 8 field metadata** (giữ tương thích field legacy vision_enabled vẫn được bỏ qua). Đọc UploadFile tối đa **10 MiB + 1 byte**, vượt → 413 trước CvExtractor. Count file chặn ở parser; multipart quá body cap đóng file đang spool, không để đường lỗi mới bỏ quên tempfile |
| Crawler tải file ingestion internal | Requests **stream=True**, đọc chunk **64 KiB**, tổng tối đa **20 MiB**, kiểm tra trước extend buffer. Header lớn bị từ chối sớm; thiếu/sai/khai nhỏ Content-Length vẫn đếm byte thực. Không dùng response.content trong handle_parse; luôn đóng response, cả read lỗi và 404 trước retry. HTTP Content-Encoding khác identity/không có bị từ chối trước iter_content để tránh tự giải nén HTTP ngoài budget; không ảnh hưởng ZIP bên trong DOCX |

Raw-body cap là ngân sách **riêng**: JSON escape/metadata quá nhiều có thể vượt 16 MiB dù binary từng file chưa vượt cap. Không khẳng định mọi cách mã hóa JSON của file dưới 5/10 MiB đều được nhận. Multipart cũng có buffering/spooling có giới hạn trước handler; không tuyên bố “không dùng RAM trước guard”. Pydantic/.NET JSON strings vẫn được dựng trong body budget; hard RAM/concurrency controls thuộc 03-D. Nếu đổi cấu hình AI khác mặc định, phải đối chiếu policy giữa các hop; lượt này không đọc/sửa cấu hình môi trường thật hoặc tự nới cap.

| File/nhóm đã sửa | Chức năng / phạm vi |
|---|---|
| `BE/common/Application/ChatAttachmentLimits.cs` (mới) | Hằng số và aggregate preflight dùng chung, lỗi không echo nội dung/tên file |
| `BE/workflow/Api/DTOs/Requests/AiChatRequests.cs`, `Controllers/ChatController.cs` | Send/stream/clarify áp input/body guards; không sửa nghiệp vụ chat/billing |
| `BE/rag-query/Dtos/RagQueryDtos.cs`, `Controllers/InternalRagController.cs` | Query/stream dùng cùng cap, DTO aggregate validation; giữ tên field và JSON wire format |
| `BE/ai-service/app/core/upload_limits.py`, `app/api/body_limit.py`, `app/api/upload_route.py` (mới) | Preflight byte/encoded, raw ASGI guard và multipart count/bounded CV read |
| `BE/ai-service/app/main.py`, `app/api/routes.py`, `app/modules/rag/attachment_processor.py`, `app/schemas/chat_dto.py`, `app/api/exception_handlers.py` | Wire guards vào đúng đường nhận; limit errors dùng mã cố định, không phản hồi Pydantic input chứa file. Không đổi extractor/OCR/model/prompt |
| `crawler/src/upload_reader.py` (mới), `crawler/worker.py` | Bounded streaming + close response, giữ callback shape và parser 03-A |
| Tests .NET `UploadLimitsTests.cs`, rag-query validation helpers; Python `test_upload_limits.py`, `test_upload_reader.py`, `test_worker.py` | Fixture nhỏ/mocks, biên đúng/vượt, kiểm tra trước decode/parser/handler và cleanup; hồi quy các đường liên quan |

**Điểm sửa thêm cần thiết trong DTO:** HTTP fixture phát hiện record rag-query đặt validation attribute trên property làm MVC trả 500. Đã chuyển đúng sang constructor parameter, giữ nguyên ràng buộc/JSON fields. Hai helper unit-test cũ dùng Validator.TryValidateObject chỉ đọc property được đổi sang **validator MVC thật**, giữ nguyên assertions role/history/attachment. HTTP fixture xác minh cả valid request 200 và invalid count 400 trước handler; không hạ yêu cầu test để che lỗi.

**Kiểm chứng cuối, chỉ dữ liệu giả:**

| Kiểm tra | Kết quả / bằng chứng |
|---|---|
| `dotnet build Caps.sln --no-restore --configuration Release -m:1 -warnaserror -p:OutDir=...` | **Pass, 0 warning/error**, output riêng `BE/.tmp/fix03b-validation/`, không ghi đè binary service đang chạy |
| Architecture/HTTP fixture | **102 pass**: guard/body attributes của 5 action, DTO budgets/padding/total, valid/invalid record requests; Kestrel fixture với Content-Length và chunked bị chặn trước handler. Dùng ngưỡng raw 64 byte ở fixture để không bơm request lớn; metadata xác minh action thật có 16 MiB |
| Workflow AiChatHandlerTests + Phase4AiChatTests | **42 pass**, handlers/clients mock; không DB/AI thật |
| RagQuery unit tests | **31 pass**, payload/validation/history/SSE/error handling bằng mock HTTP. Tổng BE liên quan **175 test**; không phải đã chạy toàn bộ test solution/integration DB |
| Crawler: `.tmp/fix03b/run-crawler-tests.py` với venv có sẵn | **65 pass**: 41 helper DOCX + 8 bounded reader + 16 worker, gồm hồi quy 03-A. Header thiếu/sai/nhỏ, byte vượt, compression và read-error/404 retry close đều dùng response giả. Config/log/temp giả, không load .env, chặn socket |
| AI: `.tmp/fix03b/run-ai-tests.py` với venv có sẵn | **42 pass + 20 subtests pass**: trước decode/extract, schema trước child validation, raw-body thiếu/khai sai Content-Length, chunk cộng dồn, partial-spool close, CV endpoint/multi-file/legacy metadata và chat/CV regression. Model/provider được mock, không đọc .env; chặn external/existing-service connections (chỉ cho socketpair loopback do test tạo) |
| Formatting / diff | CSharpier trên đúng file C# liên quan; git diff --check đạt. Không sửa FE nên không npm build/install |

Các lỗi analyzer/SDK metadata, record-property validation và fixture thiếu page_count/legacy form field ở các lượt đầu đã được chẩn đoán và sửa trước kết quả cuối. Python có **18 deprecation warnings** từ dependencies hiện có; không nâng package hoặc coi đó là lỗi bảo mật đã xác nhận. Không cộng lại các lần chạy vào số test. Runner .tmp bị Git bỏ qua, không phải thay đổi quy trình deployment.

**Giới hạn và điểm dừng:**

- Chưa chạy Gateway → workflow → rag-query → AI/crawler thật với cả stack, hay DB/Redis/RabbitMQ; HTTP/ASGI fixture chỉ dựng đúng lớp cần kiểm tra và không có hồ sơ người dùng. Không lặp lại bộ API 45/104 của FIX-02 vì đường storage/permission không sửa trong bước này.
- Các API multipart .NET vốn có request caps giữ nguyên; không refactor toàn bộ upload sang streaming, không xóa mọi bản sao byte[]. CV parser/JSON model vẫn có allocation có trần; một chunk server đã nhận không được coi là chưa cấp RAM. Quota toàn tenant, concurrency, timeout dừng được và OCR pixel vẫn mở ở 03-C/03-D.
- Không scanner, quarantine/download safety-state gate, cấu trúc mẫu/export sandbox, file retention hoặc backfill dữ liệu cũ; 03-E/03-F và các FIX khác chưa làm.
- Chưa restart/reload service hoặc worker, rebuild container image, đổi .env/user-secrets/key local, migration, production, commit/push. Các process đang chạy chỉ nhận guard sau khi được khởi động lại theo code/image mới. Không đọc/tải/sửa object hoặc DB thật.

**Nghiệm thu:** **03-A và 03-B đã kiểm chứng trong mã/fixture**; **03-C…03-F vẫn mở**. Build/test này không tự phê duyệt dùng dữ liệu nhạy cảm thật hoặc nâng release gate thành đạt. Bước tiếp theo đề xuất 03-C khi người dùng yêu cầu.

<a id="fix-03c-results"></a>

###### Kết quả 03-C — giới hạn ảnh/PDF trước OCR, 15/12/2026

**Nguy cơ → Việc đã làm → Khi nào coi là xong:** ảnh ít MB vẫn có thể bung thành hàng trăm triệu pixel; trước sửa AI dựng danh sách ảnh của nhiều trang PDF cùng lúc. Nay PNG/JPEG được đọc kích thước từ header trước Pixmap; PDF được kiểm tra kích thước trang và scale trước render OCR, có tổng pixel theo tài liệu. Ảnh render được đưa OCR **từng trang**, giải phóng trước trang tiếp theo. Vượt cap trả lý do cố định, không gửi một phần PDF/ảnh sang AI rồi coi như đã đọc đủ.

**Trạng thái:** 03-C đã triển khai và kiểm chứng trong mã/fixture; **03-D…03-F còn mở, toàn FIX-03 chưa xong**. Không scanner, process sandbox, đổi package/schema/contract/route, common, avatar hoặc template/export. Avatar và tái mã hóa/xóa metadata cần phạm vi riêng; không suy guard OCR đã bảo vệ mọi đường upload ảnh.

| Đường xử lý | Giới hạn và hành vi đã áp dụng |
|---|---|
| AI ảnh PNG/JPEG (CV/chat) | Header PNG IHDR/JPEG SOF phải có kích thước dương, hữu hạn; chặn trước Pixmap khi quá 12 triệu pixel. JPEG header hỏng/trùng frame bị từ chối. Kiểm tra lại kích thước Pixmap sau decode; phép đếm làm tròn bảo thủ nên ảnh sát đúng ngưỡng có thể bị từ chối |
| AI PDF text | Giữ cấu hình tối đa 10 trang mặc định nhưng **từ chối toàn tài liệu** nếu vượt, thay vì đọc 10 trang đầu rồi báo thành công. Tích lũy tối đa 1 triệu ký tự trong khi duyệt từng trang; không dựng list text mọi trang trước khi xét cap |
| AI PDF OCR | Giữ cấu hình tối đa 5 trang OCR mặc định, vượt trả OCR_PAGE_LIMIT. Kiểm tra width/height × DPI trước render, tối đa 12 triệu pixel/trang, tổng bảo thủ 60 triệu pixel/**tài liệu**, từ chối trước render đầu tiên nếu quá tổng. Không tạo list Pixmap; iterator được đóng cả khi OCR không khả dụng/lỗi |
| AI text OCR / caller | Kiểm tra text sau mỗi trang, tối đa 1 triệu ký tự tích lũy. Giữ cap text đầu ra cũ theo flow (CV/chat); CV trả UNREADABLE/TEXT_LIMIT và chat trả 422 nếu PDF/ảnh bị cắt theo cap đầu ra, không gọi bước phân tích tiếp với bản cắt. DOCX chat giữ hành vi cũ, không mở rộng sang 03-E |
| Crawler OCR văn bản pháp luật | Giữ OCR_MAX_PAGES=60 và OCR_DPI=300 hiện có; tối đa 12 triệu pixel/trang, tổng 600 triệu pixel/**tài liệu**, 2 triệu ký tự. Budget tổng riêng cho luật dài: 60 trang A4 300 DPI khoảng 522 triệu pixel tích lũy, không phải giữ tất cả trong RAM. Kiểm tra toàn bộ metadata trước render; image/bitmap/page được đóng sau từng trang, kể cả lỗi. Vượt số trang không còn âm thầm OCR vài trang đầu |
| Crawler PDF text | Tối đa 1.000 trang / 2 triệu ký tự tích lũy; đóng cache page sau đọc. ProcessingLimitError được truyền lên, không biến quá giới hạn thành lời mời thử OCR lại. Worker hiện có nhận mã lỗi cố định; helper không trả nội dung một phần |

Các tổng pixel trên tính **theo một tài liệu**, không phải quota theo tài khoản/request/concurrency. Chat có thể nhận tối đa 3 tài liệu theo 03-B. Ngưỡng crawler lớn hơn AI là quyết định triển khai bảo toàn 60 trang luật hiện có, đã kiểm tra bằng metadata giả; **không phải chứng minh SLA/capacity production**. Giá trị có thể cần điều chỉnh có bằng chứng khi đo ở môi trường riêng.

| File/dòng đã sửa | Việc thực hiện |
|---|---|
| `BE/ai-service/app/core/document_extractor.py:35` | Ngân sách pixel/text, kiểm tra số hữu hạn/scale overflow và đọc header PNG/JPEG trước decode |
| `BE/ai-service/app/core/document_extractor.py:210` | OCR nhận iterable, kiểm tra text mỗi trang; bỏ list comprehension giữ mọi Pixmap |
| `BE/ai-service/app/core/document_extractor.py:412` | Page cap toàn tài liệu, preflight pixel trước render; generator tuần tự và close trong finally; giữ API/result shape |
| `BE/ai-service/app/modules/cv_screening/extractor.py:273` | Chặn bản cắt trước khi phân tích CV bằng model |
| `BE/ai-service/app/modules/rag/attachment_processor.py:127` | Chặn PDF/ảnh bị cắt trước khi đưa nội dung vào chat |
| `crawler/src/ocr.py:60` | Budget riêng cho luật, preflight metadata, tuần tự render/OCR và đóng image/bitmap/page/document |
| `crawler/src/storage.py:43` | Giới hạn trang/text tích lũy, đóng page và không nuốt ProcessingLimitError |
| Tests AI `test_ocr_limits.py` (mới), `test_document_extractor.py`, `test_chat_attachments.py`, `test_upload_limits.py`; crawler `test_ocr_limits.py` (mới) | Metadata giả kích thước lớn/NaN/zero/overflow, chặn trước render/decode, tuần tự và cleanup; fixture PDF/ảnh nhỏ hợp lệ, hồi quy 03-A/B |

**Kiểm chứng cuối, chỉ dữ liệu giả:**

| Kiểm tra | Kết quả |
|---|---|
| `BE/ai-service/.venv/Scripts/python.exe .tmp/fix03c/run-ai-tests.py` | **73 pass + 24 subtests pass**, gồm shared extractor, CV/chat, guards 03-B và test 03-C. Có 18 deprecation warnings từ dependency hiện có; không nâng package |
| `crawler/.venv/Scripts/python.exe .tmp/fix03c/run-crawler-tests.py` | **84 pass**: OCR/text budgets và lifecycle + hồi quy DOCX/bounded download/worker. Test PDF nhỏ dùng PDFium render thật và pdfplumber thật, mock Tesseract; test 60 trang A4 dùng metadata/handles giả, không tạo raster lớn |
| `dotnet build Caps.sln --no-restore --configuration Release -m:1 -warnaserror -p:OutDir=...` từ `BE/` | **Pass, 0 warning/error**; tái dùng output riêng `BE/.tmp/fix03b-validation/`, không ghi đè binary service. Không sửa C# nên không chạy lại bộ 175 test .NET của 03-B |
| Môi trường test | Runner trong `.tmp/fix03c/` bị Git bỏ qua; không load .env, chặn kết nối dịch vụ đang có/bên ngoài, không chạy lifespan tải model. Provider/OCR được mock; chỉ cho socketpair do fixture tự tạo khi cần. Không gọi registry/OSV/dịch vụ ngoài |

**Thay đổi hành vi có chủ đích:** PDF vượt số trang và bản trích PDF/ảnh bị cắt trước kia có thể tiếp tục phân tích; nay bị từ chối rõ ràng. Test cũ kỳ vọng OCR 1/2 trang được thay bằng trường hợp OCR đủ 2 trang, đồng thời có test riêng khẳng định chặn quá trang trước render. Test sanitization/giới hạn tổng text DOCX giữ assertions, dùng DOCX cho cả hai đầu vào; thêm test PDF bị cắt phải trả 422. Fixture 03-B bổ sung trường truncated=False đúng result contract, không nới assertion bảo mật.

**Giới hạn cần hiểu:**

- Đây là guard ở tầng ứng dụng, **chưa giới hạn cứng RAM/CPU/thời gian của native parser, Tesseract hoặc tiến trình**. Metadata/page tree, giải nén stream/ảnh nhúng trong PDF và một lần get_text/OCR có thể cấp phát bên trong thư viện trước khi trả kết quả để kiểm tra. Giới hạn raster đầu ra không bảo đảm mọi ảnh nhúng/stream phức tạp đều rẻ. 03-D vẫn cần process isolation, kill thật, quota và concurrency.
- Text được chặn khi mỗi lần trích trang/OCR trả về, không phải stream ký tự từ native engine. pdfplumber vẫn dựng danh sách page metadata trước cap số trang. Không tuyên bố file xấu không thể làm treo native library hoặc mọi allocation đã có trần.
- Chưa chạy Tesseract/model thật, toàn luồng Gateway→AI/crawler→queue hoặc kiểm tra chất lượng OCR/tải đồng thời; chưa xác minh mọi tài liệu nghiệp vụ hợp lệ nằm trong ngưỡng. Không thay scanner/quarantine, quyền kho hoặc chính sách file sẵn sàng.
- Không restart/reload service/worker, build image, sửa .env/user-secrets/key, truy cập object/DB thật, deploy production, commit/push. Tiến trình đang chạy chưa tự nhận mã mới. Release gates vẫn giữ nguyên.

<a id="fix-03d-results"></a>

###### Kết quả 03-D — cách ly xử lý file và dừng khi quá hạn, 15/12/2026

**Nguy cơ → Việc đã làm → Khi nào coi là xong:** trước đây parser/OCR/điền Word chạy trong service có quyền ứng dụng; HTTP hết giờ chưa chắc công việc ngừng. Nay service chỉ cấp đầu vào của một job cho worker container **không có khóa kho/DB/API, mạng hoặc mount host**, nhận đầu ra có trần. Service cha dừng/xóa container khi timeout, cancel, lỗi hoặc quá đầu ra; image còn có watchdog riêng. Test giả chứng minh job treo/tiến trình con bị kết thúc và job sau tiếp tục được. **Đã kiểm chứng local; chưa coi deployment production hoặc toàn FIX-03 đã xong.**

**Phê duyệt riêng:** người dùng cho phép “worker + sandbox container và tải/build image để test local”. Đã thêm project export worker, đăng ký solution, cấu hình image và script build theo allowlist. Không sửa `BE/common/`, schema/migration, package version trung tâm, NuGet/npm package mới, message contract hoặc route YARP. Worker dùng các package/parser đã có; tải base image và dependencies chỉ trong bước build được duyệt, không gửi mã/hồ sơ tới registry/provider. Build context chỉ được gửi tới Docker local.

| Đường xử lý | Ranh giới đã áp dụng |
|---|---|
| AI CV/chat, ảnh/PDF/DOCX | Caller dùng `isolated_document_extractor`, không gọi native parser trực tiếp. Chỉ truyền bytes, giới hạn trang/text và một số lựa chọn OCR công khai; child không import app config thật. CV chạy qua threadpool để event loop theo dõi disconnect; middleware truyền event hủy cho worker, chat giữ deadline chung |
| Crawler upload ingestion | PDF text/OCR và DOCX + bước tách cấu trúc nội dung luật chạy trong worker. Parent chỉ tải file có trần và post callback; không đưa key ingestion/RabbitMQ hoặc config crawler thật sang child |
| Crawler PDF đã tải | `storage` gọi worker qua bounded file read; OCR không probe/chạy Tesseract trên host. Khi worker không hoàn tất, không đánh dấu OCR thành công. Browser scraping và parser phụ lục ZIP/RAR của nguồn web công khai không nằm trong đường upload này, chưa được cách ly bởi bản sửa |
| Workflow export | `DocumentFileExporter` chỉ serialize dữ liệu cần xuất, không gửi owner/session/entity graph hoặc credentials. Toàn bộ build model, fill mẫu OpenXML, LibreOffice và fallback render nằm trong project worker; không có fallback native trong service khi sandbox hỏng. Handler truyền CancellationToken qua port export; HTTP route/JSON và template pin giữ nguyên |

| Ngân sách / quyền | Giá trị đã kiểm chứng |
|---|---|
| OS/container | UID/GID 65532; root FS read-only; cap-drop ALL, no-new-privileges, Docker seccomp mặc định; network none, IPC none; không volume/host bind/Docker socket/host credentials; stdin/stdout là transport |
| CPU / RAM / PID / FD | Một CPU, RAM 512 MiB, swap 0, tối đa 64 PID và 256 file descriptor; cgroup/proc metadata của container fixture xác minh các giới hạn thực sự có hiệu lực |
| Temp | Tổng tmpfs 256 MiB: `/work` 224 MiB và `/tmp` 32 MiB, đều noexec/nosuid/nodev; RAM cgroup tính cả tmpfs. `/tmp` riêng cần cho pipe LibreOffice, không mở toàn root filesystem để né lỗi |
| Thời hạn | Parent tối đa 60 giây/job, chat còn giới hạn bởi deadline request; image `/usr/bin/timeout --signal=KILL 60s` làm watchdog độc lập. Converter riêng 30 giây. Kill/xóa container đóng PID namespace, bao gồm child đã setsid. Cleanup/control có thời gian chờ riêng hữu hạn, không coi HTTP timeout là bằng chứng job dừng |
| Queue / transport | Một slot mỗi launcher/process cha, không hàng đợi bổ sung; serialize/base64 cũng trong slot. Python input JSON 32 MiB/output 8 MiB; export input 80 MiB/output 50 MiB; stderr và converter logs 64 KiB. Không quota toàn bộ replica/tenant; cap upload 03-B giữ nguyên |
| Lỗi / cleanup | Busy/unavailable/overflow/timeout dùng lỗi cố định; stderr không được chép vào API/log. AI timeout 504, unavailable 503; export `WORKFLOW_EXPORT_UNAVAILABLE` 503; crawler callback báo lỗi. Không xác nhận được cleanup → khóa slot đến khi parent restart, không mở bypass. Watchdog vẫn giới hạn job; orphan metadata cần operator kiểm tra sau khi Docker phục hồi |

**File/dòng và phần sửa tối thiểu:**

| File | Chức năng |
|---|---|
| `BE/docker/scripts/file_sandbox.py:23` (mới) | Launcher Docker local cho hai Python runtime, whitelist env cho CLI, deadline/cancel, bounded IO, slot và cleanup/quarantine. Đây là adapter hạ tầng; crawler không import thư viện AI |
| `BE/ai-service/app/core/isolated_document_extractor.py:18`, `file_job_context.py`; `app/api/file_job_cancellation.py:9` (mới) | Public parser boundary, context hủy và theo dõi disconnect sau body; không có cờ in-process bypass ở runtime |
| AI `app/modules/cv_screening/extractor.py`, `app/modules/rag/attachment_processor.py`, `app/api/routes.py`, `app/main.py` | Đổi đúng điểm gọi parser, deadline, timeout mapping và threadpool CV; không thay prompt/model/logic thuế |
| `crawler/src/file_processing.py:14/:25`, `src/pdf_reader.py:9` (mới), `src/storage.py:28`, `worker.py:233` | Reader raw cũ chuyển sang module dependency nhẹ trong child; adapter đọc path có trần; upload có cả legal parser trong worker. Giữ output/callback fields, không sửa nghiệp vụ luật |
| `BE/workflow/Infrastructure/Documents/DocumentExportSandbox.cs:11`, `DocumentExportRequest.cs`, `DocumentExportProcessor.cs` (mới), `DocumentFileExporter.cs:10` | Chuyển logic render cũ sang processor của worker, DTO không entity graph, chỉ gửi cờ có/không cho FileUrl để giữ đúng DraftContent mà không gửi đường dẫn kho; có test riêng giữ hành vi này. Adapter process bounded và chữ ký output. Không viết lại logic tính toán/fill |
| `BE/workflow/ExportWorker/ExportWorker.csproj`, `Program.cs` (mới), `BE/Caps.sln` | Worker executable liên kết đúng renderer source, Domain và package OpenXML/QuestPDF hiện có; không tham chiếu Infrastructure/DB/messaging hay đóng gói appsettings service |
| `DocxToPdfConverter.cs:104`; port `IDocumentFileExporter`, handler `OpenDocumentVersionFile`, `WorkflowErrors.cs:8` | Drain logs có trần, timeout/overflow converter không bị fallback che; truyền ct và lỗi chủ đích. Fallback khi converter không khả dụng vẫn chỉ ở trong worker |
| `BE/docker/file-workers/` và `scripts/build-file-workers.ps1` (mới) | Dockerfiles/entrypoints/README, pin parser theo local version, fresh build context allowlist. Probe fixture riêng có watchdog 3 giây, không dùng xử lý hồ sơ |
| Tests Workflow `FileWorkerSandboxTests.cs` (mới), `DocumentExportTests.cs`; Python `test_file_sandbox.py` (mới), AI conftest; crawler OCR/worker/mof tests | Giữ unit parser assertions bằng test-only mock boundary; tích hợp Docker thật tách riêng. Infrastructure thêm InternalsVisibleTo cho test để test raw processor, không đưa native fallback vào production |

**Kiểm chứng cuối — dữ liệu giả, không DB/service đang chạy:**

| Lệnh / nhóm | Kết quả |
|---|---|
| `dotnet build Caps.sln --no-restore --configuration Release -m:1 -warnaserror -p:OutDir=...` từ `BE/` | **Pass, 0 warning/error**, output riêng `BE/.tmp/fix03d-validation/`; không ghi đè binary service. Restore worker dùng cache NuGet local và source trống, không gọi NuGet registry |
| Workflow unit + integration sandbox | **469 pass, 0 skip**, bật `CAPS_RUN_FILE_SANDBOX_TESTS=1`; gồm **5 test sandbox**: fallback Word/PDF thật, fill template + LibreOffice thật, deadline/descendant, cancel/queue, overflow/missing image/recovery. Assertion kiểm tra cả nội dung field và producer LibreOffice (hỗ trợ metadata UTF-16), không chỉ `%PDF` hoặc HTTP 200 |
| Architecture | **102 pass**. Tổng .NET liên quan **571**, không phải toàn solution test hoặc DB integration |
| `.tmp/fix03d/run-ai-tests.py` qua venv AI | **73 pass + 24 subtests**, 18 dependency deprecation warnings; unit raw/parser và CV/chat callers, body guards/cleanup giữ assertions. Test fixture mock boundary được lưu trong conftest; không có bypass runtime |
| `.tmp/fix03d/run-crawler-tests.py` qua venv crawler | **106 pass, 1 deselected**; gồm regression DOCX/download/worker/OCR + mof/storage. Smoke OCR host cũ không chạy; thay bằng OCR thực trong worker dưới đây. Config/log/temp giả, dotenv tắt và socket bị chặn |
| `.tmp/fix03d/run-sandbox-tests.py` qua venv AI | **20 pass**: OS/cgroup/uid/caps/seccomp/read-only/temp, không nhận secret/canary host/mạng; detached child bị dừng, cancel HTTP, stdout/stderr overflow, invalid output/input, queue, missing image/recovery, cleanup không xác nhận khóa slot, watchdog riêng và adapter CV/crawler thật. Một deprecation warning dependency; không LLM/provider thật |
| `.tmp/fix03d/run-sandbox-ocr-test.py` | **1 pass riêng**: ảnh chữ giả nhỏ qua OCR PyMuPDF thật và PDF scan giả qua PDFium/Tesseract thật trong worker. Tổng test sandbox Python **21 khác nhau**, không cộng các lượt chạy lại |
| Cleanup | Docker ps lọc đúng `caps-file-*`/`caps-export-*` xác minh **không còn container fixture**. Ba image local được giữ để dùng sau; không prune/xóa container dữ liệu, không restart service |

**Sự cố phát hiện và đã xử lý trong lúc test:** sandbox FD=64 làm .NET thiếu file descriptor, nâng có kiểm chứng lên 256; LibreOffice không tìm được pipe trên root read-only, bổ sung `/tmp` quota 32 MiB bằng cách giảm `/work`, tổng vẫn 256 MiB. Metadata producer PDF của LibreOffice có thể là UTF-16/hex, test được sửa để đọc đúng dạng mã hóa và vẫn đòi bằng chứng LibreOffice, không hạ xuống chỉ kiểm tra PDF có trả về. Các lỗi analyzer/thứ tự ct và quyền cache build đã được xử lý trước build sạch. Không nới network/capabilities/host mounts/RAM để làm test qua.

**Image local đã test (không push registry):**

- `caps-file-python:fix03d` — `sha256:80688f9c14df500a17f8cdef3cce9ba0dbc4e19c5f3239df5f536d4edd4fc4f2`.
- `caps-file-export:fix03d` — `sha256:241ed4bd9c568f666b7bd12febad9969a4a45e8f714c325b6d5b99a321af04a5`.
- `caps-file-probe:fix03d` — `sha256:d514eb8eb9f826e5173ac168a63038cad0460bc0bcae6fa51e507f2ffdbda1db` (chỉ test).

Image dùng Python parser local hiện có: PyMuPDF 2.1, pdfplumber 0.11.4, pypdfium2 5.15.2, pytesseract 0.3.13, Pillow 13.0.0; apt Tesseract/LibreOffice/fonts cho đúng code hiện có. PyMuPDF 2.1 kéo thêm dependencies layout/onnx theo dependency graph; không thay venv ứng dụng hay tải/gọi model trong job, worker bị chặn mạng. Phiên bản/transitive dependency và base tag chưa là supply-chain attestation hoặc rollout pin digest production.

**Giới hạn / điều kiện còn mở:**

- Đã chứng minh worker Linux của Docker local trên Windows; không triển khai Windows native sandbox. Docker CLI/image/launcher không có → fail closed. Chưa sửa/rebuild các image API/crawler đang dùng để nối broker/executor production; không tự mount Docker socket vào API public. Docker access của parent là quyền hạ tầng nhạy cảm, cần thiết kế/phê duyệt deployment riêng trước phát hành.
- Chưa restart process đang chạy hoặc chạy toàn Gateway→service→DB/queue/storage bằng stack thật. Timeout request còn phải tính cleanup và bước AI/provider sau parser; chưa có bằng chứng tải đồng thời/SLA hoặc mọi cấu hình deployment thực. Không suy một slot/process thành quota toàn hệ thống.
- Watchdog và namespace là giới hạn tiến trình thực, nhưng test không làm treo Docker daemon/kernel thật hoặc stress cạn RAM/đĩa/CPU. Cleanup-control unavailable được mô phỏng; không có janitor/retry toàn hạ tầng. Container chia sẻ kernel Docker VM; hardening/patching host và rollout vẫn thuộc release gate.
- Chưa làm scanner/quarantine, verdict gate/backfill 03-F, validator package template 03-E hoặc quyền/retention các FIX khác; cô lập không chứng minh file sạch. Layout/độ chính xác OCR/PDF và mọi tài liệu nghiệp vụ chưa được nghiệm thu.
- Không đọc/tải hồ sơ, object, secret, DB/Redis/MQ thật; không đổi .env/user-secrets/key; không deploy production, commit/push. Test/provider/canary đều giả; package download chỉ phục vụ build local theo phê duyệt.

**Nghiệm thu trong phạm vi:** **03-D mã và worker fixture local đạt**, 03-E/03-F và deployment verification vẫn mở; không đổi release gate thành đạt. Bước tiếp theo đề xuất **lập phương án 03-E**, không tự triển khai scanner.

<a id="fix-03e-proposal"></a>

###### Phương án cụ thể 03-E — kiểm tra mẫu Word trước fill/export, 15/12/2026

**Phương án ban đầu:** E1 sau đó đã triển khai và kiểm chứng theo [kết quả E1](#fix-03e1-results); E2 chưa làm. Các ngưỡng/chính sách chỉ được coi đã áp dụng trong phạm vi ghi ở kết quả E1. Không đọc template/hồ sơ thật.

**Nguy cơ → Việc sẽ làm → Khi nào coi là xong:**

- **Nguy cơ:** nhân viên lấy một mẫu Word từ bên ngoài và tải lên làm mẫu thuế. Mẫu có hình/nguồn dữ liệu liên kết ngoài, tệp nhúng hoặc phần XML rất lớn. Đuôi `.docx` và việc có `word/document.xml` chưa chứng minh các thành phần đó đạt chính sách. Worker 03-D bảo vệ service khi xử lý, nhưng bản Word trả cho người dùng vẫn cần được kiểm tra; khi mở bằng Word trên máy họ, môi trường bảo vệ của worker không đi theo file. Đây là tình huống giả định, chưa xác nhận sự cố.
- **Việc sẽ làm:** kiểm tra toàn gói Word trong worker trước khi OpenXML mở mẫu và kiểm tra lại bản Word sau khi điền. Mẫu không đạt bị từ chối nguyên bản, không âm thầm xóa thành phần hoặc tự đổi mẫu. Áp cùng chính sách khi upload/phát hành/tải mẫu, kể cả đường phát hành ngầm và phiên bản đã phát hành trước đây.
- **Khi nào coi là xong:** mẫu giả hợp lệ giữ đúng field/bảng/header/footer/layout cần kiểm chứng; thành phần không được phép bị chặn trước filler/converter và không lọt ra đường tải mẫu. Mẫu được pin vào phiên bản không bị đổi; lỗi đọc mẫu hoặc lỗi kiểm tra không thành bản xuất dự phòng trông như đã dùng đúng mẫu. Không gọi mạng/DB/kho thật khi test.

**Ví dụ dễ hình dung:** nhân viên tải “Mẫu quyết toán Demo.docx” có logo liên kết tới một URL bên ngoài. Khi xuất PDF, worker không có mạng nên URL đó không truy cập được từ worker; tuy nhiên nếu trả nguyên Word có liên kết đó, máy người nhận có thể cố tải logo lúc mở. 03-E sẽ chặn loại liên kết tải tài nguyên này trước khi xuất/phát mẫu. Chỉ chặn thành phần không có nghĩa phát hiện mọi virus; scanner và trạng thái chờ/đạt thuộc 03-F.

**Đã đối chiếu những phần nào:**

| File/dòng | Hiện trạng đã đọc / ảnh hưởng phương án |
|---|---|
| `BE/workflow/Domain/Review/ReviewAttachment.cs:85–100` | Nhận DOCX khi ZIP có `word/document.xml`; chưa kiểm tra toàn package, relationship, macro/embedded parts hoặc giới hạn XML của mẫu. Không thay helper này thành validator nặng ở Domain/common |
| `BE/workflow/Domain/Workspace/TemplateVersion.cs:36–47` | Chỉ Draft được thay file, dùng key mới mỗi upload; Published giữ file riêng. Giữ nguyên các quy tắc này |
| `BE/workflow/Application/Features/Templates/UploadTemplateFile.cs:28` | AttachFile rồi PutAsync/Save; đề xuất inspect trước AttachFile/ghi kho để file bị từ chối không đổi draft/key hiện tại |
| `PublishTemplate.cs:24–26`, `SetTemplateActive.cs:24–28` cùng thư mục | Có cả publish trực tiếp và activate tự publish khi chưa có bản phát hành. Phải bảo vệ cả hai, không chỉ nút Publish |
| `BE/workflow/Application/Features/Templates/OpenTemplateFile.cs:24–30`, `OpenAdminTemplateFile.cs` | Bản mẫu tải raw qua storage; bảo vệ export chưa tự bảo vệ download mẫu. Bản released/deprecated vẫn có thể được tải theo version. Không tự cho admin bypass |
| `BE/workflow/Application/Features/Documents/OpenDocumentVersionFile.cs:62–74/:105–120` | Ưu tiên template version đã pin, có nhánh fallback khi thiếu version id; helper đọc file hiện CopyToAsync rồi catch mọi lỗi thành null. Nếu đã có FileKey mà đọc lỗi, cần lỗi rõ thay vì coi như tài liệu không có mẫu; giữ ct và bound byte đọc |
| `BE/workflow/Infrastructure/Documents/DocumentExportProcessor.cs:24–44` | Đưa bytes mẫu vào filler, trả DOCX hoặc đưa LibreOffice; chèn guard trước OpenXML và kiểm tra lại filledDocx trước trả/chuyển PDF, không dùng unsafe-template làm lý do chạy fallback |
| `DocxTemplateFiller.cs:53–64` cùng thư mục | `WordprocessingDocument.Open` chưa có validator package trước đó. Đặt kiểm tra trước lệnh mở, không chỉ duyệt part mà filler tình cờ dùng |
| `BE/workflow/ExportWorker/Program.cs`, `DocumentExportSandbox.cs`, `BE/docker/file-workers/Export.Dockerfile` | Tái sử dụng worker/cgroup/deadline/IO cap 03-D; validator nằm trong worker. Không giải nén/parse XML nặng trở lại API process |

**Chính sách đề xuất — chưa được áp dụng hoặc tự coi là đã phê duyệt:**

| Nội dung | Đề xuất cụ thể |
|---|---|
| Gói Word cơ bản | Cho phép DOCX đúng cấu trúc OPC/Word với content types và relationships hợp lệ. Kiểm tra mọi entry, không chỉ document/header/footer. Từ chối part trùng/tên không chuẩn, path/URI mơ hồ, part mã hóa, archive hỏng, content-type không khớp hoặc internal target không tồn tại/thoát package; không extractall ra filesystem |
| Giữ nội dung bình thường | Giữ document, styles, numbering, settings, font table, theme, header/footer, footnotes/endnotes/comments và core/extended properties phù hợp. Bảng, bookmark, content controls và anchor đang được filler dùng phải có fixture hồi quy. Allowlist chi tiết lập từ fixture giả và chuẩn package đã được đối chiếu khi triển khai; không mặc định mở mọi part chưa biết |
| Thành phần cần chặn | VBA/macro content type hoặc part, ActiveX, OLE/package nhúng, altChunk, attachedTemplate ngoài package, phần nhúng/part không thuộc allowlist. Chặn kể cả file đổi tên đuôi .docx hoặc phần bị SDK không duyệt tới |
| Liên kết tài nguyên ngoài | Chặn external image/template/data relationship và field có thể tải tài nguyên. Đọc cả .rels toàn package; resolve internal relationship theo vị trí part, không truy cập URL để xác minh. XML DTD/entity và XML resolver ngoài bị vô hiệu |
| Hyperlink thông thường | **Cần chốt khi triển khai:** hyperlink để người dùng bấm mở website khác với tự tải ảnh/tài nguyên. Phương án bảo thủ chặn mọi external relationship; nếu cần giữ hyperlink pháp luật thông thường thì chỉ cho relationship hyperlink với URI HTTP(S) hợp lệ, từ chối file/UNC/custom schemes, không tự fetch hoặc tự bấm. Đây vẫn cần chính sách link/phishing; không mặc định ngoại lệ đã được duyệt |
| Word field codes | Xét cả fldSimple instruction và complex fields ghép từ nhiều instrText/node; tránh kiểm tra từng đoạn rồi bị tách chuỗi lách. Chặn DDE/DDEAUTO, INCLUDETEXT, INCLUDEPICTURE, LINK và field có I/O; đề xuất chỉ cho field trình bày đã kiểm chứng như PAGE/NUMPAGES. DATE hoặc field khác phải đối chiếu nhu cầu biểu mẫu, không tự rewrite nội dung pháp lý |
| Ảnh/font/vector | Đề xuất cho PNG/JPEG nhúng đã kiểm tra header/kích thước; không mặc định cho SVG/WMF/EMF/font nhúng/OLE equation hoặc kiểu lạ. Nếu mẫu hợp lệ cần các thành phần này, phải thêm fixture/chính sách rõ trước mở allowlist; không tự cắt logo hoặc thay đổi bố cục |
| Metadata / sửa nội dung | Chỉ kiểm tra và từ chối; chưa tự xóa metadata/tác giả, hyperlink, trường hoặc thành phần để “làm sạch”. Quyền và dữ liệu cá nhân trong metadata thuộc FIX-06; không hứa template được giữ sẽ không còn mọi PII |

**Ngưỡng khởi điểm đề xuất để kiểm tra bằng fixture — chưa có trong mã:**

- Giữ cap file mẫu hiện có **50 MiB**, không nới cap để chạy qua. Tối đa **256 entry**, mỗi XML/rels **2 MiB**, tổng XML/rels **10 MiB**, tổng bytes thực giải nén mọi part **64 MiB**; phải dừng trước khi ghi/đọc vượt ngưỡng.
- XML dùng reader không cho DTD, resolver ngoài null, giới hạn ký tự và depth **64**, tổng element **100.000** trong package, từng giá trị/field instruction có trần. Không ReadToEnd/Load toàn XML rồi mới xét cap. Đối chiếu API thực của framework/SDK đang cài trước implement, không thêm package chỉ để có parser khác.
- Ảnh nhúng: đề xuất trần **12 triệu pixel/ảnh**, **60 triệu tổng/mẫu**, kiểm tra metadata trước decoder/renderer; tỷ lệ nén không thay thế absolute budgets. Chưa áp cứng ratio=100 của crawler lên mẫu thuế vì có thể từ chối Word hợp lệ lặp nhiều nội dung; nếu bổ sung phải có fixture riêng.
- Đếm bytes thực đọc, không chỉ tin FileSize/CompressedSize. Central directory của ZipArchive vẫn có thể cấp metadata trước count check; worker 03-D cung cấp RAM/time/PID limits, không khẳng định validator ngăn mọi allocation bên trong thư viện.
- Output filled DOCX phải được kiểm tra lại trong giới hạn trước khi trả hoặc đưa converter; không truncate để qua guard. DOCX/PDF output và temp/CPU/time budgets 03-D vẫn giữ nguyên. Ngưỡng phải qua fixture hợp lệ trước coi là đã chốt/capacity production.

**Thứ tự triển khai đề xuất:**

| Bước | Sửa tối thiểu dự kiến | Điều kiện hoàn thành |
|---|---|---|
| **03-E1 — Đã kiểm chứng mã/fixture local** ([kết quả](#fix-03e1-results)) | Thêm validator/service-private tại Infrastructure/Documents, được ExportWorker liên kết như renderer hiện có. Kiểm tra template bytes trước filler và filledDocx trước trả/convert; trường hợp không có mẫu thật sự vẫn render fallback cũ. Nếu version có FileKey nhưng đọc mẫu lỗi/quá cap, fail rõ thay vì null/fallback. Giữ template pin, cancellation và lỗi fixed; phân biệt template bị từ chối với timeout/unavailable mà không parse stderr hoặc echo tên/nội dung | Fixture/mocks xác nhận không gọi WordprocessingDocument.Open/LibreOffice với mẫu bị chặn, không fallback khi reject hoặc mất mẫu đã pin. Mẫu giả hợp lệ vẫn điền đúng; cả DOCX và PDF được kiểm chứng trong sandbox |
| **03-E2 — Bảo vệ toàn đường mẫu** | Đề xuất port mới `ITemplateFileInspector` trong Application/Abstractions/Documents, Infrastructure gọi chế độ inspect của worker hiện có (đây là tên dự kiến, chưa tồn tại). Upload inspect trước AttachFile/Put; publish và activate tự publish inspect đúng draft bytes; admin/public/deprecated download đọc có trần, inspect và trả **chính bytes đã kiểm tra**, không mở kho lần hai. Không DB verdict/migration hay message MassTransit mới | Không đường upload/publish/activate/download mẫu bypass guard; reject không đổi file/key/published version, không làm hỏng bản cũ; test object thay giữa hai lần đọc chứng minh không tải lại bytes khác sau kiểm tra. Đủ cả E1/E2 mới ghi 03-E hoàn tất trong phạm vi mẫu |

03-E2 có chi phí đọc/inspect lại vì chưa lưu verdict; kiểm tra sức chứa và tranh chấp slot với export bằng mock/job giả trước bật. Chưa dùng schema mới hoặc cache “đã sạch” để tránh xử lý pin/hash/version/policy sai. Persisted verdict, scanner, pending/error/ready và chính sách file cũ là 03-F riêng. Chưa làm E2 thì phải ghi rõ raw template download còn mở, không đánh dấu toàn 03-E xong.

**File dự kiến ảnh hưởng khi triển khai:** validator và lỗi typed riêng trong `BE/workflow/Infrastructure/Documents/`, processor/export worker/adapter error mapping; helper đọc mẫu của OpenDocumentVersionFile; port Application và adapter inspect; năm nhóm handlers upload, publish, activate, admin/public download; tests Workflow/Architecture/sandbox và image export. Không dự kiến sửa common, package, schema, Directory props, YARP/route, FE, quyền kho hoặc logic thuế. Nếu thực tế cần đổi những phần có rule xin phép thì phải xác định đúng phạm vi trước làm; kế hoạch này không tự cấp phép các phần đó.

**Bảng kiểm tra sau này — chưa chạy trong lượt này:**

| Nhóm fixture giả | Điều phải chứng minh |
|---|---|
| Hợp lệ | Mẫu tối giản và mẫu có bảng/anchor/checkbox/header/footer/ảnh nhúng/chú thích hợp lệ vẫn điền đúng; schema pin/version pin đúng; đối chiếu Word XML và PDF layout, không chỉ signature/producer |
| Cấu trúc / budget | Part trùng/tên mơ hồ, missing relationship target, content-type sai, XML hỏng/DTD/entity/depth/element hoặc byte count vượt bị chặn. Dùng fixture nhỏ và hạ ngưỡng ở test để xác minh bounded reads, không tạo ZIP bomb gây cạn tài nguyên |
| Thành phần không được phép | Mẫu có macro/OLE/ActiveX/altChunk/external resource và field instruction chia đoạn bị từ chối trước filler/converter; URI chỉ là example.invalid hoặc endpoint giả, không truy cập dịch vụ ngoài |
| Đường gọi / lỗi | Upload không ghi kho khi reject; cả publish trực tiếp và activate-publish bị kiểm tra; admin/public/released/deprecated download không bỏ qua guard. Mẫu đã pin mất/lỗi không đổi sang mẫu khác hoặc fallback im lặng. Không echo file/XML/URL trong lỗi |
| Đồng nhất bytes / cleanup | Bytes gửi inspect là bytes trả người dùng; không lần đọc thứ hai lấy object đã đổi. Worker hỏng/timeout/cancel không mở bypass, dọn temp/slot, job tiếp theo được xử lý; giữ limits/watchdog 03-D |
| Hồi quy | Chạy build BE và Workflow/Architecture tests phù hợp; test Docker bật rõ ràng, providers/DB/kho đều fixture. Không sửa FE thì không cần npm build. Giữ kiểm chứng 03-D, chưa tự nâng release gates |

**Điểm dừng của lượt lập phương án:** chỉ đọc source và cập nhật Markdown/HTML; không sửa app code, chạy build/test/parser, tải/build image, restart service, đọc secret/object/DB thật hoặc production. 03-E và 03-F vẫn chưa triển khai. Chưa xác nhận mẫu hiện có chứa thành phần nguy hiểm hoặc có sự cố dữ liệu.

<a id="fix-03e1-results"></a>

###### Kết quả 03-E1 — kiểm tra mẫu Word trong worker trước/sau fill, 15/12/2026

**Nguy cơ → Việc đã làm → Kết quả:** một file có đuôi Word chưa đủ để cho OpenXML mở hoặc trả bản Word đã điền cho người dùng. Đã thêm kiểm tra package **trong worker**, trước filler và sau fill, rồi mới trả DOCX/chuyển PDF. Thành phần không đạt bị từ chối nguyên bản, không xóa nội dung hoặc dùng fallback che lỗi. Tài liệu thật sự không có mẫu giữ cách xuất cũ. **E1 local đạt; E2 và toàn 03-E/FIX-03 chưa hoàn tất.**

**Hyperlink:** người dùng chưa biết thuật ngữ và nhờ tư vấn; đã giải thích và áp dụng phương án giữ liên kết HTTP/HTTPS để người dùng chủ động bấm mở nguồn pháp luật. Không fetch URL, không cho external resource/image/template/data, file/UNC/custom scheme hoặc URL có userinfo. Không ghi rằng người dùng đã chọn một đáp án không được chọn; đây là mặc định đã được giải thích khi tiếp tục yêu cầu triển khai. Website đích/phishing không được xác minh bởi guard cấu trúc.

| Phần đã áp dụng | Hành vi / giới hạn |
|---|---|
| Toàn package | Yêu cầu ZIP header, parts/names không trùng hoặc mơ hồ, không symlink, part/content type/root XML thuộc tập hỗ trợ; đủ officeDocument relationship và đúng target, internal target resolve trong package và tồn tại. Không extractall, không truy cập URL. ZIP directory metadata có thể được cấp trước count guard nhưng vẫn trong resource sandbox |
| Word/XML | Archive 50 MiB, 256 entries, 2 MiB mỗi XML/rels, 10 MiB tổng XML, 64 MiB tổng bytes giải nén, depth 64, 100.000 elements. Bounded stream đọc tối đa cap + 1 để phát hiện vượt, kiểm tra byte thực và length. DTD/resolver ngoài/processing instruction/xml:base/schema locations bị chặn |
| Nội dung không cho phép | Macro main type/VBA, ActiveX, OLE/embedded package, altChunk, custom/unknown parts, data binding, mail merge, attached schema/template, saveThroughXslt, VML/SVG/HTML, hover/action links và external resources. Không gọi scanner, không tự sanitize/rewrite để qua policy |
| Field | Chỉ PAGE/NUMPAGES và switch trình bày đã liệt kê. Kết hợp các instrText của complex field, giới hạn 4.096 ký tự và nesting; từ chối DDE/INCLUDETEXT/INCLUDEPICTURE/LINK và field khác, kể cả bị chia đoạn. Giữ page fields trong header/footer hợp lệ |
| Ảnh | Chỉ PNG/JPEG part đã khai báo đúng MIME và header; kiểm tra kích thước trước decoder: 12 triệu pixel/ảnh, 60 triệu tổng/mẫu. Dừng khi byte/pixel quá cap kể cả part chưa được tham chiếu. Không khẳng định header check xác minh toàn nội dung ảnh hoặc loại bỏ mọi mã độc |
| Mẫu đã pin | Thiếu repository/version/file, đọc lỗi hoặc quá cap không trở thành null/fallback. Empty/oversize là template unsafe; đọc thiếu/lỗi là unavailable; ct cancellation giữ nguyên. Đọc stream không quá 50 MiB + 1; không tự chọn bản mới thay bản đã pin |
| Worker và lỗi | Image mặc định **caps-file-export:fix03e1**; kết quả thành công phải có header **CAPS-EXPORT-E1**, được bỏ trước khi trả file. Worker 03-D cũ dù exit 0 vẫn bị từ chối vì chưa có E1. Exit 2/output rỗng ánh xạ lỗi validation **WORKFLOW_TEMPLATE_UNSAFE**; lỗi vận hành/timeout vẫn **WORKFLOW_EXPORT_UNAVAILABLE**. Không đọc stderr để xác định verdict, không echo XML/URL/tên file |

Các giới hạn CPU/RAM/PID/temp/deadline/network/cleanup của 03-D giữ nguyên. Header nhận diện giao thức là kiểm tra tương thích để tránh dùng nhầm worker, không phải chứng thực bảo mật của image tùy ý. Operator vẫn phải kiểm soát image/digest. Chưa restart service nên process đang chạy chưa tự nhận policy/tag mới; override trỏ image cũ sẽ fail closed thay vì trả file chưa được E1 kiểm tra.

| File/dòng | Thay đổi |
|---|---|
| `BE/workflow/Infrastructure/Documents/DocxTemplateValidator.cs:47/:191/:236/:630/:662/:735` (mới) | Allowlist package/MIME/root, relationships, bounded XML, field instructions và policy hyperlink. Chỉ được gọi trong worker ở runtime |
| `TemplatePartStream.cs`, `TemplateImageHeader.cs`, `DocxTemplateLimits.cs`, `TemplatePackageException.cs` cùng thư mục (mới) | Đọc giải nén có trần, đọc header PNG/JPEG không decoder, budget và lỗi cố định không chứa dữ liệu file |
| `DocumentExportProcessor.cs:24/:37` | Validate trước fill và validate filledDocx trước return/converter; template empty không được coi thành absent |
| `DocumentExportRequest.cs:23`, `DocumentExportSandbox.cs:57/:122/:183`, `BE/workflow/ExportWorker/Program.cs:29` | Header ack E1, image tag riêng, typed rejection và giữ fail-closed/cleanup; output allowance chỉ thêm header, cap file 50 MiB không tăng |
| `BE/workflow/Application/Features/Documents/OpenDocumentVersionFile.cs:59/:117` | Mẫu pin/repository/version không được mất im lặng; bounded load, giữ ct và lỗi có chủ đích. Không sửa nghiệp vụ thuế hoặc route |
| `BE/workflow/Domain/Exceptions/WorkflowErrors.cs:8` | Factory lỗi `WORKFLOW_TEMPLATE_UNSAFE` theo kiểu lỗi validation hiện có |
| `BE/tests/Caps.Workflow.UnitTests/DocxTemplateValidatorTests.cs` (mới), `DocumentExportTests.cs`, `FileWorkerSandboxTests.cs` | Fixtures giả positive/negative, không fallback khi pin lỗi, input/output caps, typed worker rejection, hyperlink/header/footer/LibreOffice và worker cũ |
| `BE/docker/scripts/build-file-workers.ps1`, `BE/docker/file-workers/README.md` | Tag E1, `-ExportOnly` để chỉ build export bằng allowlist; hướng dẫn compatibility/policy. Không sửa Docker compose đang chạy hoặc image Python/crawler |

**Kiểm chứng cuối (không cộng lại test chạy lặp):**

| Kiểm tra | Kết quả |
|---|---|
| `dotnet build Caps.sln --no-restore --configuration Release -m:1 -warnaserror -p:OutDir=...` từ BE | **Pass, 0 warning/error**, output riêng `BE/.tmp/fix03e1-validation/`; không restore registry, không ghi đè binary service |
| Validator + DocumentExport tests chọn hẹp | **72 pass**, là tập con của Workflow phía dưới, không cộng thêm vào tổng. Dùng gói Word/XML/URL giả; cap pixel/bytes hạ trong test để kiểm tra không cần zip bomb/ảnh lớn; read cap 50 MiB dùng stream tổng hợp, không file thật |
| Workflow toàn project unit + sandbox | **536 pass, 0 skip**, bật `CAPS_RUN_FILE_SANDBOX_TESTS=1`, image E1 local; gồm **8 Docker integration tests**. Chặn template sai ở cả DOCX/PDF không fallback, phục hồi slot/job tiếp theo, giữ link bấm, header/footer/PAGE, fill field và LibreOffice thật; worker cũ bị từ chối. Các timeout/cancel/queue/overflow của 03-D vẫn đạt |
| Architecture | **102 pass**. Tổng .NET liên quan **638**, không phải chạy toàn solution test/integration DB |
| Build image | Script `BE/docker/scripts/build-file-workers.ps1 -ExportOnly` publish offline từ packages có sẵn; chỉ build image export local từ allowlist. Không sửa dependency/version NuGet/npm, schema/migration, common, YARP, message MassTransit hoặc FE |
| Image đã kiểm chứng | **caps-file-export:fix03e1**, `sha256:458ded9606d6b65c2b162580582f6d8097b22f39e9b2103e58048f1c7864b31c`. Giữ image 03-D cũ để kiểm tra compatibility, không push registry |
| Cleanup và tài liệu | Docker ps lọc caps-export xác minh không còn container fixture; image được giữ local. Markdown/HTML được đồng bộ, kiểm tra cú pháp/nhãn trạng thái/accordion của dashboard. Chưa chạy lại AI/Python/crawler tests vì không thay code các đường đó; không sửa FE nên không npm build |

**Các điểm test đã làm rõ:** SDK có thể khai content type XML chính bằng Default, không chỉ Override; core-properties sinh bởi SDK có thể nằm ở `package/services/metadata/core-properties/<GUID>.psmdcp`. Validator cho đúng các biến thể này và vẫn kiểm tra effective MIME/root/target cho từng part, không mở mọi loại MIME hoặc custom path. Fixture sau fill phải có dữ liệu phụ lục làm tăng kích thước để xác minh output guard; giữ assertion chặn, không đổi test thành luôn pass. Analyzer/style đã sửa trước kết quả cuối; không nới DTD/network/CPU/RAM để làm test qua.

**Giới hạn và điểm dừng:**

- **Chưa E2:** upload mẫu, Publish, activate tự publish và tải raw mẫu admin/public/released/deprecated vẫn chưa gọi inspector. Vì vậy không tuyên bố mọi mẫu đang được lưu/phát đã qua E1; giữ E2 còn mở trước nghiệm thu cả 03-E.
- Không scanner/quarantine, persisted verdict/gate/backfill 03-F hoặc sửa quyền/retention. Kiểm tra cấu trúc không xác nhận file sạch virus hoặc website đích an toàn.
- Allowlist cố ý giới hạn: custom XML/data binding, VML/vector/font nhúng/field ngoài PAGE-NUMPAGES và một số extension Office có thể bị từ chối dù phần mềm Word mở được. Chưa đọc mẫu thật để đo tương thích; muốn mở rộng phải có fixture/chính sách cụ thể. Không tự xóa nội dung pháp lý.
- Không kiểm tra Word XML schema toàn diện hoặc CRC độc lập cho mọi entry; guard dựa đọc ZIP/XML, MIME/root/relationships và budgets. Metadata ZIP có thể cấp trước guard; sandbox vẫn cần thiết. Header ảnh không thay decoder validation/scanner, không khẳng định loại bỏ mọi lỗi thư viện.
- Đã kiểm tra XML field/bảng/checkbox/header/footer/link, PDF signature/producer LibreOffice và budgets với fixture giả; **chưa nghiệm thu toàn layout PDF bằng đối chiếu hình ảnh, mọi loại mẫu nghiệp vụ hoặc tải đồng thời**. Không chạy toàn stack Gateway→DB/storage thật hoặc kiểm tra production packaging/executor.
- Không restart local service, truy cập object/file/secret/DB thật, đổi .env/user-secrets/key, deploy production, commit/push. Gate phát hành vẫn chưa nghiệm thu.

**Nghiệm thu:** **03-E1 mã/worker fixture local đạt**; E2/F và deployment verification còn mở. Chỉ tiếp tục E2 hoặc scanner theo yêu cầu riêng.

<a id="fix-03e2-results"></a>

###### Kết quả 03-E2 — chặn mẫu Word không đạt ở upload/phát hành/tải gốc, 15/12/2026

**Nguy cơ:** E1 đã kiểm tra khi xuất tài liệu, nhưng mẫu gốc vẫn có thể được lưu, phát hành và tải xuống qua đường riêng. Ví dụ giả: admin nhận một mẫu Word từ bên ngoài có thành phần nhúng không được phép; nếu chỉ kiểm tra khi xuất thì người khác vẫn có thể tải bản gốc đó về máy.

**Việc đã làm:** áp cùng chính sách E1 cho cả 5 đường: upload, publish, activate, tải mẫu gốc cho người dùng và tải mẫu gốc cho admin. Mẫu không đạt không được lưu mới/phát hành/trả về. Bộ kiểm tra lỗi, bận, quá hạn hoặc mất file thì trả lỗi, không bỏ qua kiểm tra. Liên kết HTTP/HTTPS để người dùng bấm vẫn được giữ; không tự tải tài nguyên ngoài. Đây là kiểm tra cấu trúc/chính sách Word, **chưa phải quét virus**.

**Khi nào coi là xong:** phạm vi mã và fixture local của E2 đã đạt các kiểm tra bên dưới. E1/E2 không thay thế scanner/03-F, kiểm thử toàn luồng HTTP/DB thật hoặc điều kiện phát hành production.

| Phần | Thay đổi / bằng chứng |
|---|---|
| Upload | `BE/workflow/Application/Features/Templates/UploadTemplateFile.cs:34`: kiểm tra trước AttachFile/Put/Save; lưu bản sao đúng bytes đã kiểm tra; mẫu lỗi không xóa/ghi đè bản cũ |
| Phát hành | `BE/workflow/Application/Features/Templates/PublishTemplate.cs:34`: kiểm tra draft trước Publish; từ chối không hạ trạng thái bản đang phát hành |
| Activate | `BE/workflow/Application/Features/Templates/SetTemplateActive.cs:32`: kiểm tra bản published đang được hiển thị, hoặc draft nếu chưa từng phát hành; không nhầm sang draft mới hơn. Deactivate vẫn làm được khi inspector lỗi |
| Tải gốc user/admin | `BE/workflow/Application/Features/Templates/OpenTemplateFile.cs:30`, `OpenAdminTemplateFile.cs:36`: giữ kiểm tra released/version thuộc template; đọc object một lần, kiểm tra rồi trả đúng snapshot đó qua MemoryStream chỉ đọc; không mở lại object sau kiểm tra |
| Đọc có giới hạn | `BE/workflow/Application/Common/TemplateFileReader.cs:8`: tái sử dụng logic E1, đọc tối đa 50 MiB + 1 byte; giữ cancellation, không lộ storage exception/key; export dùng cùng helper |
| Inspector | `BE/workflow/Application/Abstractions/Documents/ITemplateFileInspector.cs`, `BE/workflow/Infrastructure/Documents/TemplateFileInspector.cs:10`, DI tại `Infrastructure/DependencyInjection.cs:61`: bắt buộc qua port; slot được lấy trước producer đọc object/clone/serialize. Upload đã có body bytes từ HTTP theo guard trước đó; không tuyên bố slot này chặn model binding |
| Worker | `BE/workflow/ExportWorker/Program.cs:22`, `Infrastructure/Documents/DocumentExportRequest.cs:24`, `DocumentExportSandbox.cs`: chế độ inspect chỉ nhận nội dung file, trả acknowledgement cố định; không truyền storage key, credentials hoặc tên người dùng. Header `CAPS-EXPORT-E2`, default image `caps-file-export:fix03e2`; sai operation/header không được coi là đạt |

**Kiểm tra đã chạy (dữ liệu giả, không DB/storage thật):**

- `dotnet build Caps.sln --no-restore --configuration Release -m:1 -warnaserror` với OutDir riêng: **đạt, 0 cảnh báo, 0 lỗi**.
- Workflow: **564 pass, 0 fail, 0 skip**, gồm **12 Docker tests bật rõ ràng** (`CAPS_RUN_FILE_SANDBOX_TESTS=1`, image E2). Architecture: **102 pass**. Tổng **666**, không cộng lặp lượt unit riêng 552.
- `TemplateFileFlowTests.cs`: 5 đường từ chối/unavailable/cancel; không ghi/phát hành/đổi trạng thái khi kiểm tra thất bại; publish lỗi giữ bản published cũ; activate đúng bản; deactivate vẫn hoạt động; schema-only không có Word vẫn hoạt động; draft public và version sai template bị chặn trước inspector; trả đúng bytes dù input/object bị đổi sau kiểm tra.
- `FileWorkerSandboxTests.cs`: validator thực trong Docker với file giả cho cả 5 đường (đạt và từ chối); owned bytes; bận từ chối trước producer; cancel nhả slot; inspect chỉ trả ack, operation lạ bị từ chối. Các bài export DOCX/PDF/LibreOffice, policy E1, worker 03-D cũ và cleanup/deadline vẫn đạt.
- Chỉ build export bằng `./BE/docker/scripts/build-file-workers.ps1 -ExportOnly`; không rebuild Python/probe, restart service hoặc deploy. Image E2: `sha256:ac5dd1f0630bced79ce8f620c929051af52bdf7f2fc14c91581a2bd0fd866a61`. Sau test không còn container fixture `caps-export-*`.
- Log đầy đủ nằm trong thư mục tạm local `caps-fix03e2-{build,workflow,architecture,image}.log`; không chép khóa, payload hoặc thông tin người dùng vào tài liệu.

**Giới hạn còn lại:** chưa gọi API local/full-stack, kiểm tra migration/DB thật hoặc mẫu người dùng thật. Mỗi lần đọc lại đều kiểm tra, chưa có verdict cache/quarantine/backfill; mẫu cũ không đạt sẽ bị chặn khi dùng đường E2. Không thêm DB lock/concurrency token: chưa chứng minh tính nguyên tử giữa các request upload/publish đồng thời hoặc thay object từ bên ngoài; download chỉ bảo đảm đúng snapshot đã kiểm tra. Một slot trên process cha, không phải quota toàn replica/tenant; đọc storage phải tuân thủ cancellation. Chính sách E1 có thể từ chối DOCX có tính năng ngoài allowlist, chưa đảm bảo mọi mẫu Office/layout PDF.

**Nghiệm thu:** 03-E1/E2 trong mã và worker fixture local đạt; toàn FIX-03 và release gates vẫn mở. Chưa scanner/03-F, common/package/schema/migration/message/YARP/FE, dữ liệu thật hoặc production; không commit/push.

<a id="fix-03f-results"></a>

###### Kết quả 03-F — quét file trong cấu hình thử local

**Nguy cơ.** File có đúng định dạng vẫn có thể chứa nội dung scanner nhận diện là độc hại. Kho cũng có thể chứa file cũ chưa được kiểm tra.

**Việc đã làm.** Trong cấu hình thử, file vào kho Expert, Workflow và Ingestion được gửi đến ClamAV local trước khi ghi. File bị từ chối hoặc scanner gặp lỗi sẽ dừng ở bước này. File đã lưu chỉ được đọc nếu có kết quả đạt khớp với chính nội dung đang đọc. Launcher Python kiểm tra file CV/chat và nội dung crawler đi qua worker trước khi gọi parser. AI trả 400 nếu scanner đánh dấu file và 503 nếu không kiểm tra được.

- `BE/common/Security/StoredFileScan.cs` và ba `S3ObjectStorage.cs` giữ kết quả đạt dưới dạng SHA-256 trong metadata đi cùng lần ghi S3. Đọc lại một lần có giới hạn và trả đúng nội dung đã đối chiếu. File thiếu metadata hoặc nội dung khác bị chặn. Mã kết quả chỉ do backend ghi khi upload qua adapter. Mô hình này dựa vào quyền ghi riêng theo FIX-02.
- Thiết kế đồng bộ phù hợp với lượt kiểm tra này. Kết quả đạt tồn tại cùng object qua lần khởi động lại, nên giai đoạn này chưa cần bảng hay migration. Trạng thái chờ/lỗi bền vững, retry/backfill và kết quả gắn phiên bản chữ ký vẫn là phần còn mở. File bị scanner từ chối không được lưu vào kho qua adapter.
- Cổng scanner chỉ qua loopback. `Storage__LocalFileScanPort` bật phần kho ở từng .NET service, `FILE_WORKER_LOCAL_SCAN_PORT` bật phần Python. Giới hạn file 50 MiB ở adapter, một tác vụ kiểm tra đồng thời trên mỗi instance, deadline quét .NET 30 giây. Launcher Python giữ deadline chung cho quét và parser. Cả hai giới hạn phản hồi scanner. Tắt cấu hình hoặc thiếu biến vẫn giữ hành vi cũ, vì vậy chưa bật trên môi trường dùng thực tế.
- Test dùng image ClamAV `clamav/clamav:1.4` ở digest `sha256:e52e6f2993b54546561fc1f574e5ceba98c05f1b09fc74471f54297cabb3f89b` cùng chữ ký tự tạo cho văn bản vô hại. Không đánh giá độ bao phủ phát hiện mã độc hay tuổi bộ chữ ký triển khai. ClamAV TCP cần giữ trong vùng tin cậy. [Tài liệu ClamAV](https://docs.clamav.net/manual/Usage/ClamdProtocol.html).

**Kiểm chứng.** Build solution sạch, 0 lỗi và 0 cảnh báo. .NET có 108 Architecture, 552 Workflow, 194 Expert và 56 Ingestion đạt. AI có 73 test và 24 kiểm tra con đạt. Crawler có 106 test đạt, 1 test host ngoài bộ đã chọn. Launcher có 5 test tập trung đạt, gồm thư viện quét thật chặn mẫu thử trước khi tạo tác vụ parser.

Qua Gateway local cô lập, **109 kiểm tra đạt**. Gateway, Expert, Workflow và Ingestion đều trả `/healthz` 200 sau khi khởi động từ bản vừa build. Bộ API xác nhận qualification, attachment, mẫu Word và xuất Word/PDF hoạt động với file đạt. Một object attachment được ghi lại trong kho thử mà thiếu kết quả quét bị chặn khi chính người có quyền tải gọi API, trả 403 `FILE_SCAN_NOT_READY`. Đã dừng bốn process API, dọn bốn container phụ thuộc và xác nhận xóa tám object giả. API nghiệp vụ Ingestion chưa có ca upload/download riêng trong lượt này.

**Nghiệm thu lại trên stack cô lập đủ 10 service.** Run `run-extended-c5d456bd0c` có **140 kiểm tra đạt**, 0 nhóm lỗi. Auth, Expert, Billing, Workflow, Ingestion, Gateway, Notification, Cronjob, Rag Query và Read đều trả HTTP 200 cho `/healthz` và `/readyz`. Đây là kiểm tra khả dụng cho 10 service, với test nghiệp vụ tập trung vào luồng file.

| Tình huống giả | Kết quả quan sát |
|---|---|
| File cũ đã tồn tại trong kho và thiếu kết quả quét | Chặn tải attachment của người có quyền. Ingestion chặn cả admin và đường nội bộ của crawler, HTTP 403 `FILE_SCAN_NOT_READY`. File fixture vẫn còn nguyên trong kho sau khi bị chặn. |
| Scanner nhận diện chữ ký thử vô hại trong PDF | Gateway trả HTTP 400 `FILE_SCAN_REJECTED`. |
| Dừng container scanner | Upload mới trả HTTP 503 `FILE_SCAN_UNAVAILABLE`. File đã quét trước đó và còn đúng nội dung vẫn tải được. |
| Khởi động lại scanner cùng cổng thử | Gửi lại đúng file từng bị 503 thành công, tải trả đúng bytes và dọn được file fixture. |
| Các luồng còn lại | Qualification, attachment, upload/tải Ingestion, mẫu Word và xuất Word/PDF đạt. |

Dọn 10 process API, 5 container phụ thuộc fixture và xác nhận xóa 9 object được runner theo dõi. DB, broker, cache, S3 và thông tin xác thực chỉ dành cho lượt thử. Tác vụ crawl định kỳ và dịch vụ ngoài không được gọi.

**Phạm vi nghiệm thu.** Hoàn tất các kiểm tra 03-F yêu cầu trên stack local cô lập. Việc quét lại file cũ có dữ liệu thật, cập nhật/giám sát chữ ký vận hành và rollout vẫn là điều kiện phát hành. Tính năng chưa được bật trên môi trường đang dùng hoặc production.

<a id="fix-03f-operations-plan"></a>

###### Phương án vận hành FIX-03 — quét lại file cũ và cập nhật chữ ký

**Phương án ban đầu.** Phần quét đồng bộ và chặn tải đã qua 140 kiểm tra trong stack cô lập. Thiết kế dưới đây ghi lại phạm vi và tiêu chí. Phần triển khai và bằng chứng của lượt tiếp theo nằm trong [kết quả](#fix-03f-operations-results).

**Quét lại file cũ.** Một chứng chỉ chuyên gia đã lưu trước khi có scanner có thể vẫn nằm trong kho nhưng bị chặn tải khi bật 03-F. Đề xuất giữ nguyên file và quyền hiện có. Một tác vụ quét chạy nền sẽ kiểm tra đúng bản lưu. Bản đạt được tải lại theo quyền cũ. Bản thiếu kết quả, không đạt hoặc chưa quét được vẫn bị giữ và chặn tải. Chữ ký scanner là bộ quy tắc phát hiện nội dung đáng ngờ, khác với chữ ký số trên tài liệu.

| Bước triển khai dự kiến | Việc sẽ làm và điều kiện qua bước |
|---|---|
| 1. Lập danh sách ở chế độ chỉ đếm | Lấy tham chiếu còn hiệu lực từ DB riêng của Expert, Workflow và Ingestion, gom theo object/version. Bao gồm chứng chỉ, bằng chứng, tài liệu nguồn, attachment, mẫu Word và tài liệu Ingestion lưu trong kho. Ưu tiên file đang phục vụ nghiệp vụ và hồ sơ nhạy cảm. Ghi số lượng/dung lượng theo nhóm, tách file thiếu, quá giới hạn, dữ liệu giữ vì chính sách lưu trữ và object không còn tham chiếu. Chưa tự dọn hoặc quét object ngoài danh sách. |
| 2. Quét theo lô trong hạ tầng riêng | Mỗi tác vụ dùng quyền đọc theo prefix hiện có của service, scanner chỉ nhận bytes của một file. Khởi đầu đề xuất 1 tác vụ quét file cũ mỗi kho, nhường tài nguyên cho upload mới, có giới hạn bytes/thời gian, nút dừng và điểm tiếp tục. File quá giới hạn hoặc gặp lỗi giữ trạng thái chưa kiểm tra được. Lỗi tạm thời thử lại có giãn cách và giới hạn. |
| 3. Lưu kết quả đúng bản | Đề xuất sổ kết quả trong DB của từng service. Lưu mã object hoặc phiên bản bất biến, SHA-256 của bytes đã quét, trạng thái, thời điểm, phiên bản engine, bộ chữ ký và chính sách. Dùng chung quy tắc cho upload mới và file cũ trước khi chuyển nguồn kết quả. Download vẫn đối chiếu bytes thực và quyền người dùng. Bản bị thay trong lúc quét hoặc kết quả đến muộn không mở khóa bản mới và không ghi đè quyết định chặn mới hơn. |
| 4. Đối soát trước khi mở cho người dùng | Đối chiếu mọi file trong phạm vi với kết quả đạt hoặc nhóm có lý do cụ thể. File không đạt được giữ riêng về quyền truy cập, có người phụ trách xem xét và chỉ xử lý tiếp theo chính sách lưu giữ. Thử từng kho với fixture. Sau khi được phép vận hành mới chạy thí điểm theo từng nhóm file và chỉ bật kiểm tra ở nhóm đã đối soát, có cách xử lý gián đoạn đã thống nhất. |

**Chính sách đề xuất khi scanner hoặc kho lỗi.** File mới và file cũ chưa có kết quả hợp lệ vẫn bị chặn. File đã đạt, còn nguyên nội dung và vẫn đáp ứng mức chính sách tối thiểu được đọc theo quyền hiện hành. Nếu phát hiện bản đã đạt nay bị đánh dấu, ưu tiên áp trạng thái chặn trước mọi cập nhật kết quả thông thường. Dừng lô giữ nguyên kết quả đã xác nhận và các quyết định chặn. Không hạ chính sách hoặc bỏ kiểm tra để khôi phục tải file.

**Cập nhật chữ ký ClamAV.** Tách tác vụ cập nhật `freshclam` khỏi tác vụ quét. Tác vụ cập nhật chỉ kết nối nguồn chữ ký chính thức đã duyệt và không có quyền đọc kho hay DB. Scanner nhận bộ chữ ký nội bộ và quét file trong vùng tin cậy. Dùng `freshclam` để lấy bộ chính thức, sau đó xác nhận `clamd` đã nạp phiên bản mới và xử lý đúng fixture trước khi đưa bộ đó vào phục vụ. `PING` chỉ chứng minh daemon còn trả lời. [Quản lý chữ ký ClamAV](https://docs.clamav.net/manual/Usage/SignatureManagement.html) · [Giao thức clamd](https://docs.clamav.net/manual/Usage/ClamdProtocol.html).

1. Đề xuất kiểm tra cập nhật mỗi 6 giờ. Tải vào vùng chuẩn bị có giới hạn dung lượng và kiểm tra nguồn, chữ ký, độ tương thích engine. Thử nạp trên worker riêng với file sạch giả và chữ ký riêng cho mẫu vô hại. Đo bộ nhớ trong lúc nạp lại trước khi chọn hạn mức vận hành.
2. Chuyển sang bộ mới khi kiểm tra đạt. Ghi phiên bản thực mà worker phục vụ, thời điểm phát hành bộ chữ ký, thời điểm nạp, kết quả kiểm tra và lỗi đã lược dữ liệu. Theo dõi cả lần kiểm tra nguồn thành công và tuổi của bộ đang nạp. Cập nhật lỗi thì giữ bộ có thể dùng gần nhất và gửi cảnh báo vận hành.
3. Ngưỡng khởi đầu để thảo luận là cảnh báo sau 24 giờ không xác nhận được tình trạng cập nhật và tạm dừng cấp kết quả đạt mới nếu sau 72 giờ vẫn chưa xác nhận được độ mới, hoặc sớm hơn nếu có yêu cầu an ninh. Đo dựa trên thời điểm phát hành chữ ký, lần xác nhận với nguồn và phiên bản thực ở scanner, tránh dùng ngày sửa file để làm minh chứng. Khi không còn bộ phù hợp chính sách, file chưa có kết quả hợp lệ vẫn bị chặn.
4. Cập nhật thường chỉ áp dụng cho lần quét tiếp theo, ưu tiên quét lại theo rủi ro để tránh khóa đồng loạt. Nếu sự cố hoặc chữ ký mới cần quét lại khẩn, tăng mức phiên bản bắt buộc cho đúng phạm vi. Kết quả cũ dưới mức đó bị chặn đến khi quét lại. Khi lùi bộ chữ ký vì lỗi kỹ thuật, giữ giới hạn an ninh và các quyết định chặn đã ghi.

**Khi nào coi là xong trên stack thử.** Trên cả ba kho giả có ca file cũ hợp lệ được mở lại đúng phiên bản cho đúng người, file bị đánh dấu vẫn chặn, file quá giới hạn/lỗi không tự đạt, file bị thay khi đang quét không nhận nhầm kết quả. Tắt scanner giữa lô rồi chạy lại phải tiếp tục đúng chỗ, không mất hoặc ghi đè kết quả. Dùng hai bộ chữ ký thử để chứng minh scanner đã nạp bộ mới, mẫu đổi từ đạt sang bị chặn theo đúng chính sách, và kiểm tra phản hồi khi cập nhật hỏng, bộ quá cũ hoặc nạp không thành công. Chạy lại các ca qua Gateway, đường tải nội bộ, export và AI liên quan, kiểm tra sức khỏe đủ 10 service. Báo số file theo từng trạng thái, tuổi chữ ký, thời gian lô và ảnh hưởng đến upload mới. Log chỉ có mã công việc, lý do và số liệu cần thiết.

**Thứ tự thực hiện.** Làm bản thử chỉ đếm và cập nhật chữ ký bằng nguồn giả trước. Sau đó nối quét lại theo lô, kết quả bền vững và đường đọc. Chạy nghiệm thu đầy đủ trên stack cô lập rồi mang số liệu để chốt ngưỡng, phạm vi thí điểm và cách xử lý file bị chặn. Nếu bước triển khai cần sửa common, thêm schema/migration hoặc dependency, xác nhận đúng phạm vi theo AGENTS.md. Việc chạy trên dữ liệu thật và bật môi trường đang dùng hoặc production thuộc quyết định phát hành riêng.

<a id="fix-03f-operations-results"></a>

###### Kết quả FIX-03 — quét lại file cũ và cập nhật chữ ký trên stack cô lập

**Quét lại file cũ.** Đã thêm bảng kết quả riêng trong DB Expert, Workflow và Ingestion. Chế độ kiểm kê chỉ đếm tham chiếu trong DB. Worker đọc đúng object trong kho của service, quét theo lô và lưu kết quả cùng SHA-256, phiên bản engine, bản chữ ký và thời điểm quét. Đường tải yêu cầu quyền hiện có và kết quả đạt khớp với bytes đang đọc. Không ghi đè object để cập nhật kết quả. Khóa PostgreSQL giới hạn một worker quét lại mỗi kho tại một thời điểm. File lỗi dữ liệu được thử tối đa ba lần mỗi thế hệ, có giãn cách. Mất scanner hoặc ledger không cấp kết quả đạt mới. [Mã ledger](BE/common/Persistence/FileScanLedger.cs) · [Mã worker](BE/common/Persistence/ManagedFileScan.cs).

**Cập nhật chữ ký.** Đã có công cụ chuẩn bị bộ chính thức bằng FreshClam, kiểm tra scanner ứng viên trên cổng local khác, xác nhận phiên bản thực đang nạp và ghi manifest mới theo thao tác thay file nguyên tử. Ứng viên lỗi giữ nguyên manifest đang dùng. Mỗi lần quét trong chế độ này kiểm tra độ mới và phiên bản scanner. Tùy chọn tăng phiên bản tối thiểu bắt buộc chạy lại các kết quả cũ trong phạm vi service dùng manifest. Có lệnh kiểm tra tình trạng cho hệ thống giám sát. [Công cụ chữ ký](BE/docker/scripts/scanner_signatures.py) · [Hướng dẫn vận hành thử](BE/docker/file-workers/README.md).

**Kiểm chứng.** Run `run-extended-0d91070a5d` đạt **156 kiểm tra** với đủ 10 service trả HTTP 200 ở health/readiness. Các ca quét lại đã ghi kết quả trên ba kho. File Ingestion giả thiếu kết quả bị chặn cả ở admin và crawler, rồi tải lại đúng bytes sau quét. Ứng viên chữ ký thử lỗi không thay trạng thái đang chạy. Bộ thử thứ hai chặn tài liệu từng đạt ở bộ đầu và cho file thường tải lại sau khi có kết quả mới. File bị chặn còn nguyên trong kho. Bộ chữ ký quá cũ chặn cấp kết quả mới. Launcher Python xác nhận bộ thứ hai nhận diện chữ ký thử. Đã dừng 10 process API, dọn 6 container và xác nhận xóa 11 object fixture.

Build BE Release sạch với cảnh báo thành lỗi. Hồi quy .NET có 909 test đạt và 1 test scanner riêng không bật trong lượt unit. Scanner thật đã được kiểm tra riêng trong stack cô lập. Các bài xuất Word/PDF chạy qua API fixture. Log và runner giữ ở thư mục tạm local.

**Phần trước rollout.** Hai bộ chữ ký kiểm tra là bộ giả gồm dấu hiệu vô hại. Chưa tải bộ chính thức hoặc nghiệm thu đường FreshClam với nguồn thật. Chưa cấu hình scheduler, hệ thống cảnh báo, ngân sách truy cập kho trên tải thật hay xử lý file bị chặn có dữ liệu thật. Chưa bật manifest hoặc worker trên môi trường đang dùng hay production. Không áp migration vào DB đang dùng. Nghiệm thu release vẫn mở.

<a id="fix-04-proposal"></a>

##### Phương án FIX-04 — ai được xem hồ sơ, xác minh thêm và lưu vết

**Trạng thái.** Đã lập phương án từ mã hiện tại. Chưa sửa mã ứng dụng, đổi quyền, chạy test nghiệp vụ hoặc truy cập dữ liệu thật và production. Trọng tâm là flow 1 (xét duyệt chuyên gia) và flow 5 (thẩm định, tranh chấp). Khi mở rộng lưu vết, kiểm tra thêm phần xuất tài liệu nhạy cảm của flow 4 và thao tác tài khoản ngân hàng của staff.

**Nguy cơ.** Có vai trò nhân viên mới là điều kiện đầu tiên. API còn cần biết nhân viên đó được xem **hồ sơ nào, để làm việc gì và trong thời gian nào**. Nếu tài khoản staff bị chiếm, quyền đọc rộng có thể mở nhiều hồ sơ. Thiếu nhật ký xem và tải cũng khiến việc xác định hồ sơ nào bị truy cập khó hơn.

**Ví dụ Gate 1.** An nộp hồ sơ chuyên gia vào hàng đợi. Lan có quyền xét duyệt, mở bản xem trước để quyết định rồi rời đi mà không bấm **Nhận**. Hồ sơ vẫn ở hàng đợi cho reviewer đủ quyền khác. Lan đã có thể thấy những gì hệ thống cho phép trong lần xem trước, nên cần giới hạn ngay dữ liệu trả về và ghi nhận lần xem đó. Nếu Minh bấm **Nhận** thành công, API kiểm tra quyền của Lan ở lần gọi tiếp theo. Đề xuất đóng quyền xem trước của Lan khi hồ sơ ra khỏi hàng đợi, từ chối mở file gốc và các thao tác dành riêng cho người đã nhận. Quyền chuyên biệt của supervisor, nếu có, là quyết định riêng.

**Gate 2 có hai đường vào.** Hồ sơ chưa có người giữ thì reviewer đủ quyền có thể xem trước theo phạm vi được duyệt rồi tự bấm Nhận hoặc bỏ qua. Nếu hệ thống còn xác định được người đã duyệt qua Gate 1 và đủ điều kiện giao, mã hiện tại tạo sẵn lượt giữ Gate 2 cho người đó. Reviewer khác không nên nhận hoặc mở toàn bộ hồ sơ khi lượt giữ này còn hiệu lực. Khi hết hạn hoặc được trả lại, hồ sơ trở về hàng đợi chung. Đây là quy tắc có trong mã, chưa kiểm chứng trên production.

| Phần | Việc sẽ làm | Khi nào coi là xong |
|---|---|---|
| 04-A · Xem trước và nhận xử lý ở Gate 1/Gate 2 | Gate 1 giữ bước xem trước rồi tự bấm **Nhận**. Gate 2 dùng cùng cách khi hồ sơ còn trong hàng đợi chung. Nếu hệ thống đã giao lượt xử lý hợp lệ cho người từng duyệt qua Gate 1, reviewer khác chỉ thấy phần tối thiểu được duyệt, không nhận chồng lượt. Đề xuất bản xem trước chứa những trường cần để quyết định, che số CCCD và giữ file gốc hoặc kết quả trích xuất đầy đủ cho bước nhận thành công, trừ phần nào nghiệp vụ xác nhận phải xem trước. Rời trang hoặc chọn bỏ qua không cấp quyền xử lý và không giữ hồ sơ. Đề xuất quyền mở bản xem trước có phạm vi hẹp, thời hạn ngắn và ghi vết ngay cả khi reviewer không nhận. Người phê duyệt cuối kiểm tra theo công đoạn riêng. | Reviewer đủ quyền xem trước được nhưng chưa nhận thì không thể tải file gốc hoặc quyết định hồ sơ theo phương án đề xuất. Khi hai reviewer cùng nhận, chỉ người nhận thành công có quyền xử lý. Kiểm tra bỏ qua, quay lại khi hồ sơ còn mở, người khác nhận, hết hạn, trả việc, chuyển người và tráo mã file. Kiểm tra riêng Gate 2 đã tự giao, không có người Gate 1 phù hợp và tự giao đã hết hạn. Người nộp vẫn xem hồ sơ của mình qua đường riêng. |
| 04-B · Giới hạn quyền file của chuyên gia và người xử lý tranh chấp | **04-B1** khóa quyền theo từng vụ. **04-B2** tạo bản xem đã che dữ liệu. **04-B3** cấp quyền mở từng file gốc cho staff có lý do và được duyệt. | Mỗi bước có ca kiểm tra riêng với dữ liệu giả. Ưu tiên chặn người không thuộc vụ hoặc staff chưa được giao, kể cả khi hai bước sau chưa xong. [Chi tiết 04-B](#fix-04b-proposal). |
| 04-C · Xác minh thêm cho tài khoản đặc quyền | Ưu tiên passkey/WebAuthn cho staff khi đăng nhập. Yêu cầu xác minh lại và khóa bằng chứng vào đúng thao tác khi mở file nhạy cảm, duyệt hoàn tiền hoặc thay đổi tài khoản/quyền. | API kiểm tra được nguồn và thời điểm xác minh. Refresh, tab khác, đổi người/đổi file hoặc dùng lại bằng chứng không cấp quyền. Diễn tập mất thiết bị bằng tài khoản giả. [Phương án 04-C](#fix-04c-proposal). |
| 04-D · Biết ai yêu cầu xem hoặc tải | Ghi ở máy chủ theo từng lần trả dữ liệu, kèm người gọi, hồ sơ, mức dữ liệu, kết quả và thời điểm. Tận dụng bảng hiện có để đưa về nơi tra cứu chung | Tra lại được lần xem trước rồi bỏ qua, chi tiết, file gốc và yêu cầu bị từ chối. Thử lỗi kho, mất broker và lỗi ghi log. [Phương án 04-D](#fix-04d-proposal) |

<a id="fix-04-gate-preview"></a>

###### Trường hiển thị trước và sau khi nhận hồ sơ Gate 1/Gate 2

**Đề xuất.** Trước khi nhận, reviewer cần biết hồ sơ thuộc chuyên môn nào, đã gửi những nhóm bằng chứng nào và còn gì cần xem xét. Dùng mã hồ sơ thay cho danh tính ở hàng đợi. Giữ nút **Xem trước** và **Nhận**. File gốc và phần chấm chi tiết mở sau khi backend xác nhận reviewer đang giữ lượt xử lý hợp lệ. Với Gate 2, lượt tự giao còn hiệu lực cho reviewer Gate 1 cũng là lượt giữ hợp lệ, miễn người đó vẫn có quyền xét duyệt.

| Nội dung | Gate 1 · Xem trước khi quyết định nhận | Gate 2 · Xem trước khi quyết định nhận | Sau khi nhận hợp lệ |
|---|---|---|---|
| Hàng đợi và tình trạng | Mã hồ sơ, trạng thái, thời điểm nộp, nộp mới/nộp lại, còn trống hay đã có người giữ. Có thể hiện nhóm chuyên môn và mức kinh nghiệm theo khoảng. | Tương tự Gate 1, thêm tên dịch vụ xin duyệt và trạng thái đã qua Gate 1. Hồ sơ đã tự giao chỉ hiện mức tối thiểu cho người khác theo chính sách hàng đợi. | Thấy trạng thái, hạn giữ lượt và lý do trả lại liên quan để tiếp tục xử lý đúng công đoạn. Không mặc định cho xem mọi lịch sử của người nộp. |
| Điều kiện và năng lực | Cho thấy nhóm yêu cầu EV-01…EV-06 ở mức đã có chứng cứ, thiếu hoặc cần kiểm tra và số file theo nhóm. Trạng thái sàng lọc và số điểm đang mở đủ để ước lượng việc. Nhãn gợi ý không phải quyết định chính thức. | Cho thấy dịch vụ và các mục năng lực C1…C5 ở mức đã nộp/chưa nộp mô tả và số minh chứng. Có thể hiện nhãn “có dùng lại bằng chứng Gate 1”, không gửi toàn bộ kết quả chi tiết của Gate 1. | Gate 1 mở kết quả kiểm tra, phần CV trích xuất và chi tiết tiêu chí cần để đối chiếu. Gate 2 mở mô tả năng lực, minh chứng gắn từng mục, ghi chú chấm và phần dữ liệu Gate 1 liên quan đến dịch vụ đang xét. |
| Danh tính và nội dung tự do | Không gửi số điện thoại, ngày sinh đầy đủ, địa chỉ chi tiết, họ tên đầy đủ, tên công ty cụ thể, tiểu sử, tên file, lời cam kết nguyên văn, ghi chú reviewer/sàng lọc hoặc kết quả CV chi tiết. Hiển thị “đã nộp giấy tờ định danh”, không hiển thị số CCCD. | Áp cùng giới hạn. Không gửi mô tả năng lực nguyên văn, ghi chú trả hồ sơ, email người duyệt, tên khách hàng/doanh nghiệp hoặc số liệu xuất hiện trong nội dung và bằng chứng. | Chỉ mở trường cần cho tiêu chí đang xử lý. Số điện thoại, email, số CCCD và địa chỉ tiếp tục được che nếu không có nhu cầu nghiệp vụ đã duyệt. Nếu cần xác định xung đột lợi ích trước nhận, chốt cơ chế riêng có giới hạn và lưu vết trước khi mở danh tính. |
| Ảnh, tệp và liên kết | Chỉ nhãn loại và số lượng. Không trả URL nguồn, mã file, ảnh CCCD hoặc trang xem nhanh của CV/bằng chứng gốc. | Chỉ nhãn nhóm và số lượng bằng chứng. Không trả URL nguồn, mã file hoặc ảnh của chứng chỉ, tài liệu tình huống thuế hay minh chứng Gate 1 dùng lại. | Khi thực sự cần đối chiếu, mở hoặc tải qua API đã kiểm tra người giữ lượt, quan hệ hồ sơ–file và phạm vi Gate. Link bằng chứng cũng phải được mở theo quyền. Với file chứa dữ liệu định danh hoặc dữ liệu bên thứ ba, ưu tiên hiển thị bản đã che nếu đủ để xét. Ngoại lệ mở file gốc phải có mục đích rõ và được ghi vết. |

**Hiện trạng đã đối chiếu.** Hàng đợi chung `ReviewQueueRowResponse` đang trả `ApplicantUserId`, `DisplayName`, `YearsExperience`, `Fields`, trạng thái giữ lượt và có thể có `ClaimedByEmail`. API hàng đợi còn lọc theo tên và email liên hệ của người nộp, nên giấu trường trên giao diện vẫn có thể để lộ việc hồ sơ tồn tại qua tìm kiếm hoặc số đếm. Hai màn hình xét duyệt gọi API chi tiết trong query dựng trang. Các handler được đối chiếu nhận mã hồ sơ hoặc mã file, chưa có thông tin người giữ lượt để phân biệt bản xem trước với bản đầy đủ. Chúng có kiểm tra quyền vai trò ở controller và đối chiếu quan hệ hồ sơ–file ở handler/repository. Đây là nhận xét về mã, chưa chạy thử API hoặc xác nhận từng trường trong giao diện.

- **Gate 1 hiện trả:** ảnh chụp dữ liệu hồ sơ khi nộp hoặc dữ liệu profile thay thế, gồm tên, điện thoại, ngày sinh, vai trò, công ty, địa điểm, tiểu sử và số năm kinh nghiệm. Response còn có tên file/`SourceUrl`, lịch sử, ghi chú, cam kết và sàng lọc CV. Dữ liệu CV trích xuất có thể chứa tên, nơi làm việc, chức vụ, mốc làm việc và chứng chỉ. [ReviewResponses.cs](BE/expert/Application/DTOs/Responses/ReviewResponses.cs#L80) · [ReviewDescriber.cs](BE/expert/Application/Common/ReviewDescriber.cs#L59) · [SnapshotProfiles.cs](BE/expert/Application/Common/SnapshotProfiles.cs#L13).
- **Gate 2 hiện trả:** profile từ hồ sơ Gate 1, file có thể dùng theo qualification, lịch sử, kết quả Gate 1, kết quả Gate 2, phần người nộp mô tả cho C1…C5 và file liên kết theo từng mục. Ghi chú trả hồ sơ có thể đi kèm email người trả. Một số file Gate 1 được dùng lại hợp lệ nhưng vẫn cần kiểm tra quyền ở Gate 2. [QualificationResponses.cs](BE/expert/Application/DTOs/Responses/QualificationResponses.cs#L104) · [QualificationReviewDescriber.cs](BE/expert/Application/Common/QualificationReviewDescriber.cs#L76) · [OpenQualificationEvidence.cs](BE/expert/Application/Features/Reviews/OpenQualificationEvidence.cs#L19).
- **Cách sửa dự kiến:** tạo danh sách trường được phép ở backend cho hàng đợi và API xem trước; không tải response đầy đủ, ảnh thu nhỏ, URL nguồn hay file rồi giấu bằng CSS. Soát luôn API danh sách cũ, tìm kiếm và đếm theo quyền mới. Chỉ gọi API chi tiết đầy đủ khi backend xác nhận lượt giữ hợp lệ. Đổi hoặc hủy dữ liệu đã cache khi claim đổi, đăng xuất hay đổi người dùng. Quyền phê duyệt cuối và ngoại lệ giám sát dùng luồng riêng. [ReviewQueueReader.cs](BE/expert/Infrastructure/Persistence/ReviewQueueReader.cs#L273) · [Gate 1 gọi API chi tiết](FE/src/features/expert-vetting/hooks/useApplicationReview.ts#L29) · [Gate 2 gọi API chi tiết](FE/src/features/expert-vetting/hooks/useQualificationReview.ts#L27).

**Khi nào coi là xong.** Dùng hai reviewer và hai hồ sơ giả có dữ liệu nhạy cảm giả nằm cả trong tên file, nội dung tự do, URL và trường CV. Soát JSON phản hồi trước khi nhận, kết quả tìm kiếm/đếm, cache trình duyệt và đường API tải file. Reviewer đủ quyền phải xem được bản tóm tắt rồi tự nhận hoặc bỏ qua. Người chưa nhận không lấy được bytes file gốc. Người nhận hợp lệ mở đúng file thuộc đúng hồ sơ. Thử Gate 2 tự giao, hết hạn/trả lượt, hai người cùng nhận và giữ tab cũ sau khi chuyển người. Ghi vết lần xem trước dù reviewer không nhận. Không đưa số định danh, tên file thật, URL nguồn hoặc nội dung minh chứng vào audit. Nếu một loại tài liệu bắt buộc phải xem trước để quyết định nhận, duyệt riêng loại đó và chứng minh bản xem đã che đủ thông tin trước khi bật.

###### Thứ tự triển khai và điểm móc kỹ thuật của FIX-04

1. **Chốt ma trận trước khi viết điều kiện.** D01 giữ nghiệp vụ xem trước và tự nhận tại hàng đợi mở của Gate 1/Gate 2. Cần chốt có giữ ưu tiên tự giao Gate 2 cho người đã duyệt qua Gate 1 hay không. Cần duyệt cụ thể trường và loại bằng chứng được xem trước, phần được che, việc có cho xem trước lại khi hồ sơ còn mở, ngưỡng cảnh báo xem nhiều mà không nhận, ngoại lệ supervisor và quyền đọc sau khi công đoạn kết thúc. D02 cần xác nhận mốc 7 ngày, sự kiện bắt đầu tính, xử lý vụ việc mở lại, quyền còn lại của khách hàng/chuyên gia và phạm vi admin tranh chấp. Với nhánh hiện tại, `ReviewCase.Attachments.cs:7` dùng `UpdatedAt` và chặn khi `now > hạn`. Test phải kiểm tra đúng thời điểm bằng nhau và xác định liệu một cập nhật sau đóng có thể dời hạn. Chỉ đổi sang dấu thời gian đóng cố định hoặc đổi biên hết hạn nếu chính sách yêu cầu. Quyền truy cập và thời hạn lưu/xóa là hai quyết định riêng.
2. **Đặt kiểm tra ở backend trước khi đọc dữ liệu nhạy cảm.** Dùng actor từ danh tính server và nguồn claim hiện tại, cùng `ClaimHolder` và chính sách thời gian đang có. Tách kiểm tra xem trước ở hàng đợi mở của Gate 1/Gate 2 khỏi mở đầy đủ. Xem trước cần đúng vai trò và trạng thái hồ sơ còn mở nhận. Áp giới hạn nội dung ngay trong DTO/API và ghi lần mở. Nhận hồ sơ qua lệnh `/claim` có sẵn với cập nhật có điều kiện (`ApplicationReviewsController.cs:80`, `:88`). Chi tiết đầy đủ, file gốc và thao tác nghiệp vụ kiểm tra người nhận đang còn hiệu lực theo phương án được duyệt. Rời trang không tự chuyển quyền, lần gọi lại vẫn qua kiểm tra server. Gate 2 cũng có lệnh `/claim` (`QualificationReviewsController.cs:88`). Lúc nộp, `SubmitQualification.cs:42` tìm người từng duyệt Gate 1 sang `ELIGIBLE` và gọi `AssignToGate1Reviewer` tại dòng 46. Đây là lượt giữ thông thường có thời hạn nếu đủ điều kiện. Nếu không tự giao được hoặc lượt giữ hết hạn/trả về, dùng chính sách xem trước rồi tự nhận của hàng đợi chung. Bước phê duyệt cuối vẫn áp quyền riêng. Nếu nghiệp vụ cần xem một tài liệu trước khi nhận, duyệt theo loại và chỉ mở biểu diễn giới hạn được phép; bật xem đầy đủ đồng nghĩa reviewer có thể đã thấy dữ liệu dù sau đó không nhận. Kiểm tra quan hệ hồ sơ–file, kể cả bằng chứng Gate 1 được dùng lại hợp lệ. Với tranh chấp, nếu chưa có thông tin phân công phù hợp thì chọn cách lưu và quyền cấp trước, không dùng `ResolvedBy` như phân công. Bảo toàn `RequireSessionCheck` của FIX-01. Khi thu hồi hoặc chuyển quyền, yêu cầu mới phải dùng trạng thái mới ở server, kể cả từ tab cũ hoặc URL tải đã lấy trước. File người dùng đã lưu trên máy nằm ngoài khả năng thu hồi của API.
3. **Gắn audit khi đã xác định actor, tài nguyên và quyết định.** Sự kiện được ghi bền vững trước khi trả bytes ở các đường staff rủi ro cao đã chốt. Tái dùng writer/outbox hiện có ở service hỗ trợ; broker tạm mất thì outbox giữ được sự kiện. Nếu chính bước ghi bền vững thất bại, đề xuất trả 503 cho tải/xuất/reveal nhạy cảm của staff. Với từ chối hàng loạt, giữ quyết định từ chối và gom sự kiện theo chính sách chống spam, có số đếm/cảnh báo nếu audit gặp lỗi. Kiểm tra dedupe ID, lỗi sau khi đã cấp quyền, retry và quyền đọc log. Bảo toàn log ở tầng lưu trữ và cảnh báo diện rộng thuộc FIX-07.
4. **Thử xác minh staff trước khi áp chính sách rộng.** Chốt IdP hoặc passkey, đăng ký/phục hồi thiết bị, người duyệt ngoại lệ và khoảng thời gian chấp nhận xác minh lại cho từng nhóm hành động. Kiểm tra thời điểm xác thực do nguồn tin cậy cấp. Refresh token chỉ gia hạn phiên, không làm mới bằng chứng xác minh thêm. Thử từng nhóm staff trong stack cô lập trước. Chưa có quyết định cài package, sửa common, đổi DB/migration, contract audit hoặc route.

| Điểm cần rà khi triển khai | Vị trí đang có trong nhánh |
|---|---|
| Hồ sơ chuyên gia, hàng đợi và minh chứng | `BE/expert/Api/Controllers/ApplicationReviewsController.cs:46`, `QualificationReviewsController.cs:51`, `QualificationApprovalsController.cs:104`; `BE/expert/Application/Features/Reviews/GetApplicationForReview.cs`, `GetQualificationForReview.cs`, `OpenApplicationEvidence.cs`, `OpenQualificationEvidence.cs`; `BE/expert/Application/Common/ReviewDescriber.cs:38`. Hiện một số query đọc chỉ nhận ID và chưa mang thông tin người giữ lượt xử lý. |
| File vụ việc, chat và admin tranh chấp | `BE/workflow/Domain/Review/ReviewCase.Attachments.cs:7`; `BE/workflow/Application/Features/Attachments/OpenSourceFile.cs:32`, `OpenAttachment.cs:26`; `BE/workflow/Application/Features/CaseChat/ListCaseMessages.cs`; `BE/workflow/Api/Controllers/AdminDisputesController.cs:135`, `:152`, `:171`. Hai handler mở file của thành viên đã áp mốc 7 ngày. Đường admin dùng danh tính null ở các lệnh gọi này. |
| Phiên staff và audit | `BE/auth/Application/Common/PermissionMatrix.cs`, `SessionIssuer.cs`, `BE/common/Security/SessionRevocationCheck.cs`; `BE/common/Contracts/AuditEvents.cs:18`, `BE/notification/Features/AuditLogs/AuditRecordedConsumer.cs:12`, `AuditLogsController.cs:15`; `BE/billing/Api/Controllers/AdminBankAccountsController.cs`. Xác minh phạm vi đọc ngân hàng thực tế trước khi đề xuất thêm đường reveal. |

**Bộ kiểm tra dự kiến.** Dùng stack cô lập với hai reviewer, hai staff tranh chấp, hai chuyên gia, hai khách hàng, hai hồ sơ/vụ việc và file giả có thể phân biệt. Kiểm tra qua Gateway với EF/DB fixture và đồng hồ giả. Bao phủ yêu cầu không đăng nhập hoặc thiếu quyền, truy cập đúng người/đúng hồ sơ, xem trước rồi bỏ qua, mở lại khi còn trong hàng đợi, hai người nhận đồng thời, chuyển việc trong phiên đang mở, ranh giới 7 ngày, quyền hỗ trợ có lý do, thao tác cần xác minh lại, log thành công/từ chối và sự cố DB/Redis/broker. Kiểm tra cả bộ đếm và preview để chúng không lộ metadata ngoài quyền. Bằng chứng nghiệm thu phải có của cả bốn phần trước khi coi FIX-04 đã đạt. Chưa dùng kết quả của FIX-01 hoặc FIX-03 để đánh dấu FIX-04 hoàn thành.

<a id="fix-04a-results"></a>

###### Kết quả 04-A — xem trước, nhận hồ sơ và mở file theo lượt giữ

- **Nguy cơ.** Reviewer có thể chỉ muốn xem để cân nhắc nhận. Nếu API gửi luôn nội dung hoặc file ở bước này, việc bỏ qua hồ sơ không bảo vệ được nội dung đã gửi.
- **Việc đã làm ở FE.** Hàng đợi hiển thị mã hồ sơ và tìm theo mã hoặc tên dịch vụ. Màn hình xem trước có nút **Nhận hồ sơ** khi hồ sơ còn mở. Gate 1 hiện ngày nộp, khoảng kinh nghiệm và số file theo nhóm. Gate 2 thêm tên dịch vụ, nhóm năng lực có mô tả hoặc file. Hai màn hình dùng tên nhóm dễ đọc. Trang chi tiết chỉ tải khi có lượt giữ được xác nhận, kể cả lượt tự giao của Gate 2. FE làm mới trạng thái định kỳ và tới hạn giữ.
- **Việc đã làm ở BE.** API xem trước chỉ trả các trường đã giới hạn, ẩn tên, email, nội dung tự do, tên file và đường tải. API reviewer kiểm tra người giữ và thời hạn trước khi trả chi tiết hoặc mở file gốc, kể cả file Gate 1 dùng lại hợp lệ trong Gate 2. Lệnh trả hồ sơ trả HTTP 204. Người nộp vẫn xem được file của mình. Phê duyệt cuối có API và quyền riêng.
- **Khi nào coi là xong.** Hai reviewer giả xem trước cùng hồ sơ được. Sau khi một người nhận hoặc được tự giao ở Gate 2, lượt giữ hợp lệ mới mở được file qua API reviewer. Sau khi trả, hết hạn hoặc chuyển người, đường tải cũ bị từ chối. Hàng đợi tìm được bằng mã hồ sơ và không cho dò tên người nộp qua số kết quả.
- **Vị trí kiểm tra.** [Gate 1](BE/expert/Api/Controllers/ApplicationReviewsController.cs#L56) · [Gate 2](BE/expert/Api/Controllers/QualificationReviewsController.cs#L56) · [File Gate 1](BE/expert/Application/Features/Reviews/OpenApplicationEvidence.cs#L33) · [File Gate 2](BE/expert/Application/Features/Reviews/OpenQualificationEvidence.cs#L35) · [Màn hình xem trước](FE/src/features/expert-vetting/components/ReviewPreviewPanel.tsx#L10) · [Theo dõi lượt giữ](FE/src/features/expert-vetting/hooks/useReviewAccess.ts#L7).
- **Kết quả kiểm tra local.** Build BE và FE đạt. Expert UnitTests 194 đạt. Architecture Tests 107 đạt, 1 bài quét scanner tùy chọn được bỏ qua. Stack cô lập đủ 10 service chạy 107 kiểm tra API đạt với dữ liệu giả, có trường hợp hai reviewer nhận đồng thời và chỉ một người thắng. Đã dọn 10 tiến trình, 5 container và 2 file giả. Giao diện FE đã build, chưa kiểm tra tương tác bằng trình duyệt.
- **Phạm vi còn lại.** Nhật ký lần xem thuộc 04-D. 04-B và 04-C vẫn mở. Chưa triển khai production hoặc dùng dữ liệu thật.

<a id="fix-04b-proposal"></a>

###### Phương án 04-B — quyền mở file vụ việc và tranh chấp

**Nguy cơ.** Ví dụ cửa hàng An gửi một bảng lương để chuyên gia Minh kiểm tra thuế. Vụ đó phát sinh tranh chấp và được giao cho Lan. Theo code hiện tại, đường tải dành cho staff chỉ kiểm tra người gọi có vai trò xử lý tranh chấp và phiên hợp lệ. Vì vậy, một staff khác cùng quyền có thể được trả file khi có mã vụ và mã file phù hợp, kể cả vụ chưa có tranh chấp. Tên file cũng có thể chứa tên nhân viên hoặc thông tin doanh nghiệp.

**Việc sẽ làm.** Khóa quyền theo từng vụ trước. Sau đó, staff được giao ưu tiên xem bản đã che dữ liệu. Khi thật sự cần bản gốc, staff xin mở đúng file và đúng phiên bản. Người chỉ có quyền xem lịch sử vẫn thấy trạng thái và kết quả cần thiết.

| Ai | Quyền theo vụ ở 04-B1 |
|---|---|
| Khách hàng tạo vụ | Tiếp tục mở tài liệu nguồn và tệp còn được chia sẻ trong vụ của mình, kể cả sau khi vụ đóng. Xóa hoặc hết thời hạn lưu là chính sách riêng. |
| Chuyên gia của vụ | Sau khi thanh toán, vẫn xem thông tin cần để quyết định nhận vụ. Đề xuất đợi đến khi chuyên gia bấm **Nhận vụ** mới mở tài liệu nguồn và tệp. Nếu vụ kết thúc sau khi đã nhận, giữ quyền mở thêm 7 ngày. Vụ bị hủy hoặc bị từ chối trước khi nhận chỉ còn lịch sử. |
| Staff có quyền xử lý tranh chấp | Hàng đợi dùng mã vụ, trạng thái và hạn xử lý. Chỉ staff được giao đúng tranh chấp đang mở mới được xem tên file, nội dung nhạy cảm và mở tài liệu thuộc vụ đó. Quyền kết thúc ngay khi đóng, rút, thu hồi hoặc chuyển giao. Nếu nghiệp vụ cần xem lại sau khi đóng, chốt chính sách cấp lại trước khi triển khai đường đó. |
| Người ngoài hoặc staff chưa được giao | Người ngoài không thấy vụ. Staff chưa được giao chỉ thấy thông tin hàng đợi trong phạm vi vai trò, không được thấy tên file hoặc mở bản gốc. |

**Đối chiếu mã.**

- Hai đường mở file dành cho khách hàng và chuyên gia đã kiểm tra thành viên của vụ và phiên đăng nhập. Chuyên gia không thấy vụ chưa thanh toán. Sau thanh toán, điều kiện hiện tại vẫn cho mở file ở trạng thái chờ chuyên gia trả lời. Khi đóng, điều kiện chặn là `now > UpdatedAt.AddDays(7)`, nên đúng mốc 7 ngày vẫn mở được. [Điều kiện hiển thị](BE/workflow/Domain/Review/ReviewCase.cs#L293) · [Điều kiện mở file](BE/workflow/Domain/Review/ReviewCase.Attachments.cs#L7).
- Ba đường staff liệt kê tệp, mở tệp và mở tài liệu nguồn đều kiểm tra `DisputeResolve` và phiên hợp lệ. Chúng gửi `UserId = null` làm các handler bỏ qua điều kiện người gọi. Mã đọc file hiện không xác nhận có tranh chấp mở hoặc có phân công. Tệp đính kèm vẫn được tra theo cặp mã vụ và mã tệp. Với tài liệu tạo trong ứng dụng, đường nguồn còn có thể xuất DOCX với danh tính của khách hàng sau bước kiểm tra truy cập. [Đường staff](BE/workflow/Api/Controllers/AdminDisputesController.cs#L127) · [Đọc tệp](BE/workflow/Application/Features/Attachments/OpenAttachment.cs#L19) · [Đọc tài liệu nguồn](BE/workflow/Application/Features/Attachments/OpenSourceFile.cs#L25).
- Danh sách tranh chấp mở và đã đóng dùng response có email khách hàng, tóm tắt, thông tin phí và có thể có tên tài liệu nguồn. Danh sách tệp của thành viên chỉ kiểm tra có thấy vụ, nên tên tệp có thể còn hiện sau lúc chuyên gia hết quyền mở. UI chế độ chỉ xem vẫn nhận nội dung file từ API để dựng bản xem. Quyền xem lịch sử chat là đường riêng. [Hàng đợi tranh chấp](BE/workflow/Application/Features/Disputes/ListOpenDisputes.cs#L25) · [Danh sách tệp](BE/workflow/Application/Features/Attachments/ListAttachments.cs#L18) · [Giao diện tệp](FE/src/features/review-case/components/CaseAttachments.tsx#L127) · [Lịch sử chat](BE/workflow/Application/Features/CaseChat/ListCaseMessages.cs#L25).

<a id="fix-04b1"></a>

###### 04-B1 — Khóa quyền theo từng vụ · làm trước

**Tiến độ local.** API kiểm tra quyền thành viên trước khi mở hoặc liệt kê tệp. Chuyên gia phải nhận vụ trước khi mở file và mất quyền đúng 7 ngày kể từ lịch sử đóng vụ. Staff phải nhận tranh chấp đang mở mới thấy phần nhạy cảm và xin mở file. Trả và nhận lại vụ tạo lượt phân công mới, làm mất hiệu lực yêu cầu và quyền trước đó.


**Nguy cơ.** Vai trò xử lý tranh chấp hiện mở được tài liệu ngoài vụ được giao. Giới hạn 7 ngày của chuyên gia hiện dùng mốc cập nhật chung.

**Việc sẽ làm.**

1. **Chốt D02.** Xác nhận mốc bắt đầu là lúc nhận vụ, cách xử lý ca kết thúc sớm, và xác nhận dùng khoảng `now < ClosedAt + 7 ngày` nghĩa là đúng mốc thì chặn. Đối chiếu các nhánh đóng, hủy, hết hạn và giải quyết tranh chấp trước khi chọn nguồn thời điểm đóng. Ưu tiên mốc đã lưu đáng tin cậy trong chuyển trạng thái hoặc lịch sử, vì `CompletedAt` cần được kiểm tra theo từng nhánh và `UpdatedAt` là dấu cập nhật chung. Với bản ghi cũ thiếu mốc đáng tin cậy, đề xuất chỉ hiện lịch sử để tránh cấp dài hơn dự kiến. Nếu sản phẩm cho mở lại vụ, phải xác định hành động mở lại nào cấp quyền mới.
2. **Chốt cách giao tranh chấp.** Đề xuất một người xử lý tại một thời điểm, do người phụ trách chỉ định, và có cách thu hồi hoặc chuyển giao. Lưu riêng người phụ trách, thời điểm và trạng thái cấp quyền. `ResolvedBy` chỉ cho biết ai ra quyết định sau cùng. Tách hạn xử lý nghiệp vụ khỏi quyền mở file, để phân công đang hiệu lực vẫn xử lý được vụ đang mở nhưng quá hạn. Nếu cần cột/bảng mới, xin duyệt migration riêng trước khi sửa. Chuẩn bị cách giao cho các vụ đang mở trước khi bật kiểm tra, tránh chặn vô tình người xử lý.
3. **Áp ở backend trước khi đọc kho hoặc xuất DOCX.** Tách danh tính thành viên và danh tính staff rõ ràng trong lệnh đọc. Dùng cùng kết quả kiểm tra cho danh sách tệp, mở gốc và đường xuất tài liệu qua vụ. Giới hạn theo mã vụ, mã phiên bản nguồn và mã tệp thuộc vụ. Rút gọn dữ liệu hàng đợi; mở chi tiết nhạy cảm theo phân công. Kiểm tra đường riêng của chat và file đính kèm để lịch sử vẫn dùng được mà không trả tên/file ngoài quyền. Giữ kiểm tra phiên và `private, no-store` trên phản hồi nội dung nhạy cảm.
4. **Đồng bộ giao diện.** Dùng quyền mở file và thời điểm hết hạn do API trả để điều khiển nút **Xem/Tải** của màn hình vụ việc và tranh chấp. Khi hết hạn, đổi phân công hoặc API từ chối, làm mới quyền, đóng bản xem và xóa nội dung tạm trong tab. File đã tải xuống thiết bị trước khi mất quyền vẫn ở thiết bị. Lưu vết truy cập theo 04-D.

**Khi nào coi là xong.** Sau khi được duyệt triển khai, dùng hai vụ có tệp giả riêng, khách hàng, hai chuyên gia và hai staff. Qua Gateway, kiểm tra vụ chưa thanh toán, đã thanh toán chưa nhận, đang xử lý, tranh chấp, hủy trước khi nhận, đóng sau khi nhận, và ngay trước/đúng/ngay sau hạn 7 ngày. Kiểm tra khách hàng vẫn mở được file thuộc vụ mình, mã tệp của vụ khác bị chặn, cập nhật vụ sau đóng không kéo dài quyền, staff chưa được giao hoặc đã bị chuyển giao không mở được dù dùng tab cũ, vụ chưa tranh chấp hoặc đã đóng bị chặn ở đường staff. Đối chiếu cả tên tệp trong danh sách, tài liệu nguồn tải lên, đường xuất DOCX, lỗi thu hồi phiên và nút trên FE. B1 có thể được triển khai và nghiệm thu độc lập, không phụ thuộc chức năng xem bản đã che hoặc duyệt ngoại lệ. Trong giai đoạn này, staff được giao vẫn mở tài liệu cần thiết thuộc vụ trong lúc tranh chấp còn mở.

<a id="fix-04b2"></a>

###### 04-B2 — Làm bản xem đã che dữ liệu

**Nguy cơ.** Tranh chấp có thể chỉ liên quan đến một khoản tính sai trong bảng lương, trong khi file có tên, mã số thuế và số tài khoản của nhiều người. Nút **Chỉ xem** hiện vẫn lấy bytes gốc để hiển thị.

**Việc sẽ làm.**

1. Bắt đầu với CCCD, bảng lương, sao kê và hồ sơ thuế có dữ liệu cá nhân. Chốt trường nào cần giữ cho mục đích xử lý, trường nào phải che, và loại file nào đủ khả năng tạo bản xem an toàn.
2. Tạo bản xem từ các trang và trường cần thiết ở phía máy chủ. Bản mà trình duyệt nhận không chứa chữ, lớp OCR, siêu dữ liệu hoặc tệp nhúng chứa nội dung đã che. Tránh che bằng lớp phủ trên file nguyên gốc. Bản xem tham chiếu đúng vụ, đúng tệp và đúng phiên bản. Nếu tệp thay đổi thì tạo bản xem mới.
3. Kiểm tra lại quyền theo vụ ở mỗi lần tải bản xem. Khi không tạo được bản an toàn hoặc chưa hỗ trợ định dạng, hiển thị trạng thái và yêu cầu chuyển sang luồng duyệt bản gốc khi 04-B3 sẵn sàng. Trước khi bật quy tắc này cho một nhóm tài liệu, xác nhận có cách xử lý vụ nếu bản xem thiếu thông tin.

**Khi nào coi là xong.** Với hồ sơ giả có dấu nhận biết trong văn bản, ảnh, OCR và metadata, kiểm tra phần cần xem vẫn đọc được và phần che không xuất hiện khi sao chép, tìm kiếm hoặc đọc nội dung thực tế được gửi đến trình duyệt. Thử sai vụ, đổi phân công, sửa phiên bản, định dạng chưa hỗ trợ và lỗi tạo bản xem. Các đường đó không tự trả file gốc. UI ghi rõ **Bản đã che dữ liệu**.

<a id="fix-04b3"></a>

###### 04-B3 — Duyệt mở từng file gốc

**Nguy cơ.** Nhiệm vụ xử lý một tranh chấp không đồng nghĩa phải đọc toàn bộ tài liệu gốc của khách hàng. Quyền rộng hoặc dùng lại qua tab cũ làm tăng số tài liệu có thể bị lấy khi tài khoản bị chiếm.

**Việc sẽ làm.**

1. Luồng yêu cầu ghi đúng người, vụ, file, phiên bản, lý do và thời điểm hết hạn. Chốt người được quyền cấp, thời hạn mặc định và giới hạn tối đa theo nhóm tài liệu trước khi làm. Với CCCD, bảng lương đầy đủ, sao kê và hồ sơ thuế nhạy cảm, người xin và người duyệt phải là hai người khác nhau. Chưa có phê duyệt thì staff chỉ dùng bản xem được phép.
2. Máy chủ kiểm tra phân công và phiên hiện tại, quyền duyệt còn hiệu lực, cùng mã vụ, file và phiên bản ở từng yêu cầu mở gốc. Thu hồi ngay khi hết hạn, chuyển người, đóng hoặc rút tranh chấp, rút quyền duyệt hay đổi phiên bản. Không cấp theo cả thư mục hoặc cả vụ. Không dùng link kho file sống lâu. Xem và tải chỉ hiện khi quyền hiện tại cho phép.
3. Gắn với 04-D trước khi bật luồng cho dữ liệu nhạy cảm. Lưu ai xin, ai duyệt, khoảng thời gian, mã tài liệu, mỗi lần mở hoặc bị từ chối và kết quả. Dùng lý do chuẩn hoặc tham chiếu nội bộ, tránh ghi nội dung tài liệu, token và URL mang quyền vào log. Nếu không ghi được dấu vết bắt buộc, không trả file gốc. Bản đã được tải xuống thiết bị vẫn còn ở thiết bị.

**Khi nào coi là xong.** Quyền được duyệt cho một file và phiên bản chỉ mở được đúng file đó. Người xin không thể tự duyệt hồ sơ nhạy cảm. Thử chưa duyệt, duyệt bởi người thiếu quyền, dùng lại quyền cho file khác, đúng mốc hết hạn, thu hồi giữa phiên, đổi staff phụ trách, đóng vụ và lỗi nơi ghi dấu vết. Đối chiếu quyền trên API và các nút của FE.

<a id="fix-04b-results"></a>

###### Kết quả 04-B — mã local và phạm vi kiểm tra

- **04-B1.** Staff đủ quyền có thể nhận tranh chấp chưa được giao hoặc trả tranh chấp của mình. Người chưa nhận chỉ thấy thông tin tối thiểu và yêu cầu chờ duyệt. Chuyển người qua bước trả rồi nhận lại. Các đường mở tệp và tài liệu nguồn cũ đều kiểm tra phân công và quyền riêng theo file. Quyết định và gia hạn tranh chấp cũng kiểm tra phân công khi giữ khóa vụ.
- **04-B2.** Khách hàng chọn file PDF, PNG hoặc JPEG trong tranh chấp đang mở, xem một trang rồi chọn hình chữ nhật chứa phần được phép chia sẻ. Máy chủ dựng lại vùng này thành PNG mới bằng worker cách ly, giới hạn đầu vào 12 MiB, tối đa 1.800 px mỗi chiều đầu ra và thời gian 30 giây. PDF có mật khẩu, định dạng ngoài phạm vi hoặc ảnh nhiều khung bị từ chối. Phần bên ngoài vùng chọn, lớp chữ/OCR, metadata và tệp nhúng nằm ngoài dữ liệu trả về. Với chữ hoặc số nằm trong phần được chọn, khách hàng cần kiểm tra trước khi xác nhận. Mỗi file có một bản xem đang hiệu lực, xuất lại sẽ thay bản trước. Khi thiếu bản xem hoặc dựng lỗi, luồng staff giữ nguyên yêu cầu phê duyệt file gốc. Bản tóm tắt theo trường cho phép vẫn dùng được. [Worker tạo ảnh](BE/workflow/Infrastructure/Storage/DisputeImagePreview.cs) · [Giao diện chọn vùng](FE/src/features/review-case/components/DisputeImageCrop.tsx).
- **04-B3.** Quyền mở gốc của staff gắn với đúng vụ, người được giao, lượt phân công và mã file hoặc phiên bản nguồn. Một staff khác duyệt trong 15 phút, áp cho mọi yêu cầu mở gốc. Người xin không tự duyệt. Người duyệt hoặc người đang xử lý có thể thu hồi. Khi đóng hoặc rút tranh chấp, đổi lượt giữ hay hết hạn, API kiểm tra lại và chặn đường tải cũ. Yêu cầu, quyết định và lần mở được phép hoặc bị từ chối có bản ghi riêng, không ghi tên file, nội dung hay khóa kho.
- **Kiểm tra đã chạy.** Build BE với cảnh báo thành lỗi và build FE đều đạt. Workflow UnitTests 571 đạt, 12 test worker theo môi trường được bỏ qua. Architecture Tests 107 đạt, 1 test scanner theo môi trường được bỏ qua. Dữ liệu giả kiểm tra quyền sau 7 ngày, duyệt hai người, mở đúng file, bản tóm tắt có trường giới hạn, hết hạn cấp quyền, nhận lại vụ, và thứ tự bản ghi truy cập. EF xác nhận model khớp migration và đã sinh được SQL từ đầu tới migration mới.
- **Kiểm tra qua Gateway và PostgreSQL local.** Đã tạo database riêng caps_fix04b_test_2dfe37cac5 trên PostgreSQL Windows cổng 5432, với role test riêng. Xác nhận migration 20261215093946_AddDisputeFileAccess trong lịch sử EF của đúng database test. Qua 62 kiểm tra của bộ fixture với hai staff và file giả, gồm gán/trả vụ, giới hạn trường bản tóm tắt, duyệt bởi người thứ hai, mở đúng file, hết hạn, thu hồi, đổi người, đóng vụ và bản ghi lưu vết. Workflow/Gateway chạy trên cổng tạm. Tắt publisher thông báo trong fixture vì RabbitMQ tạm không sẵn sàng. Sau khi chạy đã dừng 2 tiến trình, dọn 3 container phụ trợ và 3 file giả. Giữ lại DB test. Hai bộ test FE về ngôn ngữ và quyết toán đạt 20 bài.
- **Kiểm tra bản xem theo vùng.** Workflow và Gateway chạy 103 kiểm tra đạt trên database test riêng caps_fix04b_test_2dfe37cac5, dùng PDF, PNG và JPEG giả. Đã so sánh từng pixel của ảnh gửi cho staff với vùng đã chọn, kiểm tra metadata giả và phần pixel riêng tư không còn trong PNG. API từ chối vùng chọn cả trang, chặn người chưa được giao, chặn người cũ khi đổi phân công và chặn sau khi đóng vụ. Bản xem không mở quyền tải file gốc. Build BE/FE đạt. Workflow UnitTests 571 đạt, 12 bỏ qua theo môi trường. Architecture Tests 107 đạt, 1 bỏ qua theo môi trường. Lần chạy cuối dọn 2 tiến trình, 3 container phụ trợ và 8 file/bản xem giả khỏi kho test. DB test được giữ lại.
- **Ghi chú kiểm tra UI 04-B2.** Chưa chạy trên trình duyệt. Khi kiểm tra thủ công, dùng hai phiên local riêng với tài khoản giả và DB test caps_fix04b_test_2dfe37cac5. Trong phiên khách hàng, mở tranh chấp thử, chọn một vùng trên trang PDF rồi làm lại với ảnh giả. Trong phiên staff được giao, mở bản xem và đối chiếu đúng phần đã chọn, kiểm tra chữ hoặc màu đánh dấu ngoài vùng không xuất hiện và nút tải gốc vẫn cần quyền duyệt riêng. Có thể thử thêm bằng staff chưa được giao và tải lại sau khi đổi phân công.
- **Phạm vi còn lại.** Chưa kiểm tra thao tác FE qua trình duyệt và chưa kiểm tra gửi thông báo. 04-B2 chia sẻ một vùng trên một trang mỗi lần, theo lựa chọn của khách hàng. Đợt này dùng lại schema 04-B và worker Python hiện có. Migration 04-B chỉ được áp vào DB test. DB ứng dụng và production nằm ngoài phạm vi.
- **Vị trí kiểm tra.** [Luồng quyền và mở file](BE/workflow/Application/Features/Disputes/DisputeFiles.cs) · [Phân công và duyệt gốc](BE/workflow/Api/Controllers/AdminDisputeFilesController.cs) · [Bản tóm tắt phía khách hàng](FE/src/features/review-case/components/DisputePreviewForm.tsx) · [Bảng điều khiển staff](FE/src/features/disputes-escrow/components/DisputeFilesPanel.tsx) · [Migration](BE/workflow/Infrastructure/Persistence/Migrations/20261215093946_AddDisputeFileAccess.cs).

<a id="fix-04c-proposal"></a>

###### Phương án 04-C — xác minh thêm cho tài khoản staff

**Nguy cơ.** Ví dụ Lan là System Admin của hệ thống và được giao xử lý một tranh chấp. Nếu người khác lấy được mật khẩu hoặc phiên đăng nhập, họ có thể thao tác như Lan trong phạm vi quyền sẵn có. 04-B đã giới hạn theo vụ và file. 04-C thêm bước xác nhận lại người đang thao tác, kể cả khi phiên hiển thị vẫn còn đăng nhập.

**Việc sẽ làm.** Staff khi vào khu quản trị xác minh bằng passkey, ví dụ dùng Windows Hello, vân tay, PIN thiết bị hoặc khóa bảo mật. Khi yêu cầu mở file gốc, duyệt quyền mở file cho người khác hoặc thực hiện giao dịch nhạy cảm, ứng dụng hiện thao tác cụ thể và yêu cầu xác nhận lại. Thao tác vẫn phải qua kiểm tra phân công, quyền và điều kiện nghiệp vụ bình thường.

**Đối chiếu mã hiện tại.**

- Đăng nhập bằng mật khẩu và Google đều cấp phiên qua SessionIssuer. JWT hiện chứa vai trò, quyền, trạng thái tài khoản, số phiên bản token, ngày phát hành và mã token. Chưa thấy mã phiên ổn định qua refresh hoặc thông tin chứng minh staff đã xác minh bằng thiết bị. Refresh gọi lại SessionIssuer nên ngày phát hành token đổi theo mỗi lần refresh. Chỉ dùng mốc xác minh do máy chủ ghi sau một lần xác minh thực sự. [Đăng nhập mật khẩu](BE/auth/Application/Features/Sessions/Login.cs#L68) · [Đăng nhập Google](BE/auth/Application/Features/Sessions/GoogleLogin.cs#L30) · [Cấp phiên](BE/auth/Application/Common/SessionIssuer.cs#L19) · [JWT](BE/auth/Infrastructure/Security/JwtAccessTokenIssuer.cs#L26) · [Refresh](BE/auth/Application/Features/Sessions/RefreshSession.cs#L53).
- Quyền staff hiện gồm người xét duyệt chuyên gia, quản trị kho tri thức và System Admin. Riêng xử lý tranh chấp thuộc System Admin, có quyền DisputeResolve. Phân công ở 04-B xác định System Admin nào phụ trách vụ cụ thể. API gắn RequireSessionCheck có thể dừng khi không xác minh được thu hồi phiên. Đây là kiểm tra phiên, chưa có bằng chứng xác minh thêm. Danh sách tài khoản quản trị tại AdminUsersController hiện chỉ có kiểm tra quyền ở controller. [Vai trò và quyền](BE/auth/Application/Common/PermissionMatrix.cs#L34) · [Kiểm tra phiên](BE/common/Security/SessionRevocationCheck.cs#L56) · [AdminUsersController](BE/auth/Api/Controllers/AdminUsersController.cs#L14).
- Ba nhóm ưu tiên đã có điểm móc cụ thể. File gốc và quyết định 04-B nằm ở nhóm API tranh chấp. Reviewer và người phê duyệt cuối có đường mở bằng chứng riêng. Danh sách tài khoản ngân hàng hiện có thể trả đầy đủ số tài khoản theo thiết kế. Cần chuyển danh sách sang che mặc định và chỉ mở đúng một bản ghi qua quyền riêng, hoặc yêu cầu xác minh lại ngay ở API danh sách cho đến khi tách được đường mở. [Duyệt file tranh chấp](BE/workflow/Api/Controllers/AdminDisputeFilesController.cs#L62) · [Tải gốc tranh chấp](BE/workflow/Api/Controllers/AdminDisputesController.cs#L156) · [Minh chứng Gate 1](BE/expert/Api/Controllers/ApplicationReviewsController.cs#L92) · [Minh chứng Gate 2](BE/expert/Api/Controllers/QualificationReviewsController.cs#L92) · [Phê duyệt cuối](BE/expert/Api/Controllers/QualificationApprovalsController.cs#L117) · [Tài khoản ngân hàng](BE/billing/Api/Controllers/AdminBankAccountsController.cs#L19).

<a id="fix-04c1"></a>

###### 04-C1 — Xác minh staff khi đăng nhập

- **Nguy cơ.** Tài khoản có quyền quản trị có thể mở nhiều hồ sơ sau một lần đăng nhập.
- **Việc sẽ làm.** Ưu tiên WebAuthn với yêu cầu thiết bị xác minh người dùng. Bắt đầu với SystemAdmin, AuthorReviewer và KnowledgeAdmin hoặc các quyền tương ứng, kiểm kê cả tài khoản đa vai trò. Dùng IdP của tổ chức nếu đã có và có thể kiểm chứng chính sách, nguồn danh tính và thời điểm xác minh từ backend. Nếu chưa có IdP phù hợp, chọn phương án passkey do Auth quản lý với thư viện đã được duyệt. Luồng đăng nhập hiện tại chỉ mở quyền staff sau khi vượt qua bước xác minh. Google verified email, OTP xác nhận email và làm mới phiên không đủ điều kiện mở quyền staff. Tài khoản dịch vụ có cơ chế danh tính riêng.
- **Khi nào coi là xong.** Tài khoản staff chưa xác minh chỉ có phiên giới hạn để hoàn tất đăng nhập hoặc tiếp tục dùng phần thông thường của mình. Gọi trực tiếp API quản trị qua Gateway vẫn bị chặn. Người dùng thông thường giữ luồng hiện tại. Khi nâng quyền staff, phiên cũ không tự nhận quyền qua refresh. [NIST về chống trang đăng nhập giả và WebAuthn](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/#phishing-resistance).

<a id="fix-04c2"></a>

###### 04-C2 — Xác minh lại trước thao tác nhạy cảm

- **Nguy cơ.** Một tab staff còn mở hoặc phiên bị lấy cắp có thể được dùng để thao tác trên dữ liệu nhạy cảm.
- **Việc sẽ làm.** Thứ tự đầu tiên là mở/tải bản gốc 04-A và 04-B, duyệt cấp quyền file gốc và quyết định tranh chấp có hoàn tiền. Với 04-B, người xử lý và người duyệt mở gốc đều là System Admin có quyền DisputeResolve. Người xử lý phải được giao đúng vụ, người duyệt mở gốc phải là một tài khoản khác. Sau đó phủ xác nhận thanh toán, mở số tài khoản đầy đủ, khóa/mở tài khoản đặc quyền, đặt lại mật khẩu hộ, cấp quyền nếu có đường thao tác, và thay thiết bị xác minh. Backend xác minh lại ngay trước thao tác. Đề xuất yêu cầu xác minh có hạn 2 phút và quyền thực hiện có hạn 5 phút, dùng một lần cho đúng người, phiên, thao tác, đối tượng và dữ liệu ảnh hưởng như số tiền hoặc phiên bản file. Lượt duyệt 15 phút của 04-B và kiểm tra hai người vẫn áp riêng. Không tự thử lại quyết định hoàn tiền sau lỗi mạng nếu chưa biết lần trước đã thực hiện chưa.
- **Chi tiết kỹ thuật.** Auth phát yêu cầu xác minh ngẫu nhiên, giới hạn thời gian và kiểm tra origin/RP ID, chữ ký, yêu cầu xác minh người dùng, danh tính và phiên. Thêm mã phiên ổn định do backend tạo, giữ qua refresh và thay khi đăng nhập mới. Lưu trạng thái xác minh ở máy chủ, kiểm tra thu hồi và quyền hiện tại ở service trước khi đọc file hoặc thay đổi dữ liệu. Quyền xác minh lại dùng một lần, thao tác tài chính cần chống thực hiện trùng khi thử lại. Frontend dùng mã lỗi riêng để mở màn hình xác minh, không nhầm với hết phiên rồi tự refresh hoặc lặp lại thao tác. Nếu không xác minh được quyền hoặc dữ liệu trạng thái phiên, API nhạy cảm trả lỗi và dừng. Hướng dẫn tích hợp dùng chung cần duyệt nếu sửa BE/common hoặc thêm migration/package.
- **Khi nào coi là xong.** Yêu cầu chưa xác minh, hết hạn, khác phiên, khác file, đổi số tiền, thu hồi quyền hoặc thử gửi đồng thời đều không qua. Refresh đổi token vẫn giữ nguyên tuổi của bằng chứng trước đó. Luồng hợp lệ chạy một lần. Với file gốc 04-B, người mở file vẫn phải là người đang được giao và có quyền theo file.

<a id="fix-04c3"></a>

###### 04-C3 — Đăng ký thiết bị, mất thiết bị và triển khai dần

- **Nguy cơ.** Nếu ai có phiên cũ cũng có thể đăng ký passkey mới, hoặc hỗ trợ bỏ xác minh chỉ bằng email, đối tượng chiếm tài khoản vẫn có thể chiếm luôn bước xác minh.
- **Việc sẽ làm.** Staff đăng ký thiết bị đầu tiên qua lời mời ngắn hạn gắn với tài khoản đã được xác nhận bởi người phụ trách. Đăng ký thêm hoặc thay thiết bị cần xác minh bằng thiết bị còn hiệu lực. Khuyến khích đăng ký thiết bị dự phòng. Nếu mất hết thiết bị, dùng quy trình nhận diện và hai người duyệt theo phân công, thu hồi phiên và thiết bị mất, gửi thông báo và ghi dấu vết theo 04-D. Kiểm thử trên local với thiết bị hoặc authenticator giả, sau đó thử nhóm nhỏ trên môi trường riêng trước khi bật rộng. Chuẩn bị người nhận hỗ trợ và cách dừng rollout; tài khoản thiếu xác minh bị giới hạn ở phần ít nhạy cảm trong thời gian xử lý sự cố.
- **Khi nào coi là xong.** Đăng ký lần đầu, thay thiết bị, mất hết thiết bị, vô hiệu hóa staff và lỗi dịch vụ xác minh đều được diễn tập bằng tài khoản giả. Test FE cho thấy lời nhắc nêu đúng hành động, người dùng có thể hủy, và không vô tình gửi lại yêu cầu. Nhật ký không chứa bằng chứng xác minh, token hay nội dung hồ sơ. [OWASP về thay và phục hồi yếu tố xác minh](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html#changing-mfa-factors).

<a id="fix-04c-results"></a>

###### Kết quả 04-C — passkey staff ở local

- **04-C1.** Auth quản lý passkey bằng Fido2 4.0.1, yêu cầu xác minh người dùng trên thiết bị. Đăng nhập bằng mật khẩu hoặc Google vẫn cấp phiên ban đầu. Khi chính sách được bật ở server, quyền staff chỉ mở sau khi passkey được xác minh. Xác nhận đăng nhập staff hết hạn sau 8 giờ. Refresh giữ mã phiên ổn định và giữ nguyên thời hạn xác nhận. Đăng xuất staff khi chính sách bật thu hồi toàn bộ phiên của tài khoản để hủy quyền staff trên token cũ còn hiệu lực.
- **04-C2.** Máy chủ tạo thử thách passkey hết hạn sau 2 phút và cấp bằng chứng dùng một lần trong 5 phút. Bằng chứng gắn với tài khoản, phiên, phương thức, đường dẫn, query và nội dung yêu cầu. Redis lỗi hoặc không xác nhận được trạng thái thu hồi thì thao tác bị chặn. Đã gắn ở tải minh chứng Gate 1/Gate 2/phê duyệt cuối, mở và duyệt bản gốc tranh chấp, quyết định tranh chấp, các đường chuyển/hoàn tiền và xuất ưu tiên, xem số tài khoản đầy đủ và thao tác khóa/mở/đặt lại mật khẩu hộ. Danh sách ngân hàng đang được bảo vệ ở API hiện có. Phần che mặc định và mở một số tài khoản riêng vẫn ở kế hoạch dữ liệu.
- **04-C3.** Đăng ký lần đầu dùng mã một lần theo từng staff do vận hành cấp qua kênh đã xác minh. Thêm thiết bị dự phòng cần xác minh lại bằng passkey đang dùng. Phục hồi cần hai System Admin khác nhau. Sau khi được duyệt, mã phục hồi ngắn hạn chỉ hiển thị cho người duyệt thứ hai để chuyển qua kênh nội bộ đã xác minh. Phiên và các passkey cũ bị thu hồi. Các thao tác đăng ký và duyệt phục hồi lưu dấu vết trong outbox Auth, không ghi mã phục hồi.
- **Cấu hình khi kiểm chứng.** Chính sách tắt theo mặc định. Dùng cùng thiết lập StaffVerification:Enabled và Redis cô lập trên các service cần kiểm tra. Auth cần RP ID và danh sách origin chính xác. FE hiển thị phần đăng ký khi VITE_STAFF_VERIFICATION=true. Mã mời lần đầu cấu hình dưới StaffVerification:Bootstrap:<mã-user-không-gạch>:Hash và ExpiresAt, dùng SHA-256 của mã ngẫu nhiên và thời hạn tối đa 30 phút. Cấp thiết bị và chuẩn bị người duyệt dự phòng trước khi bật rộng.
- **Migration.** [20261215123216_StaffPasskeyVerification](BE/auth/Infrastructure/Persistence/Migrations/20261215123216_StaffPasskeyVerification.cs) bổ sung mã phiên và lưu passkey, yêu cầu phục hồi. Không mở cổng hoặc thay route Gateway cho phần này.
- **Kiểm tra đã chạy.** Build toàn solution .NET và build FE đạt. Auth UnitTests 38 đạt. Architecture Tests 107 đạt, 1 test scanner theo môi trường được bỏ qua. Đã áp migration Auth vào DB test riêng caps_fix04c_test_35f7a6c772 trên PostgreSQL Windows cổng 5432. 53 kiểm tra Auth API với Chrome và passkey ảo đạt, gồm đăng ký, từ chối mật khẩu đơn lẻ, kiểm tra phiên qua refresh, chống dùng lại thử thách, đối chiếu người/phiên/nội dung và phục hồi qua hai admin. Kịch bản dùng dữ liệu giả và Memurai trên cổng tạm. Đã dừng các tiến trình thử nghiệm. Chưa truy cập DB ứng dụng hoặc production.
- **Kiểm tra tích hợp qua Gateway.** Trên DB test caps_fix04c_test_35f7a6c772, chạy Gateway cùng Auth, Expert, Workflow, Billing và Notification bằng passkey ảo và tài khoản giả. Bộ fixture có 70 kiểm tra qua Gateway đạt. Expert và Workflow chặn phiên staff chỉ có mật khẩu và nhận phiên đã xác minh ở các API đọc thử nghiệm. Billing chặn đọc danh sách tài khoản ngân hàng khi thiếu xác minh lại. Bằng chứng do Auth cấp chỉ dùng cho đúng truy vấn và dùng một lần. Luồng phục hồi chặn người tự duyệt, thu hồi quyền cũ, yêu cầu mã một lần và cấp lại quyền sau khi đăng ký passkey mới.
- **Thông báo phục hồi 04-C.** Khi một System Admin tạo yêu cầu và khi một System Admin khác duyệt, Auth ghi sự kiện cùng giao dịch vào outbox. Notification gửi email đến địa chỉ tài khoản bị ảnh hưởng và lưu một mục trong chuông thông báo. Nội dung nêu trạng thái và cách liên hệ nội bộ, không chứa mã phục hồi, mã yêu cầu hay liên kết phục hồi. Các vai trò Admin, Reviewer và Knowledge Admin dùng bản dịch Việt/Anh. Dấu đã đọc lưu trên máy chủ. Lưu vết phục hồi vẫn qua nhật ký audit hiện có.
- **Kiểm tra thông báo phục hồi.** 83 kiểm tra qua Gateway đạt trên DB test caps_fix04c_test_35f7a6c772 với tài khoản và passkey giả. Mailpit nhận đúng hai email phục hồi cho đúng người, phân biệt yêu cầu và phê duyệt. Đối chiếu nội dung cả hai email không có mã phục hồi, mã yêu cầu hoặc liên kết phục hồi. API chuông có đúng hai mục, cho người nhận đánh dấu đã đọc và từ chối System Admin khác truy cập mục đó. Hai đối chiếu DB xác minh nhật ký phục hồi và cờ email đã gửi. Email đặt lại mật khẩu thông thường vẫn tới Mailpit. Build BE/FE, 38 Auth UnitTests, 107 Architecture Tests và 16 test bản dịch đạt. Một test scanner theo môi trường được bỏ qua.
- **Triển khai.** Dùng contract mới StaffPasskeyRecoveryNoticeEvent qua outbox và bảng thông báo hiện có, không thêm migration. Khi triển khai sau này, chạy consumer Notification trước khi cập nhật Auth để hàng đợi đã có khả năng nhận sự kiện. Consumer dùng mã sự kiện để giữ một mục trong ứng dụng và ghi thời điểm SMTP chấp nhận. Nếu SMTP đã nhận nhưng dịch vụ mất kết nối trước khi lưu trạng thái, email có thể được gửi lại khi thử lại. [Consumer thông báo](BE/notification/Features/Accounts/StaffPasskeyRecoveryNoticeConsumer.cs) · [Auth outbox](BE/auth/Infrastructure/Messaging/AccountEventOutboxWriter.cs).

- **Phạm vi kiểm chứng.** Dùng Chrome với passkey ảo, PostgreSQL test riêng cùng Memurai, RabbitMQ và Mailpit trên cổng tạm. FE đã build. Chưa kiểm tra hiển thị chuông bằng trình duyệt, Windows Hello thật hay mọi thao tác tiền và file. DB đang dùng, production và SMTP bên ngoài nằm ngoài phạm vi.


<a id="fix-04d-proposal"></a>

###### Phương án 04-D — biết ai đã yêu cầu xem hoặc tải hồ sơ nhạy cảm

**Nguy cơ.** Một khách hàng gửi ảnh CCCD làm bằng chứng tranh chấp. Nếu sau đó khách hỏi ai từng tải ảnh gốc, lịch sử ra quyết định một mình chưa trả lời được câu hỏi đó.

**Việc sẽ làm.** Ví dụ 9:10 System Admin Lan mở bản đã che số CCCD, 9:15 tài khoản Lan được phép tải ảnh gốc và máy chủ gửi xong, 9:30 Lan ra quyết định. Đặc tả yêu cầu lưu quyết định lúc 9:30. 04-D bổ sung lịch sử truy cập lúc 9:10 và 9:15. Quyền mở file vẫn được kiểm tra theo 04-A ở hai Gate và 04-B ở tranh chấp.

| Luồng | Quyết định lưu theo đặc tả | Lượt truy cập 04-D đề xuất ghi thêm |
|---|---|---|
| Gate 1 — Xét điều kiện tham gia | Ai quyết định, lúc nào, kết quả và căn cứ. | Ai xem bản tóm tắt, kể cả xem rồi bỏ qua. Ai mở chi tiết hoặc yêu cầu tải file gốc sau khi nhận hồ sơ. Ghi mã hồ sơ, lượt giữ liên quan nếu có và kết quả từng yêu cầu. |
| Gate 2 — Đánh giá năng lực | Ai quyết định, lúc nào, kết quả và căn cứ theo từng dịch vụ. | Ai xem tóm tắt, mở chi tiết hoặc yêu cầu tải bằng chứng. Ghi mã hồ sơ năng lực, dịch vụ và lượt giữ liên quan nếu có. Nếu Gate 2 tự giao, gắn lần mở với lượt tự giao. Ghi đúng loại và phiên bản file được trả, kể cả file dùng lại từ Gate 1. |
| Tranh chấp — System Admin có quyền xử lý | Ai ra quyết định, lúc nào, kết quả, lý do và bằng chứng được dùng. | Ai mở bản đã che hoặc yêu cầu tải bản gốc. Ghi mã vụ, mã file và phiên bản, mức che hay gốc, cùng tham chiếu quyền mở đã cấp nếu có. Ghi kết quả kể cả khi quyền hết hạn hoặc bị thu hồi. |

Mỗi lượt ghi thời điểm, mã tài khoản nếu xác định được, mã hồ sơ hoặc vụ việc, mức nội dung và kết quả. Với file, ghi thêm mã file và phiên bản. Phân biệt bị chặn, máy chủ gửi xong, gửi lỗi hoặc chưa xác định. “Gửi xong” chỉ xác nhận phía máy chủ. Nhật ký dùng mã tham chiếu và tránh sao chép số CCCD, nội dung hồ sơ hoặc link tải có quyền.

**Khi nào coi là xong.** Dùng hồ sơ giả để tra lại được lượt xem rồi bỏ qua ở Gate 1, lượt mở bằng chứng của reviewer được tự giao ở Gate 2, và hai dòng riêng cho bản che và bản gốc ở tranh chấp. Thử một lượt bị chặn và một lượt gửi lỗi để thấy kết quả khác với gửi xong.

[Đặc tả luồng nghiệp vụ](https://drive.google.com/file/d/1iEVNs-Y6-N9m3XbpL72plMXcXZxjNGel/view) · [Quy tắc BR-E14 và BR-M16](https://drive.google.com/file/d/1PPrevnHMVOcKb_ZX4w_GPdMJL_gN396d/view) · [Chính sách POL-AUD](https://drive.google.com/file/d/1KiOBThqt3teCbco25AKop3CtzV9Q1c_I/view)

**Đối chiếu mã hiện tại.**

- **Expert.** Gate 1 và Gate 2 đã kiểm tra người giữ và có API xem trước riêng. Quyết định xét duyệt có viết nhật ký, trong khi các thẻ đọc bản xem trước, mở chi tiết và tải file chưa ghi từng lượt. API phê duyệt cuối đi qua quyền riêng và truyền tham số reviewer rỗng vào handler dùng chung. Khi bổ sung nhật ký, phải ghi ID người gọi thật từ phiên của người phê duyệt. [Gate 1](BE/expert/Api/Controllers/ApplicationReviewsController.cs#L55) · [Gate 2](BE/expert/Api/Controllers/QualificationReviewsController.cs#L55) · [Phê duyệt cuối](BE/expert/Api/Controllers/QualificationApprovalsController.cs#L100) · [Nhật ký quyết định Gate 1](BE/expert/Application/Features/Reviews/DecideEligibility.cs#L118).
- **Workflow.** 04-B có bảng sự kiện riêng. Lượt mở file gốc ghi cho phép hoặc từ chối khi đã tìm thấy vụ và tranh chấp. Lượt mở ảnh che thành công có bản ghi. Nếu kho báo lỗi trước commit, bản ghi cho phép có thể bị rollback. Một số từ chối xảy ra trước bước ghi, ví dụ không có tranh chấp hoặc thiếu quyền ở lớp kiểm tra phiên, passkey. Chưa có trạng thái hoàn tất gửi từ lớp trả file. [Mở ảnh đã che](BE/workflow/Application/Features/Disputes/DisputeFiles.cs#L170) · [Mở file gốc](BE/workflow/Application/Features/Disputes/DisputeFiles.cs#L277) · [Mô hình sự kiện](BE/workflow/Domain/Review/DisputeFileEvent.cs#L4).
- **Billing và kho nhật ký chung.** Billing có outbox biết phát sự kiện audit nhưng các đường đọc số tài khoản và xuất CSV được rà chưa ghi lượt đọc/xuất. Notification lưu sự kiện theo ID và có API lọc theo người, hồ sơ, hành động và thời gian. API log hiện dùng quyền UserManage và trả trường Detail tổng quát. Chưa thấy màn hình tra cứu riêng trong FE, cũng chưa xác minh được phân quyền DB chống sửa/xóa nội dung log. [Đọc tài khoản ngân hàng](BE/billing/Api/Controllers/AdminBankAccountsController.cs#L19) · [Xuất CSV](BE/billing/Api/Controllers/AdminPayoutsController.cs#L75) · [Outbox Billing](BE/billing/Infrastructure/Messaging/BillingNotificationOutbox.cs#L44) · [Kho log](BE/notification/Features/AuditLogs/AuditRecordedConsumer.cs#L10) · [API tra cứu](BE/notification/Features/AuditLogs/AuditLogsController.cs#L13).

<a id="fix-04d1"></a>

###### 04-D1 — Ghi lượt xem và mở file ngay tại service · làm trước

- **Nguy cơ.** API có thể gửi hồ sơ, ảnh che hoặc file gốc mà người quản trị chưa có dòng nhật ký để tra từ mã hồ sơ.
- **Việc sẽ làm.** Bắt đầu ở Expert Gate 1/Gate 2/phê duyệt cuối và ở Workflow file tranh chấp. Cố định danh sách trường gồm ID sự kiện, mã lần yêu cầu do máy chủ cấp, mã tài khoản và nhóm quyền tại thời điểm đó, mã hồ sơ/mã file/phiên bản, loại thao tác, kết quả, mã lý do chuẩn và thời gian UTC. Phân biệt từ chối do quyền/phân công/phiên, cho phép, lỗi kho, gửi xong, bị ngắt và không rõ kết quả. Thu từ cả chốt quyền của API lẫn Gateway nếu yêu cầu nhạy cảm bị chặn trước khi tới service. Nơi ghi lấy actor từ JWT đã xác thực. Yêu cầu không xác thực được chỉ ghi là không rõ actor theo chính sách giới hạn. Dùng loại bản ghi riêng cho thao tác cấp quyền 04-B và xác minh 04-C để lần mở file liên kết với quyền, vẫn tra riêng được.
- **Điểm móc khi trả dữ liệu.** Ghi quyết định được phép bền vững trước khi trả chi tiết hoặc byte nhạy cảm. Lượt trả file có bản ghi kết quả khi server mở kho, bắt đầu gửi và khi hoàn tất/ngắt nếu đo được. Kịch bản server dừng đột ngột có thể chỉ còn dòng đã cho phép; ghi nhận trạng thái không rõ thay vì tự đánh dấu đã tải thành công. Nếu bản xem và nút tải dùng chung API nhận bytes, nhật ký ghi mức nội dung file được máy chủ trả; chỉ phân biệt thao tác khi có đường API hoặc loại trả nội dung đáng tin cậy. Tách polling trạng thái khỏi lượt trả bản xem để giảm ghi trùng, giữ các lần tải độc lập.
- **Khi nào coi là xong.** Với hai tài khoản giả, xem trước rồi bỏ qua, mở chi tiết, mở ảnh đã che, tải gốc, từ chối do sai quyền và lỗi đọc kho đều có bản ghi đúng. Lỗi sau khi đã cho phép vẫn để lại dấu vết. Các ngưỡng cảnh báo và phân loại không dựa vào lời khai của trình duyệt.

<a id="fix-04d2"></a>

###### 04-D2 — Gom nhật ký và mở rộng sang dữ liệu tài chính

- **Nguy cơ.** Nhật ký rải ở nhiều service khó tra, lỗi gửi có thể làm mất dấu hoặc hiện hai lần.
- **Việc sẽ làm.** Tái dùng AuditRecordedEvent và outbox Expert/Billing, kiểm tra cách Workflow đưa sự kiện hiện có về cùng kho mà vẫn giữ ID ổn định. Dùng ID sự kiện duy nhất để nhận lặp vẫn chỉ lưu một lần, dùng chung mã lần yêu cầu để ghép các giai đoạn. Giữ nhật ký cục bộ bền vững khi RabbitMQ hoặc Notification gián đoạn. Khi không lưu bền vững được quyết định cho phép, đề xuất trả 503 cho chi tiết nhạy cảm, tải gốc, mở số ngân hàng đầy đủ và xuất dữ liệu. Yêu cầu bị từ chối vẫn bị chặn, có số đếm tối thiểu và cảnh báo nếu không ghi được. Cảnh báo backlog theo tuổi bản ghi cũ nhất, chọn ngưỡng sau khi đo thử. Đưa Billing vào sau Expert/Workflow, ghi loại dữ liệu và số bản ghi trả về hoặc xuất, bỏ giá trị tiền và số tài khoản khỏi log. Tiếp tục che số trên danh sách và tách mở một bản ghi ở phần kế hoạch dữ liệu hiện có.
- **Giới hạn dữ liệu.** Chỉ nhận thuộc tính có trong danh sách cho phép. Không ghi CCCD, bảng lương, tên file do người dùng đặt, giá trị tài chính, token/session thô, URL tải có quyền, nội dung request/response hoặc stack trace vào nhật ký truy cập. Nhật ký quyết định cũ có trường Detail tự do cần kiểm tra trước khi ghép vào màn hình mới. [OWASP về dữ liệu cần loại khỏi nhật ký](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude).
- **Khi nào coi là xong.** Tắt broker giả, mở file hợp lệ vẫn có bản ghi cục bộ và nhật ký chung nhận lại sau phục hồi. Mô phỏng lỗi ghi bền vững và xác minh API trả 503 trước khi gửi dữ liệu. Thử giao lại cùng sự kiện, hai lần tải chủ động và truy vấn dữ liệu tài chính bằng tài khoản giả. Các giá trị giả cài vào nội dung, URL và tên file không xuất hiện trong nhật ký.

<a id="fix-04d3"></a>

###### 04-D3 — Tra cứu, bảo vệ và theo dõi nhật ký

- **Nguy cơ.** Người chỉ có nhiệm vụ duyệt hồ sơ có thể không cần xem hoạt động của staff khác. Nếu ai sử dụng hệ thống cũng sửa hoặc xóa được nhật ký, việc truy cứu mất giá trị.
- **Việc sẽ làm.** Áp dụng ba điểm bên dưới cho quyền tra cứu, thời hạn lưu và cảnh báo. Kiểm tra quyền DB thực tế để tách quyền thêm và đọc khỏi quyền sửa và xóa nhật ký.
- **Khi nào coi là xong.** Người điều tra tra được đầy đủ ví dụ Lan/Minh và thấy lần tải lỗi khác với lần gửi xong. Reviewer thường và người không được phân công tra cứu bị chặn. Kiểm tra phân trang ổn định, nguồn log nhận lặp, quyền sửa/xóa thực tế của tài khoản ứng dụng và việc không để lộ trường nhạy cảm trong kết quả. [OWASP về bảo vệ và giám sát nhật ký](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#protection).

**Trạng thái.** Đã bổ sung ghi nhật ký ở Expert, Workflow và Billing, dùng DB, bảng chờ gửi và sự kiện hiện có. Mục **Lịch sử truy cập hồ sơ** ở khu quản trị tra theo mã hồ sơ/vụ việc hoặc mã tài khoản. Việc luân chuyển sang kho nhật ký chung có thể chậm nếu hàng đợi gián đoạn.

- **Quyền tra cứu riêng.** System Admin xử lý tranh chấp giữa khách hàng và chuyên gia chỉ xem nhật ký nếu được giao thêm quyền điều tra và xác minh lại bằng passkey. Ví dụ, nếu khách hỏi về lượt tải của Admin Lan, Admin Minh được giao tra vụ đó. Trong mã hiện tại, cần quyền `SensitiveAuditRead`, có tên trong danh sách `SensitiveAudit:Investigators` của Notification và còn phiên hợp lệ. Danh sách trống thì không ai được tra. Tài khoản cần nhận token mới để có quyền mới. Hệ thống ghi lại lần tra cứu thành công và tách các bản ghi này khỏi nhật ký quản lý tài khoản.
- **Giữ nhật ký truy cập 12 tháng.** Đã có mã dọn các lượt xem/tải quá 12 tháng trong kho nhật ký chung và bản lưu tại Workflow. Tính từ lúc truy cập. Mã hồ sơ hoặc vụ đang điều tra có thể đặt trong `SensitiveAudit:HeldRecordIds` để giữ lại. Trước khi bật trên môi trường đang dùng, cần xác nhận mốc 10 năm trong POL-AUD và dùng cùng danh sách tạm giữ ở Notification và Workflow.
- **Ngưỡng cảnh báo thử.** Đã có mã báo trong ứng dụng khi một tài khoản được máy chủ gửi xong file gốc của **5 hồ sơ khác nhau trong 10 phút**. Tải lại cùng hồ sơ vẫn tính một. Lượt xem bản đã che, lượt tải lỗi và yêu cầu bị từ chối không tính. Cảnh báo đến tài khoản được cấu hình tra cứu, trừ chính tài khoản phát sinh cảnh báo. Mỗi tài khoản phát sinh tối đa một cảnh báo trong 10 phút. Người được giao dùng passkey để tra chi tiết. Cảnh báo không tự khóa tài khoản.
- **Cấu hình vận hành.** `SensitiveAudit:RetentionEnabled` ở Notification và Workflow và `SensitiveAudit:DownloadAlertsEnabled` ở Notification đều mặc định tắt. Mỗi dịch vụ dọn tối đa 1.000 bản ghi cũ mỗi lượt chạy theo giờ. Quyết định nghiệp vụ, quyền mở file, bản ghi phát hành ảnh đã che và các sự kiện Workflow chưa gửi sang kho chung được giữ ngoài đợt dọn nhật ký truy cập. Nhật ký tra cứu và bản ghi cảnh báo cũng nằm ngoài thời hạn này.
- **Đọc kết quả.** “Đã chuẩn bị” cho biết backend đã mở/chuẩn bị nội dung và lưu dấu vết trước khi trả. “Máy chủ gửi xong” là kết quả đo được ở backend. Trường thời gian giữ và dấu tự giao Gate 2 dựa trên lịch sử lượt giữ đã lưu, có thể để trống nếu thiếu dữ liệu để đối chiếu.
- **Kiểm tra local.** Build frontend đạt. Đợt kiểm tra .NET có 22 bài đạt trong các nhóm Workflow, kiến trúc và xác minh staff. Kịch bản file giả kiểm tra lấy file gốc trước/sau khi duyệt, thu hồi khi đổi người xử lý và ghi riêng lỗi đọc file. Các bài này không cần DB đang dùng.
- **Kiểm tra riêng thời hạn lưu và cảnh báo.** Bài kiểm tra tích hợp với PostgreSQL test tách riêng (`127.0.0.1:55443`) đạt bằng dữ liệu giả. Bản ghi quá hạn bị dọn, bản ghi đúng mốc 12 tháng và hồ sơ tạm giữ còn nguyên. Workflow giữ sự kiện chờ gửi và bản ghi dùng để mở bản che. Ngưỡng cảnh báo phân biệt hồ sơ trùng, bản che, lượt lỗi và tài khoản khác. Kiểm tra thêm hai lượt đồng thời và sự kiện đến trễ theo thời điểm tải. [Bài kiểm tra](BE/tests/Caps.Architecture.Tests/SensitiveAuditDatabaseTests.cs).
- **Kết quả Gateway và Chrome local.** Dùng hồ sơ tranh chấp, tài khoản và file giả trên PostgreSQL riêng (`127.0.0.1:55444`). Bốn hồ sơ khác nhau, một lượt tải lặp và một lượt bị từ chối không tạo cảnh báo. Khi tải hồ sơ khác thứ năm, Gateway trả đúng một cảnh báo cho người được giao điều tra. Tài khoản tải và tài khoản không được giao đều không nhận. Chrome nhận một sự kiện SignalR qua Gateway, chuông báo một mục chưa đọc mà không cần tải lại trang. Bấm vào cảnh báo mở trang tra cứu và đánh dấu đã đọc.
- **Hai lỗi đã sửa khi nghiệm thu.** Chuông quản trị trước đó lọc ra cảnh báo 04-D. Bộ đếm cũng có thể bỏ sót lượt thứ năm do độ chính xác thời gian giữa .NET và PostgreSQL khác nhau. Đã sửa cả hai và thêm ca hồi quy với thời điểm lẻ dưới một micro giây. Build backend, frontend và bài kiểm tra PostgreSQL đạt.
- **Passkey khi tra chi tiết đã đạt.** Trên Chrome local, người điều tra dùng tài khoản giả và thiết bị WebAuthn ảo được đăng ký qua Auth. Bấm **Tra cứu** trên trang chi tiết cảnh báo yêu cầu xác minh lại rồi hiển thị cảnh báo. API qua Gateway trả 403 khi thiếu xác nhận, khi dùng xác nhận cho một truy vấn khác hoặc khi dùng lại. Xác nhận đúng được chấp nhận một lần. Phiên thử và kho file dùng dữ liệu giả, còn xác minh WebAuthn và Redis dùng thành phần thật trong stack test.
- **RabbitMQ gián đoạn và phục hồi đã đạt.** Dừng riêng RabbitMQ test trước lượt tải file gốc của hồ sơ thứ năm. API vẫn gửi được file giả và PostgreSQL test còn các sự kiện hoàn tất gửi đang chờ. Người điều tra chưa nhận cảnh báo trong lúc RabbitMQ dừng. Khi khởi động lại cùng container, hàng chờ được xử lý và người điều tra nhận đúng một cảnh báo. Tài khoản tải và tài khoản không được giao đều không nhận.
- **Phạm vi còn mở.** Các lượt bị Gateway hoặc bộ kiểm tra quyền chung chặn trước khi tới tính năng hiện chưa nằm trong nhật ký này. Còn xác nhận chính sách lưu, cấu hình người nhận cảnh báo và kiểm tra quyền bảo vệ bản ghi tại DB triển khai. Chưa bật trên môi trường đang dùng hay production.

| Quyết định | Chủ thể cần duyệt | Hiện trạng / lựa chọn phải xác định trước sửa |
|---|---|---|
| D01 / SEC-02-P01 | Chủ sản phẩm + người phụ trách xét duyệt | Gate 1 và Gate 2 ở hàng đợi chung giữ bước xem trước rồi tự nhận. Gate 2 có trường hợp tự giao cho người đã duyệt qua Gate 1. Chốt phạm vi xem trước, ưu tiên tự giao, hết hạn/chuyển người và ngoại lệ supervisor. |
| D02 / SEC-02-P02/P03 | Chủ sản phẩm + người phụ trách vận hành | **B1:** chốt mốc nhận vụ, hạn 7 ngày, mở lại, giao và chuyển tranh chấp. **B2:** chốt trường cần che và định dạng hỗ trợ. **B3:** chốt người duyệt, thời hạn cấp quyền, ngoại lệ sau đóng và dấu vết bắt buộc. [Phương án đề xuất](#fix-04b-proposal). |
| D03 / SEC-07 | Chủ sản phẩm + người phụ trách nghĩa vụ lưu giữ | Thời hạn theo loại hồ sơ, legal hold, xóa tài khoản, ẩn danh/bảo toàn sổ sách, backup hết vòng. Không có thời hạn pháp lý nào được tự đặt trong kế hoạch |
| D04 / SEC-05-P01 | Chủ sản phẩm + người phụ trách dữ liệu/AI | Trường/file được gửi model/email, provider và nơi chạy, retention, debug, full bank number reveal và thông báo cho người dùng |
| Hạ tầng / staff | Người phụ trách kỹ thuật, hạ tầng và bảo mật được chỉ định | Topology, IAM/keys, MFA/recovery, audit, backup RPO/RTO, incident owner và release gate. Chưa có tên người chịu trách nhiệm được xác nhận |

Không có quyết định/rủi ro nào ở trên được coi đã duyệt chỉ vì không có phản hồi. Không hỏi lại các quyền triển khai đã được cấp nếu vẫn đúng phạm vi; kiểm tra lại AGENTS.md khi bản sửa cụ thể đụng package/common/schema/contract/route.

<a id="sec-10-release"></a>

##### Điều kiện phát hành với dữ liệu nhạy cảm thật

Tất cả mục dưới **chưa được đánh dấu đạt** bởi lượt tổng hợp này:

- [ ] **G01 — Chính sách truy cập:** D01/D02 được duyệt và triển khai nhất quán ở list/detail/file/history/extraction/export; test cho phép/từ chối có dữ liệu giả hai chủ thể, quyền staff và lifecycle.
- [ ] **G02 — File/storage:** các đường trực tiếp không bypass API, credential runtime đủ hẹp; parser/OCR/export có giới hạn và cách ly phù hợp; chính sách file pending/error/clean được kiểm chứng.
- [ ] **G03 — Staff/session:** có MFA/kiểm soát tương đương được chứng minh, recovery, revoke/fail-closed đúng API; kiểm tra auth/session mới và trường hợp Redis/outbox/consumer trễ còn mở ở SEC-08.
- [ ] **G04 — Giảm dữ liệu/lưu vết:** không raw error payload trong log; audit các lượt đọc nhạy cảm đủ dùng; allowlist AI/email/debug/browser được duyệt và kiểm chứng; audit có kiểm soát truy cập/bảo toàn phù hợp.
- [ ] **G05 — Vòng đời/backup:** thời hạn/legal hold được duyệt, xóa có trạng thái và retry, bản sao/restore không khôi phục dữ liệu hay quyền đã thu hồi ngoài chính sách; backup DB/file/key có restore drill theo RPO/RTO.
- [ ] **G06 — Release/môi trường:** manifest bất biến, topology/firewall/TLS/CORS/secrets/role runtime có bằng chứng; migration tương thích, readiness/smoke và rollback/roll-forward có kế hoạch; incident owner/runbook được duyệt.
- [ ] **G07 — Kiểm chứng hiện tại:** build BE/FE theo phạm vi sửa và test có ý nghĩa đã chạy trong môi trường được phép; integration/E2E cần thiết có kết quả, lỗi môi trường báo riêng; dependency review chưa làm có quyết định kiểm tra hoặc chấp nhận rủi ro rõ, không báo “sạch CVE”.
- [ ] **G08 — Phê duyệt riêng:** người chịu trách nhiệm xem bằng chứng, các mục còn tồn và rủi ro được chấp nhận có owner, lý do, kiểm soát bù, phạm vi, hạn xử lý; cho phép triển khai riêng. Không tự phát hành từ việc hoàn thành checklist đọc mã.

Nếu một mục được thay bằng kiểm soát vận hành tương đương, phải ghi bằng chứng và người duyệt, không chỉ đánh dấu bỏ qua. Không trì hoãn khắc phục lỗi nghiêm trọng đã được xác nhận bằng một chấp nhận rủi ro chung chung. Chưa có chấp nhận rủi ro hoặc phê duyệt phát hành trong lượt này.

##### Cách tiếp tục để không phải cuộn lại hội thoại

- Yêu cầu triển khai: `Đọc SECURITY-PLAN.md, bắt đầu FIX-01; chốt phạm vi API nhạy cảm từ mã hiện tại và sửa tối thiểu. Tuân thủ AGENTS.md.` Quyền chạy kiểm tra/đụng vùng cần duyệt phải xác định theo yêu cầu thực tế, không suy từ lượt chỉ đọc.
- Yêu cầu chỉ lập phương án: `Đọc bảng SEC-10, lập phương án cụ thể cho FIX-xx, chưa sửa code.`
- Kết thúc mỗi lượt: cập nhật trạng thái đúng FIX, file thay đổi, bằng chứng kiểm tra, vấn đề còn mở và task tiếp theo ngay ở bảng điều khiển; không đánh dấu cả SEC hoàn tất khi chỉ sửa một mục.

**Trạng thái SEC-10: Chờ quyết định phát hành.** Tổng hợp ban đầu là chỉ đọc; sau đó FIX-01 đã được triển khai và kiểm chứng theo mục kết quả riêng. Những mục còn lại, kiểm chứng môi trường và release gates vẫn mở; không nâng nghi vấn thành exploit đã chứng minh hoặc coi test FIX-01 là phê duyệt production.

## Mẫu cập nhật sau mỗi phiên

Thêm một mục ngắn dưới nhật ký; không dán log dài hoặc thông tin nhạy cảm:

```text
Ngày / task:
Đã kiểm tra hoặc thay đổi:
Bằng chứng: file:dòng, test/lệnh và kết quả
Phát hiện: xác nhận / cần xác minh / cải tiến
Quyết định hoặc phê duyệt liên quan:
Chưa hoàn tất / bị chặn:
Task và bước tiếp theo:
```

Khi xác nhận lỗi, đặt ID `SEC-xx-F01` và ghi: mức độ, điều kiện, tác động, vị trí, sửa tối thiểu, test và trạng thái. Không đánh dấu cả task hoàn tất chỉ vì sửa một lỗi trong task.

## Nhật ký

### 14/12/2026 — Lập kế hoạch

- Đã tạo checklist và cách tiếp tục giữa các phiên theo yêu cầu người dùng.
- Các phiên trước đã sửa nhiều vấn đề auth/session và áp hai migration auth/expert local; chưa kiểm chứng lại trong lượt này.
- Rà soát tĩnh trước đó mới bao phủ một số đường truy cập tài liệu, chat, minh chứng và upload; chưa phải đánh giá đầy đủ dữ liệu nhạy cảm.
- Không sửa mã ứng dụng, không chạy test/PoC, không gọi dịch vụ ngoài trong lượt lập kế hoạch.
- Bước tiếp theo: SEC-01; chưa triển khai bản sửa mới.

### 14/12/2026 — SEC-01: bản đồ dữ liệu và quyền đọc

- Đã kiểm tra model, EF mapping, controller, handler, adapter storage/AI/payment và các API FE liên quan; thêm bảng dữ liệu, ma trận quyền, mốc file/dòng và danh sách D01…D04, V01…V03 ngay trong SEC-01.
- Bằng chứng đáng chú ý: quyền đọc reviewer theo permission, không theo claim; worker AI chỉ chọn CV; tài liệu/snapshot theo user; file chat và snapshot có đường gửi AI; tài liệu có case bị chặn xóa kể cả case đã đóng.
- Chưa xác nhận lỗ hổng mới. Các điểm trên cần đối chiếu chính sách và kiểm tra sâu, không tự thay nghiệp vụ.
- Trạng thái SEC-01: Chờ quyết định; không đánh dấu hoàn tất toàn bộ khi backup/vòng đời và chính sách còn mở.
- Kiểm tra thực hiện: đọc mã nguồn và kiểm tra nội dung kế hoạch. Không chạy build/test vì chỉ sửa tài liệu; không chạy PoC, truy cập dữ liệu thật hoặc dịch vụ ngoài.
- Chỉ thay đổi `SECURITY-PLAN.md` trong lượt này; bảo toàn các thay đổi có sẵn. Không commit/push.
- Bước tiếp theo đề xuất: 03-E2 khi có yêu cầu — nối kiểm tra vào upload/publish/activate và download mẫu gốc; xem [kết quả E1](#fix-03e1-results) và [phương án E1/E2](#fix-03e-proposal). Không tự làm E2, scanner 03-F hoặc rollout runtime; release gates còn mở.

### 14/12/2026 — SEC-02: hồ sơ và tải file

- Đã lần controller → handler → repository cho hồ sơ/file expert, qualification, giải trình vi phạm, tài liệu/version/snapshot/download/export và source/attachment của case; kiểm tra permission matrix, policy xác thực, route gateway liên quan và các test có mục tiêu.
- Bằng chứng và kết quả chi tiết nằm trong bảng SEC-02; chưa xác nhận lỗ hổng truy cập chéo mới trong phần đã đọc.
- Ghi P01 quyền reviewer toàn cục, P02 quyền đọc sau đóng case, P03 admin tải file ngoài tranh chấp là các quyết định chính sách chưa chốt, không gắn nhãn lỗi xác nhận.
- Ghi khoảng trống test: trường hợp tên “file case khác” hiện dùng ID không tồn tại; cần dữ liệu hai case thật giả lập để chứng minh ràng buộc chéo. Chưa chạy test hoặc tạo fixture.
- Trạng thái: Chờ quyết định; phạm vi chưa kiểm tra và kiểm chứng runtime còn mở. Chỉ cập nhật `SECURITY-PLAN.md`; không sửa code, không build/test, không gọi API/DB/storage/dịch vụ ngoài, không commit/push.
- Bước tiếp theo: chủ sản phẩm chốt P01…P03 trước thay đổi quyền; tiếp tục SEC-03 chỉ đọc hoặc mở rộng SEC-02 khi được yêu cầu.

### 14/12/2026 — SEC-03: storage, DB và backup

- Đã đọc ba adapter S3 và startup validation, SQL/init/sync role Postgres, wiring Data Protection auth/billing, compose dev/prod/hybrid, Caddy, script sinh S3 config và đoạn triển khai CD. Không thực thi các script được đọc.
- Ghi C01: runtime storage dùng chung credential, config sinh identity quyền rộng; C02: dev publish Postgres/S3/Filer. Phân biệt cấu hình repo với hiệu lực trên máy thật và chưa có bằng chứng khai thác.
- Ghi V01…V05: mã hóa dữ liệu lưu, bảo vệ key ring, TLS nội bộ, ACL thực tế và backup/restore cần bằng chứng. Không khẳng định không có backup chỉ vì chưa tìm thấy runbook trong phạm vi source đã đọc.
- Trạng thái: Chờ quyết định. Bước tiếp theo ưu tiên C01 và kế hoạch backup/restore; có thể tiếp tục SEC-04 chỉ đọc khi được yêu cầu.
- Kiểm tra trong lượt: đọc mã/cấu hình và kiểm tra tài liệu. Không sửa code/config ứng dụng, không build/test/PoC, không chạy Docker/script, không truy cập DB/storage hoặc dữ liệu thật, không đọc giá trị secret, không gọi dịch vụ ngoài, không commit/push. Chỉ cập nhật `SECURITY-PLAN.md`.

### 14/12/2026 — SEC-04: upload và xử lý file

- Đã đối chiếu các đường upload chính và lần tiếp đến parser AI, parser ingestion trong crawler, OpenXML/LibreOffice export và cleanup. Thêm ma trận giới hạn và bằng chứng file/dòng tại mục SEC-04.
- Xác nhận source AI DOCX có giới hạn entry/XML/ratio và chặn khai báo DTD/entity; không quy kết mọi nhánh DOCX đều thiếu kiểm soát. Parser crawler riêng chưa có các giới hạn tương đương ở đường đã đọc.
- Ghi C01 parser crawler, C02 giới hạn OCR/tài nguyên, C03 cách ly export mẫu Word, C04 kiểm dịch/quét trước phân phối; các tác động khai thác chưa được kiểm chứng. Ghi rõ actor/quyền và không tuyên bố RCE/SSRF/DoS thành công.
- Trạng thái Chờ quyết định; còn V01…V04 và kiểm chứng hành vi. Bước tiếp theo đề xuất SEC-05 chỉ đọc, hoặc lập bản sửa giới hạn parser/cách ly khi người dùng yêu cầu.
- Chỉ sửa kế hoạch; không sửa mã/config, chạy script/parser/build/test/PoC, mở file hay dữ liệu thật, đọc secret, truy cập DB/storage/dịch vụ ngoài, commit hoặc push.

### 14/12/2026 — SEC-05: API, AI, log, email, realtime và browser

- Đã đọc các DTO public/staff chính, upstream AI/error logging, debug gate, email consumer/template, SMTP, realtime targeting/revocation, auth cookie/store, QueryClient và storage payment/reviewer. Thêm bảng kiểm soát và mốc bằng chứng ở SEC-05.
- Ghi C01 raw AI error body vào log, C02 bản sao PII/payment trong browser; P01 chính sách AI/email/debug/full number staff cần quyết định. Chưa có bằng chứng sự cố hoặc truy cập trái phép mới; không suy từ capability debug có internal key thành debug công khai.
- Đã kiểm tra lớp gateway và xác nhận API mặc định no-store; không quy kết thiếu header ở controller riêng. Realtime payload đã đọc chỉ có topic hoặc ID/type, không raw hồ sơ.
- Trạng thái Chờ quyết định; V01…V04 chưa kiểm chứng. Bước tiếp theo đề xuất SEC-06 chỉ đọc; các task trước vẫn còn mục mở.
- Chỉ cập nhật kế hoạch; không sửa code/config, không chạy build/test/PoC/script, đọc log/email/browser storage/DB/object thực tế, gọi AI/SMTP/dịch vụ ngoài, đọc secret, commit hoặc push.

### 14/12/2026 — SEC-06: đặc quyền và lưu vết

- Đã đọc permission/role wiring, phát/refresh phiên, admin lock/reset, audit writers/outbox/consumer/entity/API/schema, guard revocation và các callsite đọc nhạy cảm. Ghi bằng chứng và phạm vi còn thiếu tại SEC-06.
- Ghi C01 thiếu bao phủ audit view/download/reveal; C02 đọc nhạy cảm không đồng đều về fail-closed khi revocation store không khả dụng; C03 chưa thấy MFA/step-up trong auth/common; C04 append-only ở code chưa chứng minh chống sửa ở DB/host.
- Có audit cho nhiều hành động staff, controller audit chỉ GET có permission, bank approval audit dùng last4; không nói hệ thống hoàn toàn không có lưu vết. Không gộp RequireSessionCheck với MFA hoặc token freshness.
- Trạng thái Chờ quyết định; ưu tiên C01/C02 trước dữ liệu thật. Bước tiếp theo đề xuất SEC-07 chỉ đọc, giữ nguyên các mục mở của task trước.
- Chỉ sửa `SECURITY-PLAN.md`; không sửa code/config/role/schema/contract, chạy test/PoC/script, đọc user/audit log/DB/broker thực tế, secret, gọi dịch vụ ngoài, commit hoặc push.

### 14/12/2026 — SEC-07: thời hạn, thu hồi chia sẻ và xóa

- Đã đối chiếu hard-delete chat, billing usage giữ lại, điều kiện xóa document/case attachment/evidence, bank/ingestion soft-delete, avatar cache, publisher payload và guard quyền sau đóng case. Thêm ma trận vòng đời và bản sao cần xử lý tại SEC-07.
- Ghi C01 object delete best effort chưa có bằng chứng retry bền vững; C02 chưa có chính sách/job vòng đời end-to-end trong phạm vi source được đọc. Không coi soft-delete/khóa tài khoản hoặc detach chat là xóa/ẩn danh toàn bộ.
- Ghi điểm tốt: auth email publisher xóa ProtectedPayload sau xử lý và bỏ email hết hạn; không suy rộng sang mọi outbox. Giữ mở D02/D03 và backup/restore SEC-03.
- Trạng thái Chờ quyết định. Bước tiếp theo đề xuất SEC-08 chỉ đọc theo phạm vi được yêu cầu; chưa test/xóa/restore.
- Chỉ cập nhật kế hoạch; không sửa source/config/schema, chạy job/script/PoC/test, truy cập dữ liệu thật/DB/storage/backup/log/mail, secret hoặc dịch vụ ngoài; không commit/push.

### 14/12/2026 — SEC-08: đọc lại bản sửa auth/session và test

- Đã đối chiếu tracked diff và file mới với test Google/password/logout/refresh, revocation dispatcher/worker, event ordering expert, gateway, realtime và FE logout. Thêm ma trận source/test và giới hạn fake/mock vào SEC-08.
- Chưa thấy bản sửa chính bị bỏ/đảo qua lần đọc này; không có kết quả thực thi mới. Đọc file migration không chứng minh migration hiện áp trong DB.
- Ghi V01…V05 cho transaction/concurrency thực, Redis mất dữ liệu sau delivered, status/role/realtime, browser/cookie và môi trường integration riêng. Không suy từ test dispatcher sang toàn bộ độ bền outbox.
- Trạng thái Chờ quyết định; đề xuất SEC-09 chỉ đọc khi được yêu cầu. Giữ nguyên các kết quả và mục mở trước đó.
- Chỉ cập nhật kế hoạch; không sửa source/config/test, không chạy build/test/EF/script/PoC, đọc DB/Redis/log/dữ liệu thật hoặc secret, gọi dịch vụ ngoài, commit/push.

### 14/12/2026 — SEC-09: triển khai và ứng phó sự cố

- Đã đọc cấu hình common/gateway/Caddy, guard internal .NET/AI, prod/hybrid compose, migrator và đoạn CD. Ghi kiểm soát CORS/Swagger/key và giới hạn bằng chứng tại SEC-09.
- Ghi C01 hybrid gateway port chưa giới hạn interface ở source; C02 latest/release manifest, post-deploy gate và rollback/schema/backup cần hoàn thiện. Không khẳng định host đang public hay deploy đã gặp sự cố.
- Bổ sung runbook ứng phó dự thảo 7 bước, phân biệt revoke/rotation với flush Redis/xóa key ring; chưa có owner được chỉ định hoặc diễn tập. Dependency/CVE vẫn chưa kiểm tra qua dịch vụ ngoài.
- Trạng thái Chờ quyết định; đề xuất SEC-10 tổng hợp theo bằng chứng khi được yêu cầu, không coi nghiệm thu chạy thật đã đạt.
- Chỉ cập nhật kế hoạch; không sửa mã/config, chạy deploy/script/compose/build/test/EF/PoC/SSH, kết nối môi trường/dữ liệu thật, đọc secret, gọi dịch vụ ngoài, commit/push hoặc gửi thông báo cho bất kỳ ai.

### 14/12/2026 — SEC-10: tổng hợp và điều kiện phát hành

- Tổng hợp SEC-01…09 thành bảng FIX-01…07 và VERIFY-01, giữ nguyên ID nguồn để tránh đếm trùng và không nâng nghi vấn thành exploit đã xác nhận. Bảng điều khiển có link trực tiếp đến backlog và release gates.
- Đề xuất bắt đầu FIX-01 sau yêu cầu triển khai; các quyết định D01…D04 và owner hạ tầng/staff được gom tại SEC-10. Không coi sự im lặng là phê duyệt.
- Ghi 8 điều kiện phát hành chưa đạt; chưa đủ bằng chứng phê duyệt tiếp nhận dữ liệu nhạy cảm thật. Không yêu cầu dừng hệ thống đang chạy, không tự triển khai hay thay chính sách.
- Phần tổng hợp chỉ đọc đã hoàn thành theo yêu cầu; SEC-10 vẫn Chờ quyết định vì nghiệm thu test/môi trường/phát hành chưa thực hiện. Kết quả cũ chỉ là lịch sử.
- Chỉ cập nhật `SECURITY-PLAN.md`; không sửa code/config/test, không chạy build/test/PoC/EF/deploy/script, truy cập dữ liệu thật/secret/môi trường hay dịch vụ ngoài; không commit/push.

### 14/12/2026 — FIX-01: lập phương án, chưa triển khai

- Đọc lại guard phiên/store registration, controller đọc nhạy cảm và ba AI client cùng exception factory; bổ sung phương án A/B, phạm vi endpoint, file thay đổi dự kiến, hành vi/đánh đổi và ma trận nghiệm thu.
- Làm rõ nhánh thiếu store không đánh dấu unchecked và raw error còn lọt qua exception/message, không chỉ logger. Chưa sửa các nhánh này.
- FIX-01 vẫn chưa bắt đầu triển khai; phần phương án đã lập và chờ yêu cầu thực hiện. Đồng bộ HTML có tóm tắt Việt/English và phần kỹ thuật đóng/mở.
- Chỉ cập nhật Markdown/HTML; không sửa mã ứng dụng hoặc test, không chạy test/build/script dự án/EF/PoC/deploy, không truy cập dữ liệu thật hay secret/dịch vụ ngoài, không commit/push.

### 14/12/2026 — FIX-01: đối chiếu flow và tình huống giả định

- Đã đọc tài liệu nghiệp vụ chính thức `docs/01-business/01-business-flows.md` qua junction docs bằng quyền đọc; dùng số 5 flow chính thức, không theo cách gộp flow trong tài liệu trình bày cũ. Không sửa tài liệu nghiệp vụ gốc.
- Đã ánh xạ phần A vào Flow 1/3/4/5, phần B trực tiếp Flow 3/4; Flow 2 không thuộc phạm vi FIX-01 hiện đề xuất. Phân biệt bước nghiệp vụ với API đọc hỗ trợ, AI screening Flow 1 với ba adapter raw error của phần B.
- Bổ sung tình huống hư cấu Flow 5: vé đăng nhập bị sao chép, đã đăng xuất nhưng kiểm tra phiên đang lỗi; mô tả đủ điều kiện và kết quả mong muốn sau sửa. Thêm ví dụ lỗi AI/log, không coi là sự cố thật.
- Đồng bộ HTML với bảng flow và tình huống dễ đọc Việt/English; phần kỹ thuật giữ bằng chứng gốc. Chỉ sửa kế hoạch/HTML; không sửa code hoặc test, chạy test/build/script dự án/PoC, truy cập hồ sơ/tài khoản/secret thật hoặc gọi dịch vụ ngoài; không commit/push.

### 14/12/2026 — FIX-01: triển khai và kiểm chứng dữ liệu giả

- Theo yêu cầu người dùng, đã triển khai phần kiểm tra phiên cho 46 action/17 controller, khép missing-store ở hook chung và làm sạch lỗi AI HTTP/SSE/log/exception trong ba adapter. Không đổi package/schema/contract/route hoặc chính sách owner/permission.
- Đã dùng phê duyệt common có sẵn; format file thuộc FIX-01. Build BE offline/no-restore, output riêng BE/.tmp/fix01-validation, cuối cùng 0 warning/error. Không dừng/khởi động lại service đang chạy.
- Kết quả cuối: Architecture 81, Workflow 463, RagQuery 31, Auth 37 test pass (612 BE); FE logout/503 mock 5 pass. Các lỗi fixture/kỳ vọng ban đầu đã sửa và chạy lại nhóm bị ảnh hưởng. Không integration DB/Redis thật/E2E/production smoke.
- Cập nhật FIX-01 thành Đã xác minh trong phạm vi và HTML Việt/English hiển thị kết quả, giữ release gates chưa nghiệm thu. Bước tiếp theo đề xuất lập phương án FIX-02, chưa tự bắt đầu.
- Không truy cập dữ liệu thật, DB/storage/Redis/AI/SMTP production hoặc local thật; test chỉ dummy/fake/loopback riêng. Không migration/deploy/rotation, đọc secret, commit/push. Bảo toàn các thay đổi có sẵn.

### 14/12/2026 — FIX-02: lập phương án quyền kho file

- Đối chiếu cấu hình mẫu, compose, script init và adapter; không đọc secret hoặc kết nối storage/DB thật. Xác định credential chung quyền rộng, ba bucket và nhu cầu Get/Put/Delete hiện có.
- Lập ma trận key riêng expert/workflow/ingestion và bootstrap; danh sách file dự kiến, bảo vệ đường S3/Filer, lộ trình chuyển đổi/thu hồi key cũ, rollback và kiểm tra cô lập bằng file giả. Giữ bucket/object key, chưa đổi dữ liệu hoặc schema.
- Cú pháp/quyền chính xác của SeaweedFS 3.97 và reload identity còn cần xác minh trước triển khai; không tự giả định AWS IAM tương thích hoặc tải image. Các kiểm tra trong phương án đều chưa chạy.
- Cập nhật Markdown và HTML Việt/English; FIX-02 có phương án, chưa triển khai. Không sửa source/config ứng dụng, chạy test/build/script, tạo/đọc/đổi key, truy cập dữ liệu thật, gọi dịch vụ ngoài, commit/push. Release gates giữ chưa nghiệm thu.

### 14/12/2026 — FIX-02: triển khai tối thiểu và kiểm chứng cô lập

- Tách key/policy theo service/prefix, bootstrap riêng; cập nhật mẫu/env/compose/init/CD và runbook; không sửa nghiệp vụ, schema, package hoặc dữ liệu thật.
- 4 nhóm kiểm tra pass; build BE 0 warning/error. Kiểm chứng image SeaweedFS sẵn có với keys/file giả, không pull hoặc truy cập kho đang chạy. Chi tiết/giới hạn ở mục kết quả FIX-02.
- Đồng bộ HTML Việt/English, giữ Ctrl+Q và release gates chưa đạt. Chưa đổi key thật, deploy, truy cập dữ liệu thật, commit/push; xác minh listener/firewall môi trường thật, hybrid ACL và E2E app vẫn mở.

### 14/12/2026 — FIX-02: tạo khóa thật và áp dụng local

- Theo yêu cầu người dùng, tạo bốn bộ credential local và cấu hình riêng ba service, private env/config + user-secrets; không hiển thị khóa. Backup/ACL/Git ignore đã kiểm tra.
- Chỉ recreate local storage, giữ volume; kiểm tra file giả: 42 allow/deny pass, khóa local cũ bị từ chối, cả 6 sentinel đã xóa. Ba service restart với migration tắt, healthz 200. Không xem file người dùng/DB; không production hoặc commit/push.
- HTML đồng bộ trạng thái local; E2E app và release gates vẫn mở. Chi tiết ở cập nhật local dưới FIX-02.

### 14/12/2026 — FIX-02: kiểm chứng API upload/download với dữ liệu giả

- Chạy Gateway + 3 API fixture trên loopback, Postgres/Redis/RabbitMQ riêng và token ký thử riêng; dùng đúng ba credential S3 local. Không đụng DB/account/file thật, auth signing key thật hoặc production.
- 45 kiểm tra cuối pass trên evidence/document/knowledge upload-download và crawler internal: đúng bytes, đúng key service, deny khác owner/thiếu quyền/anonymous/unverified/internal-key sai, invalid file và xóa file.
- 3 object của lượt cuối xóa và xác minh 404; 4 process/3 container fixture được dọn. Không sửa source hoặc restart local services. Cập nhật HTML/Markdown; các nhánh nâng cao và release gates vẫn mở.

### 15/12/2026 — FIX-02: kiểm chứng qualification, attachment và template/export

- Chỉ tạo harness fixture trong .tmp và cập nhật tài liệu; không sửa code ứng dụng. Khởi động Docker Desktop local đang tắt, dùng image có sẵn, DB/broker/Redis và JWT fixture riêng, đúng key S3 local.
- Lượt cuối: 104 kiểm tra đạt (qualification 23, attachment 29, template/DOCX/PDF export 51, guard local 1). Timeout PDF ban đầu do harness chờ 20 giây, tăng riêng harness lên 50 giây rồi kiểm tra đạt, không sửa converter.
- Xác minh xóa 8 object giả; dừng 4 process và dọn 3 container fixture. Không đọc/list file hoặc DB người dùng, dùng account/signing key thật, pull image, gọi AI/production, commit/push.
- Ghi rõ case đóng còn quyền đọc cho participant, D02/retention cần quyết định. Đồng bộ HTML Việt/English; phạm vi còn mở và release gates giữ nguyên.

### 15/12/2026 — FIX-03: lập phương án upload/xử lý file an toàn

- Đối chiếu SEC-04 với crawler DOCX/PDF/OCR, AI extractor/CV/chat, byte/signature validators và OpenXML/LibreOffice exporter. Không đọc secret hoặc file/DB người dùng.
- Lập 03-A…F: bound giải nén, chặn trước decode, ngân sách pixel, worker dừng được và cách ly, cấu trúc mẫu, kiểm dịch/gate. Ghi rõ ngưỡng là đề xuất, package/schema/common/contract/worker và chính sách legacy cần duyệt khi triển khai.
- Cập nhật HTML Việt/English dễ hiểu, chi tiết kỹ thuật đóng sẵn và giữ Ctrl+Q. Chỉ sửa Markdown/HTML; không test/build/PoC/parser/script dự án, service, scanner, package, dữ liệu thật, production hoặc commit/push. FIX-01/FIX-02 giữ kết quả lịch sử; release gates chưa đạt.

### 15/12/2026 — FIX-03 / 03-A: triển khai DOCX crawler có giới hạn

- Thêm helper stdlib `crawler/src/docx_reader.py`, wiring worker thay parser đọc toàn XML; chặn archive/entry/XML/ratio/DTD/tree/text vượt cap, lỗi cố định và không truncate. Không sửa PDF/OCR/AI/export/scanner hoặc schema/package/API/message.
- 54 test giả cuối pass (41 helper + 13 worker), dotenv và network bị chặn, cấu hình/log/temp giả riêng, callback dùng mock. Không đọc .env/file/DB thật hoặc chạy worker main.
- Cập nhật Markdown/HTML đúng phạm vi: 03-A đã kiểm chứng, 03-B…F còn mở. Không restart worker/build image/deploy/production, commit/push; release gates chưa đạt.

### 15/12/2026 — FIX-03 / 03-B: chặn trước decode/buffer

- Theo phê duyệt riêng, thêm helper common dùng ở workflow/rag-query; raw-body/DTO/schema preflight, CV multipart/read cap và crawler bounded streaming. Không package/schema/message/YARP route/OCR/scanner changes.
- Build BE sạch; 175 test BE liên quan, 65 crawler, 42 AI + 20 subtests đạt. Chỉ dữ liệu giả, không .env/DB/object thật hoặc external models. HTTP 500 do metadata record đã sửa đúng vị trí, unit helpers dùng MVC để giữ assertions.
- Đồng bộ Markdown/HTML: 03-A/B đã kiểm chứng, 03-C…F còn mở; chưa restart service/worker, build image, deploy, production, commit/push hoặc phê duyệt release.

- **15/12/2026 — FIX-03 / 03-C:** giới hạn header ảnh, trang/pixel/text PDF/OCR, tuần tự và cleanup; từ chối PDF/ảnh bị cắt trước AI. 73 test AI + 24 subtests và 84 crawler đạt, build BE 0 lỗi/cảnh báo. Không scanner/sandbox/runtime restart hoặc dữ liệu thật; đồng bộ Markdown/HTML, 03-D…F còn mở.

- **15/12/2026 — FIX-03 / 03-D:** theo phê duyệt riêng, thêm project export worker, launcher/image sandbox và build context allowlist. 571 .NET, 73 AI + 24 subtests, 106 crawler và 21 sandbox Python đạt; Word/PDF/LibreOffice và OCR thật chỉ với fixture giả, không còn container test. Chưa restart/deploy/dữ liệu thật; 03-E/F và deployment verification còn mở. Đồng bộ Markdown/HTML.

- **15/12/2026 — FIX-03 / phương án 03-E:** đọc đường nhận diện DOCX, upload/publish/activate tự publish, tải mẫu admin/public và export đã pin; lập E1 guard export + E2 bảo vệ toàn đường mẫu. Ghi policy hyperlink/part/field và budget đề xuất, TOCTOU và trường hợp mất mẫu. Chỉ cập nhật Markdown/HTML; chưa sửa code, chạy test/build/image hoặc dùng dữ liệu thật. Giữ kết quả local 03-A…D và release gate còn mở.

- **15/12/2026 — FIX-03 / 03-E1:** triển khai validator template trong worker trước/sau fill; giữ hyperlink HTTP(S) bấm mở theo giải thích, chặn external resources/unsupported parts/fields, lỗi mẫu pin không fallback và ack từ worker E1. Build BE sạch, Workflow 536 (8 Docker, 0 skip) + Architecture 102 = 638 pass; image E1 local riêng, không còn container fixture. Chưa E2/scanner/restart/dữ liệu thật/production; đồng bộ Markdown/HTML, release gates còn mở.

### 15/12/2026 — FIX-03 / 03-E2: triển khai kiểm tra các đường mẫu gốc

- Đã nối inspector sandbox vào upload/publish/activate/download user/admin, giữ snapshot và quyền hiện có; không có bypass khi kiểm tra lỗi.
- Build BE sạch; 564 Workflow (12 Docker) + 102 Architecture = 666 pass, không skip. Chưa scanner/03-F, API full-stack, dữ liệu thật hoặc production. [Bằng chứng và giới hạn](#fix-03e2-results).
