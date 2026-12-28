> **Căn cứ hiện hành:** đối chiếu mã nguồn `origin/prod` tại commit `827d0b31` (06/12/2026), kế tiếp baseline `85d94511` ngày 05/12/2026. Cập nhật theo yêu cầu người dùng; mô tả code, chưa xác nhận cấu hình/dữ liệu server hoặc kết quả chạy thực nghiệm. Giá trị đã chốt vào Case giữ nguyên. Phần lịch sử và thay đổi ngày cũ chỉ để truy vết.

# 02 · Quy tắc nghiệp vụ (Business Rules Catalogue)

> **Dự án:** Shared Hub – Thuế thu nhập doanh nghiệp (CIT/TNDN)
>
> **Sửa lần cuối:** 06/12/2026 · Codex cập nhật theo yêu cầu người dùng · Chi tiết và tác giả các lần trước xem Lịch sử thay đổi.
>
> **Bộ tài liệu:** 00 Tổng quan · 01 Luồng nghiệp vụ · 02 Quy tắc nghiệp vụ · 03 Chính sách & bảng quyết định · 04 Mô hình trạng thái · 05 Kịch bản kiểm thử
>
> **Bản gốc:** thư mục [01-business trên Google Drive](https://drive.google.com/drive/folders/1ORAdjc1vXkX3af9__xsOoTIeMCT_JdTD). Sửa nghiệp vụ trực tiếp trên 6 file này; code, diagram và SRS phải theo đúng các file này. Google Doc Shared-Hub-AI-FinanceTax_VN là bản cũ (15/10/2026), không dùng làm căn cứ.

## 1. Nguyên tắc quản lý quy tắc

Quy tắc nghiệp vụ (Business Rule – BR) là ràng buộc mà hệ thống phải tuân thủ. Các giá trị có thể thay đổi theo chính sách như thời hạn, tỷ lệ phí và số lần retry được tham chiếu sang tài liệu Chính sách nghiệp vụ (Business Policy) thay vì hard-code trong quy tắc.

Quy ước mã: BR-E: Chuyên gia; BR-K: Tri thức/RAG; BR-C: Chatbot; BR-D: Drafting; BR-M: Marketplace/Review/Settlement; BR-G: quy tắc nền tảng xuyên suốt (mục 7). File này là danh mục quy tắc duy nhất; file khác chỉ trích mã.

## 2. Flow 1 – Quy tắc Xác thực & Onboarding Chuyên gia

| Mã | Quy tắc nghiệp vụ |
|---|---|
| BR-E01 | Tạo tài khoản thành công không đồng nghĩa Chuyên gia đã được phê duyệt cung cấp dịch vụ hoặc được hiển thị trên Marketplace. |
| BR-E02 | Hồ sơ chỉ được SUBMIT khi đáp ứng yêu cầu dữ liệu/tài liệu bắt buộc theo Eligibility Requirements hiện hành (mặc định CV, EV-01, EV-02; danh sách là cấu hình) và Chuyên gia đã đồng ý các cam kết bắt buộc (`ACCURACY`, `PROFESSIONAL_CONDUCT`). Phải chọn lĩnh vực `CORPORATE_INCOME_TAX`; số năm kinh nghiệm dưới `MinYearsExperience` (mặc định 5) bị từ chối ngay lúc nộp với `EXPERIENCE_BELOW_MINIMUM` (expert/Domain/Applications/ApplicationRules.cs:29; expert/Application/Features/Applications/SubmitApplication.cs:53-57). Nộp bổ sung chỉ nhận minh chứng cho nhóm Reviewer đã yêu cầu (`EVIDENCE_GROUP_NOT_REQUESTED`) và không nhận file/link trùng (`EVIDENCE_DUPLICATE`) (ApplicationRules.cs:100-107). Nguyên văn cam kết do hệ thống cung cấp và được lưu trong bản chụp của lần nộp. Nộp lại sau NOT_ELIGIBLE còn phải có Material Change theo BR-E21. |
| BR-E03 | AI tại bước Screening chỉ được trích xuất trường và tạo Điểm cần kiểm tra; AI không được tự quyết định PASS/FAIL, gợi ý PASS/FAIL/NEED_MORE_INFORMATION, tự trả hồ sơ về bổ sung, phê duyệt Chuyên gia hay chặn Reviewer. AI không đọc giấy tờ tùy thân (nhóm EV-01), chỉ chạy nội bộ và không lưu file hay nội dung file. |
| BR-E04 | Gate 1 phải do Người đánh giá được ủy quyền xác minh theo Eligibility Requirements và Business Rules hiện hành. |
| BR-E05 | NEED_MORE_INFORMATION phải gắn với giai đoạn hiện tại để hồ sơ bổ sung xong quay đúng bước xử lý; không dùng một trạng thái mơ hồ cho toàn bộ quy trình. |
| BR-E06 | NOT_ELIGIBLE chỉ được sử dụng khi có đủ căn cứ nhưng Chuyên gia không đáp ứng một hoặc nhiều Eligibility Requirements. |
| BR-E07 | Chỉ hồ sơ PASS Gate 1 mới được chuyển Gate 2. |
| BR-E08 | Số năm kinh nghiệm, từ khóa CV hoặc một chứng chỉ đơn lẻ không tự động chứng minh đạt C1–C5. |
| BR-E09 | Với từng C1–C5 phải lưu Assessment Result, Supporting Evidence, Assessment Note, Reviewer và thời điểm đánh giá. |
| BR-E10 | System Admin tại Final Approval chỉ thực hiện Governance Check; không đánh giá lại Eligibility/C1–C5 và không tự thay đổi quyết định chuyên môn của Authorized Reviewer. |
| BR-E11 | Điều kiện kinh nghiệm tối thiểu Thuế – Kế toán hiện hành là 05 năm theo Internal Eligibility Policy của Shared Hub; giá trị này phải được quản lý như tham số chính sách. |
| BR-E12 | Phê duyệt phải được quản lý theo quan hệ Expert–Service; kết quả PASS/FAIL hoặc APPROVED_FOR_SERVICE của một dịch vụ không mặc nhiên áp dụng cho dịch vụ khác. |
| BR-E13 | Đã gộp vào BR-M01 (giữ mã để truy vết). |
| BR-E14 | Mọi quyết định Gate 1, Gate 2 và Final Approval phải có Audit Trail tối thiểu gồm người thực hiện, quyết định, thời điểm và căn cứ/ghi chú phù hợp. |
| BR-E15 | Quyền nghiệp vụ của Chuyên gia tính theo trạng thái hồ sơ, không theo role hệ thống (duyệt không cấp role `EXPERT`; FE nhận biết chuyên gia qua `GET /api/v1/experts/me/context`; tài khoản khách và chuyên gia tách riêng, chuyên gia đã duyệt bị đưa khỏi khu vực khách — FE/src/features/expert-context/hooks/useApprovedExpert.ts:4-13, commit 262bd04a). Quy tắc duy nhất **Chuyên gia đang hoạt động**: có Expert-Service APPROVED_FOR_SERVICE cho dịch vụ đó và không bị tạm ngưng. Mọi thao tác của Chuyên gia (đặt giá, bật Nhận yêu cầu, nhận yêu cầu…) dùng chung quy tắc này; bị chặn thì báo đúng lý do (chưa được duyệt cuối, đang bị tạm ngưng…). Bị tạm ngưng thì giá đã đặt giữ nguyên nhưng không sửa được. |
| BR-E16 | Mỗi Chuyên gia có một Service Offering cho mỗi dịch vụ, gồm Giá (một giá chung cho dịch vụ Xác minh), nằm trong khung do System Admin cấu hình (mặc định 500.000–30.000.000 VND, bước 10.000 VND). Thời gian trả kết quả cố định 1 ngày làm việc do hệ thống áp dụng cho mọi Case (Expert không chọn, khách không thấy) (theo code `prod` e4143d48). |
| BR-E17 | Không có bước duyệt giá. Giá lưu là áp dụng ngay cho Review Request mới. Trước khi lưu, hệ thống hiển thị bằng tiền: khách trả, Chuyên gia thực nhận = Giá × (100 − P)% làm tròn xuống, nền tảng giữ; và Thực nhận cũ → mới. Giá mới chênh hơn ngưỡng cảnh báo (mặc định 50%) so với giá cũ thì cảnh báo đỏ, không chặn. |
| BR-E18 | Đổi giá không ảnh hưởng Review Case đã tạo; Case giữ Giá và P% đã chốt (BR-M35). Đổi khung giá có hiệu lực ngay, không báo trước: giá hiện tại nằm ngoài khung mới thì Chuyên gia bị tạm ẩn khỏi Marketplace ngay và thấy lý do "Chưa có giá hợp lệ"; hệ thống không tự sửa giá (theo code `prod` e4143d48). |
| BR-E19 | Đã gộp vào BR-M01 (giữ mã để truy vết). |
| BR-E20 | Mỗi lần Chuyên gia đổi Giá, và mỗi lần System Admin đổi cấu hình ảnh hưởng tiền hoặc hiển thị của Chuyên gia (phí nền tảng P%, khung giá, số ngày báo trước, ngưỡng cảnh báo đổi giá, khung Sức chứa), phải ghi nhật ký chỉ thêm gồm giá trị cũ, giá trị mới, người thực hiện, thời điểm và ngày hiệu lực; nhật ký không sửa/xóa được. Phí nền tảng P% khung 0–50%, tạo sẵn 40% (họp 11/11/2026); mọi thay đổi P và quy tắc theo dịch vụ có hiệu lực sau ít nhất N ngày (mặc định 7; khung giá đổi ngay, BR-E18), mỗi lúc chỉ một thay đổi đang chờ, Chuyên gia được báo trước. Dịch vụ chưa có P thì Chuyên gia chưa đặt được giá. |
| BR-E21 | Sau Gate 1 = NOT_ELIGIBLE, Application hiện tại phải được kết thúc và giữ nguyên Audit Trail. Expert chỉ được Reapply sau tối thiểu 30 ngày và khi có Material Change hoặc Supporting Evidence mới/cập nhật liên quan trực tiếp Eligibility Requirement đã không đạt. |
| BR-E22 | Sau Gate 2 = FAIL, Application/assessment hiện tại phải được kết thúc và giữ nguyên Audit Trail. Expert chỉ được Reapply cho Expert-Service tương ứng sau tối thiểu 90 ngày và phải có New/Updated Competency Evidence liên quan competency chưa đạt. |
| BR-E23 | Reapplication phải tạo Application mới/phiên bản hồ sơ mới và liên kết với Application trước đó; không được overwrite kết quả Gate 1/Gate 2, Assessment Note, Evidence, Reviewer hoặc timestamp lịch sử. |
| BR-E24 | Khi Reapply sau Gate 2 FAIL, Gate 1 PASS trước đó chỉ được reuse nếu Eligibility Requirements và Supporting Evidence liên quan vẫn còn hiệu lực tại thời điểm Reapplication; nếu không còn hiệu lực hoặc policy đã thay đổi theo cách làm phát sinh yêu cầu đánh giá lại, Gate 1 phải được thực hiện lại. |
| BR-E25 | Gate 2 approval/FAIL và Reapplication phải được quản lý theo Expert-Service. FAIL hoặc Reapplication của một Service không tự động làm mất APPROVED_FOR_SERVICE của Service khác, trừ khi có rule đình chỉ riêng. |
| BR-E26 | Reviewer Error, System Error hoặc Administrative Correction phải được xử lý bằng controlled Reassessment/Correction; đây không phải Reapplication và không áp dụng cooldown 30/90 ngày. |
| BR-E27 | Trong scope hiện tại, System Admin/Authorized Reviewer không được manual waive Reapplication Cooldown. Ngoại lệ do lỗi assessment/system phải đi qua Reassessment/Correction theo BR-E26. |
| BR-E28 | Khi kết thúc với NOT_ELIGIBLE hoặc FAIL, hệ thống phải tạo Reapplication Guidance tối thiểu gồm Decision Result, failed Eligibility Requirement/Competency, Decision At, Earliest Reapply At và loại Evidence/Material Change cần có để nộp lại. |
| BR-E29 | Các khoảng 30 ngày cho NOT_ELIGIBLE và 90 ngày cho Gate 2 FAIL là Policy Configuration và không được hard-code trong business logic. |
| BR-E30 | Gate 1 Eligibility được quản lý ở cấp Expert/Expert Eligibility Application; Gate 2 và Final Approval được quản lý trên Expert-Service Qualification. |
| BR-E31 | Đã gộp vào BR-E12 (giữ mã để truy vết). |
| BR-E32 | Authorized Reviewer, Final Approver và Dispute Resolver là Functional Actors được cấp permission phù hợp; không bắt buộc mỗi actor phải là một global RBAC Role riêng. |
| BR-E33 | Khi áp dụng kiểm soát hai lớp, reviewer_user_id của Gate 2 không được bằng approver_user_id của Final Approval trên cùng Expert-Service Qualification; mọi quyết định phải lưu actor và timestamp. |
| BR-E34 | Gate 2 đánh giá C1: Kiến thức Thuế TNDN phù hợp phạm vi dịch vụ; C2: Rà soát và hiệu chỉnh AI Draft; C3: Rà soát thông tin và bằng chứng; C4: Phân tích và áp dụng quy định Thuế TNDN; C5: Xét đoán nghề nghiệp và đưa ra kết luận xác minh. Định nghĩa và ánh xạ T1–T6 theo POL-EXP-02. |
| BR-E35 | Expert Profile + CV là đầu vào ban đầu để đối chiếu kinh nghiệm/nhiệm vụ với C1–C5; CV là thông tin tự khai, không mặc định là bằng chứng độc lập đã được xác minh. Chưa đủ căn cứ phải yêu cầu Supporting Evidence và tiếp tục cùng Expert-Service Qualification với NEED_MORE_INFORMATION. |
| BR-E36 | Một Supporting Evidence có thể hỗ trợ nhiều competency; phải lưu liên kết evidence và Assessment Result/Assessment Note riêng cho từng competency theo BR-E09. Không mặc nhiên suy ra tất cả C1–C5 đạt từ một evidence. |
| BR-E37 | MVP sử dụng Competency Review, không yêu cầu một hệ thống thi riêng. C1–C5 là tiêu chí nghiệp vụ của Shared Hub suy ra từ T1–T6; AI chỉ hỗ trợ trích xuất, gợi ý đối chiếu và flag gap, không quyết định kết quả. Gate 2 PASS vẫn phải qua Final Approval theo BR-E10 và BR-E33. |
| BR-E38 | Sàng lọc (Bước 3) không chặn hồ sơ: SUBMIT chuyển SUBMITTED ngay; mỗi lần nộp có một lượt sàng lọc. Kiểm tra theo quy tắc chạy lúc nộp, AI chạy nền. Reviewer phải xử lý hết Điểm cần kiểm tra đang có (Đã kiểm tra kèm lý do, hoặc Dùng làm yêu cầu bổ sung) trước khi kết luận Gate 1. Reviewer kết luận khi AI chưa xong thì lượt AI chuyển SKIPPED, kết quả về muộn bị bỏ; lịch sử ghi trạng thái AI lúc quyết định. |
| BR-E39 | Mỗi hồ sơ Gate 1 (Application) và Gate 2 (Expert-Service Qualification) chỉ có một người đánh giá tại một thời điểm; Reviewer phải nhận hồ sơ trước khi chấm và chỉ người đang giữ còn hạn mới kết luận được. NEED_MORE_INFORMATION giữ người đánh giá; kết luận cuối nhả hồ sơ. Hồ sơ Gate 2 vừa nộp được tự giao cho Reviewer đã kết luận ELIGIBLE ở Gate 1 như một lượt nhận thường, hết hạn giữ thì về hàng chờ chung (expert/Domain/Qualifications/ExpertServiceQualification.cs:177-205). Khi Expert nộp bổ sung, người đang giữ hồ sơ nhận thông báo (`ExpertApplicationSupplementedEvent`, common/Contracts/ExpertEvents.cs:150). Người giữ được trả về hàng chờ; System Admin được chuyển người chấm (bắt buộc lý do, người nhận không phải chủ hồ sơ). Mọi lần nhận, trả, chuyển được lưu lịch sử. |
| BR-E40 | Số vòng NEED_MORE_INFORMATION của mỗi hồ sơ Gate 1 và Gate 2 tối đa `expert.max_information_requests` (mặc định 2); Gate 2 được cộng thêm một vòng cho mỗi lần bị trả về ở Final Approval. Hết vòng thì Reviewer phải kết luận cuối. |
| BR-E41 | Khi danh mục có đúng một dịch vụ đang mở và Expert chưa có hồ sơ năng lực cho dịch vụ đó, Gate 1 ELIGIBLE tự tạo Expert-Service Qualification ở PREPARING trong cùng giao dịch; không thỏa thì bỏ qua và không ảnh hưởng quyết định Gate 1. Từ PREPARING, Expert chỉ Nộp được khi có ít nhất một minh chứng gắn với một năng lực. |
| BR-E42 | Final Approval chỉ có Duyệt hoặc Trả về (bắt buộc lý do); không có Từ chối và không có hủy duyệt (duyệt nhầm thì Tạm ngưng kèm lý do). Trả về đưa hồ sơ năng lực về đúng người đã chấm Gate 2 và không thông báo cho Chuyên gia. Hạn duyệt cuối `expert.final_approval_days` (mặc định 3 ngày) chỉ để cảnh báo; hệ thống không bao giờ tự duyệt khi quá hạn. |
| BR-E43 | Suốt Gate 2 và Final Approval, Chuyên gia thấy một trạng thái "Đang xét duyệt năng lực" kèm ngày dự kiến, không thấy lần trả về hay lý do nội bộ, và không sửa được hồ sơ năng lực/minh chứng của dịch vụ đó trừ khi được yêu cầu bổ sung. |
| BR-E44 | Chính sách chuyên gia được đọc theo giá trị hiện hành tại thời điểm xử lý (nhận/xét hồ sơ, tính hạn cảnh báo), không chốt toàn bộ chính sách khi nộp. Đổi cấu hình có thể ảnh hưởng hồ sơ đang xét và hạn hiển thị. Quyết định đã ra giữ số năm tối thiểu đã áp dụng và Earliest Reapply At đã lưu; không tự tính lại quyết định cũ (ExpertPolicyProvider.cs; DecideEligibility.cs; DecideCompetency.cs; QualificationDescriber.cs). |
| BR-E45 | Điểm vi phạm (đề xuất của thầy Thức 20/11/2026, PR #93): mỗi Review Case ghi tối đa một vi phạm cho Expert: bàn giao sau Delivery Deadline 1 điểm, dừng rà soát (EXPERT_WITHDREW) 2 điểm, DELIVERY_OVERDUE 3 điểm, khiếu nại được chấp thuận (`DISPUTE_UPHELD`) 2 điểm (expert/Domain/Profiles/ViolationRules.cs:15-23). Tính trên 90 ngày gần nhất. Từ 6 điểm: ẩn khỏi Marketplace, không nhận yêu cầu mới, tự hiện lại khi dưới 6. Tổng từ 9 điểm trở lên: **mỗi** vi phạm mới đều tạm ngưng mọi Expert-Service đang APPROVED_FOR_SERVICE (như BR-M54), kể cả khi đã được mở lại trước đó, Expert nhận email (expert/Application/Features/Violations/RecordViolation.cs:18-21,61-65); chỉ System Admin mở lại, bắt buộc lý do (expert/Domain/Qualifications/ExpertServiceQualification.cs:424-428). Vi phạm không đổi tỷ lệ quyết toán của Case. Điểm tính theo Expert, gộp mọi dịch vụ; mở lại sau tạm ngưng không phải đánh giá lại Gate 2. |
| BR-E46 | Miễn vi phạm do bất khả kháng: Expert xin một lần cho mỗi vi phạm, trong 2 ngày kể từ khi vi phạm, bắt buộc lý do, tối đa 5 tệp bằng chứng (PDF/JPEG/PNG, mỗi tệp tối đa 10 MB, lưu riêng tư); bằng chứng không bắt buộc (mất mạng diện rộng, sự cố nền tảng có thể không có giấy tờ; sự cố nền tảng thì System Admin tự đối chiếu log), nhưng mỗi vi phạm chỉ gửi đơn một lần và đơn thiếu căn cứ thì System Admin được từ chối; hộp thư vận hành nhận email. System Admin miễn (bắt buộc lý do) hoặc từ chối, và có thể miễn khi Expert không xin. Tối đa 2 vi phạm được miễn cho mỗi Expert trong 90 ngày; đã dùng hết thì đơn xin bị từ chối ngay khi gửi (VIOLATION_EXCUSE_LIMIT). Expert được thông báo trong ứng dụng khi bị ghi vi phạm. Vi phạm được miễn không tính điểm; tiền đã quyết toán không đổi. |

Nguồn định nghĩa và ánh xạ C1–C5: 00 mục 6 (Gate 2 – Đánh giá năng lực). C1–C5 là bộ năng lực nghiệp vụ của Shared Hub suy ra từ T1–T6, không phải danh sách tiêu chí do pháp luật quy định sẵn.

## 3. Flow 2 – Quy tắc Quản trị Tri thức & RAG

| Mã | Quy tắc nghiệp vụ |
|---|---|
| BR-K01 | Nguồn pháp lý chỉ được đưa vào quy trình tri thức từ nguồn được phép theo Source Policy hiện hành. |
| BR-K02 | Scheduled Crawl mặc định thực hiện theo chu kỳ chính sách (hằng tuần, thứ Hai 02:00, nguồn `vbpl` và `mof`; mặc định tắt `Enabled: false` — cronjob/appsettings.json:19-28); Manual Crawl chỉ kích hoạt cùng quy trình ingestion, không tạo một quy trình phê duyệt khác. |
| BR-K03 | Phiên bản nguồn trùng hoàn toàn (cùng SHA-256 của file, ingestion/Features/Documents/ImportCrawledDocument.cs:40-44) không tạo Knowledge Version mới; nội dung thay đổi phải tạo version mới và giữ lịch sử. |
| BR-K04 | Văn bản PENDING chỉ duyệt được khi ContentJson không rỗng và không chứa dấu PARSE_FAILED. Chưa có nội dung bóc tách: DOCUMENT_NOT_PARSED; nội dung mang dấu bóc tách lỗi: DOCUMENT_PARSE_FAILED. Cả hai giữ PENDING, không chuyển APPROVED/lập chỉ mục (KnowledgeDocumentService.ApproveAsync). |
| BR-K05 | Dữ liệu `PENDING` (Chờ rà soát) không được RAG truy xuất (ingestion/Constants/DocumentStatuses.cs:6). |
| BR-K06 | Approval Review phải đối chiếu dữ liệu chuẩn hóa với Source Document và kiểm tra tối thiểu cấu trúc, nội dung, metadata, thời gian hiệu lực và quan hệ văn bản. |
| BR-K07 | Chỉ Knowledge Admin được ra Approval Decision theo phân quyền hiện hành. |
| BR-K08 | Không có trạng thái REPROCESS_REQUIRED; Knowledge Admin dùng thao tác Xử lý lại cho tệp tải lên đang chờ rà soát (bắt buộc lý do), phiên bản giữ trạng thái chờ rà soát và quay lại hàng rà soát; văn bản crawler thu thập không xử lý lại được (`REPROCESS_UPLOAD_ONLY`), phiên bản không ở chờ rà soát bị từ chối (`DOCUMENT_NOT_PENDING`) (PR #136). |
| BR-K09 | REJECTED không được đưa vào RAG; giữ lý do và lịch sử. Xóa văn bản bắt buộc lý do tối đa 1.000 ký tự; đặt DELETED, giữ bản ghi/file, gỡ vector và ẩn qua query filter; hash vẫn được dùng kiểm tra trùng. Không có thao tác khôi phục DELETED trong API hiện tại (KnowledgeDocumentService.cs; KnowledgeDocumentController.cs). |
| BR-K10 | Chỉ APPROVED mới được phép chuyển sang Chunking. |
| BR-K11 | APPROVED chưa đồng nghĩa RAG-ready; chỉ dữ liệu INDEXED thành công mới được phép truy xuất. |
| BR-K12 | Mỗi chunk/vector phải duy trì khả năng truy vết về Source/Knowledge Version và cấu trúc pháp lý tương ứng. |
| BR-K13 | INDEX_FAILED phải retry theo System Policy; vượt ngưỡng retry phải giữ trạng thái lỗi, ghi nguyên nhân và thông báo actor có trách nhiệm. Hiện trạng: Knowledge Admin thử lại thủ công bằng nút trên giao diện, tối đa 3 lần (`KB_INDEX_MAX_RETRY`); hệ thống không tự thử lại (FE/src/features/knowledgeAdmin-review-approval/api/knowledgeApi.ts:260-277). |
| BR-K14 | Chỉ có APPROVE và REJECT. APPROVE lưu người duyệt, email, thời điểm, không có ghi chú (KnowledgeDocumentService.cs:47-50); REJECT bắt buộc lý do tối đa 1.000 ký tự (ingestion/Features/Documents/RejectDocument.cs:25-34). |
| BR-K16 | Đã có trên `origin/prod` `85d94511`: đổi trạng thái giữa `INDEXED`, `EXPIRED`, `REVOKED`, `ARCHIVED` bắt buộc lý do khi trạng thái thực sự thay đổi; cho phép mở lại về `INDEXED` và ghi lịch sử `metadata.reopen`. Xóa bắt buộc lý do, đặt `DELETED`, giữ bản ghi và file, gỡ vector, ẩn qua query filter; hash vẫn dùng kiểm tra trùng (KnowledgeDocumentService.cs; DocumentStatuses.cs; IngestionDbContext.cs). |
| BR-K15 | Manual Upload chỉ dành cho Knowledge Admin và chỉ là phương án dự phòng khi văn bản không cào được. File phải là PDF/DOCX tối đa 20 MB, là văn bản đã công bố trên nguồn được phép theo Source Policy (BR-K01); không nhận file từ trang thu phí hay tài liệu nội bộ. File trùng nội dung (cùng hash) chỉ được nhận một lần. Văn bản upload đi chung quy trình bóc tách và rà soát phê duyệt như văn bản cào về; không xác minh được nguồn công khai thì REJECTED. |

| Mã | Quy tắc nghiệp vụ bổ sung |
|---|---|
| BR-K17 | Knowledge Admin (KnowledgeManage) xem Collection AI tại /knowledge/collection, qua GET /api/v1/knowledge/documents/collection. Danh sách đọc vector thực tế từ Qdrant qua ai-service, gom theo knowledge_document_id, hiện số hiệu, tên văn bản, số chunk và trạng thái bản ghi tương ứng trong kho. Vector không khớp bản ghi hiện hành có status = null, nhãn Không có metadata và được xếp trước; không có liên kết mở chi tiết kho. Đây là màn đối soát chỉ đọc, không tự nhập/duyệt/xóa hoặc hợp thức hóa nguồn. Có vector không đồng nghĩa đủ điều kiện dùng làm căn cứ RAG; vẫn áp dụng BR-K05/K11 và quy tắc trạng thái/hiệu lực. AI/Qdrant không đáp ứng: AI_SERVICE_UNAVAILABLE, giới hạn chờ listing phía ingestion 30 giây; lỗi hiển thị tại màn collection (ListCollectionDocuments.cs; CollectionPanel.tsx). |

## 4. Flow 3 – Quy tắc AI Chatbot Tư vấn Thuế

> **Theo code.** Không có thực thể Chat Request: mỗi câu hỏi là một `ChatMessage` trong `Conversation`; kết quả là `AnswerStatus` của tin AI: `ANSWERED`, `NEED_CLARIFICATION`, `REJECTED` (ngoài phạm vi hoặc không đủ căn cứ), `INSUFFICIENT_INFORMATION` (workflow/Domain/Workspace/ChatMessage.cs:13-33). Ánh xạ tên cũ trong bảng dưới: Chat Request → câu hỏi (`ChatMessage`); ANSWER_READY → `ANSWERED`; OUT_OF_SCOPE (kết quả), NO_SUFFICIENT_GROUNDED_CONTEXT, INSUFFICIENT_BASIS → `REJECTED`; RAG_PROCESSING_ACCEPTED không có. Mặc định AI miễn phí; System Admin bật cờ tính phí và chỉnh giá, lượt miễn phí qua `/api/v1/admin/ai-billing` (workflow/Api/Controllers/AdminAiBillingController.cs:12-13). Khi bật: giữ trước Credit mỗi lần gửi, **chỉ trừ khi `ANSWERED`**, mọi kết quả khác và lỗi đều trả lại (workflow/Application/Features/AiChat/ChatTurnRunner.cs:142-187,231). Các BR-C về Credit dưới đây đã viết lại theo cách này.

| Mã | Quy tắc nghiệp vụ |
|---|---|
| BR-C01 | Mỗi câu hỏi là một `ChatMessage` trong một `Conversation`; các vòng làm rõ gắn về câu hỏi gốc. User xóa được một hoặc tất cả hội thoại (xóa hẳn, bản ghi tính phí AI vẫn giữ) (workflow/Api/Controllers/ChatController.cs:66-72,85-92). |
| BR-C02 | Tiếp nhận Chat Request không đồng nghĩa request đã thuộc phạm vi CIT hoặc đủ dữ kiện. |
| BR-C03 | Khi cờ tính phí bật, mỗi lần gửi tin phải giữ trước được Credit (hoặc một lượt miễn phí nếu bật) mới được gọi AI (ChatTurnRunner.cs:34-41). |
| BR-C04 | Credit giữ trước chưa phải đã tiêu thụ; chỉ bị trừ khi tin AI có `ANSWERED` (ChatTurnRunner.cs:142-160). |
| BR-C05 | Chỉ phân loại OUT_OF_SCOPE khi có đủ căn cứ xác định ngoài phạm vi CIT; chưa đủ thông tin phải NEED_CLARIFICATION. |
| BR-C06 | Khi thời gian ảnh hưởng quy định áp dụng, Relevant Tax Period/Date phải được xác định hoặc làm rõ trước kết luận CIT. |
| BR-C07 | RAG chỉ sử dụng Retrieval Units từ nguồn đã được phê duyệt, lập chỉ mục thành công và đủ điều kiện theo Flow 2. |
| BR-C08 | Retrieval phải đánh giá cả Relevance và Applicability; similarity không tự động chứng minh khả năng áp dụng pháp lý. |
| BR-C09 | Applicability phải xét Effective Period, Version Applicability và Retrieval Rules theo context. |
| BR-C10 | Không đủ Grounded Context thì AI không được tự tạo kết luận CIT chắc chắn dựa riêng trên kiến thức nội tại. |
| BR-C11 | Thiếu dữ kiện trọng yếu có thể bổ sung phải dùng Clarification Loop; sau bổ sung phải re-check scope và retrieval lại khi context thay đổi. |
| BR-C12 | Supporting Documents do User cung cấp chỉ là Case Context và không mặc nhiên trở thành Approved Knowledge. |
| BR-C13 | Kết luận CIT phải grounded trên nguồn đủ điều kiện; AI chỉ phân tích, tổng hợp và diễn giải trên Grounded Context. |
| BR-C14 | Căn cứ pháp lý sử dụng trong câu trả lời phải hỗ trợ Citation Traceability về Source Document, Version và Legal Structure. |
| BR-C15 | `ANSWERED` → trừ Credit đã giữ; `NEED_CLARIFICATION`, `REJECTED`, `INSUFFICIENT_INFORMATION` hoặc lỗi kỹ thuật → trả lại Credit đã giữ (lượt miễn phí cũng được trả lại) (ChatTurnRunner.cs:142-187,231; workflow/Application/Common/AiCreditChargeService.cs:182-184). |
| BR-C16 | Một câu hỏi chỉ bị trừ ở lượt cho ra câu trả lời; các vòng làm rõ không bị trừ. Không được trừ trùng do thử lại. Phải lưu Held Credit, Captured Credit, Released/Restored Credit, charging event, outcome, policy/rule và timestamp. |
| BR-C17 | Đã gộp vào BR-C22 và BR-C23 (giữ mã để truy vết). |
| BR-C18 | SYSTEM_ERROR phải phân biệt với NO_SUFFICIENT_GROUNDED_CONTEXT và INSUFFICIENT_BASIS. |
| BR-C19 | Settlement thất bại không làm thay đổi Processing Outcome và không kích hoạt lại AI/RAG; ghi SETTLEMENT_FAILED và retry/escalate theo policy. |
| BR-C20 | Không áp dụng: code không có mốc RAG_PROCESSING_ACCEPTED (giữ mã để truy vết). |
| BR-C21 | Đã gộp vào BR-C28 (giữ mã để truy vết). |
| BR-C22 | Mỗi Clarification Request có thời hạn phản hồi 24 giờ. Không phản hồi đúng hạn → CLOSED + outcome INSUFFICIENT_INFORMATION + closure_reason USER_DID_NOT_CLARIFY; AI không được tạo kết luận CIT chắc chắn. Credit giữ cho câu hỏi được trả lại. Đã có trên `prod` (PR #109). |
| BR-C23 | Một Chat Request được tối đa 2 Clarification Cycles. Sau vòng thứ hai vẫn thiếu dữ kiện trọng yếu → CLOSED + outcome INSUFFICIENT_INFORMATION + closure_reason CLARIFICATION_LIMIT_REACHED và phải tạo Missing Information Summary; AI không được tạo kết luận CIT chắc chắn. Đã có trên `prod` (PR #109). |
| BR-C24 | Sau khi Chat Request đóng do thiếu thông tin, User có thể khởi tạo Chat Request mới từ context phù hợp của request cũ; câu hỏi mới được giữ và trừ Credit như một câu hỏi thường. |
| BR-C25 | Lỗi AI/RAG khi đang xử lý → trả lại Credit đã giữ, không trừ (ChatTurnRunner.cs:231). |
| BR-C26 | Câu hỏi ngoài phạm vi hoặc không đủ căn cứ đều kết thúc là `REJECTED`; phạm vi lưu riêng (`IN_SCOPE`/`OUT_OF_SCOPE`/`AMBIGUOUS`) (ai-service/app/schemas/statuses.py:17-25). |
| BR-C27 | Mọi câu hỏi kết thúc không có câu trả lời (`REJECTED`, `USER_DID_NOT_CLARIFY`, `CLARIFICATION_LIMIT_REACHED`) đều trả lại Credit đã giữ. |
| BR-C28 | Mỗi câu hỏi tối đa 2 vòng làm rõ (workflow/Domain/Workspace/ChatMessage.cs:40); vòng làm rõ không bị trừ Credit (BR-C16). |
| BR-C29 | Đã gộp vào BR-C22 và BR-C27 (giữ mã để truy vết). |

## 5. Flow 4 – Quy tắc AI Workspace & Tạo bản nháp

| Mã | Quy tắc nghiệp vụ |
|---|---|
| BR-D01 | Chỉ Template Version = PUBLISHED (các trạng thái: DRAFT, PUBLISHED, DEPRECATED) mới được lựa chọn để khởi tạo Draft Workspace mới. Template Version có năm tính thuế; kỳ tính thuế của tài liệu soạn từ mẫu là 01/01 → 31/12 của năm đó (PR #122). Điều kiện mẫu đang hoạt động và thao tác tạm ngưng/kích hoạt: Chỉ chọn mẫu để tạo tài liệu mới khi Template.IsActive = true và có Template Version PUBLISHED. Knowledge Admin (KnowledgeManage) tạm ngưng/kích hoạt bằng POST /api/v1/admin/templates/{id}/deactivate hoặc /activate. Tạm ngưng ẩn mẫu khỏi danh sách khách, không đổi trạng thái phiên bản và không ảnh hưởng tài liệu đã tạo; admin vẫn xem/sửa được. Kích hoạt lại giữ bản PUBLISHED nếu đã có; nếu chưa từng có bản PUBLISHED thì phát hành phiên bản mới nhất cùng lúc kích hoạt (SetTemplateActive.cs; TemplateRepository.Published). |
| BR-D02 | Cấu trúc Form, trường bắt buộc/tùy chọn, kiểu dữ liệu và Input Requirements do Template Version xác định; AI không tự thay đổi yêu cầu bắt buộc. |
| BR-D03 | Working Input chưa được sử dụng làm dữ liệu chính thức để sinh AI Draft trước khi tạo Confirmed Input Snapshot. |
| BR-D04 | Confirmed Input Snapshot chỉ được tạo khi vượt qua Input Validation Rules bắt buộc; VALIDATION_FAILED không tạo Snapshot. |
| BR-D05 | Confirmed Input Snapshot Version là Immutable; thay đổi dữ liệu đã Confirm phải tạo Snapshot Version mới và Draft mới, không cập nhật Draft cũ. |
| BR-D06 | Đã gộp vào BR-D13 (giữ mã để truy vết). |
| BR-D07 | Snapshot Version mới không được làm thay đổi hồi tố Draft đã sinh từ version trước. |
| BR-D08 | Đối với case-specific/user-provided data, AI chỉ sử dụng dữ liệu trong Confirmed Input Snapshot làm dữ liệu chính thức; Chat History không tự động được đưa vào Draft. |
| BR-D09 | Khi phụ thuộc thời gian pháp lý, retrieval phải theo Relevant Tax Period/Date, Effective Period và Version Applicability; không mặc định quy định mới nhất. |
| BR-D10 | Chỉ nguồn đủ điều kiện theo Knowledge Governance Flow 2 mới được dùng làm Grounded Knowledge. |
| BR-D11 | AI không được tự tạo, suy đoán hoặc tự điền số liệu tài chính/case facts không có trong Snapshot. |
| BR-D12 | Không có Applicable Grounded Knowledge thì AI không được tự tạo căn cứ pháp lý; phải tạo Grounding Issue (mã MISSING_LEGAL_BASIS, FABRICATED_LEGAL_BASIS, UNGROUNDED_LEGAL_SECTION; PR #109). |
| BR-D13 | Mỗi AI Draft Version phải tham chiếu chính xác một Confirmed Input Snapshot Version và một Template Version đã dùng để sinh Draft, và truy vết tới Knowledge/Source Version + Citations thực tế. |
| BR-D14 | Draft phải qua Draft Validation & Readiness Assessment trước các hành động chịu kiểm soát Readiness. |
| BR-D15 | Readiness Assessment kiểm tra tối thiểu Completeness, Input Consistency, Citation Coverage/Traceability và Unresolved Issues. |
| BR-D16 | Readiness Result gồm READY, READY_WITH_WARNINGS, NOT_READY; kết quả này không phải Expert Approval/Human Verification. |
| BR-D17 | READY_WITH_WARNINGS phải hiển thị warning cho User trước hành động tiếp theo. Đã có trên `prod`: BE trả kết quả và danh sách vấn đề, giao diện hiện cảnh báo (PR #109, #118). |
| BR-D18 | Đã gộp vào BR-D05 (giữ mã để truy vết). |
| BR-D19 | Chuyển Flow 5 phải chuyển đúng AI Draft Version và các reference tương ứng; không mặc định lấy version mới nhất. |
| BR-D20 | Khi cờ tính phí bật, mỗi lần tạo được phiên bản bản nháp bị trừ giá bản nháp (mặc định 2.000 Credit), kể cả khi NOT_READY; tạo lỗi thì trả lại (workflow/Application/Features/Documents/GenerateDraft.cs:276-292,325). Xuất PDF/DOCX miễn phí (workflow/Api/Controllers/DocumentController.cs:262-271). |
| BR-D21 | Nếu hỗ trợ Regenerate, mỗi lần sinh lại từ cùng Snapshot phải tạo AI Draft Version mới và không ghi đè version trước. |
| BR-D22 | Template Version mới không tự động thay đổi Template Version của Workspace/Draft đã tồn tại. |
| BR-D23 | Draft NOT_READY có thể chuyển Expert Review nếu Blocking Issues thuộc phạm vi Human Verification có thể xử lý; nếu issue vi phạm điều kiện khởi tạo dịch vụ theo Service Rules thì phải xử lý trước. |

## 6. Flow 5 – Quy tắc Marketplace, Expert Review & Settlement

| Mã | Quy tắc nghiệp vụ |
|---|---|
| BR-M01 | Marketplace chỉ hiển thị Expert cho một dịch vụ khi đủ cả 7 điều kiện: Tài khoản đang hoạt động; là Chuyên gia đang hoạt động (BR-E15); Dịch vụ đang mở; Đã đặt giá hợp lệ (ít nhất một loại văn bản đang nhận với giá trong khung hiện hành, BR-M64); Đã đặt Sức chứa (1–20 Case thực hiện đồng thời); Đang bật Nhận yêu cầu; Dưới 6 điểm vi phạm trong 90 ngày (BR-E45). Expert hết chỗ trống (Sức chứa − số Case đang thực hiện = 0) vẫn hiển thị nhưng không nhận yêu cầu mới. Tính lúc khách tìm kiếm và kiểm tra lại lúc khách gửi yêu cầu; không lưu cờ "đã kích hoạt". Expert thấy đủ danh sách điều kiện còn thiếu, khách không thấy (03 mục 8.1). |
| BR-M02 | Mỗi Review Request thành công phải tạo Review Case riêng và duy trì định danh xuyên suốt booking, review, settlement và dispute. |
| BR-M03 | Chỗ chỉ được chiếm khi Expert ACCEPT (Expert bắt đầu rà soát) và được trả khi Case kết thúc. Yêu cầu đang chờ Expert nhận (PENDING_EXPERT_RESPONSE) không chiếm chỗ; vì vậy AWAITING_PAYMENT, CANCELLED_UNPAID, WITHDRAWN, EXPERT_DECLINED và EXPERT_TIMEOUT không có chỗ cần trả. Khi Expert nhận chỗ trống cuối cùng, các Case khác đang chờ Expert đó được đóng EXPERT_DECLINED (lý do EXPERT_FULL) và hoàn 100%. |
| BR-M04 | Thanh toán Case chỉ được thực hiện khi Case còn ở AWAITING_PAYMENT và trong hạn thanh toán, bằng chuyển khoản qua mã QR payOS đúng số tiền đã chốt (`POST /api/v1/review-cases/{id}/payment`); mỗi Case chỉ một khoản giữ tiền (workflow/Application/Features/ReviewCases/PayReview.cs:46; workflow/Application/Features/ReviewCases/CreateCasePayment.cs:8-14; billing/Application/Features/Escrows/HoldCaseEscrow.cs:10-13). |
| BR-M05 | Tại thời điểm tạo Review Request (REVIEW_REQUEST_CREATED), phiên bản tài liệu gửi rà soát (AI Draft Version cùng các tham chiếu, hoặc tệp khách tải lên, EXTERNAL_FILE) phải được khóa cho Case và là gói Expert xem khi quyết định ACCEPT; version mới phát sinh sau đó không tự động thay thế gói đang review. |
| BR-M06 | Review Package phải truy vết tối thiểu tới AI Draft Version, Confirmed Input Snapshot Version, Template Version, Citation/Source References và Supporting Documents liên quan. Truy vết Snapshot, Template Version, Citation chỉ áp dụng cho AI Draft; Case dùng tệp khách tải lên chỉ truy vết tới phiên bản EXTERNAL_FILE. |
| BR-M07 | User thanh toán 100% phí ngay sau khi gửi Review Request bằng chuyển khoản qua payOS (không dùng ví Credit); Case chỉ được gửi tới Expert (PENDING_EXPERT_RESPONSE) sau khi tiền đã chuyển vào Held Funds. Expert không thấy Case chưa thanh toán. |
| BR-M08 | Expert ACCEPT hợp lệ là bắt đầu rà soát (không có bước START riêng): hệ thống chuyển Case sang IN_REVIEW, ghi Review Started At = thời điểm ACCEPT và tính Delivery Due At = Review Started At + Delivery SLA Snapshot của Review Case. Delivery SLA tính theo ngày làm việc (không tính thứ Bảy, Chủ nhật, ngày lễ; họp 11/11/2026) và chỉ được điều chỉnh bởi các SLA Pause hợp lệ theo Policy. |
| BR-M09 | Expert Revision phải tạo version mới và không ghi đè AI Draft gốc. |
| BR-M10 | T6 phải lưu Professional Conclusion, Reviewer, Review Notes, Citations và Timestamp cần thiết cho Audit Trail. |
| BR-M11 | Information Request phải lưu nội dung cần bổ sung, người tạo, thời điểm gửi và deadline; phản hồi đúng hạn phải được gắn vào Case. |
| BR-M12 | Termination Reason phải tách khỏi Settlement Amount; refund/payout/platform fee do Termination/Refund Policy quyết định. |
| BR-M13 | VERIFIED gắn với Verified Version bất biến (chưa triển khai, chờ nhóm quyết định); CANNOT_VERIFY không tạo Verified Version nhưng phải có Professional Review Summary và lý do không xác minh được. |
| BR-M14 | User thanh toán cho Professional Review Service; CANNOT_VERIFY vẫn có thể là hoàn tất dịch vụ hợp lệ nếu Expert đã hoàn thành nghĩa vụ. |
| BR-M15 | ACCEPT (COMPLETED) và hết hạn nghiệm thu (AUTO_CONFIRMED) quyết toán theo các tỷ lệ đã chốt; REPORT_ISSUE phải chuyển DISPUTED và giữ nguyên khoản tiền tới khi có quyết định hoặc User rút khiếu nại. |
| BR-M16 | Mọi Dispute do System Admin có quyền Dispute Resolve quyết định: chấp thuận (tỷ lệ quyết định 50%; hoàn User max(50%, tỷ lệ hoàn trễ), nền tảng giữ phần còn lại, Expert 0) hoặc bác bỏ (quyết toán như ACCEPT, giữ hoàn trễ nếu có) (03 mục 9.3); không nhập tỷ lệ khác. Chuyển cấp tranh chấp chuyên môn (PROFESSIONAL_JUDGMENT) tới Chuyên gia độc lập chưa triển khai, chờ nhóm quyết định. |
| BR-M17 | Một khoản thanh toán chỉ có một Final Settlement Outcome; retry không được refund/payout/fee trùng. Khoản hoàn cho User là lệnh `USER_REFUND` trong hàng chờ chi trả, nhân viên chuyển khoản tay tới tài khoản ngân hàng đã duyệt của User (`OwnerKind = CLIENT`), chuyển được ngay; phần của Expert là lệnh `EXPERT_PAYOUT`, chờ 7 ngày kể từ quyết toán rồi nhân viên có 2 ngày làm việc để chuyển (billing/Application/Features/Escrows/RefundEscrow.cs:9-42; billing/Domain/PayoutTransaction.cs:58-71,144). |
| BR-M18 | Mọi settlement phải lưu Review Case ID, Settlement Type, Reason/Outcome, Gross Amount, Refund Amount, Expert Payout, Platform Fee, các tỷ lệ đã chốt vào Case được dùng để tính, Settled At và transaction reference phù hợp. |
| BR-M19 | Các tỷ lệ payout/refund/platform fee là Internal Marketplace Policy có thể cấu hình; không phải mặc định pháp luật và không hard-code trong workflow. |
| BR-M20 | CANCELLED_UNPAID không áp dụng Settlement Matrix vì chưa có Held Funds; hệ thống chỉ hủy Case. |
| BR-M21 | Đã gộp vào BR-M35 (giữ mã để truy vết). |
| BR-M22 | Payment của Review Case phải sử dụng Quoted Amount đã khóa cho Case; không tự động lấy giá mới nhất của Chuyên gia tại thời điểm thanh toán. |
| BR-M23 | Khi payment hợp lệ chuyển Case sang PENDING_EXPERT_RESPONSE, hệ thống phải xác lập và lưu Expert Response Deadline = thời điểm thanh toán + Expert Response SLA (`review.expert_response_sla_hours`, hiện hành 1 ngày làm việc theo họp 11/11/2026). |
| BR-M24 | PENDING_EXPERT_RESPONSE không giữ chỗ. Khi Expert ACCEPT, hệ thống phải kiểm tra lại Expert còn chỗ trống (Sức chứa − số Case đang thực hiện); còn thì chiếm chỗ và chuyển IN_REVIEW. Khi một ACCEPT dùng hết chỗ trống, các Case khác đang chờ Expert đó được đóng EXPERT_DECLINED (lý do EXPERT_FULL) và hoàn 100%. |
| BR-M25 | Nếu Expert không ACCEPT hoặc DECLINE trước Expert Response Deadline (1 ngày làm việc kể từ lúc thanh toán), hệ thống chuyển Review Case sang EXPERT_TIMEOUT, ghi nhận hạn phản hồi, thời điểm đóng và lý do phục vụ Audit Trail, và hoàn User 100% (Expert 0%, nền tảng 0%). Expert được nhắc 3 giờ trước hạn. |
| BR-M26 | EXPERT_DECLINED và EXPERT_TIMEOUT phải được phân biệt trong trạng thái Review Case; EXPERT_DECLINED ghi rõ lý do (Expert từ chối, EXPERT_FULL, SERVICE_SUSPENDED hoặc EXPERT_WITHDREW khi Expert dừng rà soát sau khi nhận, BR-M57). Cả hai hoàn User 100% vì User đã thanh toán. Review Case đã đóng không được đổi Expert để tái sử dụng; User phải tạo Review Request mới nếu muốn chọn Expert khác. |
| BR-M27 | Thời gian trả kết quả (Delivery SLA) cố định 1 ngày làm việc cho mọi Case, do hệ thống áp dụng; Expert không chọn và không đổi được. Đồng hồ chạy từ lúc Expert nhận yêu cầu (theo code `prod` e4143d48). |
| BR-M28 | Đã gộp vào BR-M35 (giữ mã để truy vết). |
| BR-M29 | Đã gộp vào BR-M08 (giữ mã để truy vết). |
| BR-M30 | Chỉ Formal Information Request hợp lệ tại T4 mới được PAUSE Delivery SLA. Formal Information Request phải là hành động có cấu trúc, liên quan trực tiếp đến dữ liệu/evidence cần cho T1–T6; chat/message thông thường không được làm dừng SLA. |
| BR-M31 | Khi Formal Information Request được tạo, hệ thống phải ghi SLA Pause Started At. Khi User gửi Information Response hợp lệ, phải ghi Pause Ended At, RESUME SLA và điều chỉnh Delivery Due At đúng bằng Actual Valid Pause Duration; không cộng mặc định toàn bộ User Information Response Window vào deadline. |
| BR-M32 | Đã gộp vào BR-M31 (giữ mã để truy vết). |
| BR-M33 | Nếu User không phản hồi Formal Information Request trước hạn phản hồi (Quy tắc User không phản hồi chốt vào Case, 1–3 ngày làm việc, cài sẵn 3), Case chuyển TERMINATED với termination_reason = USER_NON_RESPONSE và quyết toán ngay: không hoàn cho User; Expert nhận 60%, nền tảng 40% (họp 11/11/2026). Không có Dispute Window cho quyết định này; Delivery Deadline không tiếp tục cho Case đã terminated. |
| BR-M34 | Review Case phải lưu tối thiểu Delivery SLA Snapshot, Review Started At, Delivery Due At và các mốc SLA Pause/Resume hoặc tổng Valid Pause Duration để bảo đảm Audit Trail. |
| BR-M35 | Khi tạo Review Request, hệ thống phải ghi thẳng vào Review Case: Price Snapshot/Quoted Amount đã hiển thị cho User, phí nền tảng P%, Quy tắc bàn giao trễ, Quy tắc User không phản hồi, mã dịch vụ và bản ghi giá; không lưu mã Pricing/Service/Policy Version (BR-M53). Yêu cầu mang theo Giá khách đã thấy; khác giá hiện hành thì không tạo Case, không thu tiền và báo khách. Thay đổi giá hoặc quy tắc sau đó không hồi tố Case. |
| BR-M36 | User được rút yêu cầu (Withdraw) trước khi Expert chấp nhận: tại AWAITING_PAYMENT → CANCELLED_UNPAID, không phát sinh giao dịch; tại PENDING_EXPERT_RESPONSE → WITHDRAWN, hoàn 100% và thông báo Expert. Sau khi Expert chấp nhận, User không rút hay hủy được Case. |
| BR-M37 | Đã gộp vào BR-M36 (giữ mã để truy vết; bước PAYMENT_CONFIRMED chờ START đã bỏ theo thứ tự thanh toán mới 24/10/2026). |
| BR-M38 | Tại AWAITING_ACCEPTANCE, User không được dùng CANCEL; phản đối kết quả/nghĩa vụ dịch vụ phải dùng REPORT_ISSUE. Tại DISPUTED, User chỉ được rút khiếu nại (Case → COMPLETED). |
| BR-M39 | Bàn giao trễ xử lý theo Quy tắc bàn giao trễ chốt vào Case, không dùng cờ OVERDUE: bàn giao trễ → hoàn User L% lấy từ phần của nền tảng, Expert vẫn nhận phần của mình (PR #91); quá Delivery Deadline cộng số giờ tối đa mà chưa bàn giao → Case DELIVERY_OVERDUE (trạng thái kết thúc), hoàn 100% (đề xuất của thầy Thức 20/11/2026, PR #94). Khung giờ trễ (số giờ khấu trừ, số giờ trễ tối đa) chỉ đếm giờ thuộc ngày làm việc: mỗi ngày làm việc tính đủ 24 giờ, bỏ trọn thứ Bảy, Chủ nhật, ngày lễ (PR #125). |
| BR-M40 | Số giờ khấu trừ, tỷ lệ hoàn L% và số giờ trễ tối đa là cấu hình theo từng dịch vụ do System Admin đặt cùng Phí nền tảng (thay đổi báo trước N ngày); Dev không được hard-code. Hệ thống từ chối lưu khi L ngoài 0–100, số giờ trễ tối đa nhỏ hơn số giờ khấu trừ hoặc lớn hơn 720, số ngày làm việc phản hồi của Quy tắc User không phản hồi ngoài 1–3, hoặc U + E > 100 (03 mục 12). Không có ràng buộc P + L ≤ 100: L > P thì phần nền tảng về 0 và Expert gánh phần vượt, không ra số âm (theo code `prod` e4143d48). |
| BR-M41 | Đã gộp vào BR-M30 (giữ mã để truy vết). |
| BR-M42 | Formal Information Request tối đa 2 lần mỗi Case, mỗi lần User có tối đa 3 ngày làm việc phản hồi (System Admin không cấu hình vượt mức này); vì vậy tổng thời gian tạm dừng không vượt quá 6 ngày làm việc, không cần bộ đếm riêng. Expert không được tự thay đổi giới hạn. Đạt giới hạn mà vẫn thiếu thông tin thì Expert phải kết luận trên dữ liệu hiện có (VERIFIED hoặc CANNOT_VERIFY), không tạo thêm Formal IR. |
| BR-M43 | User không khiếu nại quyết định TERMINATED với USER_NON_RESPONSE; Case được quyết toán ngay (BR-M33). Để User không bỏ lỡ thời hạn, mỗi Formal IR được gửi kèm email cho User. User muốn tiếp tục thì tạo Review Request mới. |
| BR-M44 | Tiền Case đến sau hạn thanh toán (Case đã CANCELLED_UNPAID hoặc quá hạn): Case không mở lại; khoản tiền được đưa vào hàng chờ hoàn (`USER_REFUND`) để nhân viên chuyển trả, kể cả khi User đã đóng trang (Billing báo `CaseFeePaidEvent` cho Workflow). Đã triển khai trên `origin/prod` `85d94511` (commit `098cc5e8` đã gộp). |
| BR-M45 | payOS báo kết quả nhiều lần cho cùng một giao dịch thì chỉ ghi nhận một lần; mỗi Case chỉ một khoản giữ tiền (billing/Application/Common/TopupCrediting.cs:43-60). |
| BR-M46 | Giao dịch payOS (nạp ví hoặc phí Case) có số tiền khác đơn đã tạo bị từ chối với `PAYMENT_AMOUNT_MISMATCH`, không cộng ví, không giữ tiền (billing/Application/Common/ITopupCrediting.cs:10). CHƯA XÁC MINH: chưa có quy trình đối soát cho khoản tiền này. |
| BR-M47 | Payment Transaction lifecycle phải được quản lý tách khỏi Review Case lifecycle; Review Case status không được dùng thay cho trạng thái payment/refund/settlement. |
| BR-M48 | Chỉ User của Review Case kết thúc ở COMPLETED, AUTO_CONFIRMED hoặc RESOLVED mới được đánh giá Expert của Case đó, một lần, từ 1 đến 5 sao kèm nhận xét tùy chọn; đánh giá không sửa được và được cộng vào rating trung bình trên Marketplace. Rating là tín hiệu chất lượng dịch vụ; không thay Gate 2, không thay đổi Review Result và không dùng tỷ lệ VERIFIED làm chỉ số chất lượng. |
| BR-M49 | Case TERMINATED với USER_NON_RESPONSE được quyết toán ngay khi chuyển trạng thái, không chờ Dispute Window. |
| BR-M50 | Trạng thái kết thúc của Review Case gồm COMPLETED, AUTO_CONFIRMED, RESOLVED, TERMINATED, DELIVERY_OVERDUE, CANCELLED_UNPAID, WITHDRAWN, EXPERT_DECLINED và EXPERT_TIMEOUT. Không có cờ OVERDUE. Trạng thái kết thúc không được mở lại. |
| BR-M51 | Hạn thanh toán của Case (hiện hành 15 phút, workflow/Domain/Review/ReviewCase.cs:11) tính từ lúc tạo Case; quá hạn chưa thanh toán → CANCELLED_UNPAID. Mã thanh toán payOS hết hạn đúng hạn thanh toán của Case, không quá 15 phút kể từ lúc tạo mã (Đã triển khai trên `origin/prod` `85d94511` (commit `098cc5e8` đã gộp).). Hệ thống thông báo cho Expert khi Case đã thanh toán và nhắc Expert trước khi hết hạn phản hồi, trong ứng dụng và qua email liên hệ trên hồ sơ Expert nếu có (PR #129). |
| BR-M52 | Giao trễ trong số giờ khấu trừ: khi quyết toán hoàn User L% (cài sẵn 20%), lấy từ phần của nền tảng: nền tảng giữ max(P − L, 0)%, Expert nhận phần còn lại, tức (100 − P)% khi L ≤ P (đề xuất của thầy Thức 20/11/2026, PR #94). Với P = 40%, L = 20%: User 20%, nền tảng 20%, Expert 60%. Trễ quá số giờ khấu trừ nhưng chưa tới số giờ trễ tối đa: hoàn User 100%. Mức cài sẵn đặt hai số giờ bằng nhau (24 / 24) nên bậc 100% này không xảy ra (`ReviewCase.Deliver`, theo code `prod` e4143d48). |
| BR-M53 | Giá, P%, Quy tắc bàn giao trễ và Quy tắc User không phản hồi được chốt trực tiếp vào Case khi User gửi Review Request, cùng mã dịch vụ và bản ghi giá; System Admin đổi luật sau đó chỉ áp dụng cho Case gửi sau. |
| BR-M54 | Khi System Admin tạm ngưng một dịch vụ của Expert: Case PENDING_EXPERT_RESPONSE của dịch vụ đó được đóng EXPERT_DECLINED (lý do SERVICE_SUSPENDED) và hoàn 100% ngay; Case AWAITING_PAYMENT bị từ chối thanh toán vì Expert không còn đạt Marketplace Eligible, rồi tự đóng CANCELLED_UNPAID. Case đã IN_REVIEW trở đi tiếp tục bình thường. |
| BR-M55 | User được khiếu nại (REPORT_ISSUE) một lần khi Case ở AWAITING_ACCEPTANCE (trong 1 ngày làm việc), với một trong ba mã lý do DELIVERABLE_INCOMPLETE, OBLIGATION_NOT_MET, PROFESSIONAL_JUDGMENT và mô tả bắt buộc (không có mã cho bàn giao trễ vì BR-M52 đã tự hoàn); khiếu nại dừng đếm tự xác nhận. Expert gửi được một bản giải trình. System Admin chấp thuận (tỷ lệ quyết định 50%; hoàn User max(50%, tỷ lệ hoàn trễ), nền tảng giữ phần còn lại, Expert 0) hoặc bác bỏ (quyết toán như ACCEPT, giữ hoàn trễ) (9.3), trong 2 ngày làm việc (gia hạn một lần thêm 2 ngày làm việc tính từ hạn cũ (nút Gia hạn quyết định), bắt buộc lý do tối thiểu 10 ký tự; hệ thống lưu người gia hạn, thời điểm và lý do; được gia hạn cả khi đã quá hạn (khi đó hạn mới có thể vẫn nằm trong quá khứ); User và Expert nhận thông báo trong ứng dụng kèm hạn mới; hạn giải trình không mở lại (PR #125); quá hạn thì hộp thư vận hành nhận email nhắc mỗi 24 giờ cho tới khi có quyết định, ở lần nhắc đầu của mỗi hạn User và Expert nhận thông báo trong ứng dụng rằng quyết định đang chậm, tiền vẫn được giữ; theo code `prod` daef6df0); User rút khiếu nại trước quyết định thì Case → COMPLETED và quyết toán như ACCEPT, kể cả khoản hoàn trễ (9.3). System Admin xem lại được khiếu nại đã đóng, kèm kết quả và ghi chú quyết định. |
| BR-M56 | Ngoài tranh chấp, User chỉ tải thêm tệp khi Case AWAITING_USER_INFORMATION (Expert đang yêu cầu bổ sung); User không tải thêm ở IN_REVIEW hoặc AWAITING_ACCEPTANCE. Expert tải được ở IN_REVIEW, AWAITING_USER_INFORMATION và AWAITING_ACCEPTANCE. Khi DISPUTED, cả hai bên chỉ tải được trong hạn nộp bằng chứng; quá hạn trả DISPUTE_EVIDENCE_CLOSED. Trạng thái không cho tải trả ATTACHMENTS_CLOSED (ReviewCase.Attachments.cs). Quy tắc này không thay điều kiện chọn tài liệu đầu vào lúc tạo Case. Tệp đính kèm trong Chat, kết quả rà soát, khi User trả lời yêu cầu bổ sung (PR #97; tệp này thuộc nhóm bằng chứng của User nếu sau đó có khiếu nại) và bằng chứng khi tranh chấp (BR-M59): PDF, JPEG, PNG, WebP hoặc Word .docx, tối đa 50 MB mỗi tệp và 10 tệp mỗi bên (User, Expert) trong một Case; vượt giới hạn bị từ chối (ATTACHMENT_LIMIT); định dạng xác định theo nội dung tệp; tệp trùng tên và dung lượng với tệp đã có trong Case bị từ chối (ATTACHMENT_DUPLICATE); Người tải được thu hồi tệp của chính mình: Expert bất cứ lúc nào trước khi bàn giao, các trường hợp khác trong 15 phút sau khi tải; không thu hồi khi tranh chấp hay Case đã đóng (ATTACHMENT_NOT_REMOVABLE); lưu trên kho lưu trữ đối tượng của nền tảng. |
| BR-M57 | Expert được dừng rà soát Case đã nhận khi Case ở IN_REVIEW hoặc AWAITING_USER_INFORMATION, bắt buộc lý do: Case → EXPERT_DECLINED (lý do EXPERT_WITHDREW), hoàn User 100% (Expert 0%, nền tảng 0%), trả chỗ, thông báo User trong ứng dụng và qua email. Đã bàn giao (AWAITING_ACCEPTANCE trở đi) thì không dừng được. |
| BR-M58 | Xin gia hạn bàn giao (đề xuất của thầy Thức 20/11/2026, PR #93): Expert xin một lần mỗi Case khi Case ở IN_REVIEW và chưa quá Delivery Deadline, 1–2 ngày làm việc, bắt buộc lý do. Chỉ khi User đồng ý trước Delivery Deadline thì Delivery Deadline cộng thêm số ngày làm việc đó (khung giờ trễ, mốc DELIVERY_OVERDUE và việc tính vi phạm trễ theo hạn mới); User từ chối hoặc không trả lời thì hạn giữ nguyên. |
| BR-M59 | Giải trình và bằng chứng khi tranh chấp (theo code `prod` 66aa7272, PR #96): Expert có 1 ngày làm việc kể từ lúc mở khiếu nại để gửi một bản giải trình; còn 3 giờ mà chưa gửi thì được nhắc trong ứng dụng; hết hạn thì không gửi được nữa. System Admin chỉ quyết định được khi đã có giải trình hoặc đã hết hạn giải trình. Trong khi DISPUTED, User và Expert nộp thêm tệp bằng chứng tới hạn giải trình (1 ngày làm việc kể từ lúc mở khiếu nại); nếu System Admin gia hạn thì tới hạn quyết định mới; quá hạn thì từ chối (DISPUTE_EVIDENCE_CLOSED; PR #126). Tệp theo cùng quy định tệp đính kèm, tối đa 10 tệp mỗi bên trong một Case; trên trang Case, bằng chứng nộp từ lúc mở khiếu nại hiện trong khung khiếu nại, tách theo bên gửi; System Admin thấy thêm dấu tệp nộp khi tranh chấp. |
| BR-M60 | Hiển thị tiền cho từng bên (theo code `prod` daef6df0): trên trang Case và biên nhận quyết toán, User chỉ thấy số tiền mình được hoàn (khi giao trễ, không bàn giao, không trả lời yêu cầu bổ sung, nghiệm thu, khiếu nại được chấp thuận) và số đã thanh toán; Expert chỉ thấy số tiền mình thực nhận (bình thường, giao trễ, User không trả lời). Không bên nào thấy %, phí nền tảng hay phần tiền của bên kia. Trước khi gửi Review Request, User thấy số tiền được hoàn trong từng trường hợp, tính từ đúng giá và quy tắc sẽ chốt vào Case. Màn đặt giá của Expert (BR-E17, 03 mục 8.2) vẫn hiện P% và Thực nhận. |
| BR-M61 | Loại văn bản (mẫu) chỉ mở cho khách đặt chuyên gia khi System Admin đã gán ít nhất một lĩnh vực chuyên gia (trang Hồ sơ kèm theo). Loại văn bản thuộc các lĩnh vực đã gán; chuyên gia có ít nhất một trong các lĩnh vực đó thì nhận được (sửa 17/12/2026, trước là phải đủ mọi lĩnh vực): không có lĩnh vực nào thì BE trả `EXPERT_FIELD_MISSING`, chưa gán thì `DOCUMENT_TYPE_NOT_OPEN`; trang đặt lịch chỉ hiện loại đã mở mà chuyên gia có lĩnh vực phù hợp. Mẫu mới phát hành mặc định chưa mở. Đổi lĩnh vực chỉ áp dụng cho yêu cầu gửi sau đó. Cách làm theo các nền tảng cần chứng chỉ (Zocdoc, JustAnswer): xác nhận trước khi cho đặt. |
| BR-M62 | Sắp xếp Đề xuất ưu tiên Chuyên gia quen: khi khách đã chọn loại văn bản, đi từ bản nháp hoặc tìm kiếm, Expert còn nhận việc mà khách từng hoàn tất Case (COMPLETED/AUTO_CONFIRMED, không chấm dưới 4 ★) đứng đầu, nhiều Case hơn đứng trước. Chỉ dựa trên Case của chính khách; không áp dụng cho khách chưa đăng nhập và danh sách chưa lọc (giữ vị trí cho Chuyên gia mới). Công khai ở ô giải thích cạnh ô sắp xếp và `/terms` (POL-MKT-01 8.1). |
| BR-M63 | Phạm vi một Case: **1 văn bản của 1 kỳ tính thuế**, hạn 1 ngày làm việc cho mọi loại văn bản (giữ quyết định họp 11/11/2026). Hệ thống không đếm được khối lượng trong file, nên khối lượng do khách mô tả trong phiếu yêu cầu; Expert đọc phiếu trước khi nhận và được từ chối không bị điểm vi phạm. Xem lại bản đã sửa sau khi có kết quả là Case mới, phí mới; khách được báo trước khi trả tiền (ô giải thích "Điều gì xảy ra tiếp theo" ở trang gửi yêu cầu). Nhận rồi mới thấy vượt phạm vi thì hiện chỉ có rút lui (2 điểm): giới hạn MVP, xem U27 file 07. |
| BR-M64 | (sửa 17/12/2026) **Giá chỉ đặt theo loại văn bản, không có giá mặc định.** Trong từng dịch vụ, Expert nhận một loại văn bản bằng cách đặt giá cho loại đó (bắt buộc, cùng khung giá của System Admin) và có thể tắt. Loại chưa đặt giá thì không nhận; loại admin mở sau này Expert phải tự đặt giá mới nhận. Loại thiếu lĩnh vực (BR-M61) không nhận được. Loại chưa đặt giá, bị tắt hoặc có giá nằm ngoài khung mới thì khách không đặt được (`DOCUMENT_TYPE_NOT_TAKEN`) và Sàn ẩn Expert khi lọc theo loại đó; giá của loại được chốt vào Case. Loại đầu tiên được đặt giá sẽ mở Service Offering của dịch vụ; giá thấp nhất trong các loại đang nhận là giá "từ" của dịch vụ (dùng trong thông báo phí nền tảng, danh sách admin). Đổi lựa chọn chỉ áp dụng cho yêu cầu mới; mỗi lần đổi giá hoặc bật/tắt được ghi vào lịch sử chỉ thêm, không sửa (như BR-E20), hiện ở trang Phí dịch vụ kèm số tiền Expert thực nhận. Hiển thị cho khách (BLNTD 2023 Đ21.1.a: giá phải chính xác, đầy đủ): chưa chọn loại thì Sàn và hồ sơ hiện **khoảng giá thấp nhất – cao nhất** trên các loại Expert nhận được (loại đang mở, Expert có lĩnh vực, đã đặt giá); lọc Phí tối đa và sắp Giá thấp nhất so mức thấp nhất; Expert không nhận loại nào đang mở thì không hiện; hồ sơ có bảng giá theo loại; khách chưa đăng nhập không đọc được danh mục loại nên khoảng giá tính trên mọi loại Expert đã đặt giá. Đã chọn loại thì hiện đúng giá loại đó. Khi đặt, mã loại không tồn tại hoặc bỏ trống loại thì bị từ chối (`DOSSIER_INVALID`). |

## 7. Quy tắc nền tảng xuyên suốt (BR-G)

| Mã | Quy tắc nghiệp vụ |
|---|---|
| BR-G01 | Expert trong MVP là chuyên gia Thuế – Kế toán độc lập, không phải nhân viên nội bộ; Thuế TNDN là lĩnh vực chuyên môn của dịch vụ, không phải toàn bộ danh tính nghề nghiệp. |
| BR-G02 | 1 Review Request = 1 Expert. MVP chưa có gửi song song nhiều Expert, ý kiến thứ hai hay tự ghép Expert. Mỗi tài liệu chỉ có một Case đang mở (AWAITING_PAYMENT, PENDING_EXPERT_RESPONSE, IN_REVIEW, AWAITING_USER_INFORMATION, AWAITING_ACCEPTANCE, DISPUTED), bất kể phiên bản hay Expert; muốn gửi lại (phiên bản khác hoặc Expert khác) thì chờ Case đó kết thúc hoặc rút yêu cầu cũ (REVIEW_CASE_ALREADY_OPEN; PR #128). |
| BR-G03 | Thanh toán, hoàn tiền, quyết toán và payout phải giữ lịch sử; hoàn tiền tạo giao dịch hoàn liên kết với thanh toán gốc, không ghi đè hay xóa giao dịch để che Audit Trail. |
| BR-G04 | MVP không có RAG riêng của Expert (Expert Private RAG); AI chỉ dùng kho tri thức dùng chung do Shared Hub quản trị. Tài liệu Expert hoặc User tải lên không tự đi vào kho tri thức. |

### 7.1 Ánh xạ mã cũ BR-01–BR-18 (file 00 trước 03/11/2026)

File 00 trước đây có bộ mã riêng BR-01–BR-18. Bộ mã này đã bỏ; bảng dưới cho biết mỗi mã cũ nay thuộc quy tắc nào.

| Mã cũ | Nội dung tóm tắt | Nay thuộc |
|---|---|---|
| BR-01 | Expert là chuyên gia độc lập; Thuế TNDN là lĩnh vực chuyên môn | BR-G01 |
| BR-02 | ≥ 5 năm kinh nghiệm là chính sách Shared Hub, không tự PASS Gate 2 | BR-E11, BR-E08 |
| BR-03 | Gate 1 = điều kiện, Gate 2 = năng lực; Reviewer quyết định, System Admin duyệt cuối, AI không duyệt | BR-E03, BR-E04, BR-E10, BR-E37 |
| BR-04 | CV là thông tin tự khai; yêu cầu bằng chứng khi cần | BR-E35 |
| BR-05 | Hội thoại không phải dữ liệu đã xác nhận | BR-D08, BR-C12 |
| BR-06 | AI sinh tài liệu từ dữ liệu đã xác nhận + Template Version + RAG; thiếu căn cứ không giả vờ chắc chắn | BR-D11, BR-D12, BR-D13 |
| BR-07 | 1 Request = 1 Expert; thanh toán ngay khi gửi; ACCEPT là bắt đầu rà soát | BR-G02, BR-M07, BR-M08 |
| BR-08 | User trả 100% cho Shared Hub, không trả trực tiếp Expert | BR-M07 |
| BR-09 | Hoa hồng P% theo dịch vụ, chốt vào Case | BR-E20, BR-M53 |
| BR-10 | Case khóa phiên bản tài liệu và ghi thẳng các điều kiện dịch vụ | BR-M05, BR-M35, BR-M53 |
| BR-11 | User không phản hồi → `TERMINATED`, không phải `CANNOT_VERIFY` | BR-M33 |
| BR-12 | Expert Revision không ghi đè bản AI, không sửa dữ liệu đã xác nhận | BR-M09 |
| BR-13 | `CANNOT_VERIFY` vẫn là dịch vụ hoàn thành, không tự hoàn tiền | BR-M14 |
| BR-14 | Verified Version bất biến, phiên bản mới không kế thừa | BR-M13 |
| BR-15 | Đổi Expert phải tạo Request mới | BR-M26 |
| BR-16 | Đánh giá sau `COMPLETED`/`AUTO_CONFIRMED`/`RESOLVED` | BR-M48 |
| BR-17 | Giao dịch tiền giữ lịch sử, không ghi đè/xóa | BR-G03, BR-M17, BR-M18 |
| BR-18 | Không có Expert Private RAG | BR-G04 |

## Lịch sử thay đổi

| Ngày | Người sửa | Thay đổi |
|---|---|---|
| 17/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Thêm BR-M63 (phạm vi 1 văn bản/1 kỳ, 1 ngày) và BR-M64 (Expert bật/tắt và đặt giá theo loại văn bản).; BR-M64 thêm cách hiển thị khoảng giá và chặn đặt không có loại; sau đó bỏ giá mặc định, giá chỉ đặt theo loại văn bản. |
| 17/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Thêm BR-M62: ưu tiên Chuyên gia quen khi đã chọn loại văn bản hoặc tìm kiếm. |
| 17/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Thêm BR-M61: gán loại văn bản với lĩnh vực chuyên gia, loại chưa gán chưa mở cho khách (theo GVHD chấp nhận file xác nhận 4 mẫu thuế TNDN). |
| 06/12/2026 | Codex (theo yêu cầu người dùng) | Đồng bộ prod 827d0b31: quyền tải tệp theo vai trò/trạng thái; bật/tắt mẫu; chặn duyệt khi chưa bóc tách; Collection AI; giao diện hoàn/chi trả; cập nhật và thêm kịch bản, chưa chạy thực nghiệm. |
| 05/12/2026 | Codex (theo yêu cầu cập nhật theo code) | Đồng bộ origin/prod 85d94511: thanh toán/hoàn riêng Case, chính sách hồ sơ theo thời điểm xử lý, đủ nhánh hoàn trễ, vòng đời tri thức, AI billing, cấu hình và test case; không xác nhận triển khai thực tế. |
| 30/10/2026 | Phạm Lê Hoàng Phúc | Nhóm BR-E và BR-M01, BR-M27, BR-M35 sửa theo các kế hoạch Flow 1 trong `docs/plans/`. |
| 01/11/2026 | Phạm Lê Hoàng Phúc | Các BR-M về giữ chỗ và thứ tự thanh toán mới (BR-M03, M04, M07, M08, M20, M23–M26, M36, M37, M44, M46, M50, M51, M53, M54). |
| 01/11/2026 | Phạm Lê Hoàng Phúc | Thanh toán Review Case chốt theo code: trả từ ví Credit (nạp ví qua payOS), hoàn tiền về ví. |
| 01/11/2026 | Huỳnh Quang Trí | Bản Trí gửi: Flow 5 và quy tắc liên quan sửa theo hệ thống đã triển khai; tên trạng thái theo code (`EXPERT_DECLINED`, `EXPERT_TIMEOUT`, `DELIVERY_OVERDUE`, `AUTO_CONFIRMED`). Bản 2: thêm `WITHDRAWN`, giới hạn 72 giờ cho mỗi lần hỏi thêm thay cho bộ đếm 144 giờ, email nhắc tranh chấp quá hạn. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Chuẩn hóa định dạng chung; BR-M05, BR-M18, BR-M23, BR-M35 bỏ Policy/Service Version theo Phụ lục B.1 của Trí; BR-M13 ghi rõ Verified Version chưa triển khai; nguồn C1–C5 trỏ về 00 mục 6. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Thêm mục 7: quy tắc nền tảng BR-G01–BR-G04 (chuyển từ 00) và bảng ánh xạ mã cũ BR-01–BR-18; 02 là danh mục quy tắc duy nhất. |
| 03/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Đối chiếu với code nhánh feature/review-case: BR-M40 thêm ràng buộc khi lưu quy tắc; BR-M55 rút khiếu nại quyết toán như ACCEPT, có khấu trừ trễ. |
| 03/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Quyết định nhóm: BR-M55 bỏ SLA_BREACH, quyết định tranh chấp giữ khấu trừ trễ; BR-M26 thêm EXPERT_WITHDREW; thêm BR-M57 Expert dừng rà soát. |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Sửa theo họp với thầy Thức 11/11/2026 (00 mục 3a): phạm vi kỳ 2026 theo Thông tư 89; P mặc định 40%; thời hạn theo ngày làm việc; nghiệm thu 1 ngày làm việc; hoàn 50% một mức; User không phản hồi không được hoàn. |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Nhóm chốt: dùng AI miễn phí, không trừ Credit; User chỉ trả tiền khi thuê chuyên gia. Các quy tắc tính Credit cho AI không áp dụng. |
| 17/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | BR-E20: P tạo sẵn 20% → 40% cho khớp 00, 01, 03 (họp 11/11/2026). |
| 18/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | BR-M33: bỏ khấu trừ thuế TNCN khi chi trả cho Expert. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Cảnh báo Credit của AI: AI miễn phí mặc định; khi bật cờ tính phí AI thì trừ ví Credit dùng chung với phí chuyên gia (03 mục 6.0). |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | BR-M16: tranh chấp chỉ chấp thuận (hoàn 50%) hoặc bác bỏ, khớp 03 mục 9.3. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bỏ 10 lượt AI miễn phí khi bật cờ tính phí AI (nhóm chốt 19/11/2026): trừ Credit ngay từ lần đầu. |
| 20/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | BR-M56: tệp đính kèm tối đa 10 MB → 50 MB mỗi tệp, khớp hệ thống (`ReviewAttachment.MaxBytes`). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | BR-M39, BR-M52: bàn giao trễ hoàn User từ phần của nền tảng, Expert vẫn nhận phần của mình (quy tắc 20/11/2026, PR #91). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | BR-M39, BR-M52: theo đề xuất của thầy Thức 20/11/2026, PR #94, L = 20% (User 20 / nền tảng 20 / Expert 60), DELIVERY_OVERDUE hoàn 100%. |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | BR-M01 thêm điều kiện điểm vi phạm; thêm BR-E45, BR-E46 (điểm vi phạm, miễn vi phạm) và BR-M58 (xin gia hạn bàn giao) (đề xuất của thầy Thức 20/11/2026, PR #93). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | BR-E16, E18, E20, E45, E46, BR-M27, M33, M35, M40, M42, M52, M53, M55: theo code `prod` e4143d48 (Trí đối chiếu): bỏ P + L ≤ 100; ghi bậc hoàn 100% giữa giờ khấu trừ và giờ tối đa; User bổ sung 1–3 ngày làm việc; Thời gian trả kết quả cố định; khung giá đổi ngay. |
| 22/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | BR-M56 mở rộng cho bằng chứng khi tranh chấp; thêm BR-M59 giải trình và bằng chứng khi tranh chấp (theo code `prod` 66aa7272, PR #96). |
| 23/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 23/11, theo code `prod` daef6df0: BR-M55 quá hạn quyết định nhắc mỗi 24 giờ và báo hai bên; BR-M56 thêm tệp khi trả lời yêu cầu bổ sung (PR #97); thêm BR-M60 hiển thị tiền cho từng bên. |
| 25/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 24/11 và PR #109, theo code `prod` 0b66dddf: BR-C22, C23, D12, D17 ghi hiện trạng; BR-M05, M06 tệp khách tải lên (PR #103); BR-M55, M56, M59 (PR #108). |
| 25/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo code `prod` 073e6afa: BR-D17 giao diện hiện Readiness (PR #118); BR-M56 thu hồi tệp tải nhầm; BR-E46 hết lượt miễn thì từ chối ngay, báo Expert khi bị ghi vi phạm (PR #119, #120). |
| 26/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 26/11, theo code `prod` ac8d93a1 (PR #125–#129): BR-G02 mỗi tài liệu một Case đang mở (PR #128); BR-M51 email nhắc Expert (PR #129); BR-M56, M59 tối đa 10 tệp mỗi bên. |
| 26/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 26/11 (phần còn lại), theo code `prod` ac8d93a1: BR-M39 khung giờ trễ (PR #125); BR-M55 gia hạn có lý do; BR-M59 hạn nộp bằng chứng (PR #126); BR-K08, K13, K14 hiện trạng; BR-D01 PUBLISHED và năm tính thuế (PR #122). |
| 27/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 27/11, theo code `prod` dc4e6ac5: BR-K08 hiện trạng thao tác Xử lý lại (PR #136). |
| 04/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Bản `-Tri`: đối chiếu code `prod` 5f645134, theo mục **Thay đổi ngày 04/12/2026**. |
| 05/12/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Gộp bản `-Tri` của Huỳnh Quang Trí (04/12/2026) vào bản chuẩn; bỏ dấu đánh dấu chỗ sửa và ghi chú đầu file của bản `-Tri`. |

## Thay đổi ngày 04/12/2026

Bản trước: Drive 27/11/2026 (theo code `prod` dc4e6ac5). Bản này: đối chiếu code `prod` 5f645134.

| # | Mã | Cũ → Mới | Căn cứ |
|---|---|---|---|
| 1 | BR-E02 | Thêm `CORPORATE_INCOME_TAX`, `EXPERIENCE_BELOW_MINIMUM`, giới hạn nộp bổ sung | ApplicationRules.cs:29,100-107; SubmitApplication.cs:53-57 |
| 2 | BR-E15 | Thêm: duyệt không cấp role; tách tài khoản khách và chuyên gia | Nhóm chốt 04/12; commit 262bd04a |
| 3 | BR-E39 | Thêm tự giao Gate 2 cho Reviewer Gate 1; thông báo khi nộp bổ sung | ExpertServiceQualification.cs:177-205; ExpertEvents.cs:150 |
| 4 | BR-E45 | Thêm `DISPUTE_UPHELD` 2 điểm; "Lần đầu đạt 9" → mỗi vi phạm mới khi ≥ 9; mở lại bắt buộc lý do | ViolationRules.cs:15-23; RecordViolation.cs:18-21,61-65 |
| 5 | BR-K02–K05, K08, K09, K13, K14 | Chu kỳ tuần + nguồn mof; trùng theo SHA-256; PARSE_FAILED là dấu; PENDING_REVIEW → `PENDING`; bỏ REPROCESS_REQUIRED; có nút thử lại; duyệt không ghi chú; xóa mềm (chờ code) | cronjob/appsettings.json:19-28; KnowledgeDocumentService.cs |
| 6 | BR-K16 (mới) | EXPIRED/REVOKED, sửa metadata; ngừng sử dụng bắt buộc lý do (chờ code) | KnowledgeDocumentController.cs:56-76 |
| 7 | Flow 3 (ghi chú, BR-C01, C03, C04, C15, C16, C20, C22, C24–C28) | Thiết kế cũ Chat Request / Capture tại RAG_PROCESSING_ACCEPTED → `ChatMessage` + chỉ trừ khi `ANSWERED` | ChatMessage.cs:13-33; ChatTurnRunner.cs:142-187 |
| 8 | BR-D20 | Phí tạo nháp tính cả NOT_READY; xuất miễn phí | GenerateDraft.cs:276-292 |
| 9 | BR-M04, M07, M17, M44, M45, M46, M51 | Ví Credit → chuyển khoản payOS từng Case; hoàn tiền và chi trả chuyển khoản tay; tiền đến sau hạn được hoàn (chờ merge) | CreateCasePayment.cs; RefundEscrow.cs; PayoutTransaction.cs:58-71 |
