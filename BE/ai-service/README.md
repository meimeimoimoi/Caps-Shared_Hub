# AI service

Service FastAPI dùng Qdrant để lưu vector và Ollama để embedding, sinh câu trả lời.
Các lệnh dưới đây chạy bằng PowerShell tại `BE/ai-service`.

## Chuẩn bị

- Python 3.11 và môi trường `.venv` có các dependency trong `requirements.txt`.
- Docker Desktop đang chạy với Linux containers để chạy Qdrant.
- Ollama đang chạy tại `http://localhost:11434`, có model `bge-m3:latest` và `qwen2.5:7b`.
- Nếu xử lý CV dạng ảnh (`PNG`/`JPEG`) hoặc PDF scan: cài **Tesseract OCR** kèm gói ngôn ngữ `vie` (tiếng Việt) và `eng`; có thể trỏ thư mục `tessdata` qua `OCR_TESSDATA_DIR` trong `.env`.
- Nếu chưa có `.env`, sao chép `.env.example` thành `.env`. Giữ nguyên `.env` hiện có.
- Khi mở `ai-service` ra ngoài máy local (ví dụ qua `ngrok` hoặc môi trường dùng chung), **bắt buộc** đặt `INTERNAL_API_KEY` đủ mạnh và `REQUIRE_INTERNAL_API_KEY=true` trong `.env`, đồng thời cấu hình cùng giá trị đó cho các service `.NET` (`AiService:InternalKey` ở `rag-query`, `ingestion`, `expert` và `Services:AiServiceInternalKey` ở `workflow`).

Compose local tại `BE/docker/docker-compose.yml` đã có Qdrant và chỉ công bố cổng trên loopback. Nếu chạy AI ngoài Compose và chưa có Qdrant local, có thể tạo container riêng với volume lưu dữ liệu:

```powershell
docker run -d --name caps_qdrant --restart unless-stopped -p 127.0.0.1:6333:6333 -v caps_qdrant_data:/qdrant/storage qdrant/qdrant:v1.11.3
```

Nếu container `caps_qdrant` đã tồn tại, dùng `docker start caps_qdrant`.
Kiểm tra Qdrant trước khi chạy API:

```powershell
Invoke-RestMethod http://localhost:6333/collections
ollama list
```

Nếu thiếu model, tải bằng `ollama pull bge-m3:latest` và `ollama pull qwen2.5:7b`.
Nếu dùng Qdrant hoặc Ollama ở máy khác, chỉnh `QDRANT_URL` hoặc `OLLAMA_BASE_URL` trong `.env`.

## Chạy

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Kiểm tra `http://localhost:8000/health` và Swagger tại `http://localhost:8000/docs`.
`/health` chỉ xác nhận API đang chạy, không kiểm tra Ollama hay model.

### Tệp đính kèm trong Chatbox

Chạy bộ đọc tài liệu ở một tiến trình riêng trên cùng máy dev. Chuẩn bị image worker theo [hướng dẫn sandbox](../docker/file-workers/README.md), đặt một khóa riêng trong biến môi trường `CHAT_DOCUMENT_READER_KEY` của tiến trình đọc rồi chạy:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.chat_document_reader:app --host 127.0.0.1 --port 8010
```

Đặt cùng khóa qua `ChatDocumentReader__InternalKey` trong môi trường của `rag-query`. Dùng `ChatDocumentReader__BaseUrl` nếu bộ đọc chạy tại địa chỉ nội bộ khác. Tệp được đọc bằng worker cô lập hiện có. RagQuery kiểm tra danh tính bộ đọc trước khi gửi tệp. Nếu thiếu khóa hoặc bộ đọc không phản hồi, lượt có tệp báo lỗi và lượt chỉ có câu hỏi vẫn hoạt động.

RagQuery dùng `/api/v1/chat/scope` để hỏi về phạm vi và làm rõ câu hỏi trước khi gửi tệp cho bộ đọc. API chat nhận câu hỏi đã lọc và đoạn trích có liên quan. Việc đóng gói executor cho môi trường production thực hiện theo hướng dẫn sandbox.

## Debug trace khi chấm AI

Người chấm không cần xin file log trên máy chạy ai-service. Gửi thêm header `X-Debug-Trace: 1` cùng `X-Internal-Key` hợp lệ tới `/api/v1/chat/query` hoặc `/api/v1/drafting/generate`. Phản hồi sẽ có thêm object `debug`, gồm: `run_id`, các chunk đã truy xuất (số hiệu, điều/khoản, điểm trước/sau rerank, hiệu lực, 300 ký tự đầu), từng bản nháp của model, kết quả từng guardrail/validator, lý do từ chối, tên model, thời gian từng bước và các dòng log của request đó.

- Trace chỉ mở khi `APP_ENV` là `dev`, `development`, `local` hoặc `test`, header yêu cầu trace được gửi và khóa nội bộ khớp. Compose local đặt `APP_ENV=local` và chỉ công bố cổng AI trên loopback. Dùng dữ liệu giả cho các lượt bật trace.
- `X-Run-Id` (chữ, số, `._:-`, tối đa 64 ký tự) được trả lại trong `debug.run_id` và gắn vào log server dạng `[run=<id>]`, nên tách được log theo lượt chạy. Không gửi thì server tự sinh một id.
- Script `docs/04-testing/e2e/ai_quality68.py` tự bật trace khi có `AI_INTERNAL_KEY`, đặt `X-Run-Id` là `<AI_RUN_ID hoặc thời điểm chạy>.<id câu>` và lưu `debug` của từng câu trong `ai-quality-results.json`. Tắt bằng `AI_DEBUG_TRACE=0`.

```powershell
$env:AI_INTERNAL_KEY = "<key>"; $env:AI_RUN_ID = "v1.2-phuc"; python -I docs/04-testing/e2e/ai_quality68.py <địa chỉ ai-service> <file câu hỏi> <thư mục kết quả>
```

## Lỗi khởi động

`ResponseHandlingException: [WinError 10061]` tại `init_qdrant()` nghĩa là kết nối
Qdrant bị từ chối. Kiểm tra Docker Desktop, container Qdrant, port 6333 và
`QDRANT_URL`. Service cần kết nối Qdrant khi khởi động để chuẩn bị collection.

Nếu `.venv\Scripts\python.exe` báo `No Python at ...`, Python gốc dùng tạo môi
trường không còn truy cập được. Kiểm tra Python 3.11 trên máy và tạo lại môi
trường phù hợp trước khi cài dependency từ `requirements.txt`.
