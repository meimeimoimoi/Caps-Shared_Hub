# Bảo mật crawler Shared Hub khi triển khai trên VPS

Tài liệu này mô tả mã trên nhánh `fix/crawler-security`, dành cho người triển khai, vận hành và kiểm thử kho tri thức. Cấu hình tham chiếu là Linux, Docker Compose và systemd. Trạng thái thực tế của từng VPS cần được xác nhận bằng các bước nghiệm thu bên dưới.

**Trước khi cho chạy job thật**, hãy kiểm tra cả proxy và bộ đọc tệp. Compose có thể báo worker đang chạy ngay cả khi host chưa có socket parser, ClamD hoặc image bóc tách. Hãy thử một DOCX và một PDF scan sạch, sau đó kiểm tra nội dung trả về trong Ingestion.

| Nhóm bảo mật | Cơ chế chính | Dấu hiệu cần quan sát |
|---|---|---|
| 1. Quét và cô lập tệp | ClamD quét đúng dữ liệu sắp bóc tách. Docker chạy parser riêng cho từng yêu cầu. | Tệp sạch có nội dung. Khi thiếu kết quả quét hợp lệ, bộ điều phối chặn yêu cầu trước khi chạy parser. |
| 2. Giới hạn kết nối | Python và Chromium kiểm soát URL. Squid giới hạn kết nối ra Internet. | Nguồn được cấp phép truy cập được qua proxy. Tên miền ngoài danh sách bị chặn. |
| 3. Giới hạn tài nguyên | Đếm byte thực nhận, ghi tệp tạm rồi thay thế, giới hạn vùng tạm và tài nguyên parser. | Tệp quá lớn bị loại. Một lần tải lỗi vẫn giữ được bản đã lưu trước đó. |
| 4. Giảm dữ liệu trong log | Ghi mã job, mã tài liệu, trạng thái và mã lỗi đã lọc. | Có thể đối chiếu sự cố giữa worker và Ingestion mà không cần ghi toàn bộ yêu cầu hay lỗi gốc. |

## Luồng thực tế sau khi deploy

```mermaid
flowchart TD
    UI["Knowledge Admin"] -->|Qua Gateway| I["Ingestion"]
    I -->|CrawlRequested hoặc DocumentParseRequested| Q["RabbitMQ"]
    Q --> W["crawler-worker"]
    W -->|Tìm và tải công khai| S["crawler-proxy · Squid"]
    S -->|HTTPS 443| V["VBPL và Bộ Tài chính"]
    W -->|Đọc tệp upload theo ID| I
    W -->|Lưu lượt cào| D[("crawler_data")]
    W -->|Khi cần đọc tệp| H["Unix socket trên VPS · systemd"]
    H --> A["ClamD"]
    A -->|Quét đạt| P["Container parser tạm thời · tắt mạng"]
    A -->|Từ chối hoặc lỗi| E["Trả mã lỗi"]
    P -->|Nội dung đã bóc tách| W
    E --> W
    W -->|Nội dung, tiến độ và kết quả| I
    I --> R["Hàng đợi duyệt"]
    R -->|Phê duyệt và lập chỉ mục thành công| K["Kho tra cứu"]
```

### Khi quản trị viên bấm thu thập

1. Ingestion tạo lượt cào và gửi `CrawlRequested` qua RabbitMQ. Worker nhận ở hàng đợi `crawler-worker-crawl`, tạo thư mục riêng cho lượt chạy và báo tiến độ theo `crawlJobId`.
2. Worker tìm văn bản qua proxy. Nếu trang đã cung cấp toàn văn HTML, crawler có thể dùng nội dung đó trực tiếp. Theo cấu hình mặc định, VBPL chỉ liệt kê tệp đính kèm. Với nguồn Bộ Tài chính, crawler thường phải tải PDF để lấy nội dung.
3. Khi cần đọc PDF, OCR hoặc trích phụ lục, worker chuyển dữ liệu sang bộ điều phối trên VPS. Kết quả được đưa vào bản xuất. Worker gửi từng văn bản tới `POST /internal/crawl-jobs/{id}/documents`, rồi báo kết thúc qua `POST /internal/crawl-jobs/{id}/complete`.
4. Ingestion tạo phiên bản mới ở trạng thái `PENDING` và bỏ qua nội dung có cùng `FileHash`. Một lượt cào `SUCCEEDED` có thể gồm cả bản trùng hoặc bản bị bỏ qua. Đối chiếu số bản nhập mới, trạng thái duyệt và kết quả lập chỉ mục riêng.

