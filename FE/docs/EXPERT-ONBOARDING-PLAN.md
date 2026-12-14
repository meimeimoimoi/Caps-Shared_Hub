# Kế hoạch thống nhất luồng đăng ký chuyên gia

Ngày lập: 10/12/2026. Trạng thái: đã đối chiếu luồng chính với đặc tả gốc; chờ chốt phương án UI tại mục 11 trước khi triển khai.

## 1. Mục tiêu

Tổ chức đăng ký chuyên gia thành một hành trình xuyên suốt, đồng bộ phong cách Client và giúp người dùng luôn biết:

1. Hồ sơ đang ở giai đoạn nào?
2. Ai đang xử lý: chuyên gia, hệ thống hay người xét duyệt?
3. Người dùng cần làm gì tiếp theo?

Nền tảng hiện cung cấp một dịch vụ: **Xác minh bởi chuyên gia**. Không trình bày việc tham gia như lựa chọn và đăng ký nhiều dịch vụ độc lập.

Không thay đổi điều kiện xét duyệt, quyền truy cập, trạng thái nghiệp vụ hoặc chính sách tiền chỉ để phù hợp với bố cục UI.

## 2. Cách sử dụng kế hoạch

- Thực hiện lần lượt các chặng ở mục 7; cập nhật checklist ngay khi có kết quả kiểm chứng.
- Trước mỗi chặng: đọc lại phạm vi, nguồn dữ liệu và tiêu chí nghiệm thu liên quan.
- Hoàn tất một chặng mới chuyển sang chặng tiếp theo. Vấn đề nghiệp vụ chưa rõ phải được ghi nhận, không tự suy diễn bằng giao diện.
- Ghi các quyết định mới tại mục 10 để tránh đổi hướng hoặc chỉnh lại rời rạc.
- Chỉ đánh dấu hoàn tất sau khi đã kiểm tra hành vi; không đánh dấu vì mới sửa giao diện.
- Không tự commit, push hoặc reset tài khoản thử nghiệm nếu chưa được yêu cầu.

## 3. Những gì đã xác minh từ code

Các nhận định dưới đây dựa trên code hiện tại, **không thay thế đặc tả gốc**.

- Đơn đăng ký có ba bước nhập liệu: thông tin chuyên gia, tài liệu minh chứng, kiểm tra và nộp.
- Khi nộp, application chuyển sang `SUBMITTED`; backend đồng thời khởi chạy một screening run.
- AI screening có vòng đời riêng. Không được suy ra rằng application luôn đi qua một trạng thái `AI_SCREENING` độc lập trước khi Gate 1 được tiếp nhận.
- Gate 1 xét các tiêu chí EV-01 đến EV-06: pháp lý, trình độ/chứng chỉ, cập nhật kiến thức, đạo đức, bảo mật và kinh nghiệm thuế/kế toán.
- Người xét duyệt phải xử lý các screening point còn mở trước khi kết luận Gate 1. Code cũng có xử lý kết thúc run đang chạy khi người xét duyệt ra quyết định; cần đối chiếu chính xác quy tắc này với đặc tả.
- Sau khi Gate 1 đạt, với một dịch vụ duy nhất, hệ thống có cơ chế tự mở hồ sơ đánh giá năng lực; không bắt chuyên gia đăng ký lại dịch vụ lần đầu.
- Gate 2 có bước `PREPARING` để chuyên gia chuẩn bị bằng chứng trước khi gửi đánh giá C1–C5.
- Gate 2 đạt dẫn đến `PENDING_FINAL_APPROVAL`; phê duyệt cuối là một quyết định riêng của System Admin.
- Được phê duyệt chưa đồng nghĩa nhận được hồ sơ: khả năng hoạt động cuối cùng do context máy chủ quyết định, gồm các điều kiện liên quan đến tài khoản, năng lực, phí, nhận yêu cầu, sức chứa và hạn chế nếu có.

Nguồn đối chiếu:

- [Nộp đơn và khởi chạy screening](../../BE/expert/Application/Features/Applications/SubmitApplication.cs)
- [Quyết định Gate 1](../../BE/expert/Application/Features/Reviews/DecideEligibility.cs)
- [Tiêu chí Gate 1](../../BE/expert/Domain/Applications/EligibilityCriteria.cs)
- [Tự mở đánh giá khi chỉ có một dịch vụ](../../BE/expert/Domain/Qualifications/ServiceAutoRegistration.cs)
- [Trạng thái Gate 2 và phê duyệt cuối](../../BE/expert/Domain/Qualifications/QualificationStatus.cs)
- [Quyết định phê duyệt cuối](../../BE/expert/Application/Features/Approvals/DecideFinalApproval.cs)
- [Điều kiện hiển thị và nhận hồ sơ](../../BE/expert/Domain/Portal/MarketplaceRules.cs)
- [Trang đơn đăng ký hiện tại](../src/pages/expert-registration/ExpertApplicationPage.tsx)
- [Trang đánh giá năng lực hiện tại](../src/pages/expert-dashboard/ExpertQualificationPage.tsx)

## 4. Vấn đề cần giải quyết

