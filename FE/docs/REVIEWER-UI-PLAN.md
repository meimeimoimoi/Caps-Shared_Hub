# Kế hoạch sắp xếp lại không gian Reviewer

Ngày lập: 10/12/2026. Trạng thái: đã triển khai giao diện desktop; build, unit test và E2E cô lập đã pass. Chưa kiểm chứng bằng tài khoản backend thật.

## 1. Mục tiêu và bối cảnh

Đồng bộ phong cách Client/Expert hiện tại, giúp Reviewer biết hồ sơ thuộc vòng nào, ai đang phụ trách và cần làm gì tiếp theo. Ưu tiên bố cục và thứ bậc thông tin, không chỉ đổi màu.

Hành trình liên quan: Expert điền hồ sơ → kiểm tra nội bộ → xét duyệt điều kiện (Gate 1) → chuẩn bị minh chứng năng lực → xét duyệt năng lực (Gate 2) → System Admin phê duyệt cuối → Expert thiết lập nhận hồ sơ.

Nền tảng chỉ cung cấp dịch vụ Xác minh bởi chuyên gia. Không trình bày Gate 2 như đăng ký nhiều dịch vụ. Không tự suy diễn hoặc thay đổi quyền phê duyệt cuối của Reviewer.

Kế hoạch Expert liên quan: [EXPERT-ONBOARDING-PLAN.md](EXPERT-ONBOARDING-PLAN.md). Đây là phần tiếp nối cho phía Reviewer, không thay thế kế hoạch đó.

## 2. Hiện trạng đã kiểm tra trong code

- `src/app/layouts/reviewer/ReviewerLayout.tsx`: sidebar có mục tổng `/reviewer`, Gate 1, Gate 2 và lịch sử. Badge tổng cộng số Gate 1 + Gate 2 khi cả hai đã tải được.
- `src/pages/reviewer/ReviewerQueuePage.tsx`: đã dùng chung cho các hàng chờ với prop `gate`; đổi vòng bằng điều hướng URL. Search, phân trang, sắp xếp, bộ lọc người nhận và hàng chờ chạy qua server.
- Trang hàng chờ đã sử dụng `ListToolbar`, `ListSearchInput`, `ListFilter`, `Pagination`, `PageHeader`. Phải tái sử dụng, không tạo bộ search/filter mới.
- `src/features/reviewer/queueContext.ts`: lưu ngữ cảnh hàng chờ cho thao tác hồ sơ tiếp theo. Cần giữ nguyên ý nghĩa bộ lọc và thứ tự.
- `src/pages/reviewer/ReviewerAssessmentPage.tsx`: dùng lại trang chi tiết Admin ở chế độ `embedded`: Gate 1 dùng `AdminApplicationDetailPage`, Gate 2 dùng `AdminQualificationDetailPage`.
- `src/lib/i18n/locales/vi/reviewer.json`: còn mô tả “theo từng dịch vụ”, cần rà lại cách gọi theo mô hình một dịch vụ.

Chưa audit toàn bộ quyền, trạng thái, hợp đồng API và màn hình chi tiết. Không xem những điều chưa kiểm tra là lỗi đã xác nhận.

## 3. Vấn đề cần giải quyết

1. Mục tổng và hai mục Gate cùng cấp khiến điều hướng lặp, người dùng không rõ đây là ba chức năng hay hai vòng của một hàng chờ.
2. Nhãn sidebar bị cắt; ba badge tổng và con lặp lại gây nhiễu.
3. Tên vòng chưa thống nhất với hành trình Expert.
4. Cần kiểm tra trang chi tiết đang dùng lại từ Admin có đưa ra thông tin, điều khiển hoặc cách gọi không phù hợp Reviewer không.
5. Cần phân biệt trạng thái hồ sơ với trạng thái phân công; không dùng nhãn hoặc màu thay thế nghiệp vụ.

## 4. Bố cục đề xuất

### Sidebar

Nhóm **XÉT DUYỆT**:

- **Hồ sơ cần duyệt**: một badge tổng số hồ sơ mở, theo đúng nguồn và phạm vi hiện có.
- **Lịch sử quyết định**.

