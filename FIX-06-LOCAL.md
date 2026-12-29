# FIX-06 trên máy phát triển

> **Bản chạy local hiện tại** dùng nhánh `fix/local-knowledge-fix06` tại `D:\Shared Hub`. Sửa và chạy cả FE lẫn BE từ đây. Phần ghi ngày 21/12 bên dưới là bản đối chiếu cũ.
>
> - [Quyết định FIX-06](<security-issues/FIX-06 - 00 - Tổng hợp quyết định.md>)
> - [Tiến độ tiếp quản 7 câu hỏi](<security-issues/FIX-06 - 13 - Tiến độ tiếp quản 7 câu hỏi.md>)
> - [Kiểm tra thủ công các giai đoạn 1–3](<security-issues/FIX-06 - 14 - Kiểm tra thủ công giai đoạn 1 và 2.md>)

## Bản ghi ban đầu

Nhánh `fix/fix06-data-retention` tách từ `prod` sau khi gộp FIX-05 (#285). Phần D03 và D04 được tách và cập nhật từ #271. Chỉ dùng dữ liệu giả. High Security được tách riêng. Không dùng bản này để dọn dữ liệu thật hoặc phát hành.

## Kết luận rà soát local ngày 21/12/2026

Đã đối chiếu 17 mục theo bảng quyết định và các bước nghiệm thu local trong `security-issues/FIX-06.md`. Chốt bản dùng dữ liệu giả tại đây. Bảng bên dưới ghi rõ phạm vi từng mục, mô phỏng và những trường hợp chưa chạy. Số 17 là số hạng mục đã rà soát, không phải số luồng đã kiểm thử đầy đủ trên môi trường thật.

- **01–03, 10–12, 16.** Duy trì mốc riêng cho từng mục đích. Khi có yêu cầu đóng tài khoản hợp lệ trong fixture D03, Workflow kiểm kê nháp chưa nộp của đúng chủ, xét lại ở lượt tiếp theo và xác nhận xóa tệp trước khi dọn bản ghi, kể cả khi nháp chưa hết 90 ngày. Thử với nháp một ngày tuổi và nháp đối chứng của người khác. Tệp dùng chung, bản đã thẩm định, hồ sơ có vụ việc hoặc có yêu cầu xóa riêng không đi qua đường dọn nháp này. Thiếu căn cứ, thiếu biên nhận hoặc có nghĩa vụ thì tiếp tục chờ.
- **04, 12–14, 17.** Chuông Admin báo số giấy tờ cần rà soát và yêu cầu đóng tài khoản gần hoặc quá hạn, mở đúng mục Yêu cầu xóa. Dữ liệu truy vấn tách theo phiên. Từng tham số hiển thị phiên bản đã có hiệu lực, thời điểm, người sửa và người duyệt. Phiên bản tham số đếm các lần công bố của riêng tham số đó. Phiên bản ở đầu trang kiểm soát thay đổi đồng thời trên toàn bộ nhật ký.
- **05–09, 15.** Giữ các kết quả local đã đạt cho Chatbox, PayOS, log, phục hồi và mẫu Word. Ca Chatbox dùng AI giả theo tiêu chí local. Dữ liệu phục hồi dùng đích rclone local. Không tải mô hình, không kết nối Google Drive thật, không thay đổi High Security hay FIX-07.
- **Kiểm tra cuối.** Build BE, hai dự án kiểm thử tích hợp và FE thành công. 13 bài chính sách qua, có đối chiếu 41 tham số trước và đúng lúc hiệu lực. 49 kiểm tra liên dịch vụ qua với PostgreSQL, SeaweedFS và Mailpit. 26 kiểm tra D03 qua Gateway đạt, bao gồm ngắt kho, khởi động lại, thử lại và xác nhận các bản sao ngoài Workflow. 4 ca Chrome qua với API giả, gồm 3 ca qua lần đầu và 1 ca qua sau khi sửa bộ chọn liên kết có trạng thái chưa đọc. SignalR không chạy trong bộ thử Chrome. Không chạy lại toàn bộ CI.

## Chạy lại kịch bản qua Gateway

Chạy PowerShell 7 trong thư mục BE. Cần Docker với ba image đã lưu sẵn trên máy theo `tests/run-d03-synthetic-api.ps1`. Kịch bản tạo PostgreSQL, Redis và SeaweedFS riêng, dùng cổng loopback ngẫu nhiên và tài khoản giả. Tác vụ ngắt kho và khởi động lại Workflow chỉ nhắm vào các tiến trình vừa tạo. Kịch bản kết thúc sẽ dừng chúng.

```powershell
dotnet build Caps.sln -warnaserror
dotnet build tests/Workflow.IntegrationTests -warnaserror
./tests/run-d03-synthetic-api.ps1 -PrivacyPolicy -WorkflowDll ./workflow/Api/bin/Debug/net9.0/Caps.Workflow.Api.dll -GatewayDll ./gateway/bin/Debug/net9.0/gateway.dll -FixtureDll ./tests/Workflow.IntegrationTests/bin/Debug/net9.0/Workflow.IntegrationTests.dll
dotnet run --no-build --project tests/Workflow.IntegrationTests -- --synthetic-erasure
dotnet build tests/Fix06.IntegrationTests -warnaserror
./tests/run-fix06-services.ps1
python -B docker/scripts/fix06-backup-local.py
# Optional local transfer using age, age-keygen and rclone on PATH
python -B docker/scripts/fix06-backup-local.py --local-transfer
python -B docker/scripts/test-encrypted-backup-restore.py --age (Get-Command age.exe).Source --age-keygen (Get-Command age-keygen.exe).Source
```

## Mở giao diện trong môi trường phát triển

Trang `/admin/data-policy` chỉ có trong Vite dev. Dùng cấu hình Gateway hiện có. Workflow cần `ASPNETCORE_ENVIRONMENT=Development`, `Fix06__Enabled=true`, `Fix06__Editors__0` và `Fix06__Approvers__0` là hai UUID tài khoản thử có quyền `ExpertApprove`. Người đề xuất và người duyệt phải khác nhau. Lịch sử local nằm trong `obj/fix06-local.json` của Workflow, có thể mất khi dọn build. Kịch bản tự động dùng tệp riêng theo mã fixture.

Chọn nhóm Bản nháp, đổi 90 thành 60, chọn ngày sau ít nhất 10 ngày, nhập lý do, bật hồi tố và xem tác động. Trước lần quét đầu, kịch bản có 1 người và 2 bản nháp, 1 bản mới đủ hạn theo đề xuất và 0 bản đang giữ. Hồ sơ đã nộp không được tính là nháp. Tài khoản thứ hai duyệt. Giá trị 90 vẫn áp dụng trước ngày hiệu lực. Khoảng báo trước tối thiểu tính từ lúc duyệt là 7 ngày. Sau khi duyệt, tài khoản khách hàng có BusinessRead và phiên hợp lệ nhận thông báo công khai trên chuông trong ứng dụng ở chế độ thử. Không gửi email, không ghi nhận đồng ý và không bảo đảm người dùng ngoại tuyến đã đọc.

Muốn hiện nút gia hạn ở trang xem nháp, dùng `VITE_D03_ERASURE=true` trên FE và chạy Workflow với fixture D03 riêng. Điều kiện DB và bucket trong `BE/workflow/Api/Configuration/BusinessErasureSetup.cs` giới hạn đường này ở máy phát triển. Không bật trên DB dùng chung.

Trình đọc tệp độc lập chạy từ `BE/ai-service` bằng `python -m uvicorn app.chat_document_reader:app --host 127.0.0.1 --port 8010`. Đặt cùng một khóa thử qua `CHAT_DOCUMENT_READER_KEY` ở trình đọc và `ChatDocumentReader__InternalKey` ở RAG Query. Không đưa khóa vào FE. Giữ dịch vụ quét tệp theo FIX-03. Phiên thử tự động dùng mô hình giả.

## Điều kiện chạy riêng từng tính năng

- Các cờ bên dưới chỉ dành cho Development, dữ liệu giả và các dịch vụ chạy cùng máy. Không dùng cấu hình hay tài khoản VPS. Hai tập lệnh kiểm thử tạo môi trường tạm riêng và không để lại dịch vụ đang chạy phục vụ UI.
- Ghép các dịch vụ dùng chung chính sách bằng cùng một UUID ngẫu nhiên trong `Fix06__FixtureId` và `Fix06__Enabled=true`. Cấu hình người vận hành bằng `Fix06__Operators__0`. Workflow giữ lịch sử trong `obj/fix06-<UUID không dấu gạch>.json` và công bố các giá trị số trong thư mục tạm của người chạy. Khởi tạo trang chính sách trước khi thử dọn minh chứng. Không dùng lại UUID của lượt khác.
- Chỉ bật `Fix06__RunMaintenance=true` trong môi trường riêng đã kiểm tra DB, bucket và dữ liệu mẫu. Workflow dùng các điều kiện D03. Để tính hạn hồ sơ theo quyết toán cần nguồn Billing qua `D03__Sources__BillingUrl` và `D03__Sources__Key` ở backend. Thiếu nguồn xác nhận thì không suy diễn ngày quyết toán.
- Tính năng định danh dùng `VITE_FIX06_IDENTITY=true`, Expert dùng `Fix06__Identity=true` và cổng quét tệp loopback `Storage__LocalFileScanPort`. Kịch bản dịch vụ mô phỏng giao thức máy quét với một PNG giả. Không dùng ảnh thật.
- Trang `/local/account-closure` cần `VITE_FIX06_CLOSURE=true` trong Vite dev. Trên Auth, Expert, Workflow, Billing và Notification đặt cùng `Fix06__ClosureSubject` là UUID tài khoản thử đang hoạt động, có mật khẩu và email kết thúc bằng .invalid. Chỉ chạy trong PostgreSQL tạm tại 127.0.0.1, DB có tên d03- và 12 ký tự hex. Hộp thư biên nhận cần các dịch vụ cùng DB tạm và quyền xử lý các bảng closure_local và closure_receipt_local trong schema identity. Mô hình thử này chưa áp dụng cho các DB phân quyền độc lập.
- Trước khi đóng, xem số dư, credit đang giữ, giao dịch chờ trong danh sách gần đây và hồ sơ đang mở. Lưu mã tra cứu riêng ở nơi an toàn trước khi xác nhận. Sau khi đăng xuất, nhập lại mã trên cùng trang. Mã yêu cầu dùng khi liên hệ quản trị viên và không thay thế mã tra cứu. Đặt `Fix06__ThirdParty=true` ở Auth để thử mốc 30 ngày thay cho 20 ngày. Lịch phản hồi dùng ngày nghỉ cố định của `WorkCalendar__Holidays` và cuối tuần.

## Đối chiếu 17 hạng mục

Mỗi hàng ghi rõ phần đã có và giới hạn hiện tại. Có code và kiểm thử một luồng chưa đủ để nghiệm thu cả hạng mục.

| Mục | Đã có trên local | Giới hạn của bản local và trường hợp chưa thử |
|---|---|---|
| 01 · Nháp | Mặc định 90 ngày, chuông nhắc 14 ngày và nhắc cuối 3 ngày. Xem hạn, kiểm kê và dọn cùng xét lúc tạo, lưu, phiên bản và gia hạn. Gia hạn theo chủ sở hữu xóa nhắc cũ ngay. Tác vụ kiểm kê trước khi xóa, xác nhận đối tượng đã mất, không có thùng rác. | Chưa thử xuyên suốt mọi cách sửa nháp hoặc gửi nhắc khi người dùng ngoại tuyến. |
| 02 · Hồ sơ đã thẩm định | Tách thời hạn bản làm việc và hồ sơ chính thức, thông báo sắp đến hạn, kiểm tra chủ sở hữu và cửa sổ xem chuyên gia. Bản khóa có nội dung và tệp được bảo vệ, tải được trong 5 năm từ quyết toán dù mất tệp làm việc. Lưu nội bộ lâu hơn không tăng thời hạn tải. | Bản lưu tách schema trên cùng PostgreSQL. Còn phụ thuộc chỉ mục hồ sơ, mẫu xuất và khóa Workflow. Chưa có kho vật lý độc lập hoặc dữ liệu quyết toán ngoài fixture. |
| 03 · Tranh chấp | Lệnh giữ theo phiên bản, mốc khẩn cấp và rà soát theo chính sách. Dữ liệu phụ chờ xác nhận hạn khiếu nại đúng lần đóng. Đã thử qua Chrome, Gateway, Auth và Workflow với WebAuthn giả lập. | Thiếu nguồn tự động xác nhận khiếu nại và phân loại toàn bộ bản dẫn xuất. Chỉ đưa vào rà soát khi đủ căn cứ. |
| 04 · Định danh | Ảnh thử được bảo vệ, kiểm tra quyền và phiên bản khi xem, giữ và xóa. Admin ghi hạn giải trình theo giờ Việt Nam sau khi kiểm tra độc lập. Khóa cùng hồ sơ khi ghi hạn và quét dọn. | Đã thử UI với Gateway mô phỏng, thử kho với PNG giả, nộp lại, từ chối và hết hạn. Có cảnh báo trên chuông Admin. Chưa thử máy quét và passkey thực, chưa tích hợp nhật ký FIX-07. High Security tách riêng. |
| 05 · Lịch sử chat | Tính hạn theo tin cuối của người dùng, nhắc, dọn hội thoại đến hạn và xử lý bản báo cáo riêng. | Đã xác nhận 2 lượt quét giữ báo cáo mở và báo cáo mới đóng 89 ngày, xóa báo cáo đóng 90 ngày. Còn các trường hợp giữ riêng và xóa sớm qua mọi màn hình. |
| 06 · Tệp và ngữ cảnh | RAM giới hạn theo phiên, người và hội thoại. Giữ câu hỏi, kỳ thuế và số vòng khi làm rõ. Phân biệt tệp cùng tên, kiểm tra tổng dung lượng, báo hạn, gỡ từng tệp. Đã nối bộ xử lý Workflow, RAG Query, bộ đọc DOCX và AI trên loopback cho HTTP, SSE và chuyển công ty. | Đã chạy 14/14 ca từ Chrome qua Gateway tới dịch vụ AI bằng dữ liệu giả. Mô hình và nguồn truy xuất được giả lập. Chưa đánh giá chất lượng câu trả lời của mô hình thật. |
| 07 · PayOS | Tìm lại giao dịch đúng chủ, khóa mở đồng thời trên FE, dọn URL, kiểm tra thanh toán thành công muộn trên PostgreSQL. | Đối chiếu toàn bộ webhook và giao dịch song song với nhà cung cấp. Không gọi PayOS thật. |
| 08 · Log | Nhật ký theo mẫu route, hạn lưu, giới hạn dung lượng theo số dòng, lọc và cảnh báo trên Admin. Giới hạn trace AI. Khi công cụ tính thuế thất bại, log thử không có tên công cụ không tin cậy, đối số, nội dung lỗi từ mô hình hay giá trị do bộ kiểm tra từ chối. | Proxy, Docker, hạ tầng và cảnh báo tổng dung lượng toàn hệ thống. |
| 09 · Phục hồi | age và rclone local, thử đối soát loại trừ, phát lại quyết định, gửi trạng thái diễn tập về Admin. Có chế độ chạy lịch khi mở tiến trình. | Không kết nối Google Drive. Lịch chỉ dành cho diễn tập, không lưu khóa và bản sao bền vững. Chưa chạy liên tục qua nhiều ngày. |
| 10 · Minh chứng | Kiểm tra tham chiếu và lệnh giữ, mốc rút, từ chối và kết thúc mục đích. Đã thử đặt giữ giữa hai lượt dọn CV, đổi căn cứ, hỏng cấu hình và kiểm tra biến mất ở SeaweedFS. | Các mốc chưa có trong dữ liệu nghiệp vụ được cấp qua bảng local. Chưa nghiệm thu đường nhập tự động cho mọi loại giấy tờ. |
| 11 · Tài chính | Phân loại từng chứng từ theo mục đích, 5 và 10 năm. Đã kiểm tra hạn giao dịch không phát sinh tiền, giao dịch đến muộn và giữ nguyên số dư. | Thử bằng bảng phân loại local. Khi dùng dữ liệu thật cần cơ sở đối soát. Không tự xóa sổ cái hay chứng từ khi mới đến hạn rà soát. |
| 12 · Đóng tài khoản | Xác thực lại, thu hồi phiên, dọn từng dịch vụ, duyệt gia hạn một lần tối đa 20 ngày. Giao diện chỉ cho chọn biên nhận kho và phục hồi đã kiểm tra. Đã thử dọn nháp chưa hết hạn của đúng chủ. Tài khoản chuyển CLOSED và bỏ email cũ sau 7 biên nhận. | Nguồn cấp biên nhận chỉ chạy trong bài thử. Đã có cảnh báo hạn cho Admin. Chưa bao phủ mọi kho, kênh khiếu nại bên ngoài hay tài khoản chỉ dùng Google. |
| 13 · Thông báo | Chuông trong ứng dụng hiển thị thay đổi chính sách và cảnh báo nháp, chat, hồ sơ làm việc và quyền tải. Bảy mẫu qua SMTP đến Mailpit. Đã kiểm tra người nhận, tiêu đề, mã, HTML, văn bản, ghi chú riêng và tệp đính kèm. Chỉ xóa inbox đúng người. | Chưa thử mọi mẫu, hàng đợi, gửi lại và nhà cung cấp. |
| 14 · Trình duyệt | Dọn dữ liệu theo phiên. Đã thử đóng tài khoản giữa hai tab và kiểm tra mã không lưu vào URL hay bộ nhớ web. Ẩn trang khi trình duyệt đóng băng và tải lại để kiểm tra tài khoản khi khôi phục. | Chrome mô phỏng sự kiện pagehide và pageshow với persisted=true. Chưa kiểm tra Back/Forward tự nhiên, mọi màn hình và mọi yêu cầu đến muộn. |
| 15 · AI soạn hồ sơ | Chỉ cho chọn nguồn số tiền nhập hoặc tính toán cho ô diễn giải. Chặn dữ liệu sai, thiếu cấu hình và tránh tính phí cho lượt AI không chạy. Xuất và mở lại bốn DOCX tổng hợp khi tắt AI. Kiểm tra lại nguồn AI khi phát hành và bật lại mẫu cũ. Đã thử lưu cấu hình, tải DOCX, phát hành và đọc mẫu. | Bốn mẫu do bài thử tạo tương ứng cấu trúc v1. Còn đối chiếu tệp gốc. Đã thử đường nhập tài liệu pháp luật riêng. Chưa có đường tự chuyển tài liệu crawler thành mẫu Word. |
| 16 · Xác nhận xóa | Kiểm kê, thử lại, giữ và xác nhận bản sao. D03 kiểm tra qua Gateway sau tải lại. Xác nhận ngoài Workflow gắn với lần kiểm kê, chặn xác nhận sớm hoặc sau khi phát hiện lại bản sao. Thử đóng tài khoản với 5 schema, tệp gốc và bản xem trước trên SeaweedFS, phát lại xóa ảnh đại diện trên PostgreSQL cách ly. | Mới thử các bản sao được tạo trong kịch bản. Chưa tách DB và phân quyền như hạ tầng thật. |
| 17 · Admin | 41 tham số qua đề xuất, duyệt, kiểm tra mốc hiệu lực, hiển thị phiên bản và đọc từ bản phân phối bằng đối tượng riêng. Tác vụ sử dụng các nhóm giá trị tương ứng, có lịch sử, xem trước nháp, chat, hồ sơ làm việc, hồ sơ chính thức và bằng chứng, thống kê, kết quả diễn tập, danh sách yêu cầu và cảnh báo hạn. | Kiểm thử phân phối không tương đương với 41 luồng nghiệp vụ xuyên dịch vụ. Chỉ 5 tham số có kiểm kê hồi tố. Chưa gửi thông báo ngoài ứng dụng hoặc lưu bằng chứng đã nhận. |

## Hồi tố, thông báo và xác nhận xóa

- Chỉ cho áp dụng hồi tố với draft, history, working, official và evidence. Đề xuất phải khớp lần xem trước trong 15 phút gần nhất của chính người sửa trên tiến trình Workflow. Đổi nội dung, khởi động lại trước khi gửi hoặc thay đổi số liệu thì cần xem lại. So sánh từng bản ghi với thời hạn theo phiên bản áp dụng cho nó. Tổng mới đủ hạn hôm nay và dự kiến khi có hiệu lực là hai con số riêng, không cộng dồn.
- Lưu tổng kiểm kê vào lịch sử đề xuất. Lúc duyệt, tính lại tổng và chặn nếu khác. Nếu kiểm kê đã đổi, người duyệt có thể từ chối rồi yêu cầu lập đề xuất mới. Đây là so sánh tổng hợp, không phát hiện thay thế từng bản ghi nếu toàn bộ số đếm vẫn giống nhau. Không dùng bản xem trước làm danh sách xóa.
- Trong Vite dev với VITE_D03_ERASURE=true, chuông đọc thông báo sắp có hiệu lực và nhắc hạn đúng chủ qua Gateway mỗi phút khi giao diện đang mở. Mốc hiển thị theo giờ Việt Nam. Không gửi lý do nội bộ hoặc danh tính nhân viên tới khách hàng. Đánh dấu đã đọc của các mục local chỉ ở bộ nhớ của chuông. Mốc này không thay cho đồng ý xử lý dữ liệu.
- Với D03, kiểm kê lại dưới khóa trước khi ghi biên nhận cuối. Bản bổ sung, bản xuất hiện lại hoặc thay đổi khả năng kiểm kê làm tăng phiên bản, biên nhận cũ phải rà lại. Lịch sử cũ chưa có phiên bản không dùng để chốt. Bản ngoài kiểm soát, tạm giữ hay còn chờ đều ngăn hoàn tất. Người dùng chỉ thấy nơi lưu và kết quả, không thấy mã biên nhận ngoài hoặc người duyệt. Người rà vẫn phải đối chiếu chứng cứ thực tế, kịch bản dùng xác nhận giả cho bốn nơi lưu.

## Bổ sung về hồ sơ, CCCD và tác vụ dọn

- Kho `official_local.snapshot` chỉ khởi tạo khi bật FIX-06 trong fixture D03. Tác vụ quét hoặc lượt đọc của chính chủ tạo bản lưu khi đã có quyết toán hợp lệ. Khóa hàng tài liệu được dùng chung với tác vụ xóa. Tệp tải lên đi qua kiểm tra của Workflow, được đối chiếu nội dung rồi bảo vệ theo hồ sơ, phiên bản và mốc quyết toán. Bản lưu không cấp quyền tải trực tiếp. PostgreSQL chặn thay đổi, xóa và làm trống bảng qua trigger. Đây là biện pháp ở cấp ứng dụng và cơ sở dữ liệu local, người có quyền quản trị DB vẫn có thể thay đổi trigger.
- Trạng thái `Retained` giữ phiên bản chính thức khi đang có yêu cầu xóa. Quyết định xử lý cuối kỳ vẫn cần rà soát. Chưa tự động xóa tệp làm việc dựa trên số ngày nếu chưa xác định đầy đủ các tham chiếu. Bài thử chủ động bỏ đúng một tệp làm việc giả để kiểm tra bản lưu. Schema riêng không thay thế bản sao ngoài máy.
- Với ảnh định danh, mỗi lần mở thành công ghi mã người xem, loại thao tác và thời điểm, không ghi nội dung vào lịch sử. Người đặt giữ không tự gỡ. Các mốc chờ 7 và 30 ngày được đánh dấu tại kho. Sau khi yêu cầu bổ sung hoặc từ chối, người có quyền ExpertApprove và xác thực nhân viên ghi hạn đã được xác nhận qua Gateway bằng `POST /api/v1/admin/experts/applications/{application}/identity/{kind}/{version}/response-window`. Truyền `decisionAt` đúng thời điểm cập nhật quyết định hiện tại và `end` là hạn đã xác nhận. Thiếu căn cứ thì chờ rà soát. Nộp lại làm mất hiệu lực hạn cũ. Hạn ứng tuyển lại không dùng làm hạn giải trình.
- Thử `-PrivacyPolicy` với JWT giả của hai người có quyền độc lập. Chế độ `-AuthDll` dành cho các lượt Auth và WebAuthn riêng, không tạo hai JWT này.

- Trên trang /admin/data-policy, chọn Yêu cầu xóa. Danh sách hạn giải trình lấy qua GET /api/v1/admin/experts/identity/response-windows. Giao diện chỉ hiện mã tham chiếu, phiên bản, trạng thái và thời điểm cần thiết. Người nộp và người đang nhận duyệt không tự ghi hạn. Thời gian nhập theo UTC+7, giữ nguyên độ chính xác mốc quyết định gốc khi gửi. Lệnh giữ vẫn có hiệu lực sau khi ghi hạn.

## Các điều kiện vận hành bổ sung

- Hộp xử lý đóng tài khoản ở tab Yêu cầu xóa cần quyền UserManage và khai báo Operators hoặc Approvers trên Auth, kèm quyền mở trang chính sách trên Workflow. Người lập không tự duyệt. Chỉ gia hạn còn nhập mã tham chiếu. Với Storage và Recovery, chọn biên nhận có sẵn cho đúng yêu cầu. Hệ thống kiểm tra lại khi đề xuất và khi duyệt, kể cả thời điểm, thu hồi và dùng lại. Không có biên nhận thì không thể xác nhận. Hai vai trò có thể từ chối khi hồ sơ thiếu căn cứ. Không nhập nội dung giấy tờ. Bảng identity.closure_review_local lưu quyết định và thời điểm. Trạng thái chờ nghĩa vụ không dừng tính hạn.
- Chỉ kịch bản BE/tests/run-fix06-services.ps1 cấp bằng chứng trong identity.closure_proof_local. Bài thử tạo tệp và bản xem trước trong phạm vi riêng của yêu cầu, kiểm tra bản còn sót chặn xác nhận, rồi kiểm tra phạm vi trống. Với phục hồi, bài thử sao lưu bảng ảnh đại diện trước khi đóng, khôi phục vào closure_rehearsal, kiểm tra biên nhận AuthProfile, phát lại xóa và kiểm tra ảnh đã mất. Bài thử không chứng minh đã dọn các bucket khác hay mọi thế hệ sao lưu. Không tự điền bảng để vượt qua bước chờ.
- Bảng workspace.dispute_appeal_local gắn mốc khiếu nại với đúng phiên bản đóng tranh chấp. Bảng expert.evidence_basis_local gắn căn cứ với lần cập nhật hồ sơ. Không dùng mốc tái ứng tuyển thay hạn giải trình. Bảng billing.support_review_local đánh dấu loại chứng từ theo FinancialRetention.Purpose. Các bảng này chỉ nằm trong fixture và cần căn cứ giả đã kiểm tra.
- Để chạy một lượt và xem kết quả trong Giám sát, đặt age, age-keygen và rclone trong PATH. Từ BE, chạy lệnh sau với UUID của cùng fixture đã khởi tạo. Có thể thêm --watch để tiến trình kiểm tra lịch mỗi phút theo giờ Việt Nam. Không có dịch vụ nào được cài ở chế độ nền. Bản thử bị dọn sau khi đối chiếu nên số byte chỉ là kích thước mẫu.

~~~powershell
python -B docker/scripts/fix06-backup-local.py --fixture-id $env:Fix06__FixtureId
~~~

### Đối chiếu 14 tình huống Chatbox

| Ca | Phạm vi thực sự kiểm tra |
|---|---|
| 01 | Câu tham chiếu ngắn giữ tối đa 6 cặp mặc định. Python kiểm tra viết lại và hỏi thêm với mô hình giả. |
| 02 | Năm 2026 thay năm cũ trong lệnh truy xuất, kiểm tra cả HTTP và SSE từ Workflow đến dịch vụ AI trên loopback. |
| 03 | Dữ kiện giả định không thay thế doanh thu thực trong dữ kiện làm việc. |
| 04 | Sau 20 lượt, chỉ đưa dữ kiện hợp lệ và cửa sổ gần nhất sang RAG giả. |
| 05 | Đọc lại tệp bằng mã. Dùng lại không nới hạn tuyệt đối 4 giờ mặc định. |
| 06 | Hai bản trùng tên phân biệt theo mã. Hai DOCX giả được đọc cùng lúc. Hai lượt sau chọn lại từng tệp theo mã. Chỉ số tiền từ tệp đã chọn xuất hiện trong đầu vào tạo câu trả lời. |
| 07 | Chrome tải lại trang, chọn đúng hội thoại trên PostgreSQL, thấy câu trả lời và tệp chưa được chọn. Chọn lại gửi đúng mã tệp qua Gateway. |
| 08 | Tệp hết hạn bị chặn và lịch sử hội thoại thường còn dùng được. |
| 09 | Ở lượt thứ tư, đổi công ty và không chọn lại tệp. Đầu vào mô hình không chứa câu hỏi hoặc số tiền từ công ty trước. |
| 10 | Từ chối sai tài khoản, phiên hoặc hội thoại. |
| 11 | Giữ cả 120000000 đồng và 120.000.000 đồng khi câu tiếp theo trên cùng dòng chứa trường CCCD. Kiểm tra đầu vào các bước viết lại, phân loại, truy xuất, công cụ và sinh câu trả lời không chứa email hoặc định danh mẫu. |
| 12 | Dọn hội thoại, tách chi phí, chặn ghi lại sau khi xóa. PostgreSQL và bộ nhớ trong cùng tiến trình xác nhận chỉ tệp thuộc hội thoại hết hạn bị dọn. |
| 13 | Chat tạm hết hạn bị từ chối cả đọc và gửi lại. Tab còn mở dọn tin và tệp khi lần đồng bộ danh sách tiếp theo nhận 404. Không ghi lịch sử vào PostgreSQL. |
| 14 | Chrome giữ tệp chờ làm rõ. Backend đưa câu gốc, phần bổ sung và tệp mới tới RAG giả, giữ số vòng và kỳ thuế. |

Các bộ liên quan gồm AiChatHandlerTests, test_chat_privacy_local.py, test_query_rewriter.py, test_multi_turn_eval.py, test_chat_attachments.py và chat-attachment-clarification.spec.ts. Kết quả thành phần không bảo đảm mọi câu hỏi mở đều nhận câu trả lời đúng.

### Nghiệm thu Chatbox trên Chrome

Từ BE, build Debug của Caps.sln và tests/Workflow.IntegrationTests. Cần Docker local với bộ ảnh của run-d03-synthetic-api.ps1, pwsh, Chrome, thư viện của FE và môi trường Python của ai-service. Từ BE/ai-service chạy

~~~powershell
python -X utf8 -B tests/unit/run_fix06_browser.py
~~~

- Lượt thử local ngày 21/12/2026 qua 14/14 ca, 30 lượt trả lời. Chrome dùng giao diện Vite để gửi tệp, hỏi tiếp, so sánh hai bản trùng tên, gửi tin thường qua SSE, đổi hội thoại, tải lại, mở chat tạm và xóa. Kiểm tra bổ sung dùng fetch từ trình duyệt qua Gateway để xác nhận từ chối truy cập, tham chiếu hết hạn và trạng thái lịch sử. Không giả lập API Chatbox.
- Gateway, Workflow, PostgreSQL, Redis, RAG Query, bộ đọc DOCX và ứng dụng AI chạy cục bộ. JWT do bộ thử ký, đăng nhập và API phụ được mô phỏng. Không chạy máy chủ thông báo SignalR. Lỗi kết nối thông báo trong log không phải kết quả kiểm tra Chatbox. Đồng hồ thử chỉ tác động kho tạm của fixture Development.
- Kiểm tra dữ liệu thực sự đến các bước xử lý bằng đầu vào của mô hình giả. Truy xuất trả về nguồn cố định, công cụ giả lập, tắt xếp hạng lại. Ca 01 dùng tham chiếu rõ nghĩa. Ca 03 và 04 kiểm tra doanh thu ban đầu đến bước viết lại và câu hỏi đã viết lại đi tiếp. Kết quả chưa xác nhận suy luận của mô hình thật, độ đúng nguồn luật, máy quét hay toàn bộ 17 hạng mục.
- Kiểm tra kèm theo gồm build BE và FE, 39 bài RAG Query, 41 bài AiChatHandlerTests ngoài kịch bản riêng và 38 bài Python với 24 kiểm tra con. Python có 18 cảnh báo thư viện.

### Thử liên dịch vụ bằng dữ liệu giả

Chạy từ BE/ai-service với môi trường Python đã có thư viện của dự án, sau khi build Debug của Caps.sln. Tập lệnh thứ hai cần Docker local đã có postgres:17. Cả hai đặt chế độ ngoại tuyến cho Hugging Face và tắt mô hình xếp hạng trong tiến trình thử.

~~~powershell
python -X utf8 -B tests/unit/run_fix06_chat.py
python -X utf8 -B tests/unit/run_fix06_crawl.py
~~~

- Chat dùng bộ xử lý gửi tin, kho tạm và HTTP client của Workflow. RAG Query chạy bằng DLL thật, hai ứng dụng ASGI ở hai cổng riêng. Kiểm tra hai tệp trùng tên, chọn từng tệp khi chuyển năm, mã định danh, email, thay đổi công ty, hạn chat tạm, Cache-Control no-store và phản hồi SSE. Dùng kho nghiệp vụ trong bộ nhớ, mô hình, công cụ và truy xuất giả. Không đi qua Chrome, Gateway, API Workflow, máy quét hoặc một phiên người dùng thật.
- Ingestion áp migration vào PostgreSQL 17 tạm, nhận dữ liệu tổng hợp theo mẫu xuất crawler v2, kiểm tra nhập trùng, PENDING, đơn vị không tồn tại, đánh dấu duyệt 4 đơn vị, phê duyệt và chặn duyệt lại. AI tách và lập chỉ mục 4 đoạn qua HTTP. Truy vấn năm 2024 không có kết quả, năm 2026 có đủ 4 đoạn. Dùng embedding giả, Qdrant trong bộ nhớ không áp dụng chỉ mục payload. Không tải tài liệu ngoài.
- Mẫu Word do Workflow quản lý tách khỏi nguồn luật Ingestion. TemplateFileFlowTests kiểm tra việc phát hành, kích hoạt lần đầu và bật lại mẫu cũ có nguồn AI sai. Trường hợp hợp lệ dùng kho và bộ kiểm tra tệp mô phỏng. Nếu mẫu cũ dùng nguồn văn bản riêng tư, Knowledge Admin cần sửa nguồn trong bản nháp trước khi phát hành lại. Không tự viết lại mẫu đã lưu.

### Chạy lại các luồng chính

Từ BE, dùng PowerShell 7 sau khi build các DLL ở trên. Tùy chọn BackupDrill cần công cụ trong PATH. Không dùng các URL, dữ liệu, mật khẩu hay tài khoản thật.

~~~powershell
$d03 = @{
    WorkflowDll = './workflow/Api/bin/Debug/net9.0/Caps.Workflow.Api.dll'
    GatewayDll = './gateway/bin/Debug/net9.0/gateway.dll'
    FixtureDll = './tests/Workflow.IntegrationTests/bin/Debug/net9.0/Workflow.IntegrationTests.dll'
}
./tests/run-d03-synthetic-api.ps1 @d03 -PrivacyPolicy -BackupDrill
./tests/run-d03-synthetic-api.ps1 @d03 -AuthDll ./auth/Api/bin/Debug/net9.0/Caps.Auth.Api.dll -ClientUiHold
./tests/run-d03-synthetic-api.ps1 @d03 -AuthDll ./auth/Api/bin/Debug/net9.0/Caps.Auth.Api.dll -RestoreBackup
~~~

Từ FE trong một cửa sổ PowerShell khác, dùng cổng trống và tài khoản giả do Playwright mô phỏng. Trình duyệt dùng Chrome có sẵn.

~~~powershell
$env:VITE_FIX06_CLOSURE='true'
$env:VITE_FIX06_IDENTITY='true'
$env:VITE_D03_ERASURE='true'
$env:VITE_API_URL='http://localhost:4297'
$env:E2E_PORT='4297'
$env:VITE_GOOGLE_CLIENT_ID=''
$env:CI='1'
./node_modules/.bin/playwright.cmd test --project=demo --workers=1 --retries=0 --trace=off e2e/chat-attachment-clarification.spec.ts
$env:VITE_API_URL='http://localhost:4298'
./node_modules/.bin/playwright.cmd test --project=api --workers=1 --retries=0 --trace=off e2e/fix06-local.spec.ts
~~~

## Kiểm tra

- Lượt chính sách và xác nhận xóa đã build Caps.sln với --no-restore -warnaserror, không có cảnh báo hoặc lỗi. Workflow qua 668 ca, bỏ qua 13. Architecture qua 107 ca, bỏ qua 1 và loại DatabaseTests. Build FE và 237 ca Node đều qua. Không cộng số liệu với các lượt trước.
- Kịch bản Gateway/JWT trong run-d03-synthetic-api.ps1 -PrivacyPolicy qua 26 kiểm tra. Xác nhận thao tác thiếu chứng thực nhân viên bị chặn, kết thúc sớm bị từ chối, lỗi kho và khởi động lại không làm mất trạng thái, không được đổi bản tải về ngoài kiểm soát thành không tồn tại. Kịch bản dịch vụ riêng qua 47 kiểm tra. Không chạy Google Drive thật.

- Bốn ca Chrome trong fix06-local.spec.ts qua ở dự án api với phản hồi Gateway giả. Bao gồm đóng tài khoản hai tab, chuông thông báo, duyệt chính sách và hiển thị ngoại lệ khi xóa. Ca cuối chạy lại riêng sau khi sửa định dạng phản hồi giả. Ca làm rõ tệp Chatbox qua ở dự án demo. Không có máy chủ SignalR trong các bài thử trình duyệt này.

### Lượt liên dịch vụ

- Lượt liên dịch vụ đã build Caps.sln với --no-restore -warnaserror, không có lỗi hoặc cảnh báo. Workflow 665, RAG Query 39, Ingestion 56, Architecture 107 ca qua. Tổng 867 ca qua, 15 ca bỏ qua trong lượt mặc định, đã loại DatabaseTests. Hai trong số 15 ca cần bật bằng tập lệnh riêng và đều qua khi chạy riêng với các dịch vụ trên loopback.
- Python chạy test_tax_tool_calling, test_chat_attachments, test_multi_turn_eval, test_query_rewriter và tests/test_chat*.py. Có 146 ca và 24 kiểm tra con qua, 18 cảnh báo. Không sửa FE ở lượt này.

### Lượt trước khi nối các dịch vụ

- Build BE bằng `dotnet build Caps.sln --no-restore -warnaserror -m:3` qua, không có cảnh báo. Workflow 661, Expert 209, RagQuery 39, Auth 39, Billing 160, Ingestion 56 và Architecture 107 ca qua. Tổng 1.271 ca qua, 13 ca bỏ qua và loại riêng DatabaseTests trong Architecture. Chưa chạy toàn bộ CI.
- Build FE bằng `npm.cmd run build` qua. Node 237 ca qua. Playwright 3 ca qua với Gateway mô phỏng. Ca Admin còn kiểm tra đổi tài khoản khi khôi phục trang. Môi trường này không chạy SignalR thật.
- Từ BE/ai-service chạy pytest cho test_chat_attachments, test_multi_turn_eval, test_query_rewriter và tests/test_chat*.py được 99 ca cùng 24 kiểm tra con. test_draft_tax_years và tests/test_draft*.py được 76 ca cùng 28 kiểm tra con. Thêm 9 ca qua ở test_kb_approve_e2e và test_legal_chunker, tổng 184 ca và 52 kiểm tra con. Mỗi lượt có 18 cảnh báo. Phần tìm kiếm dùng dữ liệu giống đầu ra crawler, Qdrant trong bộ nhớ và embedding giả. Kiểm tra tài liệu pháp luật đã duyệt không bao phủ luồng duyệt mẫu Word.
- Tập lệnh run-fix06-services.ps1 qua 47 kiểm tra trên PostgreSQL 17, SeaweedFS và Mailpit. Hai lần phục hồi độc lập kiểm tra bảng ảnh đại diện và schema official_local. Bản lưu chính thức khôi phục đủ hai dòng có cùng dấu kiểm tra và trigger chỉ đọc. Chưa thử khôi phục khóa và giải mã ngoài tiến trình.
- Bảy email thử gồm xác minh, đặt lại mật khẩu, yêu cầu giải trình, trả lời giải trình, mở lại tài khoản, yêu cầu bổ sung hồ sơ và từ chối nhận hồ sơ. Chỉ thư xác minh được có mã trong cả hai định dạng.
- Không kết nối Google Drive. Các số liệu bên dưới thuộc lượt cũ, có trùng ca và không cộng dồn.

### Kiểm tra các lượt trước

- Build BE với cảnh báo thành lỗi và build FE đều qua. Năm bộ unit test .NET qua 1.097 ca và bỏ qua 12. Architecture qua 107 ca và bỏ qua 1, đã loại nhóm DatabaseTests khi chạy.
- Diễn tập D03 với RestoreBackup đã qua trên bản sao PostgreSQL tạm. Gateway tiếp tục chặn truy cập khi chưa đối soát xong lệnh giữ, nhật ký xóa và thu hồi phiên. Bản được giữ vẫn còn sau khi chạy lại. Sau khi mở Gateway, JWT và cookie làm mới đã thu hồi đều bị từ chối. Redis không nhận quyền đọc tệp gốc từ phiên cũ. Nhân viên xác minh lại bằng WebAuthn giả lập vẫn không dùng được quyền đã thu hồi.
- Từ FE chạy `npm.cmd run build` và `node --test --test-timeout=45000 (Get-ChildItem tests/*.test.mjs).FullName`. Node qua 237 ca. Python qua 195 ca trong bộ chọn lọc, 37 subtest, 18 cảnh báo. Chưa chạy toàn bộ CI.
- EF đã áp migration trên PostgreSQL 17 tạm. Khi xuất toàn bộ lịch sử thành tệp SQL chạy trực tiếp qua psql, migration cũ `20261204081809_BankAccountOwnerKind` thiếu dấu kết thúc lệnh trước INSERT lịch sử. Chưa sửa migration cũ.
- Kịch bản qua Gateway dùng JWT giả, có kiểm tra ngắt kho, khởi động lại và xử lý lặp. Bài thử Workflow trong giao dịch tạm kiểm tra giữ hồ sơ tranh chấp và dọn đúng hội thoại. Bài thử dịch vụ độc lập kiểm tra mã tra cứu, từ chối yêu cầu lặp, bảo toàn 50.000 credit, hẹn xét lại, Mailpit, CV và ảnh giả. Khi tệp chính sách hỏng, lượt xóa CV bị chặn và lịch quét hợp lệ gần nhất vẫn dùng được. Sau khi sửa tệp, lần quét tiếp theo hoàn tất.

- Chrome với API giả qua 3 ca, gồm làm rõ tệp Chatbox, đóng tài khoản giữa hai tab và luồng duyệt Admin. Ca tệp cũng đã qua ở chế độ cũ. Kịch bản D03 ClientUiHold qua với Auth, Gateway, Workflow, Redis, PostgreSQL và SeaweedFS local, WebAuthn dùng bộ xác thực ảo. SignalR báo không kết nối được trong fixture không chạy máy chủ thông báo thời gian thực.
- Bài thử dịch vụ đã mở rộng để kiểm tra hồ sơ, CCCD và bộ nhớ Chatbox. Ở lượt cũ, hai người chỉ xác nhận mã giả. Lượt mới đã kiểm tra bằng chứng từ dữ liệu thử trên kho và bản phục hồi cách ly.