- Sidebar chia đơn đăng ký và đánh giá năng lực thành các mục độc lập, chưa thể hiện cùng một hành trình.
- “Năng lực chuyên môn” vừa là tên nhóm minh chứng Gate 1 vừa có thể được hiểu là Gate 2.
- Ba bước điền đơn dễ bị nhầm với tiến trình xét duyệt sau khi nộp.
- Đề xuất ban đầu đưa AI thành bước hiển thị riêng cho Expert không phù hợp đặc tả: AI chạy nền và kết quả chỉ dành cho người duyệt. Không bổ sung bước AI vào tiến trình phía Expert.
- Một số comment/tài liệu cũ không còn khớp với code; không dùng chúng làm bằng chứng rằng AI hoặc phê duyệt cuối chưa được triển khai.
- Trạng thái chờ xử lý, cần bổ sung và đã đạt cần có hành động khác nhau, tránh dùng chung một thông báo hoặc CTA.

## 5. Hành trình và điều hướng dự kiến

### Hai cấp tiến trình

**Khi điền đơn:**

`Thông tin chuyên gia → Tài liệu minh chứng → Kiểm tra và nộp`

**Sau khi nộp — cách trình bày dự kiến:**

`Xét duyệt điều kiện tham gia → Chuẩn bị minh chứng năng lực → Đang xét duyệt năng lực → Thiết lập nhận hồ sơ`

Đã hiệu chỉnh theo đặc tả gốc ở chặng 1: AI chạy nền cùng Gate 1, không phải bước chặn. Gate 2 và duyệt cuối là hai quyết định nội bộ nhưng cùng một trạng thái chờ phía Expert (BR-E43). Yêu cầu bổ sung phải chuyển thành trạng thái cần thao tác; không hiển thị lần trả về nội bộ của System Admin.

### Sidebar

- Một mục chính **Đăng ký chuyên gia** để theo dõi toàn bộ quá trình, kể cả sau khi nộp đơn.
- Gate 2 được truy cập từ hành trình khi đủ điều kiện; giữ các URL hiện có và khả năng mở link trực tiếp đúng quyền.
- Hồ sơ công khai và thiết lập nhận hồ sơ có thể là các mục riêng khi đã được cấp quyền.
- “Tổng quan công việc” không được dùng làm trang bắt buộc cho người còn đang đăng ký, vì có thể chưa có quyền `cases.work`.
- Không mở rộng quyền xem/xử lý hồ sơ khách chỉ để làm cho hành trình đăng ký dễ truy cập hơn.

### Thuật ngữ dự kiến

- Nhóm minh chứng Gate 1 hiện mang tên “Năng lực chuyên môn”: đổi thành **Bằng cấp & chứng chỉ**, sau khi xác nhận đúng phạm vi tài liệu trong đặc tả.
- Gate 1: **Xét duyệt điều kiện tham gia**.
- Gate 2: **Đánh giá năng lực chuyên môn**.
- Bước xét duyệt cuối: **Phê duyệt hoạt động**.
- Phần sau phê duyệt: **Thiết lập nhận hồ sơ**.

## 6. Quy tắc cho từng trạng thái

- **Đang điền:** giữ nháp, phân biệt bắt buộc/tùy chọn, chỉ rõ lỗi tại trường hoặc nhóm tài liệu.
- **AI đang kiểm tra/hoàn tất/lỗi/bị bỏ qua:** chỉ hiển thị cho người có quyền duyệt; phía Expert tiếp tục thấy chờ xét duyệt điều kiện. Không xin thêm API screening cho Expert, không coi lỗi AI là hồ sơ không đạt.
- **Chờ Gate 1:** chỉ rõ người xử lý tiếp theo; không yêu cầu người dùng nộp lại.
- **Gate 1 cần bổ sung:** ưu tiên ghi chú của người duyệt, chỉ rõ mục cần sửa, giữ nguyên dữ liệu và các mục đã đạt.
- **Gate 1 không đạt:** nêu lý do, điều kiện thay đổi và thời điểm được đăng ký lại nếu máy chủ cung cấp.
- **Chuẩn bị Gate 2:** hướng dẫn nội dung và bằng chứng cần hoàn tất; tận dụng minh chứng đã có theo quyền và quy tắc backend.
- **Chờ Gate 2:** phân biệt đã gửi với bản đang chuẩn bị; khóa thao tác theo đúng quyền máy chủ.
- **Gate 2 cần bổ sung/không đạt:** hiển thị từng yêu cầu, ghi chú, điều kiện gửi lại hoặc thời gian chờ đăng ký lại.
- **Chờ phê duyệt cuối:** phía Expert vẫn là “Đang xét duyệt năng lực”, kèm ngày dự kiến từ API; không gọi là “đã hoạt động”.
- **Trả về đánh giá lại:** lý do chỉ dành cho người duyệt; phía Expert không hiển thị sự kiện nội bộ này. Nếu sau đó người duyệt yêu cầu bổ sung thì mới hiện yêu cầu cụ thể cho Expert, tiếp tục cùng hồ sơ.
- **Đã phê duyệt:** hướng dẫn thiết lập phí, thời gian bàn giao, sức chứa và bật nhận hồ sơ.
- **Sẵn sàng hoặc bị hạn chế hoạt động:** dùng trạng thái và reason code của máy chủ; không suy ra chỉ từ việc hoàn tất biểu mẫu.

Các mốc thời gian, SLA, số vòng bổ sung và thời gian chờ đăng ký lại đều phải lấy từ chính sách/dữ liệu thật. Không tự thêm đồng hồ đếm ngược khi chưa có hạn xử lý.