Nhóm **TÀI KHOẢN**:

- **Tài khoản**.

Gate 1/Gate 2 chuyển vào tab của hàng chờ. Khi đang ở URL vòng hoặc chi tiết, mục Hồ sơ cần duyệt vẫn được active phù hợp. Giữ tất cả URL cũ và deep link, không xóa route, không đổi phân quyền.

### Hàng chờ

Thứ tự từ trên xuống:

1. Tiêu đề **Hồ sơ cần duyệt**, số lượng và nút Làm mới gọn; không thêm mô tả xám dưới tiêu đề.
2. Tab **Tất cả**, **Điều kiện tham gia**, **Năng lực chuyên môn**. Giữ tab Tất cả để bảo toàn hành vi `/reviewer`; hai tab vòng điều hướng tới URL hiện có. Badge không biến dữ liệu chưa tải thành số 0.
3. Thanh search/filter dùng chung: tìm hồ sơ/chuyên gia; phân công theo dữ liệu hiện có; bộ lọc thực sự cần thiết. Không thêm filter trùng với tab vòng.
4. Bảng: ưu tiên Chuyên gia/hồ sơ → vòng/trạng thái → người phụ trách → thời gian chờ/hạn xử lý → thao tác. Chốt cột sau khi đối chiếu DTO thực tế.
5. Phân trang dùng chung, giữ search/filter/order khi mở hồ sơ và quay lại.

Không thêm một dãy card số tổng nếu chỉ lặp lại badge của tab. Chỉ hiển thị quá hạn/thời gian còn lại khi có nguồn dữ liệu và quy tắc hiện hành; không tự tạo SLA.

### Chi tiết Gate 1 và Gate 2

Khung chung:

1. Quay về hàng chờ + danh tính chuyên gia + vòng hiện tại + trạng thái.
2. Khối việc cần làm: tình trạng nhận xử lý, người phụ trách, hạn nếu có và hành động hợp lệ tiếp theo.
3. Vùng xét duyệt chính rộng, vùng tham chiếu phụ gọn. Tài liệu mở trực tiếp từ tên tệp; tránh lặp nút Xem trên mọi dòng nếu không cần.
4. Lịch sử, thông tin bổ trợ và giải thích dài thu gọn có motion theo component sẵn có.
5. Hành động quyết định nằm rõ ở cuối khối xét duyệt; CTA chính bên phải. Không che thông tin hoặc tạo nút trùng.

Gate 1 giữ đầy đủ điều kiện, yêu cầu bổ sung và lý do quyết định. Gate 2 giữ tiêu chí C1–C5, minh chứng gắn từng tiêu chí và yêu cầu bổ sung. Không gộp hai bộ tiêu chí, không thay đổi ngưỡng đạt.

### Modal quyết định và lịch sử

- Modal ngắn: quyết định đang gửi, ảnh hưởng thực tế, trường lý do bắt buộc nếu backend yêu cầu, nút quay lại và nút xác nhận.
- Phân biệt Đạt / Không đạt / Cần bổ sung theo nghiệp vụ hiện có; không sửa copy làm người dùng hiểu sai quyền chỉnh sửa hoặc bước phê duyệt cuối.
- Lịch sử thể hiện vòng xét duyệt, kết quả, thời điểm và người thực hiện theo dữ liệu được phép xem. Dùng lại search/filter và trạng thái tải/rỗng/lỗi.

## 5. Quy tắc giao diện và phạm vi bảo toàn