### Khi người dùng tải PDF hoặc DOCX lên

Ingestion phát `DocumentParseRequested` vào hàng đợi `crawler-worker-parse`. Worker đọc tệp qua `GET /internal/documents/{id}/file`, kiểm tra dung lượng, gửi sang parser rồi trả `contentJson` hoặc `error` qua `POST /internal/documents/{id}/content`. Trong luồng này, worker lấy tệp qua Ingestion bằng khóa nội bộ. Worker không cần thông tin truy cập trực tiếp vào kho tệp của Ingestion.

| Việc cần kiểm tra trên giao diện | Đường dẫn |
|---|---|
| Nguồn, tiến độ và kết quả từng lượt | `/knowledge/sources` và `/knowledge/sources/runs/{crawlJobId}` |
| Tệp do người dùng tải lên | `/knowledge/uploads` |
| Văn bản chờ duyệt | `/knowledge/queue` |
| Nội dung, phiên bản và tình trạng lập chỉ mục | `/knowledge/documents/{documentId}` |
| Trang **Thu thập bằng AI** để xem văn bản và các đoạn đã lập chỉ mục | `/knowledge/collection` |

Thay giá trị trong dấu ngoặc nhọn bằng ID thực. Tài khoản cần có quyền quản lý kho tri thức. [Định tuyến FE](../FE/src/app/routes/index.tsx) · [Worker](worker.py) · [API nội bộ](../BE/ingestion/Controllers/InternalIngestController.cs) · [Nhập bản cào](../BE/ingestion/Features/Documents/ImportCrawledDocument.cs)

## 1. Quét virus và cô lập quá trình đọc tệp

### Tệp đi qua những bước nào?

1. Worker gửi một tệp, loại thao tác và tùy chọn OCR qua `/run/caps-crawler/parser.sock`. Thư mục socket được gắn chỉ đọc vào container crawler. Giao thức chỉ nhận các thao tác đã định nghĩa cho DOCX, PDF, PDF lấy chữ, PDF OCR và phụ lục.
2. systemd nhận kết nối và khởi chạy một phiên `caps-crawler-parser@.service`. Socket có `MaxConnections=1`. Các yêu cầu đồng thời có thể phải thử lại khi bộ điều phối đang bận.
3. Bộ điều phối kiểm tra kích thước và tùy chọn, gửi dữ liệu qua giao thức `INSTREAM` tới Unix socket của ClamD. Chỉ phản hồi `stream: OK` mới cho phép xử lý tiếp. Kết quả `FOUND` trả `FILE_SCAN_REJECTED`. Khi mất kết nối hoặc không xác nhận được kết quả quét, bộ điều phối trả `FILE_SCAN_UNAVAILABLE`.
4. Bộ điều phối chuyển chính các byte vừa quét vào container parser qua stdin. Parser trả JSON qua stdout. Bộ điều phối thu hồi container sau yêu cầu, kể cả khi hết thời gian hoặc có lỗi.
5. Với PDF cào về, bước lấy chữ và bước OCR có thể là hai yêu cầu độc lập. Mỗi yêu cầu đều đi qua bước quét. Nếu OCR bổ sung thất bại, văn bản có thể còn cờ `ocr_required`. Hãy đối chiếu toàn văn khi duyệt.

