# File worker — FIX-03 / 03-D và 03-E1

Worker xử lý file riêng cho môi trường local đã kiểm chứng bằng Docker Linux trên Windows. Service cha kiểm tra quyền và truy cập kho; worker chỉ nhận dữ liệu của một job qua stdin và trả kết quả qua stdout. Không mount repo, file người dùng, secret, bucket, Docker socket hoặc thư mục host vào worker.

## Giới hạn

- UID/GID 65532, root filesystem chỉ đọc, bỏ toàn bộ Linux capabilities, no-new-privileges và seccomp mặc định Docker.
- Không mạng; không IPC dùng chung. Một CPU, RAM 512 MiB, không swap, tối đa 64 PID và 256 file descriptor.
- Tổng tmpfs 256 MiB: `/work` 224 MiB cho file/profile và `/tmp` 32 MiB cho pipe của LibreOffice; cả hai noexec/nosuid/nodev. Memory cgroup vẫn tính tmpfs vào ngân sách RAM.
- Deadline service cha tối đa 60 giây; image có watchdog `/usr/bin/timeout --signal=KILL 60s` độc lập. Docker `--init` và PID namespace kết thúc cả tiến trình con khi worker kết thúc. LibreOffice còn có timeout riêng 30 giây.
- Một job đang chạy trên mỗi launcher/process cha, không xếp thêm job; job tiếp theo bị từ chối. Serialization/base64 đầu vào cũng nằm trong slot. Không phải quota tổng mọi replica/tenant.
- Python: JSON đầu vào tối đa 32 MiB, đầu ra 8 MiB. Export: đầu vào 80 MiB (bao gồm base64 template), đầu ra 50 MiB. stderr và log converter tối đa 64 KiB; vượt sẽ dừng job. Không trả stderr/native exception vào API/log.
- Hủy request AI hoặc CancellationToken export sẽ yêu cầu dừng worker. Quá hạn/cancel/overflow luôn đi qua cleanup container; không chạy parser dự phòng trong service.

## Build local

Từ gốc repo, sau khi project `BE/workflow/ExportWorker/ExportWorker.csproj` đã restore các package hiện có:

```powershell
./BE/docker/scripts/build-file-workers.ps1 -IncludeProbe
```

Script tạo context mới trong `.tmp/` từ allowlist mã cụ thể. Không dùng repo làm Docker build context. Python image dùng phiên bản parser đã cài local khi triển khai 03-D; không đổi venv ứng dụng hoặc phiên bản NuGet/npm. Build có thể tải base image và dependencies, **request xử lý file dùng `--pull=never`**, không liên hệ registry.

Image local:

- `caps-file-python:fix03d`: PDF/ảnh/DOCX AI; PDF text/OCR và DOCX + tách nội dung luật của ingestion crawler.
- `caps-file-export:fix03e2`: toàn bộ fill mẫu, LibreOffice và fallback DOCX/PDF.
- `caps-file-probe:fix03d`: chỉ fixture test; watchdog 3 giây để kiểm tra mà không phải chờ 60 giây. Không dùng thay image xử lý file.

Chỉ build export E2 khi Python/probe 03-D đã có sẵn:

```powershell
./BE/docker/scripts/build-file-workers.ps1 -ExportOnly
```

Image cũ `caps-file-export:fix03d` được giữ cho test chống dùng nhầm worker chưa có E1. Parent E2 chỉ nhận kết quả có header giao thức `CAPS-EXPORT-E2` (được bỏ trước khi trả file). Worker cũ/không có header bị từ chối ngay cả khi exit 0. Header nhận diện phiên bản, không thay thế kiểm soát image/digest.

Các image được giữ lại local để service dùng khi khởi động lại; script không restart hoặc deploy service.

## Kết nối với service cha

Mã chạy trực tiếp từ checkout local tìm launcher tại `BE/docker/scripts/file_sandbox.py`. AI/crawler dùng cùng launcher hạ tầng này; không import code AI vào crawler. Workflow gọi Docker trực tiếp bằng adapter C#. Docker CLI của cha chỉ dùng endpoint local mặc định với config trống, không kế thừa Docker context/credential helper/remote endpoint hoặc biến secret của service.