## 7. Các chặng triển khai

### Chặng 1 — Chốt nghiệp vụ và dữ liệu

- [x] Xác định các file chính của application, screening, Gate 1, Gate 2 và phê duyệt cuối.
- [x] Đối chiếu từng giai đoạn với bản đặc tả gốc và ghi rõ nguồn/phiên bản (mục 11).
- [x] Xác nhận AI check là bước hỗ trợ, không chặn; đối chiếu timeout, lỗi và bỏ qua khi Reviewer quyết định.
- [x] Xác nhận vai trò từng Gate và quy tắc bổ sung/đăng ký lại trong phạm vi luồng chính.
- [x] Kiểm kê API application, qualification và context cho các trạng thái UI; dữ liệu chi tiết đã có, cần ghép đúng tại điểm vào chung.
- [ ] Chốt thuật ngữ, điều hướng và bố cục trạng thái với người dùng.

Đầu ra: luồng đã thống nhất, nguồn dữ liệu, danh sách chênh lệch giữa đặc tả và code. Không triển khai thay đổi luồng trước khi chốt các điểm này.

### Chặng 2 — Khung hành trình dùng chung

- [x] Tổ chức mục “Đăng ký chuyên gia” và điểm vào đúng theo quyền hiện tại.
- [x] Tách component bước nhập liệu khỏi component tiến trình xét duyệt.
- [x] Chuẩn hóa khối trạng thái: giai đoạn, người xử lý, việc tiếp theo, CTA chính.
- [x] Giữ URL cũ và route guard; thêm kiểm tra điều hướng deep link, quay lại và quyền truy cập. Kiểm tra trình duyệt toàn hành trình tiếp tục ở chặng 6.

Đầu ra: điều hướng và khung màn hình chung; chưa thay đổi kết quả quyết định nghiệp vụ.

### Chặng 3 — Hoàn thiện điền và gửi đơn

- [x] Rà soát ba bước; giữ bước điền đơn tách khỏi tiến trình xét duyệt.
- [x] Trường bắt buộc và nhóm tài liệu dùng policy máy chủ; kiểm tra lại missingRequirements và số năm tối thiểu sau khi lưu, trước khi nộp.
- [x] CV chỉ tải tệp; sửa hướng dẫn lỗi còn nhắc liên kết CV, giữ dữ liệu liên kết lịch sử.
- [x] Tệp đang tải/đã tải hiển thị trong đúng nhóm; chặn chuyển bước/nộp khi tải chưa xong; lỗi vẫn hiển thị khi đầy quota, không hiện nút thử lại khi picker chưa khả dụng.
- [x] Kiểm tra lưu nháp, cam kết nguyên văn từ máy chủ, xem lại, chống gửi lặp và thông báo sau nộp.

Kiểm chứng chặng 3 (10/12/2026): sửa formRef để thanh bước không bỏ qua validation sau khi tiêu đề được chuyển ra ngoài form; nối hàng đợi các lần lưu để auto-save không chạy chồng lưu tay/nộp; thêm trạng thái chưa lưu/lưu/lỗi và cảnh báo đóng tab khi còn tác vụ. Xem lại dùng nút sửa về đúng bước, ẩn thông tin tùy chọn trống nhưng giữ nguyên dữ liệu. Cam kết không được coi là đã lưu nháp: giải thích trong HelpTip rằng phải xác nhận lại khi mở phiên mới.

Build FE pass; kiểm tra hành vi form và hồi quy hành trình/điều kiện hoạt động pass. Playwright với Edge chạy qua cả ba bước trên desktop và mobile 390px bằng API giả lập: lỗi thiếu điện thoại/CV, tải ba nhóm tài liệu, đọc cam kết gốc, xác nhận và gửi đúng một lần. Không reset hay thay đổi tài khoản thật, không thay backend. Kiểm thử tích hợp với backend/AI thật và các nhánh toàn hệ thống vẫn thuộc chặng 6.

Đầu ra: biểu mẫu hoàn chỉnh, không mất dữ liệu khi đổi bước hoặc sửa từ trang xem lại.

### Chặng 4 — AI check và Gate 1

- [x] Giữ AI screening nội bộ; trạng thái legacy AI_SCREENING map về chờ điều kiện, không đọc run/points hay hiển thị bước AI.
- [x] Phân biệt chờ xét duyệt và cần bổ sung; không hiển thị lại yêu cầu cũ khi đã gửi bổ sung.
- [x] Hiện ghi chú và từng điều kiện cần xử lý; các mục PASS/NOT_APPLICABLE thu gọn, không gắn NOT_APPLICABLE thành lỗi.
- [x] Khi đạt, cập nhật overview năng lực và dẫn tới Qualification đã được backend tự mở; không tự đăng ký dịch vụ mới.
- [x] Dùng invalidation realtime hiện có, thêm qualifications khi Gate 1 đổi; đọc lại định kỳ chỉ ở trạng thái chỉ đọc, cập nhật khi focus. Lỗi refresh giữ dữ liệu đã tải.

Kiểm chứng chặng 4 (10/12/2026): thêm Gate1Status/Gate1Requests/Gate1Results dùng dữ liệu application thật; không thêm SLA giả. Yêu cầu bổ sung mở đúng nhóm minh chứng, hoặc mở thông tin cá nhân khi EV-06 cần sửa; vẫn xem được các nhóm khác nhưng không tải thêm vào nhóm không được yêu cầu. Yêu cầu của người duyệt tiếp tục xem được trong form bổ sung.