### Phạm vi bảo vệ

- **Quét xảy ra trước khi bóc tách.** Tệp nguồn công khai có thể đã nằm trong `crawler_data` trước khi parser nhận yêu cầu. Tệp chỉ được liệt kê, tệp tải về nhưng chưa đọc và nội dung HTML có đường xử lý khác. Một lượt cào thành công chưa chứng minh mọi tệp trong volume đều đã quét.
- Với phụ lục, crawler gửi tệp đính kèm gốc sang ClamD. Parser mở DOCX hoặc giải nén gói ZIP, RAR, 7z trong môi trường cô lập và lấy nội dung biểu mẫu DOCX. Mức quét bên trong gói phụ thuộc cấu hình ClamD.
- Quyền gọi Docker nằm ở bộ điều phối trên host. Crawler và parser không được gắn Docker socket. Parser nhận dữ liệu của một yêu cầu, không gắn volume dữ liệu crawler hoặc thư mục bí mật của ứng dụng.

| Giới hạn trên VPS | Giá trị trong mã |
|---|---|
| Thời gian chờ quét | Tối đa 30 giây |
| Thời gian xử lý một yêu cầu parser | Tối đa 60 giây |
| Vòng đời service systemd và timeout socket phía client | 95 giây mỗi bên |
| Mạng, quyền và hệ thống tệp parser | `--network=none`, UID/GID `65532:65532`, bỏ Linux capabilities, `no-new-privileges`, root filesystem chỉ đọc |
| CPU, RAM và tiến trình | 1 CPU, 512 MiB RAM, tối đa 64 PID |
| Vùng ghi tạm của parser | `/work` 224 MiB và `/tmp` 32 MiB, đều là tmpfs |
| Dữ liệu qua bộ điều phối | Tệp gốc tối đa 20 MiB, JSON đầu vào sau đóng gói tối đa 32 MiB, stdout tối đa 8 MiB |

[Mã gọi parser](src/file_processing.py) · [Giao thức socket](src/parser_socket.py) · [Điều phối trên host](../BE/docker/scripts/crawler_file_worker.py) · [Quét bằng ClamD](../BE/docker/scripts/chat_document_worker.py) · [Giới hạn Docker](../BE/docker/scripts/file_sandbox.py) · [Parser](../BE/docker/file-workers/python_worker.py)

## 2. Giới hạn đích truy cập và chuyển hướng

Mục tiêu là ngăn một liên kết do trang nguồn cung cấp khiến crawler gửi yêu cầu tới dịch vụ nội bộ hoặc tên miền ngoài phạm vi thu thập.

| Lớp | Cách hoạt động |
|---|---|
| HTTP bằng Python | `PublicSession.send()` kiểm tra URL của từng yêu cầu, kể cả khi chuyển hướng. URL phải dùng HTTPS, cổng mặc định hoặc 443, đúng tên miền và không chứa tên đăng nhập hay mật khẩu. |
| Chromium | Playwright lọc yêu cầu, chặn service worker và dùng proxy cho cả địa chỉ loopback. Cấu hình trình duyệt tắt QUIC và hạn chế UDP ngoài proxy. |
| Squid | Chỉ cho phép `CONNECT` tới cổng 443 của các tên miền đã duyệt. Từ chối các dải IP nội bộ, loopback, link-local và các dải dành riêng liệt kê trong cấu hình. |
| Docker Compose | Worker và CLI chỉ tham gia mạng `crawler_internal`. Ingestion và RabbitMQ cùng tham gia mạng này. Proxy tham gia thêm mạng `crawler_egress` để ra Internet. |
| API nội bộ | Worker gọi `http://ingestion:8080` với `X-Internal-Key`. Worker từ chối phản hồi HTTP 3xx, tránh chuyển khóa tới đích khác. |