Có thể chọn image đã kiểm soát bằng biến môi trường của **process cha**:

```powershell
$env:FILE_WORKER_IMAGE = 'caps-file-python:fix03d'
$env:FILE_WORKER_EXPORT_IMAGE = 'caps-file-export:fix03e2'
```

Không nhận các giá trị này từ request. Production cần pin digest và kiểm chứng packaging/executor riêng trước phát hành. Không mount Docker socket vào worker hoặc tự thêm nó vào container API public. Các image API/crawler hiện có chưa được nối một broker/executor production; thiếu launcher/CLI/image thì đường file bị chặn, không fallback. Đây không phải cấu hình rollout production đã hoàn tất.

## Test và lỗi

- Test parser/caller dùng fixture raw riêng trong unit tests; đây chỉ là mock boundary của test, không có cờ bypass trong mã chạy thật.
- Test Docker Python: `BE/docker/file-workers/test_file_sandbox.py` với pytest/venv có sẵn; runner offline dùng trong lượt triển khai được ghi ở SECURITY-PLAN.md.
- Test export Docker trong project Workflow: bật `CAPS_RUN_FILE_SANDBOX_TESTS=1`, chạy filter `FullyQualifiedName~FileWorkerSandboxTests`. Mặc định các test tích hợp này hiển thị skip rõ ràng khi chưa bật; test render logic thường vẫn chạy. CI muốn nghiệm thu boundary phải build image và bật test này.
- AI timeout trả 504, busy/unavailable trả 503; CV/file quá giới hạn vẫn có kết quả từ chối theo guard. Export trả `WORKFLOW_EXPORT_UNAVAILABLE` khi sandbox không hoàn tất; ingestion callback có lỗi cố định.
- Nếu không xác nhận được cleanup, launcher khóa slot đến khi process cha khởi động lại; không tự mở đường xử lý trong service. Watchdog trong image vẫn giới hạn job, nhưng operator cần kiểm tra/dọn container orphan bằng đúng ID đã xác minh khi Docker phục hồi. Không có janitor tự xóa tùy ý container/file.

Phạm vi chưa làm: scanner/quarantine, gate 03-F, rollout production, test tải đồng thời toàn hệ thống. Browser scraping và parser phụ lục ZIP/RAR lấy từ website công khai không thuộc đường upload được sửa ở đây. Không tuyên bố mọi công việc của crawler được đưa vào sandbox.

## Chính sách mẫu Word của 03-E1

- Kiểm tra toàn ZIP trước OpenXML và kiểm tra lại Word đã điền trước khi trả hoặc đưa LibreOffice; mẫu lỗi/quá giới hạn không được chuyển sang fallback để che lỗi. Tài liệu thực sự không có mẫu vẫn có fallback cũ.
- Giữ hyperlink HTTP/HTTPS để người dùng bấm, không fetch URL. Từ chối URL có userinfo, file/UNC/custom scheme và external image/template/data relationships. Không xác minh độ tin cậy của website đích.
- Chặn macro/OLE/ActiveX/altChunk, mail merge, schema/XSLT ngoài, VML/SVG/HTML và part ngoài danh sách hỗ trợ; field chỉ PAGE/NUMPAGES với switch trình bày được phép, kể cả instruction bị chia đoạn. Không tự xóa thành phần để “làm sạch”.
- Tối đa 50 MiB archive, 256 entry, 2 MiB/XML, 10 MiB tổng XML/rels, 64 MiB tổng giải nén, depth 64, 100.000 element; ảnh PNG/JPEG nhúng tối đa 12 triệu pixel/ảnh, 60 triệu tổng. Reads có trần và kiểm tra byte thực; ZIP metadata vẫn được xử lý trong sandbox trước count guard.
- Chỉ hỗ trợ tập part/content types/root XML đã liệt kê trong validator, gồm core-properties chuẩn SDK ở docProps hoặc package/services/metadata/core-properties. Không đảm bảo mọi DOCX của Office/custom XML/field đều được nhận; cần fixture và chính sách rõ trước mở rộng.
- Worker trả exit 2 cho từ chối cấu trúc; parent ánh xạ `WORKFLOW_TEMPLATE_UNSAFE`, không đưa stderr/URL/XML vào lỗi. Timeout/unavailable/worker cũ vẫn `WORKFLOW_EXPORT_UNAVAILABLE`.
- Mẫu đã pin bị mất version/repository/file, đọc lỗi hoặc quá 50 MiB không bị coi thành “không có mẫu”; cancellation được giữ. Stream được đọc tối đa cap + 1 byte.
- **E2 đã nối:** upload/publish/activate và tải mẫu gốc admin/public bắt buộc kiểm tra trong worker. Lấy slot trước đọc object/clone/serialize; đọc tối đa 50 MiB + 1 byte; trả đúng snapshot đã kiểm tra, không mở lại object. Upload body vẫn theo guard HTTP hiện có, không được chặn trước model binding bằng slot này.
- Activate kiểm tra published (hoặc draft khi chưa published); deactivate vẫn làm được khi worker lỗi. Mẫu schema-only không có Word giữ hành vi hiện có. Chưa thêm DB concurrency lock, verdict cache, scanner hoặc backfill.
- Worker E2 có operation inspect chỉ trả ack cố định; không nhận key/credential. Worker cũ/header sai bị từ chối. 564 Workflow (12 Docker, không skip) + 102 Architecture = 666 pass bằng dữ liệu giả; chưa test API toàn luồng hoặc dữ liệu thật. Xem kết quả E2 trong SECURITY-PLAN.md.
## Quét lại file cũ và cập nhật chữ ký

