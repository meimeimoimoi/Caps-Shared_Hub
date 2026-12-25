# Shared Hub — Initial Problem & Research Handoff for Claude

> **Mục đích của tài liệu:** Bàn giao cho Claude đúng phần bối cảnh, vấn đề và yêu cầu giải quyết đã được trao đổi ban đầu.  
> **Không thay thế 6 tài liệu nghiệp vụ MD.** Claude phải đọc 6 file MD riêng trong repository để nắm Business Overview, Flows, Rules, Policies, State Models và Test Scenarios.

---

## 1. Vai trò của tài liệu này

Tài liệu này là lớp định hướng cho Claude khi tiếp tục rà soát và hoàn thiện dự án Shared Hub for AI-Powered Finance and Tax Professionals.

Claude cần sử dụng ba nhóm đầu vào:

1. **Tài liệu này:** bối cảnh ban đầu, các vấn đề đã được nêu, nguyên tắc nghiên cứu và cách ra quyết định.
2. **Sáu file Business MD trong repository:** nguồn mô tả nghiệp vụ chi tiết cần được đọc và đối chiếu.
3. **Source code, database, API, frontend, cấu hình và tests:** bằng chứng về trạng thái triển khai thực tế.

Không sao chép toàn bộ nội dung sáu file Business MD vào tài liệu này. Không mặc định nội dung trong tài liệu nghiệp vụ đã được triển khai đúng trong code.

## 2. Bối cảnh và mục tiêu ban đầu

Dự án hướng đến một nền tảng kết hợp:

- **AI-assisted Workspace:** hỗ trợ người dùng tra cứu, làm việc với tri thức tài chính – thuế, chuẩn bị thông tin và tạo bản nháp tài liệu.
- **Expert Verification Marketplace:** kết nối người dùng/doanh nghiệp với chuyên gia để kiểm tra, đánh giá và xác minh đầu ra theo phạm vi dịch vụ.
- **Human-in-the-loop:** AI hỗ trợ công việc nhưng không thay thế trách nhiệm đánh giá chuyên môn cuối cùng của chuyên gia.

Định hướng không phải xây dựng một chatbot thuế đơn thuần. Giá trị sản phẩm nằm ở quy trình kết hợp AI, nguồn tri thức có căn cứ, chuyên gia có năng lực phù hợp, bằng chứng kiểm chứng và quy trình giao nhận kết quả minh bạch.

Phạm vi MVP đã được định hướng tập trung vào **thuế thu nhập doanh nghiệp (TNDN)** và dịch vụ **Human Verification**. Không tự ý mở rộng MVP sang VAT, PIT hoặc các lĩnh vực khác nếu chưa có quyết định rõ ràng.

## 3. Những vấn đề và câu hỏi cần Claude rà soát

Các mục dưới đây là những vấn đề đã được nêu ra trong quá trình phân tích trước đó. Chúng **không mặc nhiên là nguyên văn nhận xét của hội đồng**. Claude phải phân loại và xác minh từng mục bằng tài liệu, code, test hoặc phản hồi hội đồng thực tế.

### 3.1. Khoảng cách giữa nghiệp vụ, tài liệu và triển khai

- Quy trình nghiệp vụ có được mô tả đầy đủ, nhất quán và có thể triển khai hay chưa?
- Business Rules, Decision Tables, State Models và Test Scenarios có mâu thuẫn hoặc thiếu trường hợp biên không?
- Những quy tắc quan trọng trong tài liệu đã được hiện thực hóa trong backend/frontend/database chưa?
- Có trạng thái, chuyển trạng thái, điều kiện hoặc nhánh xử lý nào chỉ tồn tại trên tài liệu mà chưa có code/test không?
- Có logic được triển khai nhưng chưa được phản ánh lại trong tài liệu nghiệp vụ không?

### 3.2. Định nghĩa dịch vụ và phạm vi công việc

- Mỗi dịch vụ đã xác định rõ đầu vào, đầu ra, điều kiện đầu vào, phạm vi, trường hợp loại trừ và tiêu chí nghiệm thu chưa?
- Người dùng có hiểu chính xác chuyên gia sẽ kiểm tra nội dung gì và không kiểm tra nội dung gì không?
- Giới hạn độ phức tạp, giả định, tài liệu bắt buộc và trường hợp không đủ dữ liệu đã rõ ràng chưa?
- Có nguy cơ người dùng kỳ vọng dịch vụ vượt quá phạm vi đã mua không?

### 3.3. Chất lượng kết luận chuyên môn và trách nhiệm của AI/Expert