Danh sách hiện tại gồm `vbpl.vn`, `gateway.vbpl.vn` và `vbpq.mof.gov.vn`. Nếu nguồn đổi CDN, xác nhận tên miền thực tế, cập nhật đồng thời [danh sách Python](src/public_download.py) và [ACL Squid](../BE/docker/crawler-squid.conf), sau đó phát hành lại crawler và nạp lại proxy. Kiểm thử cả trang tìm kiếm, trang chi tiết và tải tệp.

Compose chờ cổng 3128 sẵn sàng trước khi khởi động crawler. Kiểm tra này chỉ xác nhận Squid đang nghe. Khi gặp HTTP 403, cần phân biệt proxy từ chối kết nối với trang nguồn từ chối yêu cầu HTTPS. Nếu timeout, kiểm tra lần lượt proxy, DNS, kết nối ra Internet và phản hồi của nguồn.

## 3. Giới hạn dung lượng và bảo vệ dữ liệu đã tải

| Đường tải | Khi nào kiểm tra | Khi vượt giới hạn |
|---|---|---|
| HTTP trực tiếp, gồm nguồn Bộ Tài chính | Kiểm tra kích thước do nguồn cung cấp nếu có, rồi đếm từng khối thực nhận khi ghi. Trần chung 20 MiB. | Dừng ghi, dọn tệp tạm. Phần đính kèm có thể mang mã `DOWNLOAD_SIZE_LIMIT` hoặc `DOWNLOAD_FAILED`. |
| Chromium | Trình duyệt tải vào `/tmp/downloads`. Khi sao chép sang kho, crawler đọc từng khối 64 KiB và áp trần 20 MiB. | Loại tệp vượt trần và yêu cầu Chromium xóa bản tải tạm. Trình duyệt có thể đã nhận hơn 20 MiB trước bước sao chép. |
| Tệp từ Ingestion | Kiểm tra `Content-Length`, đếm byte khi đọc và chỉ nhận nội dung có encoding rỗng hoặc `identity`. | Trả `UPLOAD_SIZE_LIMIT` hoặc `UPLOAD_ENCODING_NOT_SUPPORTED`, đóng phản hồi và dừng trước parser. |
| Tệp có sẵn trên đĩa | Đọc tối đa 20 MiB cộng một byte để nhận biết tệp vượt trần. | Trả `FILE_WORKER_INPUT_LIMIT`. |

Ví dụ, nguồn báo 8 MiB, thực tế gửi 23 MiB. Khi tổng số byte của luồng HTTP vượt 20 MiB, crawler dừng ghi. Tệp đích cũ vẫn còn vì crawler chỉ thay thế sau khi ghi xong một tệp hợp lệ về kích thước, có ít nhất một byte. Bước quét nội dung diễn ra riêng khi cần bóc tách.

Mỗi container crawler có `/tmp` 256 MiB dùng chung cho Chromium và các tác vụ tạm. Nhiều lượt tải đồng thời có thể làm đầy vùng này. Volume `crawler_data` gắn tại `/app/data` lưu dữ liệu qua các lần khởi động. Cấu hình hiện tại chưa đặt hạn mức tổng hoặc lịch tự xóa volume này.

[Tải HTTP và Chromium](src/public_download.py) · [Nguồn Bộ Tài chính](src/mof_client.py) · [Tải từ trang chi tiết](src/search_client.py) · [Đọc upload](src/upload_reader.py) · [Compose production](../BE/docker/docker-compose.prod.yml)

## 4. Lọc log và lỗi trả về Ingestion

Với `CRAWLER_OPERATIONAL_LOGS=1`, các logger chẩn đoán nguồn dùng `NullHandler`. Logger của worker vẫn ghi trạng thái, ID, số lượng và một số thông tin nghiệp vụ như số hiệu văn bản bị bỏ qua. Worker ghi ra console và tệp `/app/logs/scraper_YYYYMMDD.log`. Compose hiện chỉ gắn volume dữ liệu cho `/app/data`, nên tệp log trong container có thể mất khi tạo lại container. Squid tắt access log và cache theo cấu hình.