- Giữ phong cách Client hiện tại: nền sáng trung tính, card trắng, chữ có thứ bậc, cam cho thao tác chính/keyword; màu trạng thái theo ý nghĩa.
- Không thêm mô tả nhỏ lặp lại tiêu đề. Giải thích cần thiết dùng HelpTip sát tiêu đề, căn giữa, không bị đẩy ra mép phải.
- Dùng component chung cho search/filter, select, checkbox, disclosure, modal và motion. Tìm mẫu hiện có trước khi tạo component mới.
- Không sửa global CSS để chữa riêng Reviewer. Ưu tiên scope Reviewer; không làm ảnh hưởng màn Admin đang dùng chung chi tiết.
- Tên trạng thái và nhãn UI dùng tiếng Việt nhất quán; không hiển thị “file” thay cho “tệp”. Giữ đồng bộ locale tiếng Anh.
- Giữ nguyên backend, API, URL, quyền truy cập, cách nhận/trả hồ sơ, điều kiện quyết định, audit log và nguồn đếm. Không thêm package.
- AI vẫn là khâu nội bộ của hành trình Expert; không xóa dữ liệu hoặc quyền xem thông tin AI của Reviewer nếu đặc tả và backend hiện cho phép. Cần đối chiếu trước khi đổi cách hiển thị.

## 6. Các chặng triển khai

### Chặng 1 — Audit nhanh và chốt cấu trúc

- [x] Đọc route, ReviewerLayout, queue hooks/API, chi tiết embedded và các modal quyết định.
- [x] Lập danh sách trạng thái/quyền/CTA hiện có từ code, đối chiếu phần liên quan trong đặc tả nếu cần.
- [x] Xác minh ý nghĩa badge, scope phân công, dữ liệu hạn và cách quay về hàng chờ.
- [x] Ghi rõ điểm đã xác minh và điểm chưa rõ; chốt sai lệch nghiệp vụ trước khi sửa.

### Chặng 2 — Sidebar và hàng chờ

- [x] Thu sidebar về cấu trúc ở mục 4, đưa lựa chọn vòng vào tab, giữ mọi URL cũ.
- [x] Đồng bộ nhãn vòng, header, search/filter, bảng, badge và phân trang.
- [x] Kiểm tra back/forward, refresh, deep link, claim và ngữ cảnh hồ sơ tiếp theo bằng E2E và unit test cô lập. Luồng backend thật vẫn chưa kiểm chứng.

### Chặng 3 — Chi tiết Gate 1

- [x] Ưu tiên việc cần làm và điều kiện xét duyệt; tài liệu dễ mở, thông tin phụ thu gọn.
- [x] Thể hiện rõ hồ sơ đã được nhận bởi ai, quyền thao tác và yêu cầu bổ sung.
- [x] Đồng bộ modal quyết định; không ảnh hưởng trang Admin dùng chung.

### Chặng 4 — Chi tiết Gate 2

- [x] Đồng bộ khung Gate 1, giữ đúng minh chứng C1–C5 và yêu cầu bổ sung riêng.
- [x] Làm rõ kết quả đánh giá và bước chuyển tiếp tới phê duyệt cuối theo backend.
- [x] Đồng bộ modal, tệp, lý do và trạng thái chỉ đọc.

### Chặng 5 — Lịch sử và kiểm tra cuối

- [x] Đồng bộ lịch sử quyết định và các trạng thái tải/rỗng/lỗi/không có quyền.
- [ ] Kiểm tra với backend thật bằng tài khoản test được phép; tránh gửi quyết định thật chỉ để chụp UI.
- [x] Chạy kiểm tra FE phù hợp và `npm run build` theo yêu cầu hoàn tất thay đổi FE trong AGENTS.md; đã báo rõ phạm vi kiểm tra. Không commit/push.

## 7. Tiêu chí nghiệm thu

- Không còn ba mục sidebar cạnh tranh cho cùng một hàng chờ; không cắt nhãn điều hướng chính.
- Từ URL cũ vẫn vào đúng vòng và mở đúng hồ sơ; reload/back/forward hoạt động đúng.
- Search/filter, phân trang, sort, claim và hồ sơ tiếp theo giữ đúng dữ liệu/phạm vi trước thay đổi.
- Reviewer phân biệt rõ Gate 1/Gate 2, thông tin tham chiếu và hành động cần làm.
- Không làm phát sinh quyền, endpoint, trạng thái hay kết quả giả; giao diện phản ánh phản hồi server.
- Không ảnh hưởng Client/Expert/Admin bởi CSS hoặc component dùng chung.
- Các trạng thái chưa tải/lỗi không bị hiển thị thành số 0 hoặc kết quả thành công.

## 8. Bàn giao cho chat mới