- Kết quả AI có thể truy xuất về nguồn pháp lý và bằng chứng cụ thể không?
- Có phân biệt rõ AI Draft với kết quả đã được chuyên gia xác minh không?
- Chuyên gia có thể hiện kết luận, căn cứ, phát hiện, nội dung chưa xác minh và khuyến nghị một cách có cấu trúc không?
- Cơ chế nào bảo đảm chuyên gia thực sự thực hiện đánh giá độc lập thay vì chỉ xác nhận đầu ra AI?
- Trách nhiệm khi AI sai, chuyên gia bỏ sót, người dùng cung cấp dữ liệu sai hoặc nền tảng xử lý sai đã được phân định chưa?
- Phiên bản tài liệu đã xác minh có bất biến và có thể truy vết không?

### 3.4. Điều kiện đặt dịch vụ và bảo vệ giao dịch

- Trước khi đặt dịch vụ, hệ thống có xác thực đầy đủ dữ liệu, tệp đính kèm, quyền sử dụng tài liệu, phạm vi yêu cầu, chuyên gia đủ điều kiện, năng lực nhận việc và xung đột lợi ích không?
- Backend có kiểm tra lại điều kiện tại thời điểm tạo booking, tránh chỉ dựa vào dữ liệu frontend không?
- Có xử lý cạnh tranh đồng thời khi nhiều người đặt vào năng lực còn lại của cùng chuyên gia không?
- Thông tin dịch vụ, giá, chính sách, SLA, phiên bản đầu vào và sự đồng ý của các bên có được lưu thành snapshot có thể kiểm chứng không?

### 3.5. SLA, giao nhận, nghiệm thu và tranh chấp

- Mốc bắt đầu/dừng/tiếp tục SLA có rõ ràng không, nhất là khi chờ người dùng phản hồi?
- Quy tắc gia hạn, yêu cầu bổ sung thông tin, giao trễ và quá hạn có nhất quán không?
- Kết quả giao việc có tiêu chí nghiệm thu khách quan không?
- Có phân biệt lỗi giao dịch, chất lượng dịch vụ, bất đồng về nhận định chuyên môn và khiếu nại trách nhiệm nghề nghiệp không?
- Người giải quyết tranh chấp có đủ thẩm quyền chuyên môn và độc lập với các bên không?
- Quyền phản hồi, bằng chứng, thời hạn và cơ chế kháng nghị đã rõ chưa?

### 3.6. Thanh toán, hoàn tiền và đối soát

- Các trạng thái thanh toán, escrow, refund, payout và settlement có nhất quán với state machine không?
- Callback trùng lặp, đến trễ, sai thứ tự hoặc lỗi cập nhật giữa các service có được xử lý an toàn không?
- Retry có thể gây hoàn tiền, chi trả hoặc ghi nhận phí trùng lặp không?
- Mỗi giao dịch có một kết quả settlement cuối cùng duy nhất và có thể đối soát không?
- Chính sách hoàn tiền, phí nền tảng và khoản chuyên gia nhận có được diễn đạt rõ ràng, nhất quán giữa tài liệu, giao diện và code không?

### 3.7. Công bằng và quản trị Marketplace

- Điều kiện chuyên gia được hiển thị trên marketplace có phản ánh đúng trạng thái đủ điều kiện theo từng dịch vụ không?
- Xếp hạng có cân nhắc chất lượng, số lượng đánh giá, tỷ lệ hoàn thành, đúng hạn, khiếu nại, mức độ phù hợp chuyên môn và tải công việc không?
- Chuyên gia mới có cơ hội được hiển thị công bằng không?
- Có cơ chế khai báo và xử lý xung đột lợi ích, từ chối hoặc rút khỏi vụ việc hợp lý không?

### 3.8. Bảo vệ người dùng, dữ liệu và vận hành

- Người dùng có được giải thích bằng ngôn ngữ dễ hiểu về phạm vi, giới hạn AI, chi phí, SLA, hậu quả của việc xác nhận và quyền khiếu nại không?
- Hệ thống có yêu cầu xác nhận rõ ràng trước các hành động có tác động lớn không?
- Quyền truy cập, tải xuống, chia sẻ, lưu trữ, xóa dữ liệu và audit log đã được quy định chưa?
- Có phân tách trách nhiệm giữa Admin, Support, Finance Operator và người đánh giá chuyên môn độc lập không?
- Có quy trình xử lý sự cố, khiếu nại, vi phạm và thay đổi tài khoản/chuyên gia không?

