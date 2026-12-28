> **Căn cứ hiện hành:** đối chiếu mã nguồn `origin/prod` tại commit `827d0b31` (06/12/2026), kế tiếp baseline `85d94511` ngày 05/12/2026. Cập nhật theo yêu cầu người dùng; mô tả code, chưa xác nhận cấu hình/dữ liệu server hoặc kết quả chạy thực nghiệm. Giá trị đã chốt vào Case giữ nguyên. Phần lịch sử và thay đổi ngày cũ chỉ để truy vết.

# 03 · Chính sách & bảng quyết định (Business Policies & Decision Tables)

> **Dự án:** Shared Hub – Thuế thu nhập doanh nghiệp (CIT/TNDN)
>
> **Sửa lần cuối:** 10/12/2026 · Huỳnh Quang Trí (Claude hỗ trợ) · Chi tiết và tác giả các lần trước xem Lịch sử thay đổi.
>
> **Bộ tài liệu:** 00 Tổng quan · 01 Luồng nghiệp vụ · 02 Quy tắc nghiệp vụ · 03 Chính sách & bảng quyết định · 04 Mô hình trạng thái · 05 Kịch bản kiểm thử
>
> **Bản gốc:** thư mục [01-business trên Google Drive](https://drive.google.com/drive/folders/1ORAdjc1vXkX3af9__xsOoTIeMCT_JdTD). Sửa nghiệp vụ trực tiếp trên 6 file này; code, diagram và SRS phải theo đúng các file này. Google Doc Shared-Hub-AI-FinanceTax_VN là bản cũ (15/10/2026), không dùng làm căn cứ.

## 1. Phạm vi và nguyên tắc

Tài liệu này tập trung các quyết định có tính chính sách/cấu hình để lập trình viên không phải tìm giá trị rải rác trong Business Flow. Mỗi chính sách được quản lý theo Mã chính sách (Policy ID) và có lịch sử thay đổi (giá trị cũ → mới, người sửa, ngày hiệu lực). Review Case không lưu mã Policy Version; các giá trị áp dụng được ghi thẳng vào Case khi tạo (13.1).

Lưu ý: Phí nền tảng P%, các tỷ lệ hoàn và các thời hạn (giờ hoặc ngày làm việc) dưới đây là chính sách nội bộ hiện hành của mô hình Shared Hub đã được dùng trong Business Flow; không được hiểu là tỷ lệ hoặc thời hạn mặc định do pháp luật quy định.

## 2. Danh mục nhóm chính sách

| Mã nhóm | Tên chính sách | Flow áp dụng |
|---|---|---|
| POL-EXP | Chính sách điều kiện & phê duyệt Chuyên gia (Expert Eligibility & Approval Policy) | Flow 1 |
| POL-KNW | Chính sách quản trị tri thức (Knowledge Governance Policy) | Flow 2 |
| POL-AI | Chính sách phạm vi, grounding & citation AI (AI Scope, Grounding & Citation Policy) | Flow 3 |
| POL-CRD | Chính sách Credit & tính phí (Credit & Charging Policy); ví Credit chỉ cho phí AI, AI miễn phí mặc định, cờ tính phí AI | Flow 3, 4 |
| POL-TPL | Chính sách quản trị Template (Template Governance Policy) | Flow 4 |
| POL-DRF | Chính sách Draft & Readiness (Draft & Readiness Policy) | Flow 4 |
| POL-MKT | Chính sách Marketplace, Giá dịch vụ & Booking (Marketplace, Service Pricing & Booking Policy); điểm vi phạm của Chuyên gia (POL-MKT-04, mục 8.6) | Flow 1, Flow 5 |
| POL-REV | Chính sách Expert Review (Expert Review Policy) | Flow 5 |
| POL-SET | Chính sách Settlement & Refund (Settlement & Refund Policy) | Flow 5 |
| POL-DSP | Chính sách giải quyết tranh chấp (Dispute Resolution Policy) | Flow 5 |
| POL-AUD | Chính sách Audit & Version Retention | Flow 1–5 |
| POL-EXP-REAPP | Chính sách nộp lại & đánh giá lại (Reapplication & Reassessment Policy) | Flow 1 |
| POL-GOV | Chốt giá trị vào Case & quản trị Actor (Value Binding & Actor Governance) | Flow 1, Flow 5 |
| POL-REV-CRIT | Delivery, Cancellation & Formal Information Request | Flow 5 |
| POL-PAY | Chính sách ngoại lệ thanh toán (Payment Exception Policy) | Flow 5 |

## 3. POL-EXP – Chính sách điều kiện & phê duyệt Chuyên gia

### 3.1 POL-EXP-01 – Điều kiện tham gia

| Tiêu chí | Quyết định chính sách hiện hành | Kết quả khi chưa đủ căn cứ/không đạt |
|---|---|---|
| EV-01 – Năng lực pháp lý/điều kiện cư trú khi áp dụng | Đánh giá theo khung áp dụng và evidence bắt buộc. | NEED_MORE_INFORMATION / NOT_ELIGIBLE |
| EV-02 – Năng lực/chứng chỉ chuyên môn về thuế | Không chỉ tin CV; phải có evidence phù hợp. | NEED_MORE_INFORMATION / NOT_ELIGIBLE |
| EV-03 – Cập nhật kiến thức chuyên môn | Áp dụng khi khung quy định yêu cầu. Khi khung không yêu cầu, Reviewer chấm **Không áp dụng (NOT_APPLICABLE)** kèm lý do; kết quả này tính như Đạt và không gửi cho Expert như một vấn đề. | NEED_MORE_INFORMATION / NOT_ELIGIBLE |
| EV-04 – Đạo đức nghề nghiệp | Phải đáp ứng chuẩn/nghĩa vụ áp dụng. Chứng minh bằng cam kết đã đồng ý khi nộp (Reviewer thấy nguyên văn và thời điểm đồng ý). | NOT_ELIGIBLE khi có đủ căn cứ không đạt |
| EV-05 – Bảo mật thông tin | Phải đáp ứng nghĩa vụ bảo mật trong phạm vi dịch vụ. Chứng minh bằng cùng cam kết với EV-04 (`PROFESSIONAL_CONDUCT`, gồm cả điều khoản không kéo khách của nền tảng ra giao dịch bên ngoài). EV-04 và EV-05 mặc định Đạt theo cam kết đã đồng ý ở bản nộp mới nhất, lịch sử ghi "Đạt theo cam kết đã đồng ý khi nộp hồ sơ"; Reviewer có căn cứ trái cam kết thì chọn Cần bổ sung hoặc Không đạt, bắt buộc ghi lý do. | NOT_ELIGIBLE khi có đủ căn cứ không đạt |
| EV-06 – Kinh nghiệm Thuế – Kế toán | Tối thiểu 05 năm (giá trị mặc định; System Admin cấu hình trên hệ thống, mỗi quyết định lưu số năm tối thiểu đã áp dụng). | NOT_ELIGIBLE khi dưới ngưỡng |

### 3.2 POL-EXP-02 – Quyết định Gate 2

#### 3.2.1 Định nghĩa năng lực và ánh xạ nhiệm vụ

Định nghĩa nhiệm vụ T1–T6, năng lực C1–C5 và ánh xạ giữa hai bộ: xem 00 mục 5–6 (nguồn duy nhất). T4 và T5 phát sinh khi cần, không bắt buộc ở mọi Case; việc ánh xạ năng lực không biến các nhánh này thành bước bắt buộc.

#### 3.2.2 Căn cứ và phương thức đánh giá

- Gate 2 chỉ thực hiện sau Gate 1 PASS và đánh giá theo từng Expert-Service Qualification, phù hợp phạm vi dịch vụ.

- Đầu vào ban đầu là Expert Profile + CV; Authorized Reviewer đối chiếu kinh nghiệm và nhiệm vụ đã khai báo với từng C1–C5. CV là thông tin tự khai, không mặc định là bằng chứng độc lập đã được xác minh.

- Khi chưa đủ căn cứ, yêu cầu Supporting Evidence và tiếp tục cùng hồ sơ với NEED_MORE_INFORMATION. Một evidence có thể hỗ trợ nhiều competency; mỗi liên kết phải có nhận định đánh giá riêng.

- Với từng competency, lưu Assessment Result, Supporting Evidence, Assessment Note, Reviewer, timestamp và tham chiếu phiên bản tiêu chí/policy áp dụng để truy vết.

- MVP dùng Competency Review, không yêu cầu một hệ thống thi riêng. Số năm kinh nghiệm, keyword CV hoặc một chứng chỉ đơn lẻ không tự động chứng minh đạt C1–C5.

- AI chỉ parse/extract, gợi ý đối chiếu và flag gap. Authorized Reviewer ra quyết định Gate 2; System Admin thực hiện Final Approval/Governance Check theo POL-GOV, không tự đánh giá lại chuyên môn. Gate 2 PASS không trực tiếp tạo APPROVED_FOR_SERVICE.

Phạm vi đã xác định: File nguồn cung cấp định nghĩa C1–C5, ánh xạ nhiệm vụ và phương thức đánh giá hồ sơ. File chưa cung cấp thang điểm, trọng số, ngưỡng đạt hoặc rubric/bằng chứng tối thiểu cụ thể cho từng năng lực. Các chi tiết này còn cần chốt và quản lý theo phiên bản Competency Assessment Criteria; không tự suy ra một công thức chấm điểm hoặc ngưỡng PASS từ bảng định nghĩa.

#### 3.2.3 Bảng quyết định

| Điều kiện | Outcome |
|---|---|
| Đủ evidence và đáp ứng Competency Decision Rules C1–C5 | PASS |
| Chưa đủ căn cứ cho một hoặc nhiều competency | NEED_MORE_INFORMATION |
| Có đủ căn cứ nhưng không đáp ứng Competency Decision Rules | FAIL |

Reapplication đã chốt: Gate 1 NOT_ELIGIBLE → tối thiểu 30 ngày + Material Change/Supporting Evidence mới; Gate 2 FAIL → tối thiểu 90 ngày + New/Updated Competency Evidence; NEED_MORE_INFORMATION tiếp tục cùng hồ sơ.

### 3.3 POL-EXP-REAPP – Nộp lại & đánh giá lại (Reapplication & Reassessment)

Mục tiêu: kiểm soát việc Expert nộp lại sau kết quả không đạt, tránh assessment lặp lại không có thay đổi, đồng thời cho phép Expert quay lại khi điều kiện hoặc bằng chứng thực sự thay đổi. NEED_MORE_INFORMATION được tiếp tục trong cùng Application và không thuộc Reapplication Policy.

| Kết quả trước | Earliest Reapply | Điều kiện | Xử lý hồ sơ | Ghi chú |
|---|---|---|---|---|
| NEED_MORE_INFORMATION | Không áp dụng cooldown | Bổ sung/làm rõ Supporting Evidence được yêu cầu | Tiếp tục cùng Application/Assessment | Không phải Reapplication. |
| Gate 1 – NOT_ELIGIBLE | Sau tối thiểu 30 ngày | Có Material Change hoặc Supporting Evidence mới/cập nhật liên quan trực tiếp failed Eligibility Requirement | Tạo Application mới; giữ nguyên hồ sơ cũ | 30 ngày là mức tối thiểu và giá trị mặc định; System Admin chỉ được tăng (tối đa 365 ngày). |
| Gate 2 – FAIL | Sau tối thiểu 90 ngày | Có New/Updated Competency Evidence liên quan competency chưa đạt | Tạo Application mới cho Expert-Service tương ứng | 90 ngày là mức tối thiểu và giá trị mặc định; System Admin chỉ được tăng (tối đa 365 ngày). |
| Reviewer/System/Administrative Error | Không áp dụng cooldown | Có căn cứ xác định cần correction/reassessment | Controlled Reassessment/Correction | Không được giả lập thành Reapplication để né rule. |

Reuse Gate 1: Khi Expert Reapply sau Gate 2 FAIL, Gate 1 PASS trước đó chỉ được reuse nếu Eligibility Requirements và Supporting Evidence liên quan vẫn còn hiệu lực tại thời điểm nộp lại. Nếu không, Gate 1 phải được đánh giá lại. Reapplication và competency decision được quản lý theo Expert-Service; kết quả của một Service không tự động thay đổi approval của Service khác.

No Manual Waiver: Trong scope hiện tại, không cho phép System Admin hoặc Authorized Reviewer miễn thủ công cooldown 30/90 ngày. Trường hợp kết quả trước sai do Reviewer/System/Administrative Error phải đi qua Reassessment/Correction có Audit Trail.

Cách hệ thống xác định Material Change (Gate 1): kiểm tra lúc Expert bấm Nộp Application mới, cho từng tiêu chí đã FAIL ở Application trước. EV-01 đến EV-05 đạt khi thông tin khai báo khác bản chụp lần nộp cuối của Application trước, hoặc có file/link mới trong nhóm minh chứng của tiêu chí đó; EV-06 chỉ đạt khi số năm kinh nghiệm khai báo thay đổi. Thiếu thì từ chối nộp (MATERIAL_CHANGE_REQUIRED), hồ sơ vẫn DRAFT và Expert thấy tiêu chí cần cập nhật. Application trước không có bản chụp (nộp trước khi có bản chụp) thì coi như có thay đổi.

Tham số cấu hình: số năm kinh nghiệm tối thiểu, số ngày chờ sau NOT_ELIGIBLE và sau Gate 2 FAIL là giá trị mặc định; System Admin sửa trên màn "Chính sách chuyên gia", có hiệu lực ngay cho các quyết định sau, mỗi lần sửa ghi lý do và lưu lịch sử (giá trị cũ → mới, người sửa, thời điểm). Quyết định đã ra giữ nguyên giá trị lúc quyết định (Earliest Reapply At đã tính, số năm tối thiểu đã áp dụng).

Reapplication Guidance: Khi NOT_ELIGIBLE hoặc FAIL, hệ thống phải hiển thị/lưu tối thiểu Decision Result, failed requirement/competency, Decision At, Earliest Reapply At và Evidence/Material Change cần có trước khi nộp lại.

### 3.4 Giới hạn MVP – Gate 2 (01 Flow 1 Bước 5, chốt 2026-10-22)

Khi danh mục chỉ có một dịch vụ, Gate 1 ELIGIBLE tự mở hồ sơ năng lực ở trạng thái Chuẩn bị (PREPARING) cho dịch vụ đó; Expert gắn minh chứng theo từng năng lực C1–C5 (kèm mô tả ngắn) rồi Nộp. Các phần sau **ngoài phạm vi MVP**:

| # | Nội dung | Vì sao để sau |
|---|---|---|
| X1 | Nhận định riêng cho từng file được chọn làm căn cứ | Mỗi năng lực có một ghi chú chung và danh sách file căn cứ; cần thêm cột DB |
| X2 | Lưu phiên bản tiêu chí C1–C5 đã áp dụng | C1–C5 chưa từng đổi; thêm khi có phiên bản thứ hai |
| X4 | Gate 1 "còn hiệu lực" khi đăng ký dịch vụ (BR-E24) | Chưa định nghĩa thời hạn hiệu lực |
| X5 | Mô tả phạm vi dịch vụ cho Reviewer | Chỉ có một dịch vụ; cần khi có dịch vụ thứ hai |
| X6 | AI hỗ trợ Gate 2 | Sau Bước 3 (AI screening) |
| X7 | Đánh giá lại khi Reviewer/hệ thống sai (BR-E26) | Như Gate 1 |

### 3.5 Quy định vận hành – Nhận hồ sơ xét duyệt (Gate 1, Gate 2)

Tài liệu nghiệp vụ không quy định phân công reviewer (chỉ BR-E04, BR-E32, BR-E33); đây là quy định vận hành do nhóm chốt (2026-10-22):

- Mỗi hồ sơ (Gate 1 Application, Gate 2 Expert-Service Qualification) **một người đánh giá tại một thời điểm**. Người đánh giá **nhận** hồ sơ trước khi chấm; người khác chỉ xem. Hai người nhận cùng lúc thì chỉ một người thành công.
- Chỉ người đang giữ còn hạn mới kết luận được (lỗi `REVIEW_NOT_CLAIMED`).
- Cần bổ sung **giữ** người đánh giá; Expert nộp bổ sung thì hồ sơ về lại đúng người đó và tính lại hạn. Kết luận cuối (ELIGIBLE / NOT_ELIGIBLE / PENDING_FINAL_APPROVAL / FAIL) **nhả** hồ sơ. System Admin trả về ở bước duyệt cuối thì hồ sơ năng lực về lại đúng người đã chấm Gate 2.
- Hạn giữ = `expert.review_claim_hours` (mặc định 72 giờ). Quá hạn tính khi đọc: hồ sơ hiện "Chưa ai nhận" và người khác nhận được. Thời gian chờ Expert bổ sung không tính.
- Người giữ tự **trả về hàng chờ**; System Admin **chuyển người chấm** (bắt buộc lý do; người nhận không được là chủ hồ sơ). Mọi lần nhận, trả, chuyển (kể cả nhận sau khi người trước quá hạn) được lưu lịch sử.
- Hồ sơ Gate 2 vừa nộp được tự giao cho Reviewer đã kết luận ELIGIBLE ở Gate 1, tính như một lượt nhận thường; hết hạn giữ thì về hàng chờ chung (expert/Domain/Qualifications/ExpertServiceQualification.cs:177-205). Khi Expert nộp bổ sung, người đang giữ nhận thông báo (`ExpertApplicationSupplementedEvent`). Bước duyệt cuối của System Admin chưa dùng nhận hồ sơ.
- Số vòng Cần bổ sung mỗi hồ sơ tối đa `expert.max_information_requests` (mặc định 2), áp dụng cả Gate 1 và Gate 2; Gate 2 được thêm một vòng cho mỗi lần bị trả về ở bước duyệt cuối. Hết vòng thì Reviewer phải kết luận cuối. Hồ sơ chờ chấm quá `expert.review_sla_days` được tô màu trong hàng chờ (chỉ cảnh báo).

### 3.6 Quy định vận hành – Sàng lọc hồ sơ (01 Flow 1 Bước 3, chốt 2026-10-21)

- Sàng lọc không chặn hồ sơ và không có trạng thái hồ sơ riêng: SUBMIT chuyển SUBMITTED ngay. Mỗi lần nộp có một lượt sàng lọc (RUNNING / COMPLETED / FAILED / SKIPPED).
- Các điều kiện có thể **chặn** lúc bấm Nộp: tài khoản đã xác thực, đủ thông tin bắt buộc và lĩnh vực CORPORATE_INCOME_TAX, số năm kinh nghiệm đạt MinYearsExperience (mặc định 5, nếu thiếu: EXPERIENCE_BELOW_MINIMUM), cùng các yêu cầu sau: đủ minh chứng + cam kết bắt buộc (BR-E02) và Material Change khi nộp lại sau NOT_ELIGIBLE (POL-EXP-REAPP); nộp bị từ chối thì không tạo lượt sàng lọc. Mọi kiểm tra khác chỉ tạo **Điểm cần kiểm tra**.

| Kiểm tra | Nguồn | Khi nào |
|---|---|---|
| File không đọc được / ảnh chụp, bản scan; link ngoài (không tải nội dung link) | Hệ thống | Ngay sau nộp |
| Số năm khai trong khoảng tối thiểu … tối thiểu + `expert.near_threshold_extra_years` | Hệ thống | Ngay sau nộp |
| File nộp bổ sung chưa xếp nhóm | Hệ thống | Ngay sau nộp |
| Tên trên CV / chứng chỉ khác tên đã khai (so không dấu, không phân biệt hoa thường) | AI | Chạy nền |
| Số năm suy ra từ CV khác số đã khai | AI | Chạy nền |
| File không đúng loại với nhóm | AI | Chạy nền |
| Chứng chỉ hết hạn (nếu đọc được ngày) | AI | Chạy nền |
| Lĩnh vực đã khai không có trong CV | AI | Chạy nền |

- AI chỉ **trích xuất** (tên, mốc năm công việc, lĩnh vực, loại tài liệu, ngày hết hạn); phép so sánh với bản chụp của lần nộp là quy tắc. Nhãn nguồn vẫn là AI vì dữ liệu do AI đọc ra và có thể sai. File được đọc ngay khi tải lên, mỗi file một lần; ảnh và PDF scan đọc bằng model đọc ảnh nội bộ (tắt được bằng cấu hình, khi tắt chỉ tạo điểm "chưa đọc được").
- Dữ liệu nhạy cảm: chỉ dùng AI chạy nội bộ, không gửi tới dịch vụ AI bên ngoài; nhóm năng lực pháp lý (giấy tờ tùy thân) không qua AI; không lưu file, không ghi log nội dung; chỉ lưu trường cần đối chiếu; kết quả AI chỉ người có quyền duyệt hồ sơ thấy.
- Lượt AI quá `screening.ai_timeout` → FAILED + điểm "Chưa sàng lọc được bằng AI, cần kiểm tra tay", Reviewer bấm Chạy lại được. Reviewer kết luận khi AI đang chạy → SKIPPED, kết quả về muộn bị bỏ, lịch sử ghi "Quyết định khi AI chưa sàng lọc xong".
- Reviewer phải xử lý hết điểm đang mở trước khi kết luận Gate 1: **Đã kiểm tra** (bắt buộc lý do ngắn, System Admin đọc ở bước duyệt cuối) hoặc **Dùng làm yêu cầu bổ sung** (chép gợi ý vào ghi chú tiêu chí, chỉ khi tiêu chí đang chọn Cần bổ sung). Điểm trùng lần nộp trước trong cùng Application hiện lý do cũ để xác nhận lại.
- Không làm: kiểm tra giả mạo chứng chỉ, đọc nội dung link, AI cho Gate 2, AI gợi ý PASS/FAIL hoặc tóm tắt CV.

### 3.7 Quy định vận hành – Duyệt cuối (01 Flow 1 Bước 6, chốt 2026-10-23)

- System Admin (permission `ExpertApprove`) tin tuyệt đối kết quả chuyên môn của Reviewer: không chấm lại, không điều tra gian lận, không xử lý lỗi Gate 1. Chỉ có **Duyệt** và **Trả về** (bắt buộc lý do); không có Từ chối, không có danh mục kiểm tra.
- Trả về chỉ dùng khi kết quả chấm thiếu rõ ràng về hình thức. Hồ sơ năng lực về lại đúng người đã chấm Gate 2 (giữ hồ sơ, tính lại hạn), người đó thấy khối "Bị trả về ở bước duyệt cuối" (lý do, người trả, thời điểm) và được thêm một vòng Cần bổ sung. Chuyên gia không nhận email/thông báo, lịch sử phía Chuyên gia không hiện lần trả về.
- Duyệt → APPROVED_FOR_SERVICE, email cho Chuyên gia với bước tiếp theo là đặt giá; màn hồ sơ năng lực hiện các bước còn lại theo danh sách điều kiện còn thiếu ở 8.1.
- Hạn duyệt cuối `expert.final_approval_days` (mặc định 3 ngày) kể từ khi Gate 2 đạt; quá hạn thì đánh dấu và đưa lên đầu hàng chờ, menu admin hiện số hồ sơ quá hạn; không bao giờ tự duyệt. Chuyên gia thấy ngày dự kiến có kết quả (lúc chấm Gate 2 theo hạn chấm, lúc chờ duyệt theo hạn duyệt cuối).
- Không có hủy duyệt; duyệt nhầm thì Tạm ngưng kèm lý do. Chính sách chuyên gia được đọc theo giá trị hiện hành tại thời điểm xử lý (nhận/xét hồ sơ, tính hạn cảnh báo), không chốt toàn bộ chính sách khi nộp. Đổi cấu hình có thể ảnh hưởng hồ sơ đang xét và hạn hiển thị. Quyết định đã ra giữ số năm tối thiểu đã áp dụng và Earliest Reapply At đã lưu; không tự tính lại quyết định cũ (ExpertPolicyProvider.cs; DecideEligibility.cs; DecideCompetency.cs; QualificationDescriber.cs). Ngoài phạm vi MVP: email nhắc admin khi quá hạn, giới hạn số lần trả về, nhận hồ sơ cho hàng chờ duyệt cuối.

## 4. POL-KNW – Chính sách quản trị tri thức

### 4.1 POL-KNW-01 – Thu thập nguồn

| Tham số | Giá trị hiện hành | Ghi chú |
|---|---|---|
| knowledge.crawl_interval | Hằng tuần, thứ Hai 02:00 (theo thầy Thức; nhóm chốt 04/12/2026) | Scheduled Crawl từ vbpl.vn (`vbpl`) và vbpq.mof.gov.vn (`mof`); job lỗi thử lại tối đa 3 lần/tuần; mặc định tắt `Enabled: false` (cronjob/appsettings.json:19-28; ingestion/Features/CrawlJobs/TriggerScheduledCrawl.cs:12-16,23) |
| knowledge.manual_crawl_enabled | Có | Knowledge Admin dùng Crawl Now khi cần cập nhật sớm |
| knowledge.manual_upload_enabled | Có | Knowledge Admin tải lên PDF/DOCX (tối đa 20 MB) khi văn bản không cào được; đi chung quy trình duyệt (BR-K15) |

### 4.2 POL-KNW-02 – Knowledge Acceptance Rules

| Kiểm tra | Đạt | Không đạt |
|---|---|---|
| Source hợp lệ theo Source Policy | Tiếp tục | REJECTED nếu nguồn không được chấp nhận |
| Parse/Normalize đầy đủ | ContentJson không rỗng, không có PARSE_FAILED; tiếp tục các kiểm tra khác | Chưa bóc tách: DOCUMENT_NOT_PARSED; dấu lỗi: DOCUMENT_PARSE_FAILED. Giữ PENDING, không duyệt/lập chỉ mục |
| Cấu trúc Điều/Khoản/Điểm khớp nguồn | Tiếp tục | Sửa nội dung bóc tách, hoặc Xử lý lại (tệp tải lên), hoặc REJECTED |
| Metadata bắt buộc đầy đủ/chính xác | Tiếp tục | Sửa metadata hoặc REJECTED |
| Effective Date/Version Applicability xác định được khi cần | Tiếp tục | Không APPROVED cho tới khi xử lý |
| Blocking warning/flag | Không còn unresolved blocking issue | Không APPROVED |
| Nội dung đối chiếu với Source Document | Khớp | Sửa nội dung bóc tách hoặc REJECTED |

Không có REPROCESS_REQUIRED (ingestion/Constants/DocumentStatuses.cs:6-13). Knowledge Admin đánh dấu đã xem từng Điều/Khoản/Điểm (không bắt buộc đánh dấu hết trước khi duyệt) (ingestion/Features/Documents/MarkUnitReviewed.cs:9,35). Duyệt không có ghi chú; từ chối bắt buộc lý do ≤ 1.000 ký tự. Trùng nhận diện theo SHA-256 của file (ImportCrawledDocument.cs:40-44).

**Hết hiệu lực, ngừng sử dụng, xóa** (nhóm chốt 04/12/2026): văn bản có `EXPIRED`, `REVOKED`, `ARCHIVED`; Knowledge Admin sửa ngày hiệu lực và trạng thái qua `PATCH .../metadata` (ingestion/Controllers/KnowledgeDocumentController.cs:56-76). Ngừng sử dụng bắt buộc lý do; xóa là xóa mềm. Đã có trên `origin/prod` `85d94511`: đổi trạng thái giữa `INDEXED`, `EXPIRED`, `REVOKED`, `ARCHIVED` bắt buộc lý do khi trạng thái thực sự thay đổi; cho phép mở lại về `INDEXED` và ghi lịch sử `metadata.reopen`. Xóa bắt buộc lý do, đặt `DELETED`, giữ bản ghi và file, gỡ vector, ẩn qua query filter; hash vẫn dùng kiểm tra trùng (KnowledgeDocumentService.cs; DocumentStatuses.cs; IngestionDbContext.cs).

**Đối soát collection (BR-K17, 06/12/2026):** Knowledge Admin (KnowledgeManage) xem Collection AI tại /knowledge/collection, qua GET /api/v1/knowledge/documents/collection. Danh sách đọc vector thực tế từ Qdrant qua ai-service, gom theo knowledge_document_id, hiện số hiệu, tên văn bản, số chunk và trạng thái bản ghi tương ứng trong kho. Vector không khớp bản ghi hiện hành có status = null, nhãn Không có metadata và được xếp trước; không có liên kết mở chi tiết kho. Đây là màn đối soát chỉ đọc, không tự nhập/duyệt/xóa hoặc hợp thức hóa nguồn. Có vector không đồng nghĩa đủ điều kiện dùng làm căn cứ RAG; vẫn áp dụng BR-K05/K11 và quy tắc trạng thái/hiệu lực. AI/Qdrant không đáp ứng: AI_SERVICE_UNAVAILABLE, giới hạn chờ listing phía ingestion 30 giây; lỗi hiển thị tại màn collection (ListCollectionDocuments.cs; CollectionPanel.tsx).

### 4.3 POL-KNW-03 – Index Retry

INDEX_FAILED được thử lại tối đa 3 lần (knowledge.index_retry_limit, cấu hình `KB_INDEX_MAX_RETRY`). Thiết kế ban đầu là tự thử lại sau 5, 15 và 45 phút; Hiện trạng: hệ thống không tự thử lại; Knowledge Admin bấm thử lại thủ công, tối đa 3 lần (`KB_INDEX_MAX_RETRY`), vượt thì từ chối (INDEX_RETRY_EXCEEDED) và văn bản giữ INDEX_FAILED. Giao diện có nút thử lại cho văn bản INDEX_FAILED (FE/src/features/knowledgeAdmin-review-approval/api/knowledgeApi.ts:260-277).

## 5. POL-AI – Chính sách AI Chatbot

### 5.1 POL-AI-01 – Phạm vi & làm rõ

| Điều kiện | Outcome | Hành động |
|---|---|---|
| Xác định thuộc CIT và đủ dữ kiện | `IN_SCOPE` | Chuyển Retrieval |
| Chưa đủ dữ kiện để xác định/tiếp tục | NEED_CLARIFICATION | Yêu cầu đúng dữ kiện thiếu; sau bổ sung quay Scope Check |
| Có đủ căn cứ xác định ngoài CIT | `OUT_OF_SCOPE` (phạm vi), câu trả lời `REJECTED` | Kết thúc, trả lại Credit đã giữ |

Giới hạn: tối đa 2 vòng NEED_CLARIFICATION, mỗi vòng 24 giờ (BR-C22, BR-C23). Vượt giới hạn hoặc quá hạn → INSUFFICIENT_INFORMATION kèm Missing Information Summary (đã có trên `prod`, PR #109).

### 5.2 POL-AI-02 – Grounding & Citation

- Chỉ sử dụng nguồn APPROVED + INDEXED và đủ điều kiện truy xuất theo Flow 2.

- Retrieval phải xét cả Mức độ liên quan (Relevance) và Khả năng áp dụng (Applicability).

- Không đủ Grounded Context thì AI không được tự tạo căn cứ CIT bằng kiến thức nội tại (câu trả lời `REJECTED`).

- Chỉ truy xuất vector `status = APPROVED` (văn bản INDEXED) (ai-service/app/modules/rag/retriever.py:157); văn bản không còn hiệu lực ở cuối kỳ thuế bị giảm điểm ×0,65, trừ khi User hỏi đích danh (ai-service/app/modules/rag/reranker.py:21,610-621).

- Citation phải truy vết được về Source Document, Version và Legal Structure.

- Supporting Documents của User là Case Context, không tự động trở thành Shared Knowledge.

## 6. POL-CRD – Chính sách Credit & tính phí

Viết lại theo code `prod` 5f645134. Không có gói premium, gói tháng hay ưu đãi nạp (thầy Thức, 11/11/2026).

### 6.0 Ví Credit và cờ tính phí AI

| Mục | Quy định |
|---|---|
| Ví | Mỗi User một ví Credit, **chỉ dùng cho phí AI** khi bật cờ. Phí thuê chuyên gia trả bằng chuyển khoản qua payOS cho từng Case, khoản hoàn của Case chuyển khoản trả lại, không đi vào ví (mục 15; billing/Application/Common/TopupCrediting.cs:43-52; billing/Application/Features/Escrows/RefundEscrow.cs:9-42). |
| Nạp ví | Qua payOS. User tự chọn số tiền 10.000–50.000.000 VND, nhận 1 Credit cho mỗi 1 VND (billing/Domain/PaymentRules.cs:6-7). Không có gói Credit, không tặng thêm Credit. |
| Cờ tắt (mặc định) | AI chat, tạo, tạo lại và xuất bản nháp miễn phí, không giới hạn số lần, không giữ hay trừ Credit. |
| Cờ bật | Giữ Credit trước khi gọi AI (giá mỗi câu hỏi, giá mỗi lần tạo bản nháp). Câu hỏi: **chỉ trừ khi câu trả lời `ANSWERED`**; `NEED_CLARIFICATION`, `REJECTED`, `INSUFFICIENT_INFORMATION` và lỗi đều trả lại (workflow/Application/Features/AiChat/ChatTurnRunner.cs:142-187,231). Bản nháp: trừ khi tạo được phiên bản bản nháp, kể cả khi NOT_READY; lỗi thì trả lại (workflow/Application/Features/Documents/GenerateDraft.cs:276-292,325). Không đủ số dư thì không chạy AI. Xuất bản nháp không tính phí. |
| Lượt miễn phí (mặc định tắt) | System Admin bật/tắt và đặt số lượt (0–100.000, mặc định 10); chỉ áp dụng cho câu hỏi chat; lượt miễn phí cũng được trả lại khi không có câu trả lời (workflow/Api/DTOs/Requests/AiBillingRequests.cs:13-17; workflow/Application/Common/AiCreditChargeService.cs:182-184). |
| Ai bật, đổi giá | System Admin (quyền `PricingManage`) qua `GET/PUT /api/v1/admin/ai-billing`, trên trang giá dịch vụ; lưu DB, có hiệu lực ngay, không cần khởi động lại. Giá trị trong `appsettings` (`AiBilling`) chỉ dùng khi System Admin chưa lưu lần nào (workflow/Api/Controllers/AdminAiBillingController.cs:12-13,23,43; workflow/Application/Common/AiBillingValues.cs; FE/src/features/service-pricing/api/pricingApi.ts:93). |
| Giá trị mặc định | Tắt tính phí; câu hỏi 1.000 Credit; bản nháp 2.000 Credit; tắt lượt miễn phí; 10 lượt; giá 0–100.000.000 (workflow/Api/appsettings.json:35-41; AiBillingRequests.cs:13-17). |

Theo phạm vi cập nhật theo code: bản nháp NOT_READY vẫn tính phí khi cờ bật; lượt miễn phí là tùy chọn cho chat, mặc định tắt. Đây là hành vi triển khai, không ghi nhận thêm một quyết định của nhóm hay của thầy.

### 6.1 POL-CRD-01 – Tính phí câu hỏi AI (khi bật cờ)

| Kết quả (`AnswerStatus`) | Xử lý Credit |
|---|---|
| `ANSWERED` | Trừ Credit đã giữ. |
| `NEED_CLARIFICATION` | Trả lại; lượt User trả lời làm rõ giữ lại từ đầu. |
| `REJECTED` (ngoài phạm vi hoặc không đủ căn cứ) | Trả lại. |
| `INSUFFICIENT_INFORMATION` (`USER_DID_NOT_CLARIFY`, `CLARIFICATION_LIMIT_REACHED`) | Trả lại các khoản đang giữ cho câu hỏi. |
| Lỗi AI/RAG | Trả lại. |

Một câu hỏi chỉ bị trừ ở lượt cho ra câu trả lời. Không có mốc RAG_PROCESSING_ACCEPTED (thiết kế cũ).

### 6.2 POL-CRD-02 – Tạo và xuất bản nháp

Tạo bản nháp (kể cả tạo lại) trừ giá bản nháp khi bật cờ, kể cả khi NOT_READY; xuất PDF/DOCX miễn phí, kể cả khi bật cờ (workflow/Api/Controllers/DocumentController.cs:262-271).

## 7. POL-TPL & POL-DRF – Chính sách Template và Readiness

### 7.1 POL-TPL-01 – Template Availability

| Template.IsActive | Template Version Status | Được chọn tạo tài liệu mới? |
|---|---|---|
| true | PUBLISHED | Có |
| false | PUBLISHED | Không; tài liệu đã tạo vẫn giữ nguyên |
| Bất kỳ | DRAFT/DEPRECATED | Không chọn phiên bản đó |

Chỉ chọn mẫu để tạo tài liệu mới khi Template.IsActive = true và có Template Version PUBLISHED. Knowledge Admin (KnowledgeManage) tạm ngưng/kích hoạt bằng POST /api/v1/admin/templates/{id}/deactivate hoặc /activate. Tạm ngưng ẩn mẫu khỏi danh sách khách, không đổi trạng thái phiên bản và không ảnh hưởng tài liệu đã tạo; admin vẫn xem/sửa được. Kích hoạt lại giữ bản PUBLISHED nếu đã có; nếu chưa từng có bản PUBLISHED thì phát hành phiên bản mới nhất cùng lúc kích hoạt (SetTemplateActive.cs; TemplateRepository.Published).

### 7.2 POL-DRF-01 – Readiness Decision

| Blocking Issue | Warning | Readiness Result | Hành động chính |
|---|---|---|---|
| Không | Không | READY | Cho phép hành động theo Business Rules |
| Không | Có | READY_WITH_WARNINGS | Cho phép theo rule nhưng phải hiển thị warning |
| Có | Bất kỳ | NOT_READY | Không coi là Draft sẵn sàng; có thể chuyển Expert Review nếu issue thuộc phạm vi Human Verification xử lý |

Hiện trạng: BE áp đúng bảng này (BLOCKING → NOT_READY, chỉ WARNING → READY_WITH_WARNINGS; PR #109); giao diện hiện kết quả (PR #118).

### 7.3 Phân loại issue tối thiểu

- Blocking Issue: thiếu phần bắt buộc của Template; dữ liệu/số liệu không truy vết được về Snapshot; nội dung pháp lý bắt buộc thiếu Grounded Knowledge; Citation bắt buộc không truy vết được.

- Warning: thiếu thông tin tùy chọn hoặc vấn đề không chặn; cảnh báo nên Expert review; cảnh báo citation không ảnh hưởng điều kiện tối thiểu.

- READY/READY_WITH_WARNINGS không phải phê duyệt chuyên môn hoặc bảo đảm đúng pháp luật.

## 8. POL-MKT & POL-REV – Marketplace, Booking và Expert Review

### 8.1 POL-MKT-01 – Marketplace Eligibility

Expert chỉ hiển thị cho một dịch vụ khi đủ **cả 7 điều kiện**; tính lúc khách tìm kiếm và kiểm tra lại lúc khách gửi yêu cầu, không lưu cờ "đã kích hoạt".

| Điều kiện | Giá trị yêu cầu |
|---|---|
| Tài khoản đang hoạt động | Expert Account = ACTIVE (auth quản lý, đồng bộ sang expert bằng sự kiện AccountStatusChangedEvent) |
| Chuyên gia đang hoạt động | Expert-Service APPROVED_FOR_SERVICE và không bị tạm ngưng (BR-E15) |
| Dịch vụ đang mở | Service = ACTIVE |
| Đã đặt giá hợp lệ | Ít nhất một loại văn bản đang nhận với giá trong khung hiện hành (8.2, BR-M64) |
| Đã đặt Sức chứa | Expert đã đặt Sức chứa (1–20); hết chỗ trống thì vẫn hiển thị nhưng không nhận yêu cầu mới |
| Đang bật Nhận yêu cầu | Expert tự bật cho dịch vụ đó |
| Không bị ẩn do vi phạm | Dưới 6 điểm vi phạm trong 90 ngày (8.6) |

**Sức chứa (Capacity)** (thay khung giờ, chốt theo hệ thống 2026-11-01): số Review Case tối đa Expert thực hiện đồng thời, Expert tự đặt từ 1 đến 20, dùng chung khi có nhiều dịch vụ. Khả dụng = **số chỗ trống** = Sức chứa − số Case đang thực hiện. Chỗ được **chiếm** khi Expert ACCEPT (bắt đầu rà soát), gồm đang làm và chờ khách bổ sung; **trả** khi Case kết thúc. Yêu cầu chờ Expert nhận không chiếm chỗ. ACCEPT khi đã hết chỗ thì bị từ chối; hai lần ACCEPT cùng lúc mà còn một chỗ thì chỉ một lần được. Khi Expert nhận chỗ trống cuối cùng, các Case khác đang chờ Expert đó được đóng EXPERT_DECLINED (lý do EXPERT_FULL), hoàn 100%. Expert hết chỗ trống **vẫn hiển thị** trên Marketplace nhưng không nhận yêu cầu mới. Hạ Sức chứa thấp hơn số đang làm không hủy Case nào. Số đang làm luôn tính từ Case thật: mỗi Case đang chiếm chỗ có đúng một bản ghi chỗ (khóa theo Case, nhận hoặc trả lại nhiều lần không đổi kết quả), không lưu một con số riêng.

**Nhận yêu cầu**: tắt khi mới được duyệt; lần đầu Expert tự bật khi đã đủ các điều kiện khác là **Kích hoạt**. Tắt chỉ chặn yêu cầu mới: yêu cầu đang làm luôn tiếp tục; yêu cầu đã thanh toán đang chờ nhận vẫn giữ, Expert vẫn ACCEPT hoặc DECLINE được, hết 1 ngày làm việc thì EXPERT_TIMEOUT và hoàn 100%. Dữ liệu lưu theo từng dịch vụ; giao diện hiện một nút vì chỉ có dịch vụ Xác minh.

**Tự ẩn / hiện** – một bảng lý do, cũng là danh sách điều kiện còn thiếu Expert thấy:

| Lý do | Expert thấy | Báo Expert | Tự hiện lại khi |
|---|---|---|---|
| Đang tắt Nhận yêu cầu | "Bạn đang tắt Nhận yêu cầu" + Bật lại | Không | Bật lại |
| Chưa đặt Sức chứa | "Bạn chưa đặt Sức chứa" + Đặt | Không | Đặt Sức chứa |
| Giá ngoài khung hiện hành (khung đổi có hiệu lực ngay) | "Chưa có giá hợp lệ: hãy đặt giá trong khung hiện hành" + Sửa | Không | Sửa vào khung |
| Bị tạm ngưng | "Dịch vụ đang bị tạm ngưng" + lý do admin ghi | Có | Admin mở lại |
| Tài khoản bị khóa (auth có trạng thái SUSPENDED; System Admin khóa, mở khóa và gửi đặt lại mật khẩu đều phải ghi lý do 10–500 ký tự, lưu nhật ký) | Không đăng nhập được | Có (email) | Mở khóa |
| Dịch vụ đóng | "Dịch vụ tạm đóng" | Có | Admin mở lại dịch vụ |
| Từ 6 điểm vi phạm trong 90 ngày (8.6) | Điểm vi phạm và từng vi phạm, nút xin miễn | Không | Điểm xuống dưới 6 (vi phạm cũ quá 90 ngày hoặc được miễn) |

Hệ thống không bao giờ tự tắt nút Nhận yêu cầu. Khách mở hồ sơ của Expert đang bị ẩn: tài khoản bị khóa → "Hồ sơ này không còn hiển thị"; lý do khác → vẫn xem hồ sơ, nút Gửi yêu cầu khóa với câu chung "Chuyên gia hiện chưa nhận yêu cầu mới", không lộ lý do. Yêu cầu đã gửi khi Expert bị tạm ngưng: chờ nhận thì hủy và hoàn 100% (EXPERT_DECLINED, lý do SERVICE_SUSPENDED), đang làm thì làm tiếp (14.3). Khóa tài khoản không tự hủy Case đang chạy; các Case đó đi theo các mốc tự động sẵn có (quá hạn thì DELIVERY_OVERDUE, hết hạn nghiệm thu thì AUTO_CONFIRMED, User không trả lời thì TERMINATED). Khi khóa, System Admin được cảnh báo số Case đang mở của người đó, chia theo vai trò khách và vai trò Expert; cảnh báo không chặn nút khóa. Với Expert, quy trình là tạm ngưng dịch vụ trước (yêu cầu chờ nhận được hoàn 100%, không nhận yêu cầu mới) và khóa tài khoản khi các Case đã kết thúc (nhóm chốt 26/11/2026).

**Hệ thống hiện tại (03/11/2026)**: sắp xếp **Đề xuất** = Expert còn chỗ trống đứng trước, rồi theo đánh giá (điểm trung bình, rồi số lượt); khách chọn thêm Đánh giá cao nhất, Giá thấp nhất. Lọc: chỉ Chuyên gia đang nhận yêu cầu; tìm theo tên, chức danh, lĩnh vực. Thông tin công khai gồm ảnh đại diện, tên, chức danh, số năm kinh nghiệm, lĩnh vực, giới thiệu, điểm nổi bật, đánh giá kèm số lượt, Giá và trạng thái **Đang nhận** / **Đã đủ case** (quyết định nhóm 03/11/2026: không hiện số chỗ trống để khớp thiết kế đích giấu Sức chứa; API vẫn trả số chỗ trống để giao diện chọn trạng thái). **Sửa hồ sơ công khai** (theo code `prod` daef6df0): Expert tự sửa chức danh, địa điểm làm việc, giới thiệu (tối đa 1.000 ký tự, cùng mức với form đăng ký), lĩnh vực (tối đa 10) và điểm nổi bật; có hiệu lực ngay, không cần duyệt; không sửa được số năm kinh nghiệm (BR-E11); hồ sơ đăng ký đã nộp giữ nguyên bản chụp. Thiết kế đích bên dưới ghi câu giới thiệu ≤ 150 ký tự: **nhóm cần chốt một mức** (150 hay 1.000). Phần **Sắp xếp**, **Bộ lọc**, **Thông tin công khai** dưới đây là thiết kế đích; những gì khác với đoạn này (Không bị khiếu nại X/Y, Đúng hạn X/Y, số yêu cầu hoàn tất, khu Chuyên gia tiêu biểu, sắp theo Giá cao/Kinh nghiệm, dò thông tin liên hệ khi lưu) **chưa triển khai**.

**Sắp xếp** (10/12/2026, theo góp ý hội đồng 07/12/2026 "xếp theo đánh giá thì người mới không có khách"; căn cứ và tính toán ở file 07 mục 10A.1; code có trên nhánh `fix/fe-ui-polish`, chưa merge): mặc định **Đề xuất**, xếp riêng trong từng dịch vụ. (1) Expert còn chỗ trống đứng trước, Expert đã đủ case đứng cuối. (2) Expert thường xếp theo ít điểm vi phạm trong 90 ngày (8.6, vi phạm được miễn không tính), rồi **điểm đánh giá hiệu chỉnh** = (5 × 3 + điểm trung bình × số lượt) ÷ (5 + số lượt), tức coi như ai cũng có sẵn 5 lượt 3 sao; bằng nhau thì đổi chỗ theo ngày. Mốc 3 cố định, không lấy trung bình của sàn: với mốc là trung bình sàn C, 1 lượt 5 sao vượt 40 lượt 4,9 sao khi C > 4,877; với mốc 3 thì 3,33 < 4,69 ở mọi sàn. (2a) **Chuyên gia quen** (17/12/2026): khi khách đã chọn Loại văn bản, đi từ bản nháp hoặc gõ tìm kiếm, Expert còn chỗ mà khách từng có Case COMPLETED hoặc AUTO_CONFIRMED với rating trống hoặc từ 4 ★ đứng đầu, nhiều Case hơn đứng trước, rồi mới theo (2); dòng của họ ghi "Đã làm cùng bạn N hồ sơ". Chỉ dùng Case của chính khách, không lộ cho người khác; Case RESOLVED, chấm dưới 4 ★ hoặc Expert đã đủ case không được đẩy lên; khách chưa đăng nhập không áp dụng; danh sách chưa tìm/lọc giữ nguyên (2) và (3). (3) **Chuyên gia mới** = dịch vụ được duyệt sớm nhất chưa quá 90 ngày **và** dưới 5 đánh giá. Trong mỗi 10 vị trí của nhóm còn chỗ, vị trí 3, 6, 9 dành cho Chuyên gia mới; số vị trí = 10 × số người mới ÷ số người còn chỗ, làm tròn, ít nhất 1, nhiều nhất 3. Người mới xoay vòng mỗi ngày lúc 7 giờ (giờ Việt Nam), không ngẫu nhiên, nên n người mới đều lên trang đầu trong ⌈n ÷ số vị trí⌉ ngày; thiếu người mới thì Expert thường lấp vào. Nhãn "Mới tham gia, đã duyệt hồ sơ" đặt cạnh số sao và số lượt thật, không thay thế; chưa có lượt nào thì ghi "Chưa có đánh giá". Không có vị trí trả tiền. Tiêu chí được công khai ở ô giải thích cạnh ô sắp xếp và trong Điều khoản dịch vụ (`/terms`) (NĐ 248/2026 Đ11; Luật TMĐT Đ15.1.đ). Giá không nằm trong cách xếp mặc định; tỷ lệ VERIFIED không dùng để xếp hạng và không hiển thị. Khách tự chọn: Giá thấp/cao, Trả kết quả nhanh nhất, Đánh giá cao nhất, Nhiều năm kinh nghiệm nhất. Đầu trang có khu **Chuyên gia tiêu biểu** (tối đa 5, cập nhật hằng tuần, theo số yêu cầu hoàn tất trong 90 ngày; điều kiện: ≥ 5 hoàn tất, ≥ 3 đánh giá, trễ không quá 1, không có khiếu nại được chấp thuận, từ 4,5 ★). Khu **Chuyên gia mới** (tối đa 3) bỏ, thay bằng các vị trí 3, 6, 9 ở trên.

**Bộ lọc** (10/12/2026): Dịch vụ; Loại văn bản (17/12/2026, BR-M61: chỉ loại đã mở, chỉ còn Expert có ít nhất một lĩnh vực của loại đó; đi từ bản nháp thì tự lọc theo mẫu của bản nháp; cần đăng nhập); tìm theo tên, chức danh, lĩnh vực, nơi làm; chỉ Expert đang nhận yêu cầu; Phí tối đa (1, 2 hoặc 5 triệu VND; chưa chọn loại thì so mức thấp nhất trong khoảng giá, BR-M64); Kinh nghiệm (từ 3/5/10 năm, số năm giữ theo lúc duyệt Gate 1; Expert chưa có số năm bị loại khi lọc). Phí và Kinh nghiệm có trên nhánh `fix/fe-ui-polish`, chưa merge. Bỏ lọc Đánh giá (từ 4 ★, có ít nhất 3 đánh giá) vì loại hết Chuyên gia mới (0 lượt), trái với cách xếp ở trên; khách vẫn sắp theo Đánh giá cao nhất được.

**Thông tin công khai**: hiện tên, ảnh, hồ sơ có cấu trúc (tối đa 3 Thế mạnh chuyên môn, loại doanh nghiệp từng làm, câu giới thiệu ≤ 150 ký tự), số năm kinh nghiệm và chứng chỉ (nhãn Đã xác minh), Giá, Thời gian trả kết quả, Đúng hạn X/Y, Không bị khiếu nại X/Y, đánh giá kèm số lượt, số yêu cầu đã hoàn tất. Giá: chưa chọn loại văn bản thì là khoảng thấp nhất – cao nhất trên các loại Expert nhận được, hồ sơ có thêm bảng giá theo loại; đã chọn loại thì là giá của loại đó (BR-M64). Giấu CV, minh chứng, kết quả chấm, liên hệ cá nhân, số chứng chỉ, phí nền tảng, Thực nhận, Sức chứa và lý do từng bị tạm ngưng. Câu giới thiệu, trả lời đánh giá và trao đổi trong yêu cầu được dò mẫu số điện thoại, email, link, từ khóa liên hệ ngoài khi lưu.

### 8.2 POL-MKT-02 – Chính sách giá dịch vụ Chuyên gia (Expert Service Pricing Policy)

Chuyên gia tự đặt giá để cạnh tranh, không có bước duyệt giá; System Admin đặt phí nền tảng P% và các khung. Quy tắc:

- **Ai được đặt**: Chuyên gia đang hoạt động (APPROVED_FOR_SERVICE cho dịch vụ đó, không bị tạm ngưng – BR-E15). Bị tạm ngưng thì giá giữ nguyên, không sửa được; mở lại thì dùng tiếp.
- **Giá**: từ 17/12/2026 chỉ đặt theo loại văn bản, không có giá mặc định; Expert nhận loại nào thì đặt giá cho loại đó, có thể tắt; loại chưa đặt giá thì không nhận (BR-M64; khách thấy khoảng giá khi chưa chọn loại). Mọi giá nằm trong khung `pricing.min_fee`–`pricing.max_fee` (mặc định 500.000–30.000.000 VND), bước `pricing.price_step` (10.000 VND).
- **Thời gian trả kết quả**: cố định 1 ngày làm việc cho rà soát tài liệu thuế TNDN (họp 11/11/2026), hệ thống áp dụng cho mọi Case; Expert không chọn, khách không thấy (theo code `prod` e4143d48; BE còn lưu trường `TurnaroundHours` nhưng không dùng). Xác minh câu trả lời của AI: 8 giờ làm việc nếu có dịch vụ này. Đồng hồ chạy từ lúc Chuyên gia nhận yêu cầu, theo ngày làm việc (không tính thứ Bảy, Chủ nhật, ngày lễ), tạm dừng khi chờ khách bổ sung (tối đa 2 × 3 ngày làm việc).
- **Phí nền tảng P%**: đặt theo dịch vụ, khung 0–50%, tạo sẵn 40% khi cài hệ thống (họp 11/11/2026). Thực nhận = Giá × (100 − P)%, làm tròn xuống, phần lẻ thuộc nền tảng; P không làm đổi giá khách trả. Dịch vụ chưa có P thì Chuyên gia chưa đặt được giá.
- **Báo trước khi đổi cấu hình**: thay đổi P và quy tắc theo dịch vụ có hiệu lực sau ít nhất `pricing.platform_fee_notice_days` ngày (mặc định 7, khoảng 1–30). Mỗi lúc chỉ một thay đổi đang chờ; trước ngày hiệu lực admin được hủy hoặc thay (mức mới vẫn cách ít nhất N ngày); đặt lịch, hủy, thay đều thông báo Chuyên gia bằng số tiền của chính họ, trong ứng dụng và qua email liên hệ trên hồ sơ Expert (nếu có): P hiện tại và P mới, số tiền nhận mỗi Case trước và sau ngày áp dụng, lý do của System Admin; Case đặt trước ngày áp dụng giữ P cũ (PR #140). Khung giá thì khác: lưu là có hiệu lực ngay, không báo trước; giá của Chuyên gia nằm ngoài khung mới bị tạm ẩn khỏi Marketplace ngay, Chuyên gia thấy lý do; Expert bị đẩy ra ngoài khung nhận thông báo trong ứng dụng và email ngay khi lưu (giá hiện tại, khung mới, lý do); Expert vốn đã ngoài khung cũ hoặc khi khung chỉ nới rộng thì không có thông báo (PR #140); hệ thống không tự sửa giá (theo code `prod` e4143d48).
- **Trước khi lưu**: mỗi loại văn bản hiện ngay số tiền "Bạn thực nhận …" theo giá đang gõ và P%. Từ 17/12/2026 không còn hộp xác nhận và cảnh báo đỏ khi giá chênh `pricing.change_warning_percent` (cấu hình này chưa dùng); không ai duyệt.
- **Sau khi lưu**: áp dụng ngay cho Review Request mới. Giá hiện tại một dòng + nhật ký chỉ thêm mỗi lần lưu (Giá cũ → mới, ai sửa, lúc nào). Mọi cấu hình admin ảnh hưởng tiền hoặc hiển thị của Chuyên gia cũng có nhật ký như vậy (ai, lúc nào, cũ → mới, có hiệu lực từ ngày, đã hủy/thay). Nhật ký không sửa/xóa được ở tầng DB. Chuyên gia xem lịch sử của mình; System Admin xem của từng Chuyên gia; khách không xem.
- **Lúc khách gửi yêu cầu**: yêu cầu mang theo Giá khách đã thấy; khớp thì tạo yêu cầu và cho thanh toán, khác thì không tạo, không thu tiền, báo "Chuyên gia vừa cập nhật: … cũ → mới" với Gửi với giá mới / Chọn chuyên gia khác, giữ nội dung khách đã điền. Không so phí nền tảng (luôn báo trước N ngày). Review Case giữ Giá và P% đã chốt cho thanh toán, thực hiện và quyết toán.
- **Ngôn ngữ hiển thị**: dùng đúng một cách gọi cho mỗi khái niệm – Giá, Phí nền tảng, Thực nhận, Hạn trả, Yêu cầu (thay "case"), Sức chứa, Đúng hạn X/Y yêu cầu, Không bị khiếu nại X/Y yêu cầu, Có hiệu lực từ ngày …; hiển thị bằng tiền và số đếm, % chỉ là chữ phụ.

#### 8.2.1 Bảng quyết định đặt giá (Service Pricing Decision Table)

| Điều kiện / Trạng thái | Decision | Hành động |
|---|---|---|
| Expert-Service chưa APPROVED_FOR_SERVICE, hoặc dịch vụ đang bị tạm ngưng | NOT_ALLOWED | Không cho đặt hoặc đổi giá; báo đúng lý do |
| Dịch vụ chưa có phí nền tảng P% | NOT_ALLOWED | Chờ System Admin đặt P |
| Giá ngoài khung hiện hành (mặc định 500.000–30.000.000 VND) hoặc không theo bước 10.000 | INVALID | Từ chối, báo lỗi tại ô nhập |
| Giá hợp lệ nhưng chênh hơn ngưỡng cảnh báo (mặc định 50%) so với giá cũ | WARN | Cảnh báo đỏ trong hộp xác nhận; vẫn cho lưu |
| Giá hợp lệ, Expert xác nhận | SAVED | Áp dụng ngay cho Request mới; ghi nhật ký; Case cũ giữ giá đã chốt |

### 8.3 POL-MKT-03 – Booking/Payment Parameters

| Config Key | Giá trị hiện hành | Đơn vị |
|---|---|---|
| booking.payment_timeout | 15 (chuyển khoản qua payOS, workflow/Domain/Review/ReviewCase.cs:11) | phút |
| payment.link_expiry | 15 (mã payOS; mã thanh toán Case hết hạn đúng hạn thanh toán của Case, không quá 15 phút; Đã triển khai trên `origin/prod` `85d94511` (commit `098cc5e8` đã gộp).) | phút |
| review.expert_response_sla_hours | 1 (họp 11/11/2026) | ngày làm việc |
| review.expert_response_reminder_before | 3 | giờ |
| review.acceptance_window | 1 (tự xác nhận khi hết 1 ngày làm việc sau bàn giao; nhắc User trong ứng dụng và qua email vài giờ trước hạn) | ngày làm việc |
| service.delivery_sla_value | 1 (rà soát tài liệu thuế TNDN; họp 11/11/2026) | ngày làm việc |
| pricing.turnaround_min_days – pricing.turnaround_max_days | Không dùng (Thời gian trả kết quả cố định 1 ngày làm việc, theo code `prod` e4143d48) | ngày làm việc |
| service.delivery_sla_calendar_type | WORKING_DAYS (bỏ thứ Bảy, Chủ nhật, ngày lễ; họp 11/11/2026) | loại lịch |
| review.delivery_sla_pause_on_formal_information_request | TRUE | boolean |
| review.max_formal_ir_cycles | 2 | vòng |
| Quy tắc bàn giao trễ (theo dịch vụ): tỷ lệ hoàn / số giờ tối đa | Hoàn User 20% lấy từ phần của nền tảng, Expert vẫn nhận phần của mình / 24; quá 24 giờ chưa bàn giao hoàn 100% (đề xuất của thầy Thức 20/11/2026, PR #94; thay mức 50% của họp 11/11/2026) | % / giờ |
| Quy tắc User không phản hồi (theo dịch vụ): số ngày phản hồi / tỷ lệ hoàn User / tỷ lệ trả Expert | 3 / 0 / 60 (họp 11/11/2026: không hoàn; nền tảng giữ 40%; số ngày theo theo code `prod` e4143d48, theo code: 1–3 ngày làm việc, mặc định 3) | ngày làm việc / % / % |

Thứ tự thanh toán (chốt 24/10/2026): User thanh toán 100% bằng chuyển khoản qua mã QR payOS ngay sau khi gửi Review Request (`POST /api/v1/review-cases/{id}/payment`); khi payOS báo đã nhận, tiền được giữ (Escrow HELD) (workflow/Application/Features/ReviewCases/CreateCasePayment.cs:8-14; billing/Application/Common/TopupCrediting.cs:43-52). Case ở AWAITING_PAYMENT trong booking.payment_timeout (15 phút); hết hạn chưa thanh toán → CANCELLED_UNPAID, không quyết toán; khoản đã giữ lúc hủy được hoàn (workflow/Application/Features/ReviewCases/ExpireReviewCase.cs:50-59). Khi xác nhận thanh toán, hệ thống kiểm tra lại dịch vụ của Expert còn nhận yêu cầu; không đạt thì từ chối (`EXPERT_SERVICE_UNAVAILABLE`, PayReview.cs:37-44). Case chưa thanh toán không hiện với Expert. Xác nhận thanh toán → PENDING_EXPERT_RESPONSE, Expert Response SLA = 1 ngày làm việc tính từ lúc thanh toán (họp 11/11/2026); Expert được nhắc 3 giờ trước hạn. Trong thời gian chờ phản hồi không chiếm chỗ. Khi Expert ACCEPT, hệ thống kiểm tra lại còn chỗ trống rồi chiếm chỗ và chuyển thẳng IN_REVIEW (không có bước START riêng). Expert DECLINE (EXPERT_DECLINED), hết Expert Response Deadline (EXPERT_TIMEOUT) hoặc User rút yêu cầu đã thanh toán (WITHDRAWN) → hoàn User 100% (9.2); User rút khi chưa thanh toán → CANCELLED_UNPAID. Sau khi Expert ACCEPT, User không rút được. Delivery SLA cố định 1 ngày làm việc kể từ lúc Expert ACCEPT cho mọi Case; Chuyên gia không chọn Thời gian trả kết quả (theo code `prod` e4143d48).

Quy tắc theo dịch vụ (chốt theo hệ thống): Quy tắc bàn giao trễ và Quy tắc User không phản hồi do System Admin đặt cho từng dịch vụ, nằm cùng bản ghi Phí nền tảng và đổi theo cùng thời hạn báo trước. Các giá trị được chốt trực tiếp vào Case khi User gửi Review Request; admin đổi sau đó chỉ áp dụng cho Case gửi sau. Delivery Deadline được tính khi Expert ACCEPT bằng thời điểm ACCEPT + 1 ngày làm việc. Formal Information Request hợp lệ tại T4 làm tạm dừng đồng hồ; khi User phản hồi hợp lệ, đồng hồ chạy lại và Delivery Deadline được cộng đúng thời gian đã tạm dừng. Mỗi lần User có tối đa 3 ngày làm việc phản hồi và tối đa 2 Formal IR, nên tổng thời gian tạm dừng không vượt quá 6 ngày làm việc; không có bộ đếm riêng.

### 8.4 POL-REV-01 – Review Package Lock

Tại REVIEW_REQUEST_CREATED, hệ thống khóa Review Package Version cho Case; Expert xem và ACCEPT đúng gói đã khóa. Phiên bản mới của Snapshot/Draft phát sinh sau đó không tự động thay thế gói đang review. Muốn thay đổi phải thực hiện hành động nghiệp vụ có kiểm soát và lưu Audit Trail.

### 8.5 POL-REV-02 – Delivery Outcome

| Outcome | Deliverable bắt buộc |
|---|---|
| VERIFIED | Professional Conclusion + Review Notes/Citations + Reviewer/Timestamp (Verified Version bất biến chưa triển khai) |
| CANNOT_VERIFY | Professional Review Summary + lý do không xác minh được + findings/issues/citations |

### 8.6 POL-MKT-04 – Điểm vi phạm của Chuyên gia (đề xuất của thầy Thức 20/11/2026, PR #93)

Mỗi Review Case ghi tối đa một vi phạm; sự kiện gửi lại không tính hai lần. Vi phạm chỉ ảnh hưởng hiển thị và quyền nhận việc, không đổi cách chia tiền của Case (9.1–9.2). Điểm tính theo Expert, gộp mọi dịch vụ; không ảnh hưởng chấm C1–C5.

| Vi phạm | Khi nào | Điểm |
|---|---|---|
| LATE | Bàn giao sau Delivery Deadline (hạn đã cộng gia hạn nếu User đồng ý, 14.7) | 1 |
| WITHDREW | Expert dừng rà soát Case đã nhận (EXPERT_DECLINED, lý do EXPERT_WITHDREW) | 2 |
| NO_DELIVERY | Case DELIVERY_OVERDUE | 3 |
| DISPUTE_UPHELD | Khiếu nại của User được chấp thuận (Case RESOLVED có tỷ lệ hoàn > 0) (expert/Domain/Profiles/ViolationRules.cs:15-23; workflow/Domain/Review/ReviewCase.Closing.cs:11,25) | 2 |

| Tổng điểm trong 90 ngày gần nhất | Hệ quả | Gỡ |
|---|---|---|
| 0–5 | Không | — |
| 6–8 | Ẩn khỏi Marketplace, không nhận yêu cầu mới (kiểm tra cả lúc tìm kiếm và lúc gửi yêu cầu); Case đang làm tiếp tục | Tự gỡ khi điểm xuống dưới 6 |
| Từ 9 trở lên | **Mỗi** vi phạm mới đều tạm ngưng mọi dịch vụ đã duyệt, kể cả khi đã được mở lại trước đó (như 14.3: yêu cầu chờ nhận hoàn 100%, Case đã nhận tiếp tục), email cho Expert (expert/Application/Features/Violations/RecordViolation.cs:18-21,61-65) | Chỉ System Admin mở lại, bắt buộc lý do (ExpertServiceQualification.cs:424-428), không phải đánh giá lại Gate 2 |

**Miễn vi phạm (bất khả kháng):** Expert xin một lần cho mỗi vi phạm, trong 2 ngày kể từ khi vi phạm, bắt buộc lý do, tối đa 5 tệp PDF/JPEG/PNG, mỗi tệp tối đa 10 MB (lưu riêng tư, chỉ System Admin mở). Trường hợp được xét: ốm đau hoặc tai nạn phải điều trị, người thân qua đời, thiên tai, mất điện hoặc mạng diện rộng, sự cố hệ thống của nền tảng; System Admin xét, hệ thống không tự phân loại. Hộp thư vận hành nhận email; System Admin có hàng chờ xin miễn, chuông thông báo và cảnh báo trên bảng điều khiển. System Admin miễn (bắt buộc lý do) hoặc từ chối; được miễn cả khi Expert không xin. Tối đa 2 vi phạm được miễn cho mỗi Expert trong 90 ngày. Vi phạm được miễn không tính điểm; tiền đã quyết toán không đổi.

## 9. POL-SET – Chính sách Settlement & Refund

P là phí nền tảng (Platform Fee %) chốt vào case lúc gửi Request (do System Admin đặt theo dịch vụ, 0–50%, mặc định 40% theo họp 11/11/2026, đổi phải báo trước N ngày). Không áp dụng một công thức chung cho mọi nhánh. Với Case đã bàn giao: hoàn = floor(Gross × LateRefundPct / 100); phần nền tảng ban đầu = floor(Gross × P / 100); nền tảng thực nhận = max(phần nền tảng ban đầu − hoàn, 0); Expert nhận Gross − hoàn − nền tảng thực nhận (ReviewSettlement.Delivered). Nhánh không phản hồi, không bàn giao và tranh chấp dùng quy tắc riêng bên dưới. Ví dụ P = 40%: hoàn tất bình thường là Expert 60% / nền tảng 40%. Theo đề xuất của thầy Thức 20/11/2026, PR #94: quá hạn không bàn giao hoàn User 100%; bàn giao trễ hoàn User L% (cài sẵn 20%) lấy từ phần của nền tảng, Expert vẫn nhận phần của mình (LATE_DELIVERY ở 9.1); khiếu nại được chấp thuận vẫn hoàn 50%, nền tảng giữ 50%, Expert 0 (9.3); User không phản hồi Formal IR thì không hoàn (Expert 60%, nền tảng 40%). Mọi khoản hoàn cho User và chi trả Expert đều tạo lệnh chuyển khoản tay tới tài khoản ngân hàng được duyệt, không cộng khoản hoàn Case vào ví Credit.

### 9.1 Ma trận quyết toán hoàn tất bình thường (Normal Completion Settlement Matrix)

| Settlement Trigger | Điều kiện | Hoàn User | Payout Expert | Phí nền tảng | Final Status |
|---|---|---|---|---|---|
| USER_ACCEPTED | User ACCEPT trong thời hạn nghiệm thu, hoặc rút khiếu nại | 0% | (100 − P)% | P% | COMPLETED |
| AUTO_CONFIRMED | Không ACCEPT/REPORT_ISSUE trong thời hạn nghiệm thu (1 ngày làm việc sau bàn giao; nhắc User vài giờ trước hạn) | 0% | (100 − P)% | P% | AUTO_CONFIRMED |
| LATE_DELIVERY | Bàn giao sau hạn và không quá số giờ khấu trừ | L% | (100 − P)% khi L ≤ P, (100 − L)% khi L > P | max(P − L, 0)% | COMPLETED / AUTO_CONFIRMED |
| LATE_DELIVERY_FULL_REFUND | Bàn giao vượt số giờ khấu trừ nhưng trước số giờ trễ tối đa | 100% | 0% | 0% | COMPLETED / AUTO_CONFIRMED |

Theo đề xuất của thầy Thức 20/11/2026, PR #94: L = 20%, khoản hoàn lấy từ phần của nền tảng (thay mức 50%, Expert 0 của họp 11/11/2026). Phần nền tảng không xuống dưới 0; nếu System Admin đặt L > P thì Expert gánh phần vượt. Ví dụ giá 2.000.000 VND, P = 40%, L = 20%: hoàn User 400.000, nền tảng 400.000, Expert 1.200.000.

### 9.2 Ma trận quyết toán khi dừng Case (Termination Settlement Matrix)

| Lý do | Căn cứ | Hoàn User | Payout Expert | Phí nền tảng | Final Status |
|---|---|---|---|---|---|
| USER_NON_RESPONSE | Không phản hồi Formal IR trước hạn; quyết toán ngay, không có Dispute Window | 0% | 60% | 40% | TERMINATED |
| EXPERT_DECLINED | Expert DECLINE yêu cầu đã thanh toán | 100% | 0% | 0% | EXPERT_DECLINED |
| EXPERT_WITHDREW | Expert dừng rà soát Case đã nhận (IN_REVIEW hoặc AWAITING_USER_INFORMATION), có lý do | 100% | 0% | 0% | EXPERT_DECLINED |
| EXPERT_FULL | Expert nhận chỗ trống cuối cùng; hệ thống đóng các Case khác đang chờ Expert đó | 100% | 0% | 0% | EXPERT_DECLINED |
| SERVICE_SUSPENDED | System Admin tạm ngưng dịch vụ của Expert khi Case đang chờ Expert phản hồi | 100% (hoàn ngay) | 0% | 0% | EXPERT_DECLINED |
| EXPERT_TIMEOUT | Expert không ACCEPT/DECLINE trong 1 ngày làm việc kể từ lúc thanh toán | 100% | 0% | 0% | EXPERT_TIMEOUT |
| USER_WITHDRAWN | User rút yêu cầu đã thanh toán trước khi Expert ACCEPT | 100% | 0% | 0% | WITHDRAWN |
| DELIVERY_OVERDUE | Quá Delivery Deadline + số giờ trễ tối đa mà Expert chưa bàn giao | NoDeliveryRefundPct đã chốt (mặc định 100%) | 0% | 100 − NoDeliveryRefundPct (%) | DELIVERY_OVERDUE |

Ví dụ USER_NON_RESPONSE, giá 2.000.000 VND: User 0, Expert 1.200.000, nền tảng 800.000. Các dòng Expert từ chối, hết hạn, dừng rà soát và User rút trước khi Expert nhận hoàn 100% theo code hiện hành.

CANCELLED_UNPAID không áp dụng Settlement Matrix vì chưa có Held Funds; chỉ hủy Case (hoàn khoản giữ tiền phát sinh do lỗi nếu có).

Không áp dụng USER_CANCELLED: sau khi Expert ACCEPT, User không hủy được Case. Code hiện chưa có SYSTEM_ERROR.

### 9.3 Ma trận quyết toán tranh chấp (Dispute Settlement Matrix)

⚠ Theo hệ thống (đối chiếu 19/11/2026): System Admin chỉ chọn **chấp thuận** hoặc **bác bỏ** khiếu nại, không nhập tỷ lệ tùy ý. Chấp thuận được coi là sự cố theo họp 11/11/2026: tỷ lệ quyết định 50%; hoàn User max(50%, tỷ lệ hoàn trễ), nền tảng giữ phần còn lại, Expert 0. Bác bỏ thì quyết toán như ACCEPT (9.1, đã gồm hoàn trễ nếu có). Theo code hiện hành, tỷ lệ quyết định chấp thuận là 50%; khoản hoàn thực tế lấy max(50%, tỷ lệ hoàn trễ đã ghi), không cộng dồn.

| Dispute Outcome | Căn cứ | Hoàn User | Payout Expert | Phí nền tảng | Final Status |
|---|---|---|---|---|---|
| RESOLVE_UPHELD | Khiếu nại được chấp thuận; tỷ lệ quyết định 50%, không cộng dồn hoàn trễ | max(50%, LateRefundPct)% | 0% | 100 − max(50%, LateRefundPct)% | RESOLVED |
| RESOLVE_REJECTED | Khiếu nại không được chấp thuận | Như ACCEPT (9.1): 0%, hoặc L% nếu bàn giao trễ | Như ACCEPT (9.1) | Như ACCEPT (9.1) | RESOLVED |
| WITHDRAWN | User rút khiếu nại trước khi có quyết định | Như ACCEPT (9.1): 0%, hoặc L% nếu bàn giao trễ (LATE_DELIVERY) | Như ACCEPT (9.1) | Như ACCEPT (9.1) | COMPLETED |

Bàn giao trễ nhưng chưa quá số giờ tối đa: hoàn trễ và hoàn khiếu nại không cộng dồn, hệ thống lấy mức cao hơn. Ví dụ giá 2.000.000, P = 40%, L = 20% (thứ tự hoàn User / Expert / nền tảng): bác bỏ → 400.000 / 1.200.000 / 400.000 (như ACCEPT, giữ hoàn trễ); chấp thuận → 1.000.000 / 0 / 1.000.000 (mức 50% cao hơn L). Quá số giờ tối đa mà chưa bàn giao thì Case đã DELIVERY_OVERDUE (hoàn 100%), không qua tranh chấp.

### 9.4 Quy tắc áp dụng Matrix

| Tình huống | Matrix áp dụng |
|---|---|
| Expert hoàn tất → User ACCEPT | Normal Completion (COMPLETED) |
| Expert hoàn tất → hết thời hạn nghiệm thu không có action | Normal Completion (AUTO_CONFIRMED) |
| Case bị dừng trước bàn giao | Termination |
| User không phản hồi Formal IR | Termination (USER_NON_RESPONSE), quyết toán ngay |
| User REPORT_ISSUE → DISPUTED | Chưa Settlement – giữ tiền |
| Dispute có quyết định cuối | Dispute |
| User rút khiếu nại | Normal Completion (COMPLETED) |
| CANCELLED_UNPAID (hết hạn hoặc User rút khi chưa thanh toán) | Không áp dụng Settlement Matrix |
| User rút yêu cầu tại PENDING_EXPERT_RESPONSE (đã thanh toán) | Termination (USER_WITHDRAWN): refund 100% User |
| Expert DECLINE / hết chỗ / không phản hồi / dịch vụ bị tạm ngưng trước khi ACCEPT | Termination: refund 100% User |
| Expert dừng rà soát sau khi ACCEPT, trước khi bàn giao | Termination (EXPERT_WITHDREW): refund 100% User |
| User muốn hủy tại AWAITING_ACCEPTANCE | Không dùng Cancel; dùng ACCEPT hoặc REPORT_ISSUE |
| Tiền Case đến trễ / trùng / sai số tiền | Payment Exception Policy (mục 15) |

Tỷ lệ khi không phản hồi và không bàn giao trong các bảng là mức mặc định; Case dùng NoResponseRefundPct, NoResponseExpertPct và NoDeliveryRefundPct đã chốt khi tạo. Không dùng giá trị mặc định để tính lại Case cũ.

Nguyên tắc quyết toán: Mỗi Review Case chỉ có một Final Settlement Outcome cho cùng khoản thanh toán. Refund + Expert Payout + Platform Fee phải bằng 100% Gross Amount. Retry không được tạo giao dịch trùng. Expert Payout được chi sau 7 ngày kể từ khi Settlement hoàn tất (settlement.payout_hold_period) để đối soát với cổng thanh toán và xử lý ngoại lệ thanh toán. Hiện trạng: đã có. Quyết toán tạo lệnh `EXPERT_PAYOUT` (chờ 7 ngày, `HoldDays`, rồi nhân viên có 2 ngày làm việc để chuyển, `DueWorkingDays`) và lệnh `USER_REFUND` (chuyển được ngay); nhân viên chuyển khoản tay bằng ứng dụng ngân hàng tới tài khoản đã duyệt của người nhận rồi ghi kết quả; mỗi lệnh gửi một lần và thử lại tối đa 3 lần (`MaxAttempts` = 4) (billing/Domain/PayoutTransaction.cs:58-71,144). Hệ thống không tự chuyển tiền.

### 9.5 Hiển thị kết quả quyết toán cho từng bên (BR-M60, theo code `prod` daef6df0)

| Bên | Thấy | Không thấy |
|---|---|---|
| User, trước khi gửi Review Request | Số tiền được hoàn nếu: bàn giao trễ, Expert không bàn giao, không trả lời yêu cầu bổ sung (ghi rõ không được hoàn), khiếu nại được chấp thuận; tính từ giá và quy tắc sẽ chốt vào Case | %, phí nền tảng, phần của Expert |
| User, trên trang Case và biên nhận | Số đã thanh toán và số được hoàn cho mình (giao trễ, không bàn giao, không trả lời yêu cầu bổ sung, nghiệm thu, khiếu nại được chấp thuận) | %, phí nền tảng, phần của Expert |
| Expert, trên trang Case | Số tiền thực nhận (bình thường, giao trễ, User không trả lời) | %, phí nền tảng, phần hoàn cho User |

Ví dụ giá 2.000.000 VND, P = 40%, L = 20%: trước khi gửi, User thấy được hoàn 400.000 khi trễ, 2.000.000 khi không bàn giao, 0 khi không trả lời yêu cầu bổ sung, 1.000.000 khi khiếu nại được chấp thuận. Màn đặt giá của Expert (8.2) vẫn hiện P% và Thực nhận; thông tin công khai trên Marketplace (8.1) đã giấu phí nền tảng và Thực nhận.

**Giao diện hàng chờ hoàn/chi trả (06/12/2026):** Hàng chờ phân biệt USER_REFUND (hoàn khách) và EXPERT_PAYOUT (chi chuyên gia). Khi đang chờ tài khoản nhận được duyệt, giao diện ẩn thao tác chuyển tiền và chỉ cho thao tác giữ theo các điều kiện sẵn có; thông báo thiếu/chưa duyệt tài khoản hoàn tiền gọi đúng tài khoản khách, không gọi tài khoản chuyên gia. Không đổi tỷ lệ, thời hạn giữ hoặc cơ chế chuyển khoản tay (PayoutsTable.tsx; payoutsApi.ts).

## 10. POL-DSP – Chính sách giải quyết tranh chấp

| Mục | Quy định |
|---|---|
| Mở tranh chấp | User REPORT_ISSUE khi Case ở AWAITING_ACCEPTANCE; mỗi Case một lần; mã lý do DELIVERABLE_INCOMPLETE, OBLIGATION_NOT_MET hoặc PROFESSIONAL_JUDGMENT (bàn giao trễ không phải lý do khiếu nại, Quy tắc bàn giao trễ đã tự hoàn); mô tả bắt buộc |
| Người xử lý | System Admin có quyền Dispute Resolve; hàng chờ xếp theo hạn quyết định; bộ lọc Đã xử lý xem lại khiếu nại đã đóng (RESOLVED, WITHDRAWN), kèm kết quả, tỷ lệ hoàn và ghi chú quyết định |
| Giải trình | Expert gửi được một bản giải trình trong 1 ngày làm việc kể từ lúc mở khiếu nại (`review.dispute_statement_days`); nhắc trong ứng dụng 3 giờ trước hạn; hết hạn thì không gửi được (theo code `prod` 66aa7272, PR #96) |
| Bằng chứng | User và Expert nộp thêm tệp bằng chứng tới hạn giải trình (1 ngày làm việc kể từ lúc mở khiếu nại), nếu System Admin gia hạn thì tới hạn quyết định mới; quá hạn thì từ chối (DISPUTE_EVIDENCE_CLOSED; PR #126); quy định tệp như 14.4; trên trang Case, bằng chứng hiện trong khung khiếu nại, tách theo bên gửi; mọi bên xem Case đều thấy tệp tách theo bên gửi, System Admin thấy thêm dấu tệp nộp khi tranh chấp (theo code `prod` 66aa7272, PR #96; PR #108) |
| Quyết định | Chỉ khi đã có giải trình hoặc đã hết hạn giải trình. Chấp thuận (tỷ lệ quyết định 50%; hoàn User max(50%, tỷ lệ hoàn trễ), nền tảng giữ phần còn lại, Expert 0) hoặc bác bỏ (quyết toán như ACCEPT), kèm ghi chú bắt buộc; lưu người quyết định và thời điểm |
| Thời hạn | 2 ngày làm việc (review.dispute_sla_hours), gia hạn một lần thêm 2 ngày làm việc tính từ hạn cũ (nút Gia hạn quyết định), bắt buộc lý do tối thiểu 10 ký tự; hệ thống lưu người gia hạn, thời điểm và lý do; được gia hạn cả khi đã quá hạn (khi đó hạn mới có thể vẫn nằm trong quá khứ); User và Expert nhận thông báo trong ứng dụng kèm hạn mới; hạn giải trình không mở lại (PR #125); quá hạn thì hàng chờ cảnh báo, chuông System Admin tách riêng số khiếu nại quá hạn, hộp thư vận hành nhận email nhắc mỗi 24 giờ cho tới khi có quyết định; ở lần nhắc đầu của mỗi hạn, User và Expert nhận thông báo trong ứng dụng rằng quyết định đang chậm, tiền vẫn được giữ (theo code `prod` daef6df0); không tự quyết định. Cam kết vận hành (nhóm chốt 26/11/2026, hệ thống không tự kiểm): khiếu nại quá hạn được quyết định chậm nhất 3 ngày làm việc sau hạn; hệ thống không tự chia tiền khi quá hạn |
| Rút khiếu nại | User rút trước khi có quyết định → Case COMPLETED |
| Thông báo | Hộp thư vận hành nhận email khi có tranh chấp mới |

Dispute Outcome không được quyết định chỉ vì User không đồng ý với kết luận CANNOT_VERIFY. Dispute không tự đổi Review Result. Chưa triển khai, chờ nhóm quyết định: chuyển cấp tranh chấp chuyên môn tới Chuyên gia độc lập, lưu danh mục bằng chứng đã xem xét trong quyết định.

## 11. POL-AUD – Chính sách Audit & Version Retention

- Mọi quyết định quan trọng phải lưu actor, decision/outcome, timestamp, reason/note và reference tới evidence/version áp dụng.

- Không ghi đè các version bất biến: Confirmed Input Snapshot, AI Draft Version đã lưu, Verified Version (khi triển khai) và các version nguồn tri thức đã được dùng cho quyết định lịch sử.

- Settlement tính theo các giá trị đã chốt vào Case (13.1) và lưu lại các tỷ lệ đã dùng, để không áp chính sách mới cho giao dịch lịch sử.

- Thời gian lưu trữ tối thiểu 10 năm (audit.retention_period) cho Audit Trail, giao dịch Payment/Refund/Settlement/Payout và các version gắn với quyết định lịch sử, theo mức lưu trữ tài liệu kế toán dùng để ghi sổ và lập báo cáo tài chính; cần pháp chế xác nhận trước production.

## 12. Configuration Catalogue – Danh mục tham số cấu hình hiện hành

| Config Key | Giá trị | Đơn vị | Policy | Trạng thái |
|---|---|---|---|---|
| knowledge.crawl_interval | 1 (thứ Hai 02:00) | tuần | POL-KNW | Đã chốt (04/12/2026, theo thầy Thức) |
| booking.payment_timeout | 15 | phút | POL-MKT | Đã chốt (2026-10-24; trả bằng chuyển khoản payOS) |
| payment.link_expiry | 15 (mã payOS; mã Case không quá hạn thanh toán của Case, đã triển khai) | phút | POL-PAY | Đã chốt |
| review.expert_response_reminder_before | 3 | giờ | POL-MKT | Đã chốt (2026-10-24) |
| review.user_information_timeout | 3 (Quy tắc User không phản hồi, theo dịch vụ; 1–3) | ngày làm việc | POL-REV | Theo code `prod` e4143d48; theo code: 1–3 ngày làm việc, mặc định 3; không phải 72 giờ lịch |
| review.acceptance_window | 1 (tự xác nhận khi hết 1 ngày làm việc sau bàn giao; nhắc User trong ứng dụng và qua email vài giờ trước hạn) | ngày làm việc | POL-SET | Đã chốt (họp 11/11/2026); cách nhắc theo hệ thống (19/11/2026) |
| termination.user_cancel.refund_rate | Không áp dụng (không hủy sau khi Expert ACCEPT) | % | POL-SET | Đã bỏ (2026-11-01) |
| termination.user_cancel.expert_payout_rate | Không áp dụng | % | POL-SET | Đã bỏ (2026-11-01) |
| termination.user_cancel.platform_fee_rate | Không áp dụng | % | POL-SET | Đã bỏ (2026-11-01) |
| dispute.upheld_refund_rate | 50 (chấp thuận: tỷ lệ quyết định 50%; hoàn User max(50%, tỷ lệ hoàn trễ), nền tảng giữ phần còn lại, Expert 0; bác bỏ: quyết toán như ACCEPT); System Admin không nhập tỷ lệ khác | % | POL-SET | Theo code `origin/prod` `85d94511` |
| settlement.payout_hold_period | 7 | ngày | POL-SET | Đã chốt; đã có (`PayoutTransaction.HoldDays`) |
| knowledge.index_retry_limit | 3 | lần | POL-KNW | Đã chốt; thử lại thủ công (`KB_INDEX_MAX_RETRY`) |
| chat.clarification_limit | 2 | vòng | POL-AI | Đã chốt – Gap 2 |
| chat.credit_per_query | 0 khi tắt cờ; 1.000 khi bật cờ (System Admin đổi được 0–100.000.000) | credit | POL-CRD | Đã chốt (nhóm, 19/11/2026) |
| draft.export_charge | 0 (xuất bản nháp không tính phí, kể cả khi bật cờ) | credit | POL-CRD | Đã chốt (nhóm, 19/11/2026) |
| ai.billing_enabled | FALSE (System Admin bật qua `/api/v1/admin/ai-billing`) | boolean | POL-CRD | Đã chốt (nhóm, 19/11/2026) |
| ai.free_quota | Tắt (mặc định); System Admin bật và đặt số lượt 0–100.000 (mặc định 10) qua `/api/v1/admin/ai-billing`, xem 6.0 | lượt / User | POL-CRD | Đã chốt (nhóm, 19/11/2026) |
| ai.draft_credit_cost | 2.000 mỗi lần tạo bản nháp khi bật cờ (tính cả khi NOT_READY; System Admin đổi được) | credit | POL-CRD | Đã chốt (nhóm, 19/11/2026) |
| payment.topup_amount | 10.000–50.000.000, 1 VND = 1 Credit, không có gói | VND | POL-CRD | Đã chốt (nhóm, 19/11/2026) |
| review.dispute_sla_hours | 2, gia hạn một lần thêm 2 | ngày làm việc | POL-DSP | Theo code `prod` e4143d48 (thay 48 giờ) |
| review.dispute_statement_days | 1 (Expert gửi giải trình; nhắc 3 giờ trước hạn; System Admin chờ giải trình hoặc hết hạn mới quyết định) | ngày làm việc | POL-DSP | Theo theo code `prod` 66aa7272, PR #96 (hằng số trong code) |
| audit.retention_period | 10 | năm | POL-AUD | Đã chốt |
| review.expert_response_sla_hours | 1 | ngày làm việc | POL-MKT | Đã chốt (họp 11/11/2026) |
| chat.clarification_timeout_hours | 24 | giờ | POL-AI | Đã chốt – Gap 2 |
| chat.credit_capture_trigger | ANSWERED khi bật tính phí; kết quả khác/lỗi trả lại khoản giữ. Cờ tắt không giữ/trừ | event | POL-CRD | Theo code hiện hành |
| service.delivery_sla_value | 1 (rà soát tài liệu thuế TNDN); 8 giờ làm việc cho xác minh câu trả lời AI nếu có dịch vụ này | ngày làm việc | POL-MKT | Đã chốt (họp 11/11/2026) |
| service.delivery_sla_calendar_type | WORKING_DAYS (bỏ thứ Bảy, Chủ nhật, ngày lễ) | calendar type | POL-MKT | Đã chốt (họp 11/11/2026) |
| review.delivery_sla_pause_on_formal_information_request | TRUE | boolean | POL-MKT | Đã chốt – Gap 3 |
| expert.min_years_experience | 5 (mặc định, System Admin cấu hình trên hệ thống) | năm | POL-EXP-01 | Đã chốt (2026-10-22) |
| expert.reapply_not_eligible_days | 30 (tối thiểu và mặc định; System Admin chỉ được tăng, tối đa 365) | ngày | POL-EXP-REAPP | Đã chốt – Gap 4 |
| expert.reapply_competency_fail_days | 90 (tối thiểu và mặc định; System Admin chỉ được tăng, tối đa 365) | ngày | POL-EXP-REAPP | Đã chốt – Gap 4 |
| expert.reapply_manual_waiver_enabled | FALSE | boolean | POL-EXP-REAPP | Đã chốt – Gap 4 |
| expert.max_information_requests | 2 (System Admin cấu hình 1–5) | vòng | Quy định vận hành – Gate 1 và Gate 2 | Đã chốt (2026-10-22) |
| expert.review_sla_days | 7 (System Admin cấu hình 1–30; chỉ cảnh báo trong hàng chờ) | ngày | Quy định vận hành – Gate 1 và Gate 2 | Đã chốt (2026-10-22) |
| expert.review_claim_hours | 72 (mặc định, System Admin cấu hình 4–336 trên màn "Chính sách chuyên gia") | giờ | Quy định vận hành – nhận hồ sơ | Đã chốt (2026-10-22) |
| review.delivery_grace_period | 24 (số giờ trễ tối đa, mức hệ thống cài sẵn; System Admin đặt theo dịch vụ, tối đa 720) | giờ thuộc ngày làm việc | POL-REV | Theo hệ thống (19/11/2026) |
| review.late_delivery_penalty_percent | 20 (hoàn User 20%, lấy từ phần của nền tảng; Expert nhận phần còn lại); quá hạn không bàn giao hoàn 100% | % | POL-SET | Theo đề xuất của thầy Thức 20/11/2026, PR #94; thay mức 50% của họp 11/11/2026 |
| review.user_non_response_retained_percent | Hoàn User 0 / trả Expert 60 / nền tảng 40 | % | POL-SET | Đã chốt (họp 11/11/2026) |
| review.service_rule_limits | Khi System Admin lưu quy tắc theo dịch vụ: P 0–50; L 0–100 (không ràng buộc P + L); số giờ khấu trừ ≥ 0; số giờ trễ tối đa ≥ số giờ khấu trừ và ≤ 720; số ngày làm việc phản hồi 1–3; U + E ≤ 100. Sai thì từ chối lưu | ràng buộc | POL-SET | Đã chốt theo hệ thống (2026-11-03) |
| review.late_rule_binding_event | REVIEW_REQUEST_CREATED | event | POL-GOV | Đã chốt (2026-10-24) |
| review.result_attachment_max_size | 50 mỗi tệp, tối đa 10 tệp mỗi bên (User, Expert) trong một Case; tệp trùng tên và dung lượng bị từ chối | MB | POL-REV | Đã chốt theo hệ thống (2026-11-01) |
| review.result_attachment_types | PDF, JPEG, PNG, WebP, Word .docx | loại file | POL-REV | Đã chốt theo hệ thống (2026-11-01) |
| review.max_formal_ir_cycles | 2 | vòng | POL-REV | Đã chốt – G06 |
| review.max_total_valid_pause_duration | 6 (hệ quả của 2 Formal IR × tối đa 3 ngày làm việc; không có bộ đếm riêng) | ngày làm việc | POL-REV | Đã chốt theo hệ thống (2026-11-01) |
| review.user_non_response_dispute_window | Không áp dụng (USER_NON_RESPONSE quyết toán ngay) | giờ | POL-DSP | Đã chốt theo hệ thống (2026-11-01) |
| payment.late_topup_handling | Tiền Case đến sau hạn: không mở lại Case, đưa vào hàng chờ hoàn `USER_REFUND` | quy tắc | POL-PAY | Đã triển khai trên `origin/prod` `85d94511` |
| payment.duplicate_topup_handling | Chỉ ghi nhận một lần; mỗi Case một khoản giữ | quy tắc | POL-PAY | Theo code (TopupCrediting.cs:43-60) |
| payment.mismatch_auto_credit | FALSE (từ chối `PAYMENT_AMOUNT_MISMATCH`) | boolean | POL-PAY | Theo code (billing/Application/Common/ITopupCrediting.cs:10) |
| review.policy_binding_event | REVIEW_REQUEST_CREATED | event | POL-AUD | CRITICAL G05 – Đã chốt |
| expert.final_approval_days | 3 (System Admin cấu hình 1–30; chỉ cảnh báo, không tự duyệt) | ngày | Quy định vận hành – Duyệt cuối | Đã chốt (2026-10-23) |
| expert.near_threshold_extra_years | 1 (System Admin cấu hình 0–5) | năm | Quy định vận hành – Sàng lọc | Đã chốt (2026-10-21) |
| expert.violation_window_days | 90 | ngày | POL-MKT | Theo đề xuất của thầy Thức 20/11/2026, PR #93 (hằng số trong code) |
| expert.violation_points | LATE 1, WITHDREW 2, DISPUTE_UPHELD 2, NO_DELIVERY 3 | điểm | POL-MKT | Theo đề xuất của thầy Thức 20/11/2026, PR #93 (hằng số trong code) |
| expert.violation_hide_at / suspend_at | 6 / 9 | điểm | POL-MKT | Theo đề xuất của thầy Thức 20/11/2026, PR #93 (hằng số trong code) |
| expert.violation_max_excuses | 2 | vi phạm / 90 ngày | POL-MKT | Theo đề xuất của thầy Thức 20/11/2026, PR #93 (hằng số trong code) |
| expert.violation_excuse_request_days / max_files | 2 / 5 | ngày / tệp | POL-MKT | Theo đề xuất của thầy Thức 20/11/2026, PR #93 (hằng số trong code) |
| review.max_delivery_extension_days | 2 (một lần mỗi Case, cần User đồng ý) | ngày làm việc | POL-REV | Theo đề xuất của thầy Thức 20/11/2026, PR #93 (hằng số trong code) |
| screening.ai_timeout | 10 (tham số kỹ thuật trong cấu hình service, không trên màn admin) | phút | Quy định vận hành – Sàng lọc | Đã chốt (2026-10-21) |
| pricing.min_fee | 500.000 (System Admin cấu hình) | VND | POL-MKT | Đã chốt (2026-10-23) |
| pricing.max_fee | 30.000.000 (System Admin cấu hình) | VND | POL-MKT | Đã chốt (2026-10-23) |
| pricing.price_step | 10.000 | VND | POL-MKT | Đã chốt (2026-10-23) |
| pricing.turnaround_min_days | Không dùng | ngày làm việc | POL-MKT | Thời gian trả kết quả cố định 1 ngày làm việc (theo code `prod` e4143d48) |
| pricing.turnaround_max_days | Không dùng | ngày làm việc | POL-MKT | Như trên |
| pricing.platform_fee_percent | 40 tạo sẵn; khung 0–50, System Admin đặt theo dịch vụ | % | POL-SET | Đã chốt (họp 11/11/2026) |
| pricing.platform_fee_notice_days | 7 (khoảng 1–30); áp dụng cho P% và quy tắc theo dịch vụ; khung giá có hiệu lực ngay | ngày | POL-MKT | Đã chốt (2026-10-23) |
| pricing.change_warning_percent | 50 (chỉ cảnh báo, không chặn) | % | POL-MKT | Đã chốt (2026-10-23) |
| marketplace.max_concurrent_requests | Sức chứa: khung 1–20 (ExpertProfile.MaxCapacity), Expert tự đặt | Case | POL-MKT | Đã chốt theo hệ thống (2026-11-01) |
| marketplace.featured_max_late | 1 (System Admin cấu hình) | yêu cầu / 90 ngày | POL-MKT | Đã chốt (2026-10-23) |
| marketplace.featured_min_rating | 4,5 (System Admin cấu hình) | sao | POL-MKT | Đã chốt (2026-10-23) |

**Tham số kỹ thuật bổ sung 06/12/2026:** Services:AiServiceTimeoutSeconds của workflow mặc định 120 giây, là giới hạn HTTP cho AI drafting client; cấu hình triển khai có thể ghi đè. Không phải Delivery SLA của Case hoặc thời hạn làm rõ chat. Giới hạn listing collection phía ingestion là 30 giây riêng biệt (DependencyInjection.cs; ListCollectionDocuments.cs).

## 13. POL-GOV – Chốt giá trị vào Case & quản trị Actor (Value Binding & Actor Governance)

**13.1 Chốt giá trị vào Case:** Khi tạo Review Case, hệ thống lưu trực tiếp vào Case: Giá, P%, Quy tắc bàn giao trễ, Quy tắc User không phản hồi, mã dịch vụ và bản ghi giá. Không lưu mã Pricing Version, Service Version hay Policy Version. Case dùng các giá trị đã chốt cho toàn bộ vòng đời; thay đổi về sau không hồi tố.

**13.2 Expert Governance Unit:** Gate 1 Eligibility thuộc cấp Expert/Expert Eligibility Application; Gate 2 và Final Approval thuộc Expert-Service Qualification. Approval/FAIL của một Service không mặc nhiên áp dụng cho Service khác.

**13.3 Actor & Segregation of Duties:** Authorized Reviewer, Final Approver, Dispute Resolver và Independent Expert Reviewer là Functional Actors theo permission/assignment; không bắt buộc là global RBAC Role riêng. Khi áp dụng kiểm soát hai lớp, người Gate 2 Review không được đồng thời Final Approve cùng Expert-Service Qualification. Hệ thống phải lưu actor, permission/assignment, decision và timestamp.

## 14. POL-REV-CRIT – Delivery, Cancellation & Formal Information Request

**14.1 Bàn giao trễ:** Không có cờ OVERDUE. Bàn giao trễ nhưng chưa quá số giờ tối đa (mặc định 24 giờ) → khi quyết toán hoàn User 20% lấy từ phần của nền tảng, Expert vẫn nhận phần của mình; với P = 40%: User 20%, nền tảng 20%, Expert 60% (9.1, LATE_DELIVERY). Quá Delivery Deadline + số giờ tối đa mà chưa bàn giao → Case DELIVERY_OVERDUE (trạng thái kết thúc), hoàn 100% (đề xuất của thầy Thức 20/11/2026, PR #94). Số giờ tối đa chỉ đếm giờ thuộc ngày làm việc: mỗi ngày làm việc tính đủ 24 giờ, bỏ trọn thứ Bảy, Chủ nhật, ngày lễ (PR #125). Ví dụ hạn bàn giao 17:00 thứ Sáu, 24 giờ: hết khung lúc 17:00 thứ Hai (trước đây 17:00 thứ Bảy); 72 giờ: hết lúc 17:00 thứ Tư. Con số "trễ X giờ" trên trang Case vẫn là số giờ thực tế. Các con số do System Admin đặt theo dịch vụ và được chốt vào Case lúc User gửi Review Request.

| Case Phase | User action | Financial treatment | Result |
|---|---|---|---|
| AWAITING_PAYMENT | WITHDRAW, hoặc không thanh toán trong 15 phút | Không Settlement | CANCELLED_UNPAID |
| PENDING_EXPERT_RESPONSE (đã thanh toán, Expert chưa ACCEPT) | WITHDRAW | Refund User 100%; Expert 0%; Platform 0% | WITHDRAWN |
| IN_REVIEW / AWAITING_USER_INFORMATION | Không rút, không hủy (sau khi Expert ACCEPT) | — | Theo review flow |
| AWAITING_ACCEPTANCE | Không dùng CANCEL | ACCEPT hoặc REPORT_ISSUE | Theo Acceptance/Dispute flow |
| DISPUTED | Chỉ được rút khiếu nại | Rút → quyết toán như ACCEPT | COMPLETED hoặc RESOLVED |

**14.2 Formal Information Request Governance:** Chỉ Formal IR có cấu trúc, liên quan trực tiếp đến dữ liệu/evidence cần cho T1–T6 mới tạm dừng Delivery Deadline. Chat thông thường không tạm dừng. Tối đa 2 Formal IR mỗi Case (review.max_formal_ir_cycles). Đạt giới hạn mà vẫn thiếu thông tin thì Expert kết luận trên dữ liệu hiện có (VERIFIED hoặc CANNOT_VERIFY), không tạo thêm Formal IR. Mỗi Formal IR được báo cho User trong ứng dụng và qua email.

Hạn phản hồi lấy từ Quy tắc User không phản hồi đã chốt vào Case (cài sẵn 3 ngày làm việc). Thời gian chờ User phản hồi không tính vào thời gian bàn giao của Expert (BR-M31). Quá hạn mà User chưa phản hồi thì Case TERMINATED (USER_NON_RESPONSE) và quyết toán ngay theo tỷ lệ đã chốt (không hoàn cho User; Expert 60%, nền tảng 40%; 9.2, họp 11/11/2026). User không khiếu nại quyết định này; muốn tiếp tục thì tạo Review Request mới. Mỗi lần tối đa 3 ngày làm việc và tối đa 2 Formal IR nên tổng thời gian tạm dừng không vượt quá 6 ngày làm việc.

**14.3 Dịch vụ của Expert bị tạm ngưng khi đang có Case:** Khi System Admin tạm ngưng một dịch vụ của Expert, các Case PENDING_EXPERT_RESPONSE của dịch vụ đó được đóng EXPERT_DECLINED (lý do SERVICE_SUSPENDED), hoàn 100% ngay. Case AWAITING_PAYMENT bị từ chối thanh toán vì Expert không còn đạt Marketplace Eligible và tự đóng CANCELLED_UNPAID khi hết hạn. Case đã IN_REVIEW trở đi tiếp tục theo quy trình bình thường.

**14.4 Tệp đính kèm:** **Quyền tải theo trạng thái (06/12/2026):** Ngoài tranh chấp, User chỉ tải thêm tệp khi Case AWAITING_USER_INFORMATION (Expert đang yêu cầu bổ sung); User không tải thêm ở IN_REVIEW hoặc AWAITING_ACCEPTANCE. Expert tải được ở IN_REVIEW, AWAITING_USER_INFORMATION và AWAITING_ACCEPTANCE. Khi DISPUTED, cả hai bên chỉ tải được trong hạn nộp bằng chứng; quá hạn trả DISPUTE_EVIDENCE_CLOSED. Trạng thái không cho tải trả ATTACHMENTS_CLOSED (ReviewCase.Attachments.cs). Quy tắc này không thay điều kiện chọn tài liệu đầu vào lúc tạo Case. **Định dạng, số lượng và thu hồi:** Trong Chat của Case, trong kết quả rà soát, khi User trả lời Formal IR (PR #97; tệp lưu kèm người tải và thời điểm, thuộc nhóm bằng chứng của User nếu sau đó có khiếu nại) và khi tranh chấp (mục 10), hai bên được đính kèm PDF, JPEG, PNG, WebP hoặc Word .docx; tối đa 50 MB mỗi tệp và 10 tệp mỗi bên (User, Expert) trong một Case; vượt giới hạn bị từ chối (ATTACHMENT_LIMIT); định dạng xác định theo nội dung tệp. Tệp trùng tên và dung lượng với tệp đã có trong Case bị từ chối (ATTACHMENT_DUPLICATE). Người tải được thu hồi tệp của chính mình: Expert bất cứ lúc nào trước khi bàn giao, các trường hợp khác trong 15 phút sau khi tải; không thu hồi khi tranh chấp hay Case đã đóng (ATTACHMENT_NOT_REMOVABLE). Tệp lưu trên kho lưu trữ đối tượng của nền tảng.

**14.5 Đánh giá Expert:** Sau khi Case kết thúc ở COMPLETED, AUTO_CONFIRMED hoặc RESOLVED, User đánh giá Expert một lần từ 1 đến 5 sao, kèm nhận xét tùy chọn; không sửa được; cộng vào rating trung bình trên Marketplace.

**14.6 Thông báo & bảo mật liên hệ:** Mỗi lần Case chuyển trạng thái, bên liên quan được thông báo trong ứng dụng. User nhận thêm email khi được hoàn tiền, khi Expert bàn giao, khi Case kết thúc, khi Expert đặt câu hỏi và khi Expert xin gia hạn bàn giao (14.7); Expert nhận thông báo trong ứng dụng (gồm yêu cầu mới, nhắc 3 giờ trước hạn phản hồi và kết quả xin gia hạn), và thêm email khi phí nền tảng sắp thay đổi hoặc thay đổi đang chờ bị hủy, hoặc khi khung giá mới đẩy giá ra ngoài khung (PR #140); riêng yêu cầu mới và lời nhắc 3 giờ trước hạn phản hồi được gửi thêm qua email liên hệ trên hồ sơ Expert (nếu có), các thông báo khác chỉ trong ứng dụng (Case tạo trước PR #129 chỉ có thông báo trong ứng dụng). Khiếu nại quá hạn quyết định: hai bên nhận thông báo trong ứng dụng ở lần nhắc đầu của mỗi hạn (mục 10). Khi hạn quyết định khiếu nại được gia hạn, hai bên nhận thông báo trong ứng dụng kèm hạn mới. Mỗi bên chỉ thấy số tiền của mình (9.5). Không bên nào được biết email hay thông tin liên hệ của bên kia; mọi trao đổi đi qua Chat của Case.

**14.7 Xin gia hạn bàn giao (đề xuất của thầy Thức 20/11/2026, PR #93):** Khi Case ở IN_REVIEW và chưa quá Delivery Deadline, Expert xin gia hạn một lần cho mỗi Case: 1 hoặc 2 ngày làm việc, bắt buộc lý do. User đồng ý hoặc từ chối trước Delivery Deadline. Đồng ý → Delivery Deadline cộng thêm số ngày làm việc đó tính từ hạn hiện tại, khung giờ trễ, mốc DELIVERY_OVERDUE và việc tính vi phạm LATE (8.6) đi theo hạn mới. Từ chối hoặc không trả lời → hạn giữ nguyên. Gia hạn không đổi tiền. Yêu cầu và câu trả lời hiện trên trang Case; khi Expert xin, User nhận thông báo trong ứng dụng và email; khi User đồng ý hoặc từ chối, Expert nhận thông báo trong ứng dụng (PR #95).

## 15. POL-PAY – Payment Exception Policy

Payment Transaction lifecycle phải tách khỏi Review Case lifecycle. Case status không thay thế Payment/Refund/Settlement status. Review Case được trả bằng chuyển khoản qua payOS nên các ngoại lệ dưới đây ảnh hưởng trực tiếp tới Case.

| Exception | Case treatment | Payment treatment | Nguyên tắc |
|---|---|---|---|
| Tiền Case đến sau hạn thanh toán | Case không mở lại (CANCELLED_UNPAID) | Đưa vào hàng chờ hoàn `USER_REFUND`, nhân viên chuyển trả; Billing báo Workflow (`CaseFeePaidEvent`) nên chạy cả khi User đã đóng trang | Đã triển khai trên `origin/prod` `85d94511` (commit `098cc5e8` đã gộp). |
| payOS báo trùng | Không ảnh hưởng | Chỉ ghi nhận một lần; mỗi Case một khoản giữ (TopupCrediting.cs:43-60) | Idempotency bắt buộc |
| Sai số tiền | Không giữ tiền cho Case | Từ chối `PAYMENT_AMOUNT_MISMATCH` (ITopupCrediting.cs:10) | CHƯA XÁC MINH: chưa có quy trình đối soát cho khoản này |
| Nạp ví Credit (phí AI) đến trễ / trùng | Không liên quan Case | Cộng ví một lần | Idempotency bắt buộc |


**Chính sách hồ sơ chuyên gia đang xét:** Chính sách chuyên gia được đọc theo giá trị hiện hành tại thời điểm xử lý (nhận/xét hồ sơ, tính hạn cảnh báo), không chốt toàn bộ chính sách khi nộp. Đổi cấu hình có thể ảnh hưởng hồ sơ đang xét và hạn hiển thị. Quyết định đã ra giữ số năm tối thiểu đã áp dụng và Earliest Reapply At đã lưu; không tự tính lại quyết định cũ (ExpertPolicyProvider.cs; DecideEligibility.cs; DecideCompetency.cs; QualificationDescriber.cs).

**Đầy đủ các nhánh bàn giao trễ:** Tỷ lệ hoàn khi bàn giao: đúng hạn = 0%; trễ không quá số giờ khấu trừ = L%; vượt số giờ khấu trừ nhưng chưa tới số giờ trễ tối đa = 100%. Đến số giờ trễ tối đa mà chưa bàn giao thì DELIVERY_OVERDUE; hoàn theo NoDeliveryRefundPct đã chốt (mặc định hiện hành 100%). Cả hai ngưỡng giờ chỉ đếm giờ thuộc ngày làm việc; mức mặc định 24/24 làm nhánh bàn giao hoàn 100% không phát sinh (ReviewCase.Review.cs; ReviewCase.Closing.cs).

## Lịch sử thay đổi

| Ngày | Người sửa | Thay đổi |
|---|---|---|
| 17/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | 8.2: giá chỉ đặt theo loại văn bản, bỏ giá mặc định, bật/tắt theo loại (BR-M64); phạm vi Case 1 văn bản/1 kỳ, 1 ngày (BR-M63). |
| 17/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | 8.1: thêm (2a) Chuyên gia quen khi đã chọn loại văn bản/tìm kiếm; Bộ lọc thêm Loại văn bản (BR-M61). |
| 10/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | 8.1: Sắp xếp Đề xuất theo góp ý hội đồng 07/12 (còn chỗ → điểm vi phạm → điểm hiệu chỉnh mốc 3; vị trí 3, 6, 9 cho Chuyên gia mới, xoay vòng theo ngày; nhãn cạnh số sao thật; công khai tiêu chí), bỏ khu Chuyên gia mới; Bộ lọc bỏ Đánh giá từ 4 ★, thêm Phí tối đa và Kinh nghiệm. 12: thêm DISPUTE_UPHELD 2 cho khớp 8.6. Căn cứ: file 07 mục 10A.1, MarketplaceRanking.cs, ViolationRules.cs:16-22. |
| 06/12/2026 | Codex (theo yêu cầu người dùng) | Đồng bộ prod 827d0b31: quyền tải tệp theo vai trò/trạng thái; bật/tắt mẫu; chặn duyệt khi chưa bóc tách; Collection AI; giao diện hoàn/chi trả; cập nhật và thêm kịch bản, chưa chạy thực nghiệm. |
| 05/12/2026 | Codex (theo yêu cầu cập nhật theo code) | Đồng bộ origin/prod 85d94511: thanh toán/hoàn riêng Case, chính sách hồ sơ theo thời điểm xử lý, đủ nhánh hoàn trễ, vòng đời tri thức, AI billing, cấu hình và test case; không xác nhận triển khai thực tế. |
| 23/10/2026 | Phạm Lê Hoàng Phúc | Phí nền tảng 20% ghi cứng đổi thành P% do System Admin đặt theo dịch vụ, chốt vào Case (mục 1, đầu mục 9, ma trận 9.1–9.3). |
| 30/10/2026 | Phạm Lê Hoàng Phúc | POL-EXP, 8.1 POL-MKT-01, 8.2 POL-MKT-02, các quy định vận hành Flow 1 và tham số Flow 1 trong mục 12 sửa theo các kế hoạch trong `docs/plans/`. |
| 01/11/2026 | Phạm Lê Hoàng Phúc | Phần đặt yêu cầu/thanh toán (8.3, 9, 12, 13.1, 14, 15) sửa theo thứ tự thanh toán mới (thầy Thức, 24/10/2026). |
| 01/11/2026 | Phạm Lê Hoàng Phúc | Thanh toán Review Case chốt theo code: trả từ ví Credit (nạp ví qua payOS), hoàn tiền về ví. |
| 01/11/2026 | Huỳnh Quang Trí | Bản Trí gửi: Flow 5 và quy tắc liên quan sửa theo hệ thống đã triển khai; tên trạng thái theo code (`EXPERT_DECLINED`, `EXPERT_TIMEOUT`, `DELIVERY_OVERDUE`, `AUTO_CONFIRMED`). Bản 2: thêm `WITHDRAWN`, giới hạn 72 giờ cho mỗi lần hỏi thêm thay cho bộ đếm 144 giờ, email nhắc tranh chấp quá hạn. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Chuẩn hóa định dạng chung; gom các mục chưa đánh số vào 3.3–3.7 và 8.2; mục 1 và 11 bỏ Policy Version theo Phụ lục B.1 của Trí; dọn Configuration Catalogue (bỏ key trùng và key của luồng cũ); bỏ "ngày tự bật do Expert hẹn". |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bỏ bảng C1–C5 và danh sách T1–T6 lặp ở 3.2.1, trỏ về 00 mục 5–6. Mục 12 là nguồn duy nhất của giá trị cấu hình. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | 8.1: ghi rõ cách đếm chỗ theo bản ghi chỗ của từng Case, khớp nhánh feature/review-case của Trí (bảng expert_case_slot). |
| 03/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Đối chiếu với code nhánh feature/review-case: 8.1 tắt Nhận yêu cầu không hủy yêu cầu đang chờ nhận; khóa tài khoản ghi rõ chưa triển khai; thêm đoạn sắp xếp/lọc/thông tin công khai đang có, phần còn lại đánh dấu chưa triển khai; 9 công thức chung chỉ cho hoàn tất đúng hạn và tranh chấp; 9.3 rút khiếu nại quyết toán như ACCEPT (có khấu trừ trễ) và ghi lưu ý A1; 12 thêm ràng buộc quy tắc theo dịch vụ. |
| 03/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Quyết định nhóm: 9.3 quyết định tranh chấp áp lên kết quả như ACCEPT (giữ khấu trừ trễ), bỏ lưu ý A1; 10 bỏ SLA_BREACH; 9.2, 9.4 thêm EXPERT_WITHDREW; 12 cập nhật công thức dispute.partial.*. |
| 03/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | 8.1 Thông tin công khai: hiện trạng thái Đang nhận / Đã đủ case thay cho số chỗ trống. |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Sửa theo họp với thầy Thức 11/11/2026 (00 mục 3a): P mặc định 40%, khấu trừ thuế TNCN cho Expert; thời hạn theo ngày làm việc; Expert phản hồi và trả kết quả 1 ngày làm việc; nghiệm thu 1 ngày làm việc; hoàn 50% một mức (8.2, 8.3, 9, 12, 14); không có gói premium (6). |
| 11/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Nhóm chốt: dùng AI miễn phí, không trừ Credit; User chỉ trả tiền khi thuê chuyên gia. Các quy tắc tính Credit cho AI không áp dụng. |
| 17/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | 9.3: bỏ ví dụ P = 20%, L = 30% cũ; tính lại tranh chấp trên Case trễ theo dòng LATE_DELIVERY ở 9.1 (50/0/50), dòng WITHDRAWN bỏ trường hợp hoàn 100%; ghi rõ chỗ hệ thống và 05 còn lệch. |
| 18/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bỏ khấu trừ thuế TNCN cho Expert: mục 8, 9.1, ví dụ USER_NON_RESPONSE và tham số `settlement.expert_pit_withholding`. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Đối chiếu code nhánh `prod` và `feature/admin-knowledge-console`: số giờ trễ tối đa 72 → 24 (8.3, 9.1, 12, 14.1); nghiệm thu tự xác nhận khi hết 1 ngày làm việc, nhắc vài giờ trước hạn (8.3, 9.1, 12); tranh chấp chỉ chấp thuận (hoàn 50%, Expert 0) hoặc bác bỏ (9.3, 10, 12): bỏ tỷ lệ X% 0–100, dòng RESOLVE_PARTIAL, 3 key `dispute.partial.*` và ghi chú cũ về khấu trừ vào phần Expert. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | 6: thêm 6.0 ví Credit dùng chung cho phí chuyên gia và phí AI, nạp qua payOS 1 VND = 1 Credit, không có gói; cờ tính phí AI (10 lượt miễn phí, 1.000 / 2.000 Credit). 12: sửa `chat.credit_per_query`, `draft.export_charge`, thêm `ai.billing_enabled`, `ai.free_quota`, `ai.draft_credit_cost`, `payment.topup_amount`. Nhóm chốt 19/11/2026. |
| 19/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Bỏ 10 lượt AI miễn phí khi bật cờ tính phí AI (nhóm chốt 19/11/2026): trừ Credit ngay từ lần đầu. 6.0 và 12: `ai.free_quota` = 0; tên nhánh cờ AI đổi thành `feature/ai-flow1-integration`. |
| 20/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | 6.0 và 12: ghi chú cấu hình lượt AI miễn phí còn trong code (`FreeQuotaEnabled` mặc định tắt, `InitialFreeQuota` 10, chỉ cho chat); triển khai đúng chính sách với `FreeQuotaEnabled=false`. |
| 20/11/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | 12 và 14.4: tệp đính kèm tối đa 10 MB → 50 MB mỗi tệp, khớp hệ thống (`ReviewAttachment.MaxBytes`). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | 6.x, 9.1 (LATE_DELIVERY), 9.3, 12, 14.1: bàn giao trễ hoàn User L% từ phần của nền tảng, nền tảng giữ max(P − L, 0)%, Expert phần còn lại (quy tắc 20/11/2026, PR #91). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | 6.x, 9.1, 9.2 (DELIVERY_OVERDUE), 9.3, 12, 14.1: theo đề xuất của thầy Thức 20/11/2026, PR #94, L = 20%, quá hạn không bàn giao hoàn 100%; tính lại ví dụ. |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | 8.1 thêm điều kiện và lý do ẩn do vi phạm; thêm 8.6 POL-MKT-04 điểm vi phạm, 14.7 xin gia hạn bàn giao và tham số ở mục 12 (đề xuất của thầy Thức 20/11/2026, PR #93). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 2: nhóm POL-MKT ghi thêm POL-MKT-04 điểm vi phạm (mục 8.6). |
| 21/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Lưu ý đầu file, 8.1, 8.2, 8.3, 8.6, 10, 12, 13.1, 14.2: theo code `prod` e4143d48 (Trí đối chiếu): bỏ P + L ≤ 100; User bổ sung 3 ngày làm việc; khiếu nại 2 ngày làm việc; Thời gian trả kết quả cố định, bỏ lọc/sắp theo thời gian; khung giá đổi ngay; chi tiết miễn vi phạm. |
| 22/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Mục 10 (giải trình, bằng chứng, điều kiện quyết định), 12 (`review.dispute_statement_days`), 14.4 (theo code `prod` 66aa7272, PR #96). |
| 23/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 23/11, theo code `prod` daef6df0: 8.1 Expert tự sửa hồ sơ công khai (150 hay 1.000 ký tự chờ nhóm chốt); thêm 9.5 hiển thị tiền cho từng bên (BR-M60); 10 quá hạn quyết định nhắc mỗi 24 giờ và báo hai bên; 14.4 tệp khi trả lời Formal IR (PR #97); 14.6, 14.7 thông báo và email khi xin gia hạn (PR #95) |
| 25/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 24/11 và PR #109, theo code `prod` 0b66dddf: 5.1 giới hạn làm rõ; 6.0 sửa hiện trạng cờ tính phí AI; 7.2 hiện trạng Readiness; 10 mọi bên thấy tệp tách theo bên gửi, xem lại khiếu nại đã đóng; 12 và 14.4 chặn tệp trùng (PR #108). |
| 25/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo code `prod` 073e6afa: 7.2 giao diện hiện Readiness (PR #118); 14.4 thu hồi tệp tải nhầm; khóa tài khoản đã triển khai, mở khóa và đặt lại mật khẩu bắt buộc lý do (PR #113–#120). |
| 26/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 26/11, theo code `prod` ac8d93a1 (PR #125–#129): 12 (`review.result_attachment_max_size`), 14.4 tối đa 10 tệp mỗi bên; 14.6 Expert nhận thêm email khi có yêu cầu mới và lời nhắc phản hồi (PR #129). |
| 26/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 26/11 (phần còn lại), theo code `prod` ac8d93a1: 4.2, 4.3 hiện trạng; 7.1 DRAFT/PUBLISHED/DEPRECATED; 8.1 khóa tài khoản, ảnh đại diện; 8.3 Delivery SLA cố định; 9.4, 12 chi sau 7 ngày chưa triển khai; 10 gia hạn, bằng chứng, cam kết 3 ngày làm việc (nhóm chốt 26/11); 12, 14.1 giờ thuộc ngày làm việc; 14.6 báo khi gia hạn. |
| 27/11/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Theo đối chiếu của Trí 27/11, theo code `prod` dc4e6ac5: kênh thông báo khi đổi phí nền tảng và khung giá; 14.6 email cho Expert (PR #140). |
| 04/12/2026 | Huỳnh Quang Trí (Claude hỗ trợ) | Bản `-Tri`: đối chiếu code `prod` 5f645134, theo mục **Thay đổi ngày 04/12/2026**. |
| 05/12/2026 | Phạm Lê Hoàng Phúc (Claude hỗ trợ) | Gộp bản `-Tri` của Huỳnh Quang Trí (04/12/2026) vào bản chuẩn; bỏ dấu đánh dấu chỗ sửa và ghi chú đầu file của bản `-Tri`. |

## Thay đổi ngày 04/12/2026

Bản trước: Drive 27/11/2026 (theo code `prod` dc4e6ac5). Bản này: đối chiếu code `prod` 5f645134.

| # | Mục | Cũ → Mới | Căn cứ |
|---|---|---|---|
| 1 | 3.5 | "Gate 1 và Gate 2 nhận riêng" → tự giao Gate 2 cho Reviewer Gate 1; thông báo khi nộp bổ sung | ExpertServiceQualification.cs:177-205 |
| 2 | 4.1, 12 | Cào 01 tháng/lần từ vbpl → hằng tuần thứ Hai 02:00, vbpl + mof | cronjob/appsettings.json:19-28; quyết định 04/12 |
| 3 | 4.2 | Bỏ REPROCESS_REQUIRED/PARSE_FAILED như kết quả; thêm checklist, trùng theo SHA-256, EXPIRED/REVOKED, ngừng sử dụng có lý do và xóa mềm (chờ code) | DocumentStatuses.cs:6-13; KnowledgeDocumentService.cs |
| 4 | 4.3 | "chưa có nút thử lại" → có nút | knowledgeApi.ts:260-277 |
| 4b | 1, 5.1, 5.2 | Tên kết quả theo code (`IN_SCOPE`, `REJECTED`); thêm xếp hạng theo kỳ thuế | ai-service statuses.py:17-25; reranker.py:21,610-621 |
| 5 | 6 (toàn mục) | Ví dùng chung → ví chỉ cho phí AI; cờ và giá do System Admin đổi qua API; chỉ trừ khi `ANSWERED`; nháp tính cả NOT_READY; bỏ thiết kế cũ 6.1–6.2 | AdminAiBillingController.cs; ChatTurnRunner.cs:142-187; GenerateDraft.cs:276-292 |
| 6 | 8.3, 12 | Trả Case từ ví → chuyển khoản payOS; mã payOS không quá hạn thanh toán (chờ merge) | CreateCasePayment.cs:8-14; CreateTopup.cs |
| 7 | 8.6 | Thêm `DISPUTE_UPHELD` 2 điểm; bỏ "khiếu nại được chấp thuận không tính điểm"; "Lần đầu đạt từ 9" → mỗi vi phạm mới khi ≥ 9; mở lại bắt buộc lý do | ViolationRules.cs:15-23; RecordViolation.cs:18-21,61-65 |
| 8 | 9, 12 | Chi trả Expert "chưa triển khai" → đã có: 7 ngày, chuyển khoản tay, thử lại tối đa 3 lần | PayoutTransaction.cs:58-71 |
| 9 | 12, 15 | Ngoại lệ "chỉ thuộc nạp ví" → ảnh hưởng Case; tiền đến trễ được hoàn (chờ merge); sai số tiền bị từ chối | TopupCrediting.cs:43-60; ITopupCrediting.cs:10 |

CHƯA XÁC MINH: phần còn lại của mục 9–14 (tỷ lệ quyết toán) đã khớp code ở lần đối chiếu 27/11 và không đổi từ dc4e6ac5 đến 5f645134 ở `BE/` (chỉ `BE/docker/Dockerfile.service` đổi); lần này không đọc lại từng dòng.