Đọc `AGENTS.md` và file này trước. Tiến hành từng chặng, cập nhật checklist sau khi kiểm chứng. Workspace đang có nhiều thay đổi UI Expert chưa commit: không hoàn tác, reset, format hàng loạt hoặc gộp sửa không liên quan.

Ưu tiên người dùng đã chốt: **chỉ desktop**, chưa làm mobile. Các chỉnh UI nhỏ gom lại, chưa build sau mỗi lần; chạy đầy đủ khi được yêu cầu **chốt hoặc commit**. Không tự commit/push, merge hoặc reset tài khoản test. Không ghi mật khẩu/token vào tài liệu.

Prompt có thể gửi vào chat mới:

> Đọc AGENTS.md và FE/docs/REVIEWER-UI-PLAN.md. Bắt đầu chặng 1: rà soát Reviewer sidebar, hàng chờ, chi tiết Gate 1/Gate 2 và quyền/thao tác hiện có; chỉ rõ điểm lệch và chốt cấu trúc trước khi sửa UI. Giữ nguyên backend, URL và phân quyền; chỉ làm desktop, không đụng các thay đổi Expert đang có, chưa build cho tới khi tôi chốt.

## 9. Kết quả triển khai và audit ngày 10/12/2026

### Đã đối chiếu từ code

- Quyền vào không gian Reviewer là `ExpertReview` qua `PermissionRoute`. Không thay đổi route hoặc quyền.
- Hàng chờ mở Gate 1 gồm `SUBMITTED`, `NEED_MORE_INFORMATION`; Gate 2 gồm `COMPETENCY_REVIEW`, `NEED_MORE_INFORMATION`. Chỉ trạng thái đang chờ kết luận mới có thể nhận; trạng thái yêu cầu bổ sung vẫn được giữ nguyên.
- Badge tổng/tab dùng `availableApplications` và `availableQualifications`, dự phòng trường đếm cũ như trước; chỉ cộng khi cả hai vòng có số. Đây là phạm vi của tôi hoặc chưa ai nhận, không phải tổng sau tìm kiếm/bộ lọc. HelpTip giải thích phạm vi này.
- Trạng thái phân công lấy từ claim của server. Biểu mẫu chỉ cho đánh giá khi `heldByMe`; khả năng nhận và kết luận vẫn do server cùng điều kiện hiện có quyết định.
- Gate 1 giữ EV-01–EV-06, quy tắc không áp dụng, ngưỡng kinh nghiệm và điểm AI chưa xử lý. Gate 2 giữ C1–C5, ghi chú và minh chứng; PASS/FAIL vẫn phải có minh chứng. Không chỉnh thuật toán kết luận.
- Gate 2 đạt chuyển sang `PENDING_FINAL_APPROVAL`; Reviewer không có thao tác phê duyệt cuối trong chế độ embedded.
- SLA cảnh báo của hàng chờ vẫn lấy `slaDays`; thời hạn giữ hồ sơ vẫn lấy `claim.expiresAt`. Không thêm hạn giả.
- DTO hàng chờ không có người ghi quyết định/thời điểm quyết định đầy đủ. Không dựng cột lịch sử từ ngày nộp: nút Xem quyết định mở tab lịch sử của chi tiết, dùng lịch sử trả về từ API. Actor thiếu tiếp tục dùng nhãn chung như trước.
- Profile của Gate 2 đang được adapter đặt ngưỡng kinh nghiệm bằng 0 để tái sử dụng component Gate 1. Reviewer Gate 2 nay ẩn so sánh ngưỡng này, chỉ hiển thị số năm thật; không thay DTO, ngưỡng hay giao diện Admin.

### Giao diện đã triển khai