Khi xảy ra lỗi, worker dùng `public_error()` để giữ mã đã được duyệt, đổi lỗi mạng thành `CRAWLER_REQUEST_FAILED` và lỗi ngoài danh sách thành `CRAWLER_PROCESSING_FAILED`. Bản ghi thành công gửi đường dẫn tương đối của lượt cào. Lỗi tệp upload có thể kèm tiền tố `Could not read the file`.

| Dấu hiệu | Kiểm tra đầu tiên |
|---|---|
| `FILE_SCAN_REJECTED` | ClamD từ chối dữ liệu. Đối chiếu ID, nguồn và kết quả quét trong môi trường được phép. |
| `FILE_SCAN_UNAVAILABLE` | Kiểm tra ClamD, đường dẫn và quyền Unix socket, thời gian phản hồi, giới hạn INSTREAM. |
| `FILE_WORKER_UNAVAILABLE` | Kiểm tra socket systemd, file môi trường, image parser cục bộ và journal. Client cũng dùng mã này khi phản hồi parser không hợp lệ. |
| `FILE_WORKER_TIMEOUT` | Kiểm tra số trang, OCR và mức sử dụng CPU/RAM. |
| `CRAWLER_DESTINATION_DENIED` | Kiểm tra host, scheme, cổng và đích chuyển hướng. |
| `CRAWLER_REQUEST_FAILED` | Kiểm tra kết nối nguồn, proxy hoặc Ingestion theo giai đoạn đang chạy. |
| `CRAWLER_PROCESSING_FAILED` | Dùng ID và thời điểm để tra bước thất bại. Chạy lại trên staging bằng dữ liệu giả nếu cần chi tiết. |

Việc lọc log chỉ áp dụng cho các điểm ghi và trả lỗi nêu trên. Dữ liệu nghiệp vụ như tiêu đề, từ khóa trong báo cáo tiến độ, URL nguồn, tệp gốc, metadata và nội dung xuất vẫn có thể được lưu. Chỉ dùng `CRAWLER_OPERATIONAL_LOGS=0` khi chẩn đoán trên dữ liệu giả ở môi trường cô lập. [Cấu hình log](src/logger_setup.py) · [Xử lý kết quả](worker.py)

## Triển khai trên VPS Linux

### Phần tự động và phần quản trị viên cần thực hiện

| Thành phần | Ai thực hiện | Kết quả |
|---|---|---|
| Build và phát hành | GitHub Actions khi nhánh `prod` có thay đổi phù hợp hoặc chạy workflow thủ công | Các thay đổi trong `crawler/**`, `BE/docker/file-workers/**` hoặc `.github/workflows/cd.yml` kích hoạt `build-crawler`. GHCR nhận `caps-crawler` và `caps-crawler-parser` với tag `latest` và SHA của bản build. |
| Đồng bộ lên VPS | Job deploy khi có đủ cấu hình VPS | File Compose và Squid nằm ở thư mục triển khai. Script Python và hai unit systemd được chép vào `crawler-host/`. |
| Khởi động ứng dụng | Docker Compose qua CD | Chạy `crawler-proxy`, `crawler-worker` và các dịch vụ phụ thuộc. CLI `crawler` thuộc profile `tools`, dùng khi chạy thủ công. |
| Bộ quét và parser | Quản trị viên VPS | Cấu hình ClamD, cài script và unit systemd, tải đúng image parser, đặt ID image và kích hoạt socket. |

Trong lần phát hành đầu tiên, workflow có thể khởi động worker ngay sau khi đồng bộ. Sắp xếp thời điểm triển khai khi hàng đợi đã xử lý xong và tạm ngưng tạo job mới cho tới khi nghiệm thu. Worker xác nhận nhận message với RabbitMQ trước khi chạy tác vụ dài. Nếu dừng worker giữa chừng, kiểm tra trạng thái job và bản ghi đã nhập trước khi chạy lại. [Workflow CD](../.github/workflows/cd.yml) · [Cấu hình socket](../BE/docker/scripts/caps-crawler-parser.socket) · [Service systemd](../BE/docker/scripts/caps-crawler-parser@.service)