Cấu hình thử dùng `Storage__FileScanManifest` cho Expert, Workflow và Ingestion, và `FILE_WORKER_SCAN_MANIFEST` cho launcher AI/crawler. Giá trị là đường dẫn tuyệt đối đến manifest chỉ do người vận hành ghi. Khi có manifest, ứng dụng yêu cầu kết quả trong ledger riêng của service. Metadata S3 cũ không tự được công nhận. Các biến cũ của 03-F vẫn dùng được khi không đặt manifest mới.

- `Storage__FileScanInventoryOnly=true` đếm tham chiếu trong DB vào log, không đọc kho. Chế độ này được ưu tiên nếu đặt cả hai cờ. Dùng `Storage__FileScanBackfill=true` trong stack thử để đọc và quét lại theo lô. Mỗi service dùng quyền kho của chính nó. Tác vụ không sửa hoặc xóa object.
- Áp migration ledger cho ba DB fixture trước khi thử. Khi scanner hoặc DB không khả dụng, file chưa có kết quả đạt tiếp tục bị chặn. Kết quả chặn giữ nguyên cho đúng bản nội dung. Mức tối thiểu mới yêu cầu đánh giá lại những kết quả thấp hơn.
- `scanner_signatures.py stage <candidate-directory>` chạy FreshClam với nguồn chính thức vào thư mục mới. Tác vụ này cần quyền ghi thư mục ứng viên và kết nối nguồn chữ ký. Chạy nó trong môi trường quản trị tách khỏi kho và DB.
- Khởi động một scanner ứng viên trên **cổng loopback khác** với thư mục ứng viên được gắn chỉ đọc. Không nạp lại chữ ký vào daemon đang được manifest trỏ đến. Dùng `scanner_signatures.py publish <candidate-directory> <manifest> <port>` để xác nhận bộ chữ ký mà ứng viên tải và kiểm tra file giả. Thêm `--require-rescan` khi cần áp mức tối thiểu mới. Chỉ dừng scanner cũ sau khi các tác vụ đang dùng nó kết thúc.
- `scanner_signatures.py status <manifest>` kiểm tra worker và tuổi dữ liệu. Hệ thống giám sát có thể gọi định kỳ. Kết quả khác 0 cần được xử lý. Lịch cập nhật và cảnh báo thuộc cấu hình vận hành, chưa tự bật trong repo.

Bộ thử dùng hai chữ ký cho nội dung vô hại. Các kiểm tra đó xác nhận chuyển phiên bản, mở lại file cũ và chặn lại file bị đánh dấu. Quy trình tải chữ ký chính thức, lịch giám sát và áp dụng vào dữ liệu thật cần nghiệm thu riêng trước khi bật.