- Sidebar chỉ còn Hồ sơ cần duyệt, Lịch sử quyết định và Tài khoản; vòng chuyển sang tab liên kết các URL cũ. Mục hàng chờ active cả khi mở chi tiết.
- Search dùng `ListSearchInput`, phân công dùng `ListFilter`; vẫn giữ cụm tìm kiếm gọn. Search/claim/sort/page/page size lưu trên query string, tiếp tục gửi đúng tham số server. Tab vòng giữ tìm kiếm/phân công/thứ tự và quay về trang 1.
- Ngữ cảnh hàng chờ lưu thêm URL gốc để quay lại đúng trang. Hồ sơ tiếp theo vẫn dùng gate/search/claim/order cũ. Lỗi tải hồ sơ tiếp theo có thông báo và nút thử lại, không bị báo thành hàng chờ đã hết.
- Hai chi tiết dùng cùng header Reviewer; vùng đánh giá bên trái rộng hơn vùng tham chiếu bên phải. Tab tham chiếu có motion dùng sẵn; kết quả Gate 1 trong tham chiếu Gate 2 thu gọn bằng disclosure hiện có.
- Chỉ trong Reviewer: mở tài liệu qua tên tệp, kết quả dài trong modal thu gọn, thông báo diễn đạt mô hình một dịch vụ và phân biệt bước phê duyệt cuối. Gate 2 chỉ còn một nút kết luận ở cuối phần xét duyệt khi đến tiêu chí cuối.
- Không thêm package, không sửa backend/global CSS trong lượt triển khai kế hoạch. Các tùy chọn mới của component chi tiết mặc định giữ giao diện Admin.

### Kiểm tra

- Unit test URL/ngữ cảnh hàng chờ: 5/5 pass.
- Build FE cuối: `npm run build` pass; vẫn có cảnh báo bundle lớn hơn 500 kB hiện hữu.
- E2E desktop: 7 kịch bản pass qua các lượt kiểm tra có mục tiêu (3 điều hướng/URL/lịch sử và 4 chi tiết/claim/modal). Có kiểm tra phạm vi số đếm, giữ URL khi reload/back, mở tab lịch sử, khóa biểu mẫu trước claim, mở sau claim và modal của hai vòng. Không gửi quyết định thật.
- Đã xem ảnh desktop hàng chờ, hai chi tiết và modal từ Playwright. Bộ chạy webServer mặc định bị treo khi dừng trên Windows; lượt kiểm tra cuối dùng dev server tách riêng và cấu hình tạm, không đổi cấu hình dự án.
- Chưa kiểm chứng luồng backend thật, thu hồi/đổi người giữ giữa hai tài khoản thật hoặc dữ liệu tài liệu production. Không đánh dấu mục kiểm tra bằng tài khoản backend thật là hoàn tất.

## 10. Điều chỉnh điều hướng đã được duyệt ngày 10/12/2026

Người dùng đã duyệt bản xem thử sidebar cha–con ở độ rộng 256px. Phần này thay thế đề xuất ba tab vòng xét duyệt ở mục 4.

- Hồ sơ cần duyệt là mục cha, bấm để xem tất cả; hai mục con Điều kiện tham gia và Năng lực chuyên môn luôn hiển thị khi sidebar mở rộng.
- Mục con không có icon; thụt nhẹ, có đường dẫn nhóm và cho phép tên xuống dòng, không truncate. Chỉ mục đang chọn được tô nền và badge màu cam.
- Khi sidebar thu gọn, mục cha thể hiện trạng thái active nếu đang ở một vòng/chi tiết. Mở rộng để chọn vòng khác; tìm trang trên header cũng có hai vòng này.
- Bỏ hàng ba tab khỏi nội dung trang. Tiêu đề thay theo vòng đang chọn; URL, API và nguồn số đếm giữ nguyên.
- Chuyển vòng giữ từ khóa, người xử lý, thứ tự và số dòng; quay về trang 1. Nút quay lại chi tiết vẫn giữ URL hàng chờ gốc.
- Khả năng hiển thị mục con được thêm theo tùy chọn vào AppSidebar; các không gian không khai báo mục con giữ cấu trúc cũ.

- Tinh gọn danh sách theo yêu cầu tiếp theo: bỏ tên dịch vụ lặp lại khỏi bảng; chỉ hiển thị cột giai đoạn ở trang tổng/lịch sử. Trang từng vòng dành thêm chỗ cho chuyên gia và trạng thái; thời gian chờ hiển thị số ngày.