### Bước 1. Xác định cấu hình

Ví dụ dưới đây dùng Bash, Docker thông thường trên Linux, thư mục triển khai mặc định `~/caps` và tài khoản có quyền đọc GHCR, chạy Docker và dùng `sudo`. Dùng đúng `DEPLOY_PATH`, chủ sở hữu GHCR và socket ClamD của VPS. Nếu triển khai từ máy khác, cần dùng cùng Docker daemon với bộ điều phối trên host.

| Nơi đặt | Biến | Giá trị hoặc cách cấp |
|---|---|---|
| Compose của worker | `INGESTION_URL` | `http://ingestion:8080` |
| Compose của worker | `INTERNAL_API_KEY`, `RABBITMQ_URL` | Lấy từ `INTERNAL_KEY_INGESTION`, `RABBITMQ_USER`, `RABBITMQ_PASS` trong môi trường triển khai. |
| Worker và CLI | `CRAWLER_EGRESS_PROXY` | `http://crawler-proxy:3128` |
| Worker và CLI | `CRAWLER_PARSER_SOCKET` | `/run/caps-crawler/parser.sock` |
| Worker và CLI | `CRAWLER_DOWNLOAD_TMP`, `CRAWLER_OPERATIONAL_LOGS` | `/tmp/downloads` và `1` |
| Host, file `/etc/caps-crawler-parser.env` | `CRAWLER_CLAMD_SOCKET` | Socket thật của ClamD, ví dụ `/run/clamav/clamd.ctl`. Đây là socket thứ hai, chỉ bộ điều phối sử dụng. |
| Host, cùng file trên | `FILE_WORKER_IMAGE` | ID image parser đã tải về Docker trên host. Launcher dùng `--pull=never`. |

Cần có Python 3, Docker, systemd và ClamD đang hoạt động. Đối chiếu cơ sở chữ ký, giới hạn quét tệp, quét gói nén và `StreamMaxLength` của ClamD với tệp tối đa 20 MiB. Khóa nội bộ và mật khẩu thuộc môi trường triển khai. Khi kiểm tra Compose, dùng `config --quiet` để tránh in giá trị đã thay thế.

### Bước 2. Cài bộ điều phối và image parser

Chạy trong cùng phiên Bash. Nhập SHA của lần **build crawler** cần triển khai. Nếu một lần deploy chỉ thay đổi dịch vụ khác, dùng SHA của image crawler đã được phát hành gần nhất tương ứng với worker. Ghi lại phiên bản bộ điều phối và ID parser đang chạy trước khi nâng cấp.

```bash
set -eu
deploy_dir="${DEPLOY_PATH:-$HOME/caps}"
owner="${GHCR_OWNER:-meimeimoimoi}"
clamd_socket="/run/clamav/clamd.ctl"
cd "$deploy_dir/crawler-host"
test -S "$clamd_socket"
read -r -p "SHA image crawler trên GHCR: " release_sha
test -n "$release_sha"
image="ghcr.io/$owner/caps-crawler-parser:$release_sha"
docker pull "$image"
image_id=$(docker image inspect --format '{{.Id}}' "$image")

for src in BE/docker/scripts/{crawler_file_worker,chat_document_worker,file_sandbox}.py \
           BE/ai-service/app/core/chat_worker.py crawler/src/parser_socket.py
do
  sudo install -D -m 0644 "$src" "/opt/caps-crawler/$src"
done
sudo install -m 0644 BE/docker/scripts/caps-crawler-parser{.socket,@.service} /etc/systemd/system/
printf 'FILE_WORKER_IMAGE=%s\nCRAWLER_CLAMD_SOCKET=%s\n' "$image_id" "$clamd_socket" \
  | sudo tee /etc/caps-crawler-parser.env >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now caps-crawler-parser.socket
sudo systemctl is-active caps-crawler-parser.socket
sudo test -S /run/caps-crawler/parser.sock
```