## 4. Truy tìm và xử lý nhận xét của hội đồng

Đây là yêu cầu bắt buộc trước khi kết luận đã khắc phục phản hồi hội đồng.

1. Tìm trong repository và các tài liệu được cung cấp các nguồn có thể chứa phản hồi thực tế: meeting minutes, evaluation rubric, slide, report, comment, issue, task hoặc file góp ý.
2. Trích lại đúng nội dung nhận xét, giữ nguyên ý nghĩa và chỉ rõ nguồn/vị trí.
3. Tách biệt ba loại:
   - **Committee Finding:** nhận xét có bằng chứng nguồn từ hội đồng.
   - **Internal Gap:** vấn đề do nhóm tự phát hiện khi audit.
   - **Improvement Proposal:** đề xuất cải tiến, chưa phải yêu cầu đã được xác nhận.
4. Nếu không tìm thấy phản hồi gốc, ghi rõ `COMMITTEE_FEEDBACK_NOT_FOUND` và yêu cầu người dùng cung cấp nguồn. Không được tự biến danh sách Internal Gap thành nhận xét của hội đồng.
5. Với mỗi finding, tạo một bản ghi có tối thiểu:
   - Finding ID
   - Nội dung gốc và nguồn
   - Diễn giải vấn đề
   - Root cause
   - Ảnh hưởng/rủi ro
   - Bằng chứng hiện trạng
   - Nghiên cứu liên quan
   - Các phương án xử lý
   - Phương án được chọn và lý do
   - Tài liệu/code/test cần thay đổi
   - Acceptance criteria
   - Bằng chứng kiểm thử
   - Trạng thái: Open / In Progress / Resolved / Blocked

Không đánh dấu Resolved chỉ vì đã viết lại tài liệu hoặc thêm code. Phải có bằng chứng kiểm chứng tương ứng.

## 5. Bắt buộc research bằng nguồn đáng tin cậy

Claude không được giải quyết các câu hỏi pháp lý hoặc nghiệp vụ thuế quan trọng bằng suy đoán, trí nhớ mô hình, câu trả lời từ chatbot khác hoặc một bài viết thứ cấp đơn lẻ.

### 5.1. Thứ tự ưu tiên nguồn

Đối với pháp luật Việt Nam, ưu tiên văn bản gốc và nguồn chính thức:

1. Cơ sở dữ liệu quốc gia về văn bản pháp luật: https://vbpl.vn/
2. Công báo điện tử: https://congbao.chinhphu.vn/
3. Quốc hội: https://quochoi.vn/
4. Cổng thông tin Chính phủ: https://chinhphu.vn/
5. Bộ Tài chính, cơ quan Thuế và cơ quan nhà nước có thẩm quyền: sử dụng đúng cổng thông tin chính thức của cơ quan ban hành/quản lý.
6. Nguồn chuyên môn uy tín như hãng kiểm toán/tư vấn lớn, hiệp hội nghề nghiệp và bài phân tích chuyên ngành: chỉ dùng để bổ trợ, giải thích hoặc đối chiếu; không thay thế văn bản pháp luật gốc.

### 5.2. Checklist xác minh pháp lý

Với mỗi kết luận pháp lý có ảnh hưởng đến sản phẩm hoặc kết quả thuế, phải xác minh:

- Tên, số hiệu, cơ quan ban hành và ngày ban hành.
- Ngày có hiệu lực và thời điểm áp dụng.
- Tình trạng còn hiệu lực, sửa đổi, bổ sung, thay thế hoặc bãi bỏ.
- Điều, khoản, điểm cụ thể hỗ trợ kết luận.
- Quy định chuyển tiếp (nếu có).
- Kỳ tính thuế, thời điểm phát sinh giao dịch và thời điểm kê khai liên quan.
- Mẫu biểu/phụ lục áp dụng đúng kỳ và đúng chế độ.
- Sự phù hợp giữa nội dung văn bản và tình huống thực tế.
- URL nguồn gốc và ngày truy cập/kiểm tra.

Không được chỉ nhìn ngày đăng của một bài viết để kết luận văn bản còn hiệu lực. Phải mở và kiểm tra văn bản gốc cùng lịch sử sửa đổi/thay thế.

### 5.3. Trường hợp chưa thể xác minh

Nếu nguồn chính thức không đủ rõ, nguồn mâu thuẫn hoặc dữ kiện đầu vào chưa đủ:

- Nêu rõ phần đã xác minh và phần chưa xác minh.
- Không trình bày giả định như một kết luận pháp lý.
- Không tự chọn nguồn thuận tiện nhất để bỏ qua mâu thuẫn.
- Đưa vấn đề vào danh sách cần chuyên gia thuế/pháp lý xác nhận.
- Không đưa nội dung chưa xác minh vào kết quả được gắn nhãn Verified hoặc vào logic production như một quy tắc chắc chắn.

**Không ai có thể cam kết trung thực rằng mọi câu trả lời pháp lý luôn chính xác tuyệt đối 100%.** Tiêu chuẩn vận hành cần hướng đến là không còn vấn đề pháp lý trọng yếu chưa được xác minh mà vẫn bị trình bày như sự thật chắc chắn.

## 6. Bắt buộc so sánh phương án và chọn phương án tối ưu

Khi có từ hai phương án hợp lý trở lên, Claude phải phân tích trước khi quyết định. Không được chọn phương án đầu tiên chỉ vì dễ code hoặc quen thuộc.

### 6.1. Tiêu chí đánh giá

Tùy vấn đề, đánh giá tối thiểu các tiêu chí phù hợp:

- Tuân thủ pháp luật và quy định chuyên môn.
- Đáp ứng đúng vấn đề/nguyên nhân gốc.
- Bảo vệ người dùng và chuyên gia.
- Tính toàn vẹn dữ liệu và khả năng truy vết.
- Bảo mật và quyền riêng tư.
- Tính nhất quán nghiệp vụ giữa các service.
- Độ tin cậy, khả năng phục hồi và xử lý lỗi.
- Độ phức tạp triển khai/bảo trì.
- Khả năng mở rộng phù hợp với định hướng sản phẩm.
- Khả năng kiểm thử và chứng minh kết quả.
- Chi phí, thời gian và rủi ro vận hành.

**Tuân thủ pháp luật và an toàn trọng yếu là điều kiện bắt buộc (hard gate), không được bù bằng điểm cao ở tiêu chí khác.**

### 6.2. Cấu trúc so sánh bắt buộc

Với mỗi vấn đề có nhiều phương án, trình bày:

| Nội dung | Phương án A | Phương án B | Phương án C (nếu có) |
|---|---|---|---|
| Mô tả cách tiếp cận | | | |
| Ưu điểm | | | |
| Nhược điểm | | | |
| Rủi ro | | | |
| Tác động nghiệp vụ | | | |
| Tác động kiến trúc/dữ liệu | | | |
| Bảo mật/tuân thủ | | | |
| Chi phí triển khai/bảo trì | | | |
| Khả năng kiểm thử | | | |

Sau bảng, Claude phải:

1. Chọn **một phương án khuyến nghị**.
2. Giải thích tại sao phương án đó phù hợp nhất trong bối cảnh hiện tại.
3. Giải thích vì sao không chọn các phương án còn lại.
4. Nêu trade-off và rủi ro còn lại.
5. Nêu điều kiện cần phê duyệt hoặc xác nhận từ người dùng/chuyên gia.
6. Chỉ rõ kế hoạch triển khai và cách kiểm chứng.

Nếu chỉ có một phương án khả thi, phải giải thích vì sao các phương án khác không phù hợp hoặc không được phép áp dụng. Không tạo phương án giả để làm đủ bảng.

## 7. Quy trình làm việc Claude phải tuân thủ

### Giai đoạn 1 — Đọc và lập baseline

1. Đọc toàn bộ tài liệu này.
2. Tìm và đọc đủ sáu file Business MD trong repository.
3. Khảo sát solution, project structure, database/migrations, API endpoints, frontend, AI/RAG, payment integration, configuration và tests.
4. Lập bảng traceability từ yêu cầu/nghiệp vụ → tài liệu → API/code/database → test.
5. Ghi nhận phần đã có, phần thiếu, phần sai lệch, phần chưa thể xác minh.
6. Không sửa code lớn trước khi hoàn thành baseline và chỉ ra tác động.

### Giai đoạn 2 — Nghiên cứu và quyết định

1. Xác minh nguồn pháp lý/chuyên môn cho các vấn đề cần research.
2. Phân biệt sự thật có nguồn, giả định, ý kiến chuyên môn và đề xuất.
3. Tìm root cause, không chỉ xử lý triệu chứng.
4. So sánh các phương án và chọn phương án tối ưu.
5. Ghi lại quyết định, trade-off, rủi ro và các nội dung cần người dùng/chuyên gia phê duyệt.

### Giai đoạn 3 — Cập nhật và triển khai