NOT_ELIGIBLE hiển thị EarliestReapplyAt và từng điều kiện FAIL; không dùng ví dụ giả thay lý do thật. Khi đến hạn, nút chuẩn bị đăng ký lại gọi PUT lưu nháp hiện có, không tự nộp, không sửa hồ sơ cũ; backend vẫn kiểm tra cooldown và Material Change. Không có lý do thì nói rõ chưa có ghi chú, không suy đoán lý do.

49 kiểm tra hành vi pass; build FE pass. Trình duyệt desktop/mobile với API giả lập đã kiểm tra chờ → yêu cầu bổ sung → nhóm được phép/không được phép → chưa đạt (chưa đến hạn và đã đến hạn) → mở nháp mới, và Gate 1 đạt → Qualification PREPARING hiện có. Realtime đã đối chiếu wiring invalidation và fallback; chưa coi là kiểm thử end-to-end với người duyệt/backend/AI thật. Các kiểm tra tích hợp đó vẫn ở chặng 6. Không sửa backend, route hoặc quyền truy cập.

Đầu ra: từ nộp đơn đến kết quả Gate 1 và mở Gate 2 được thể hiện xuyên suốt.

### Chặng 5 — Gate 2 và phê duyệt cuối

- [x] Tích hợp trang chuẩn bị và đánh giá năng lực vào hành trình.
- [x] Hiển thị các nội dung C1–C5 bằng tên dễ hiểu; mã nội bộ không phải nhãn chính.
- [x] Giữ đúng liên kết giữa bằng chứng, nội dung chuyên môn và kết quả đánh giá.
- [x] Hoàn thiện chờ, bổ sung, không đạt và đăng ký lại; không lộ lần trả về đánh giá nội bộ.
- [x] Gộp Gate 2 và duyệt cuối thành một trạng thái chờ phía Expert, giữ hai quyết định riêng ở backend/admin.

Đầu ra: chuyên gia luôn biết đang chuẩn bị, đang chờ hay cần bổ sung; không có hai luồng đăng ký rời nhau.

Kiểm tra chặng 5: 47 test frontend đạt; `npm run build` đạt (còn cảnh báo bundle lớn). Đã kiểm tra bằng trình duyệt với dữ liệu API giả lập trên desktop/mobile: mở đúng C3 cần bổ sung, không tràn ngang, không hiện yêu cầu cũ sau khi chuyển sang xét duyệt cuối. Chưa nghiệm thu toàn luồng với backend thật; thực hiện ở chặng 6. Không thay đổi API, phân quyền hay nghiệp vụ backend.

### Chặng 6 — Kích hoạt và nghiệm thu toàn luồng

- [x] Liên kết sang thiết lập phí, thời gian bàn giao, sức chứa và nhận hồ sơ đúng quyền.
- [x] Phân biệt được duyệt với sẵn sàng nhận việc; hiển thị đầy đủ nguyên nhân bị hạn chế.
- [x] Kiểm tra một hành trình thành công và các nhánh bổ sung/không đạt/trả về.
- [x] Kiểm tra desktop, tablet, mobile, bàn phím và chế độ giảm chuyển động.
- [x] Chạy build FE; chạy build/test BE tương ứng nếu có thay đổi backend.
- [x] Cập nhật tài liệu và checklist này theo kết quả thực tế.

Đầu ra: toàn bộ luồng đủ điều kiện để người dùng kiểm tra và nghiệm thu.

## 8. Quy chuẩn UI dùng xuyên suốt

- Theo phong cách Client hiện tại: nền trung tính, card trắng, chữ sans, điểm nhấn cam.
- Căn mép card tiến độ theo card nội dung, không theo tiêu đề trang.
- Các ô nhập cùng hàng có nhãn và chiều cao đồng nhất; không có mảng trắng/xám bị tách trong một control.
- Trường bắt buộc có dấu `*` đỏ; chỉ các từ khóa được tô cam và in đậm, không tô cả đoạn hoặc thêm gạch chân.
- Thông tin tùy chọn mặc định thu gọn, giữ dữ liệu và mở khi có lỗi cần sửa.
- Hướng dẫn bổ sung đặt trong HelpTip; không thêm mô tả nhỏ lặp lại dưới tiêu đề hoặc nhãn.
- Motion phục vụ chuyển bước/mở đóng, không có halo cam quanh bước đang điền; tôn trọng giảm chuyển động.
- Giữ đầy đủ nội dung nghiệp vụ, cam kết và yêu cầu người xét duyệt; chỉ thu gọn cách trình bày.

## 9. Kiểm thử và giới hạn phạm vi

- Test hành vi: lưu/khôi phục nháp, bắt buộc theo policy, upload/xóa/lỗi tệp, chuyển bước, bổ sung đúng đơn, đăng ký lại đúng hạn.
- Test nguồn dữ liệu: screening khác application status; Gate 1 đạt khác Gate 2 đạt; được phê duyệt khác booking readiness.
- Test truy cập: không vượt capability, không truy cập dữ liệu tài khoản khác, không mất quyền sau refresh.
- Test trạng thái: loading, lỗi API, dữ liệu chưa đầy đủ, phiên hết hạn, thao tác lặp hoặc dữ liệu đã thay đổi.
- Không dùng reset DB để kiểm thử tự động. Tài khoản `expert@caps.test` chỉ được reset riêng trên môi trường phát triển khi có yêu cầu và có sao lưu phù hợp.
- Hỏi trước theo AGENTS.md nếu cần đổi package, schema/migration, contract, gateway route hoặc `BE/common/`.
- Không triển khai lại các API/logic đã tồn tại chỉ vì UI mới cần tên gọi khác.