Socket nhận job có quyền `0600`. Với Docker rootless hoặc ánh xạ UID, đối chiếu chủ sở hữu socket với UID đã ánh xạ của tiến trình crawler. Việc cài đặt lại chỉ cần thực hiện khi mã điều phối, unit hoặc image parser đổi. Nếu cấu hình socket thay đổi, khởi động lại unit socket sau khi các yêu cầu đang chạy đã kết thúc. Mỗi kết nối mới sẽ tạo một service đọc lại file môi trường.

### Bước 3. Xác nhận Compose và kết nối đến host

Nếu CD đã khởi động dịch vụ, chạy các lệnh kiểm tra sau từ thư mục triển khai. Khi dùng thêm file Compose khác, truyền cùng danh sách `-f` như lần deploy.

```bash
cd "${DEPLOY_PATH:-$HOME/caps}"
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml ps crawler-proxy crawler-worker ingestion rabbitmq
docker compose -f docker-compose.prod.yml exec -T crawler-worker \
  python -c 'import os, pathlib; p = pathlib.Path(os.environ["CRAWLER_PARSER_SOCKET"]); assert p.is_socket(), p; print(p, oct(p.stat().st_mode & 0o777))'
docker compose -f docker-compose.prod.yml logs --since 15m --tail 60 crawler-worker crawler-proxy
sudo journalctl -u 'caps-crawler-parser@*.service' --since '15 minutes ago' --no-pager -n 50
```

Kỳ vọng proxy ở trạng thái `healthy`, worker có dòng `Waiting for crawl and parse requests` và lệnh kiểm tra socket thoát với mã 0. Lệnh Python xác nhận container nhìn thấy socket và in quyền của socket để đối chiếu. Ca thử tệp sạch bên dưới mới kiểm tra được toàn bộ đường đi từ Ingestion đến ClamD và parser.

Nếu sau khi khởi động lại host, socket trên host tồn tại nhưng container không nhìn thấy, kiểm tra mount `/run/caps-crawler`. Khi cần tạo lại container, đợi các job đang chạy kết thúc rồi dùng đúng file Compose của môi trường đó.

### Bước 4. Nghiệm thu trên staging

Dùng tài liệu giả, ghi lại phiên bản worker, image parser, thời điểm, `crawlJobId` hoặc `documentId` và kết quả quan sát. Các ca làm gián đoạn dịch vụ chỉ chạy trên môi trường thử cô lập.

| Ca thử | Cách chạy | Kết quả cần thấy |
|---|---|---|
| DOCX sạch | Tải một DOCX có đoạn chữ dễ nhận ra, mở chi tiết sau xử lý. | Có đúng đoạn chữ và cấu trúc nội dung. |
| PDF scan | Tải PDF ảnh có chữ rõ, đối chiếu văn bản sau OCR. | Parser lấy được chữ, có thể kiểm tra nội dung trước duyệt. |
| Phụ lục | Dùng bộ dữ liệu thử gồm Word hoặc ZIP chứa nhiều biểu mẫu DOCX, chạy xuất. | Nội dung và thứ tự phụ lục được giữ. |
| Mất máy quét | Trỏ bộ điều phối thử tới socket ClamD không tồn tại, gửi một DOCX sạch, sau đó khôi phục đường dẫn. | Nhận `FILE_SCAN_UNAVAILABLE`, parser chưa chạy. Gửi lại sau khôi phục phải thành công. |
| Bộ quét từ chối | Chạy ca mô phỏng `rejected` của kiểm thử bảo mật. | Nhận `FILE_SCAN_REJECTED`, dữ liệu dừng ở bước quét. |
| Chuyển hướng ngoài danh sách | Chạy kiểm thử redirect bằng HTTP giả lập. | Chỉ gọi địa chỉ nguồn đầu tiên. Yêu cầu tới đích chưa duyệt bị chặn. |
| Vượt giới hạn | Mô phỏng nguồn khai báo kích thước nhỏ nhưng gửi quá trần và một bản cũ có sẵn. | Bản cũ nguyên vẹn, không còn phần ghi dở sau khi xử lý lỗi. |
| Lọc log | Dùng chuỗi nhận diện giả trong lỗi HTTP và kế hoạch từ khóa. | Log worker và thông tin lỗi gửi Ingestion không có chuỗi thử. |
| Cào, duyệt, tra cứu | Cào văn bản công khai, cào lại cùng nội dung, duyệt rồi kiểm tra kho. | Bản mới ở `PENDING`, không sinh bản trùng, tra cứu được sau khi lập chỉ mục và trích dẫn đúng nguồn. |