1. Cập nhật Business MD khi quy tắc hoặc quyết định thay đổi.
2. Kiểm tra tác động đến database, API contract, service boundary, frontend, security và integrations.
3. Triển khai theo từng lát cắt nhỏ, có migration và backward-compatibility phù hợp.
4. Không tự ý phá vỡ quyết định nghiệp vụ đã được xác nhận.
5. Không tự thêm scope ngoài MVP nếu chưa nêu lý do và được chấp thuận.

### Giai đoạn 4 — Kiểm chứng

1. Viết hoặc cập nhật unit, integration và end-to-end tests phù hợp.
2. Kiểm thử cả happy path, validation, boundary, concurrency, retry, timeout, duplicate callback và failure path.
3. Đối chiếu kết quả với acceptance criteria.
4. Ghi lại test command, kết quả thực thi, lỗi còn tồn tại và bằng chứng.
5. Chỉ đóng vấn đề khi có đủ bằng chứng.

## 8. Format đầu ra bắt buộc cho mỗi vấn đề trọng yếu

Claude phải dùng cấu trúc sau để người dùng và nhóm phát triển có thể review:

1. **Problem Statement:** Vấn đề cụ thể là gì?
2. **Evidence & Research:** Bằng chứng trong tài liệu/code/test và nguồn nghiên cứu.
3. **Root Cause:** Nguyên nhân gốc rễ.
4. **Solution Alternatives:** Các phương án hợp lý và so sánh.
5. **Decision:** Phương án được chọn, lý do và trade-off.
6. **Impact Analysis:** Ảnh hưởng đến nghiệp vụ, dữ liệu, kiến trúc, API, UI, bảo mật và vận hành.
7. **Implementation Plan:** Các thay đổi dự kiến/theo thực tế đã thực hiện.
8. **Verification:** Acceptance criteria, test cases, lệnh chạy và kết quả.
9. **Open Risks:** Rủi ro hoặc điểm cần chuyên gia/người dùng xác nhận.
10. **Final Status:** Open / In Progress / Resolved / Blocked.

## 9. Nguyên tắc không được vi phạm

- Không bịa nhận xét hội đồng, nguồn pháp lý, số liệu, kết quả test hoặc trạng thái triển khai.
- Không dùng nguồn thứ cấp thay cho văn bản pháp luật gốc khi có thể tiếp cận nguồn chính thức.
- Không coi nội dung AI tạo ra là kết luận chuyên môn đã được xác minh.
- Không gắn nhãn Verified khi thiếu căn cứ, bằng chứng hoặc phê duyệt chuyên môn cần thiết.
- Không coi việc code build thành công là bằng chứng nghiệp vụ đã đúng.
- Không sửa tài liệu và code theo hai hướng mâu thuẫn.
- Không bỏ qua trade-off, rủi ro hoặc nội dung chưa thể xác minh.
- Không tự mở rộng MVP khi chưa có quyết định.
- Nếu thiếu đầu vào quan trọng, nêu chính xác đang thiếu gì và cần ai xác nhận; không tự điền giả định.

## 10. Prompt khởi động dành cho Claude

Hãy đọc toàn bộ file `SharedHub_Initial_Problem_Research_Handoff_for_Claude.md` này, sau đó tìm và đọc đầy đủ sáu file Business MD trong repository. Tiếp theo, audit source code, database, API, frontend, AI/RAG, payment integration và tests để xác định trạng thái triển khai thực tế.

Nhiệm vụ đầu tiên là lập **Requirement-to-Code Traceability Matrix**, **Committee Finding Register** (chỉ ghi finding có nguồn xác thực), **Internal Gap Register** và **Research/Decision Register**. Không bắt đầu bằng việc sửa code hàng loạt.

Với mỗi vấn đề trọng yếu, phải truy tìm root cause, research bằng nguồn uy tín (đặc biệt là văn bản pháp luật Việt Nam gốc đối với vấn đề thuế), so sánh các phương án khả thi và chọn một phương án tối ưu có giải thích rõ. Sau đó mới đề xuất thứ tự triển khai, acceptance criteria và test evidence.

Nếu không tìm thấy phản hồi gốc của hội đồng, ghi `COMMITTEE_FEEDBACK_NOT_FOUND`; không suy diễn danh sách gap nội bộ thành phản hồi hội đồng. Nếu có kết luận pháp lý chưa xác minh, phải đánh dấu rõ và yêu cầu chuyên gia có thẩm quyền xác nhận, không trình bày như kết luận chắc chắn.

**Ưu tiên tính đúng đắn, khả năng truy vết và bằng chứng kiểm chứng hơn tốc độ tạo code.**