## 10. Nhật ký quyết định và tình trạng hiện tại

### 10/12/2026

- Đã thống nhất lập kế hoạch trước, sau đó triển khai theo từng chặng.
- Các chỉnh sửa UI đã làm trước kế hoạch là nền tảng tái sử dụng, không phải bằng chứng rằng các chặng đã hoàn tất: bước thông tin, tải CV, thông tin tùy chọn, card tiến độ và bước minh chứng.
- Chưa xác nhận lại toàn bộ các chỉnh sửa này với đặc tả gốc; chặng 3 sẽ nghiệm thu chúng trong hành trình chung.
- Đề xuất gộp hành trình vào “Đăng ký chuyên gia”, đổi tên nhóm chứng chỉ và thể hiện AI screening cần được chốt ở chặng 1 trước khi triển khai.
- Đã đọc bộ đặc tả gốc do người dùng cung cấp; kết quả chặng 1 và đề xuất cần chốt nằm tại mục 11. Chưa sửa UI hoặc backend trong chặng này.

Mẫu ghi nhận cho các lần cập nhật tiếp theo:

```text
Ngày:
Chặng:
Đã thay đổi:
Đã kiểm chứng bằng:
Điểm còn mở:
Bước tiếp theo:
```

## 11. Kết quả đối chiếu chặng 1 — 10/12/2026

### 11.1 Nguồn và giới hạn kiểm chứng