Chạy kiểm thử tự động từ **gốc repo** trong môi trường Python đã có phụ thuộc của crawler và pytest.

```bash
python -m pytest -q crawler/tests/test_crawler_security.py crawler/tests/test_upload_reader.py crawler/tests/test_appendix.py
python -m pytest -q crawler/tests
```

### Khi cần khôi phục phiên bản trước

Tạm ngưng tạo job, đối chiếu lượt đang chạy rồi chọn lại worker, parser và mã điều phối cùng phiên bản đã nghiệm thu. Khôi phục file cấu hình proxy tương ứng và ID image parser trên host. Nếu image đã bị dọn, tải lại theo tag SHA trước khi cập nhật ID. Sau khi các dịch vụ sẵn sàng, chạy lại ca DOCX sạch và ca tra cứu nguồn. Kiểm tra các tài liệu đã nhập dở trước khi gửi lại lượt cào.

### Khác biệt khi chạy local

Python chạy trực tiếp mặc định dùng proxy `http://127.0.0.1:3128`. Nếu chưa đặt `CRAWLER_PARSER_SOCKET`, crawler sử dụng launcher Docker cục bộ với `FILE_WORKER_SCAN_MANIFEST` hoặc `FILE_WORKER_LOCAL_SCAN_PORT` của bộ quét Defender. Cổng này dùng giao thức của bộ quét local. Trên VPS, bộ điều phối dùng giao thức ClamD qua Unix socket. [Cách chạy local](README.md#cấu-hình-bảo-mật-cho-crawler) · [Cấu hình mẫu](.env.example) · [File worker](../BE/docker/file-workers/README.md)

## Phạm vi đã kiểm tra trên nhánh

- 223 kiểm thử Python đạt. Đã build hai image Docker và kiểm tra cú pháp Compose. Build backend Release đạt.
- Đã thử ClamD thật với DOCX, phụ lục DOCX và PDF có OCR qua cổng loopback của Docker Desktop trong bài thử. Đã kiểm tra riêng đường Unix socket trên Linux khi thiếu bộ quét. Squid trả 403 cho đích ngoài danh sách.
- Chưa nghiệm thu trọn luồng systemd → ClamD → Docker trên VPS hoặc từ nguồn thật đến kho đã lập chỉ mục. Lần thử qua Chromium gặp HTTP 403 từ VBPL và timeout ở nguồn Bộ Tài chính. Kết quả kiểm thử tự động và bản build chỉ phản ánh môi trường đã thử.

[Kiểm thử bảo mật](tests/test_crawler_security.py) · [Kiểm thử upload](tests/test_upload_reader.py) · [Kiểm thử phụ lục](tests/test_appendix.py) · [Kịch bản kiểm tra Ingestion và lập chỉ mục](../BE/ai-service/tests/unit/run_fix06_crawl.py)