Nguồn gốc là [thư mục 01-business do người dùng cung cấp](https://drive.google.com/drive/folders/1ORAdjc1vXkX3af9__xsOoTIeMCT_JdTD). Dùng các bản không có hậu tố `-Tri`, vì đây là bộ chính mới hơn trong cùng thư mục:

- [01-business-flows.md](https://drive.google.com/file/d/1iEVNs-Y6-N9m3XbpL72plMXcXZxjNGel/view): sửa lần cuối 07/12/2026; Flow 1, bước 2–7.
- [02-business-rules.md](https://drive.google.com/file/d/1PPrevnHMVOcKb_ZX4w_GPdMJL_gN396d/view): sửa lần cuối 06/12/2026; BR-E30, BR-E33, BR-E38, BR-E43.
- [03-policies-decision-tables.md](https://drive.google.com/file/d/1KiOBThqt3teCbco25AKop3CtzV9Q1c_I/view): sửa lần cuối 06/12/2026; mục 3.1–3.7, POL-EXP-REAPP.
- [04-state-models.md](https://drive.google.com/file/d/1-Y7X45L39Aq9EfMDMlXeVrkJR3tdPRAN/view): sửa lần cuối 06/12/2026; mục 4.1–4.2.

Các mốc trên là metadata phiên bản tại lúc đọc, không khẳng định tài liệu sẽ không đổi sau đó. Không dùng Google Doc Shared Hub cũ làm căn cứ: chính bộ gốc ghi rõ bản Google Doc cũ không còn là nguồn chuẩn.

Đây là đối chiếu tĩnh đặc tả và code luồng đăng ký, không phải chứng nhận mọi nhánh backend đã chạy đúng. Chưa kiểm thử AI thực tế, phân quyền qua HTTP, job timeout, tranh chấp hay thanh toán. Không sửa schema, API hoặc UI; không reset tài khoản. Thay đổi lần này chỉ ở tài liệu nên không chạy build ứng dụng.

### 11.2 Những điểm đã khớp — giữ nguyên nghiệp vụ

1. **Nộp → SUBMITTED, AI hỗ trợ song song Gate 1.** Flow 1 bước 3 và policy 3.6 cho phép Reviewer xét ngay, không đợi AI. Run quá hạn chuyển FAILED và yêu cầu kiểm tra tay; quyết định khi đang RUNNING chuyển SKIPPED. Điểm đang mở phải được xử lý trước quyết định. `SubmitApplication.cs`, `ScreeningCoordinator.cs`, `DecideEligibility.cs` đã thể hiện các nhánh này. Không coi việc Gate 1 quyết định trước AI là lỗi.
2. **AI không dành cho Expert.** Đặc tả chỉ cho người duyệt xem kết quả; giấy tờ nhóm EV-01 không qua AI. Response application dành cho Expert không có screening run/points là phù hợp, không phải API thiếu cần bổ sung cho giao diện này.
3. **Gate 1 và Gate 2 là hai hồ sơ riêng về dữ liệu.** BR-E30 quy định Application cấp chuyên gia và Qualification cấp chuyên gia–dịch vụ. Không gộp bảng, đổi trạng thái backend hay xóa hồ sơ năng lực để làm một hành trình UI.
4. **Một dịch vụ: Gate 1 đạt tự mở PREPARING.** `ServiceAutoRegistration.cs` và `DecideEligibility.cs` có xử lý tự mở lần đầu. Expert gắn ít nhất một minh chứng vào năng lực rồi nộp; không bắt đủ bằng chứng cả năm năng lực hoặc đủ mô tả trước khi nộp. Flow 1 bước 5 ghi mô tả ngắn là tùy chọn; `SubmitQualification.cs` và domain giữ điều kiện tối thiểu tương ứng.
5. **Reviewer quyết định hai Gate; System Admin duyệt cuối.** Controllers dùng `ExpertReview` cho Gate 1/Gate 2 và `ExpertApprove` cho duyệt cuối; có kiểm soát tự xét và người duyệt cuối khác người chấm Gate 2. Gate 2 PASS chỉ dẫn tới PENDING_FINAL_APPROVAL. Duyệt cuối chỉ APPROVE hoặc RETURN_FOR_REVIEW; không tự duyệt vì quá hạn.
6. **Một trạng thái chờ năng lực phía Expert.** BR-E43 và policy 3.7 yêu cầu ẩn lần trả về nội bộ. `FinalApprovalRules.cs`, `ListMyQualifications.cs` và `QualificationDescriber.cs` đã map PENDING_FINAL_APPROVAL thành COMPETENCY_REVIEW, ẩn lịch sử nội bộ và kết quả PASS trung gian. Trang chi tiết năng lực đã dùng ngày dự kiến từ API.
7. **Bổ sung khác đăng ký lại.** Cần bổ sung tiếp tục cùng hồ sơ, không cooldown; giới hạn mặc định hai vòng, Gate 2 thêm vòng khi duyệt cuối trả về. Không đạt Gate 1 chờ tối thiểu 30 ngày và thay đổi liên quan từng tiêu chí trượt; Gate 2 chờ tối thiểu 90 ngày và bằng chứng mới cho năng lực trượt. Giá trị chính sách và ngày nộp lại lấy từ máy chủ, không hardcode UI.

### 11.3 Chênh lệch cần xử lý

**F1 — Ưu tiên cao: trang Đơn đăng ký báo chờ khi Gate 2 cần bổ sung.**

Tình trạng 10/12/2026: đã sửa riêng nhánh này theo yêu cầu người dùng. Trang đơn đọc qualification detail khi overview báo NEED_MORE_INFORMATION, hiện ghi chú chung và các năng lực cần bổ sung, dẫn thẳng tới qualificationId. Có trạng thái tải/lỗi; phân biệt đăng ký lại cần bằng chứng mới. Không đổi backend. Các F2–F5 và phương án tổng thể vẫn chưa triển khai trong lần sửa này.

- Đặc tả: NEED_MORE_INFORMATION yêu cầu Expert bổ sung trong cùng Qualification.
- Code: `ExpertApplicationPage.tsx` map NEED_MORE_INFORMATION của Qualification thành `competency`; `ApplicationStatus.tsx` dùng mô tả đang đánh giá và `status.noAction`. Đây là thông báo hành động sai tại điểm vào chung, dù trang chi tiết năng lực đã có form bổ sung.
- Hướng sửa: dùng trạng thái và quyền từ qualification detail, hiện “Cần bổ sung minh chứng năng lực”, ghi chú thật và CTA đi đúng hồ sơ. Phân biệt `awaitsNewEvidence` khi đăng ký lại sau FAIL, tránh gọi mọi NEED_MORE_INFORMATION là một vòng bổ sung mới.

**F2 — Ưu tiên cao: thiếu nhánh PREPARING, FAIL, SUSPENDED tại điểm vào chung.**

Tình trạng 10/12/2026: đã bổ sung ba nhánh theo yêu cầu người dùng, dùng qualification detail và quyền canRegister từ overview. PREPARING hướng dẫn gắn minh chứng và mở form hiện có; FAIL hiện ghi chú, các năng lực trượt và ngày được nộp lại, chỉ mở đường đăng ký lại khi máy chủ cho phép; SUSPENDED hiện lý do từ sự kiện tạm ngưng gần nhất, hướng dẫn chờ quản trị viên mở lại, không tạo đơn mới. Không đổi backend. Có kiểm tra hồi quy các nhánh dữ liệu, quyền, tải/lỗi và lý do tạm ngưng.

- Code: bảng `serviceStep` không có ba trạng thái này; Application vẫn ELIGIBLE nên UI quay về “đủ điều kiện” và CTA chung. Không thể hiện rõ đang chuẩn bị, không đạt/cooldown hay bị tạm ngưng.
- Hướng sửa: phản ánh trạng thái thực tế; lấy lý do, kết quả từng năng lực và ngày đăng ký lại từ detail. SUSPENDED phải theo context hạn chế hoạt động, không biến thành yêu cầu đăng ký mới.
- Phân loại: lỗi tổng hợp/presentation, chưa có bằng chứng cần thêm nghiệp vụ backend.

**F3 — Ưu tiên cao: hướng dẫn sau duyệt còn là nội dung placeholder.**

Tình trạng 10/12/2026: đã thay placeholder trên trang Đơn đăng ký bằng trạng thái thiết lập từ expert context, tái sử dụng operationReadiness. Chỉ hiện bước phí/thời gian bàn giao hoặc tiếp nhận/sức chứa còn thiếu; CTA đi đúng trang thiết lập và kiểm tra quyền services.manage. Sẵn sàng chỉ dựa trên bookingAllowed; các hạn chế khác vẫn hiển thị. Có trạng thái tải/lỗi và kiểm tra hồi quy cho thiết lập thiếu/đủ, hạn chế tài khoản và thiếu quyền. Không đổi backend.

- `ApplicationStatus.tsx` hiển thị `status.priceDisconnected`; bản dịch Việt nói thiết lập giá “chưa được kết nối” và chờ giai đoạn sau.
- Code hiện có `ServiceNextSteps.tsx`, trang thiết lập giá và expert context. Policy 3.7 yêu cầu hướng dẫn đặt giá sau duyệt.
- Hướng sửa: thay placeholder bằng bước còn thiếu và CTA thật từ context; được duyệt không đồng nghĩa đã nhận hồ sơ. Tái sử dụng phần đã có thay vì làm API mới.

**F4 — Ưu tiên vừa: chưa có một điểm theo dõi xuyên suốt.**

Tình trạng 10/12/2026: đã gộp sidebar thành “Đăng ký chuyên gia”, giữ trạng thái active trên application, qualifications và qualifications/:id. Header và tìm trang chức năng dùng cùng tên, bỏ kết quả điều hướng trùng. Thêm RegistrationJourney dùng chung cho trang đơn (cả điền và sau nộp), danh sách năng lực và chi tiết năng lực; có đường quay về tổng quan đăng ký. Không thay route, route guard hoặc backend. Các bước điền đơn vẫn là bước con độc lập, không trộn với giai đoạn xét duyệt.

Tiến trình chung gồm “Hoàn thiện hồ sơ” trước khi nộp, sau đó là bốn giai đoạn đã thống nhất ở mục 5. Gate 1 cần bổ sung vẫn ở giai đoạn điều kiện; Gate 2 cần bổ sung trở lại chuẩn bị minh chứng; Gate 2 FAIL giữ ở đánh giá năng lực; SUSPENDED hiện tại thiết lập hoạt động kèm dấu tạm ngưng. Không tạo bước AI hay phê duyệt cuối riêng. Có 28 kiểm tra hành vi điều hướng/trạng thái và build FE pass; chưa coi đây là nghiệm thu trình duyệt toàn luồng chặng 6.

- Sidebar tách Đơn đăng ký và Năng lực chuyên môn; trang đơn chỉ ghép một phần status từ overview, không đọc ngày dự kiến/ghi chú/quyền của qualification detail.
- Hướng sửa: một điểm vào “Đăng ký chuyên gia”, dùng các màn hiện có bên trong; vẫn giữ deep link và quyền. Đây là cải thiện UX đề xuất, không phải đặc tả cấm hai route riêng.

**F5 — Kế hoạch và nhánh FE dự phòng chưa đúng cách hiển thị xét duyệt.**

- Kế hoạch ban đầu đề xuất riêng bước AI, bước phê duyệt cuối và lý do trả về cho Expert. Trái Flow 1 bước 3, BR-E43 và policy 3.7; đã hiệu chỉnh trong tài liệu này.
- FE còn nhãn/nhánh `final`, `returned`, `AI_SCREENING` và comment nói chưa có AI. Không kết luận các nhánh này đang lộ ở production: API dành cho Expert đã map/ẩn bước duyệt cuối. Khi chỉnh phải giữ nguyên việc ẩn, không suy ngược trạng thái nội bộ hay gọi API admin.

### 11.4 Kiểm kê dữ liệu để triển khai UI

- **Đơn và Gate 1:** `GET /api/v1/experts/me/application`; `ExpertApplicationResponses.cs`, `applicationApi.ts`. Có profile, evidence, kết quả tiêu chí, ghi chú quyết định, thời điểm, ngày nộp lại, yêu cầu thiếu, cam kết, rounds và quyền sửa/nộp/bổ sung. Không có AI: đúng phạm vi quyền.
- **Tìm hồ sơ năng lực:** `GET /api/v1/experts/me/qualifications`; có qualificationId, trạng thái phía Expert, ngày đăng ký lại và canRegister. Overview không có toàn bộ ghi chú/quyền/ngày dự kiến; không dùng riêng response này để dựng mọi trạng thái.
- **Chi tiết Gate 2:** `GET /api/v1/experts/me/qualifications/{id}`; có evidence, submitted C1–C5, competencies/notes, history đã lọc, canUpload/canSupplement/canSubmit, awaitsNewEvidence, newEvidenceRequiredFor, rounds và expectedResultBy. Dùng API này cho khối hành động/đồng hồ/thông tin bổ sung của hành trình.
- **Nộp/bổ sung Gate 2:** các API `/submit`, `/supplement`, evidence và competency description đã tồn tại trong `qualificationsApi.ts`; giữ đúng các quyền và điều kiện máy chủ.
- **Sau phê duyệt:** `GET /api/v1/experts/me/context`, `useExpertContext` và `ServiceNextSteps` đã có nguồn điều kiện hoạt động. Không dùng role hoặc Application ELIGIBLE để suy ra quyền nhận việc.
- **Kết luận dữ liệu:** chưa xác định nhu cầu endpoint/schema mới cho bố cục đề xuất. Phần thiếu tại điểm vào chung chủ yếu là kết nối các response sẵn có; cần kiểm tra loading/error/realtime khi triển khai.

### 11.5 Phương án đề nghị chốt trước chặng 2

1. Một mục **Đăng ký chuyên gia**, giữ route hiện có và hai hồ sơ backend riêng.
2. Khi điền vẫn ba bước; sau nộp hiện **Xét duyệt điều kiện → Chuẩn bị minh chứng năng lực → Đang xét duyệt năng lực → Thiết lập nhận hồ sơ**. Không thêm bước AI hoặc duyệt cuối riêng phía Expert.
3. Trạng thái cần bổ sung/không đạt/hạn chế thay nội dung khối chính bằng việc cần làm, lý do và CTA thật; thông tin đã nộp và lịch sử thu gọn. Không hiển thị lý do trả về nội bộ.
4. Dùng qualification detail/context cho nội dung, quyền và ngày dự kiến. Không sửa điều kiện duyệt, cooldown, phân quyền hoặc tự thêm tiêu chí chấm điểm.

Chặng 1 đã có kết quả đối chiếu để xem xét; checkbox chốt thuật ngữ/điều hướng vẫn để mở. Chờ người dùng chốt phương án này rồi mới triển khai chặng 2. Những giới hạn MVP như rubric chi tiết C1–C5, phiên bản tiêu chí, hiệu lực Gate 1 và AI Gate 2 không tự bổ sung trong đợt UI.


## Nghiệm thu chặng 6 — 10/12/2026

### Thiết lập sau phê duyệt

- Dùng `ApprovedSetup` chung trên Đơn đăng ký, chi tiết Gate 2, trang phí và trang nhận hồ sơ; chỉ hiển thị bước thiếu, giá đã lưu và hạn bàn giao 1 ngày làm việc theo nghiệp vụ hiện tại.
- Giữ `bookingAllowed` và capability từ context làm nguồn quyết định; được duyệt không đồng nghĩa sẵn sàng nhận việc. Không tự cấp quyền từ trạng thái UI.
- Trang phí dùng cùng hành trình 5 bước; không còn bước duyệt cuối riêng phía Expert. Các URL cũ giữ nguyên.
- Trang nhận hồ sơ có dấu bắt buộc cho sức chứa, phản hồi lưu thành công, khóa thao tác gửi lặp, thử lại khi tải lỗi và switch dùng được bằng bàn phím. Khi đủ điều kiện, dẫn tới Hồ sơ khách đúng quyền.

### Kiểm tra backend thật

Môi trường local: Gateway `:5190`, auth `:5194`, expert `:5198`, FE `:5173`, Mailpit `:8025`. Tất cả request nghiệp vụ đi qua Gateway; không sửa DB, policy, thời gian hay nghiệp vụ để vượt điều kiện.

- Tài khoản kiểm thử riêng `onboarding-e2e-1796894723801@caps.test`: đăng ký/xác minh email qua Mailpit, lưu nháp, tải đủ tài liệu bắt buộc, đồng ý cam kết và nộp đơn.
- Gate 1: người duyệt nhận hồ sơ, yêu cầu bổ sung, chuyên gia gửi giải trình trong cùng đơn, người duyệt kết luận ELIGIBLE; backend tự tạo Gate 2 PREPARING.
- Gate 2: tải tệp và gắn C1–C5, nộp, nhận yêu cầu bổ sung C3, gửi giải trình, đánh giá đạt và phê duyệt cuối bằng tài khoản khác người đánh giá.
- Trả về nội bộ từ phê duyệt cuối: Expert vẫn thấy COMPETENCY_REVIEW, không nhận được ghi chú hay lịch sử nội bộ. Sau phê duyệt, context mở quyền thiết lập nhưng bookingAllowed vẫn false.
- Thiết lập phí, sức chứa và bật tiếp nhận: bookingAllowed chuyển true. Tắt tiếp nhận: UI bỏ thông báo sẵn sàng. Đọc qualification bằng tài khoản khác trả 404.
- Tài khoản kiểm thử riêng cho FAIL Gate 1/Gate 2: trạng thái, lý do, earliestReapplyAt đúng; đăng ký lại trước hạn bị backend từ chối 409. Không chỉnh đồng hồ hay policy để giả lập hết thời gian chờ.
- `expert@caps.test` được giữ nguyên hồ sơ DRAFT và tài liệu người dùng đang chỉnh; không reset trong chặng này.

### Kiểm tra trình duyệt và build

- Trình duyệt Edge, kết nối API thật, không chặn/thay response: điền cả 3 bước, kiểm tra lỗi bắt buộc, tải CV/EV-01/EV-02, đọc cam kết gốc, nộp thành công và đối chiếu backend SUBMITTED.
- Giao diện nhận hồ sơ: lưu sức chứa, bật/tắt switch, dùng Space, kiểm tra cập nhật readiness; mở Đơn đăng ký đã duyệt và trang phí. Không có lỗi runtime.
- Desktop 1440, tablet 768, mobile 390: không tràn ngang; kiểm tra cả chế độ giảm chuyển động.
- 56 test frontend đạt: registration form, supplement/approval presentation, qualification prerequisites, operation readiness.
- `npm run build` đạt; còn cảnh báo bundle lớn hơn 500 kB có sẵn. Không sửa BE nên không chạy build/test BE trong chặng này.
- Sau kiểm thử, đã tắt nhận hồ sơ cho tài khoản E2E đã duyệt; dữ liệu DRAFT của `expert@caps.test` được đối chiếu toàn bộ và không thay đổi.
- Các tài khoản và minh chứng E2E chỉ phục vụ kiểm thử local, không phải hồ sơ năng lực thật. Không lưu mật khẩu/token vào repository.
