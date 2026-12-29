# AI service

Service FastAPI dùng Qdrant để lưu vector và Ollama để embedding, sinh câu trả lời.
Các lệnh dưới đây chạy bằng PowerShell tại `BE/ai-service`.

## Ngữ cảnh hội thoại

Với câu hỏi nối tiếp, bộ viết lại câu hỏi chọn các lượt người dùng liên quan trong tối đa 24 tin nhắn đã lọc. Mỗi lượt được ghép với phản hồi đi kèm để lấy đúng kỳ thuế. Khi người dùng quay lại chủ đề cũ, các số tiền từ chủ đề xen giữa hoặc từ ví dụ của trợ lý không được dùng làm dữ kiện. Nếu không xác định được đối tượng, chatbot hỏi làm rõ trước khi tra cứu.

Bài tính theo năm có thể tạm dừng khi người dùng chuyển sang tra cứu và tiếp tục khi họ yêu cầu quay lại. Hệ thống chỉ giữ bài tính gần nhất trong lịch sử được gửi lên. Đổi công ty hoặc yêu cầu bỏ qua nội dung trước sẽ đặt lại ngữ cảnh. Không lưu trạng thái riêng trên máy chủ.

## Phân loại ý định

Sau khi khôi phục ngữ cảnh, mỗi câu hỏi có thể có tối đa sáu ý theo thứ tự. Mỗi ý thuộc một trong bảy nhóm gồm giải nghĩa, điều kiện áp dụng, khả năng được trừ, tra cứu, so sánh, tính toán và áp dụng quy định vào tình huống cụ thể. Chỉ dẫn trả lời được tạo từ nhãn đã kiểm tra. Câu hỏi pháp lý thuần túy có nhãn sẽ bỏ qua công cụ tính toán dù câu có số tiền.

Qwen chọn một phạm vi cho yêu cầu chính trong cùng lần phân loại. Từ khóa chỉ định hướng bước xử lý nhanh. Việc nhắc tới một chủ đề ngoài phạm vi trong câu phủ định không tự động loại cả câu hỏi. Nếu bước phân loại bắt buộc hết thời gian, API trả lỗi timeout.

Khi phân loại phạm vi bằng Qwen, các nhãn được lấy cùng kết quả. Bài tính đơn giản đã xác nhận dùng lại nhãn tính toán. Khi người dùng nêu một sắc thuế khác trong hai loại TNCN hoặc GTGT, Qwen phân biệt doanh thu, chi phí và khấu trừ tại nguồn trong cùng lần gọi. Khi quay lại một chủ đề sau câu hỏi xen giữa, bộ viết lại đối chiếu tên thuế với lượt người dùng đã chọn. Chỉ số lượt và kỳ thuế đi cùng được giữ trong phạm vi yêu cầu hiện tại. Với câu hỏi đã xác định nhanh phạm vi và kỳ, bước tạo câu trả lời có thể gọi Qwen thêm một lần để lấy nhãn. Nếu bước bổ sung này hết thời gian hoặc trả dữ liệu không hợp lệ, hệ thống giữ kết quả phân loại phạm vi cũ. Bước kiểm tra phạm vi trước khi đọc tệp không gọi thêm model.

Chạy `python -m pytest tests/eval/test_cit_conversation.py -q` để kiểm tra cách dùng nhãn và xử lý khi mất kết nối. Đặt `RUN_CIT_OLLAMA_EVAL=1` để kiểm tra thêm với Ollama. Các bài kiểm thử mô phỏng không đo được độ chính xác của model.

## Truy xuất và kiểm chứng câu hỏi nhiều ý

Với mỗi ý, hệ thống đối chiếu chủ đề và cụm từ do Qwen tách ra với câu hỏi đã lọc, sau đó tìm nguồn trong cùng kỳ thuế. Với câu hỏi thông thường, tìm kiếm kết hợp từ khóa và vector để tránh chạy lại mô hình xếp hạng cho từng ý. Câu hỏi đích danh văn bản, nhiều kỳ, tính tiền hoặc xử lý sắc thuế khác vẫn dùng luồng truy xuất chuyên biệt. Các ý chia sẻ giới hạn số đoạn và số ký tự hiện có.

Qwen trả các kết luận có đánh số trong một lần sinh. Mỗi kết luận phải dẫn đúng nhóm nguồn của ý đó và kèm trích đoạn kiểm chứng được. Hệ thống kiểm tra con số, điều kiện, trích dẫn, câu hỏi bị lặp và chỉ thử sửa các ý chưa đạt. Mặc định có một lần thử lại. Nếu chỉ một phần có căn cứ, API trả \`ANSWERED\` kèm giới hạn ở từng ý còn thiếu. Nếu không xác minh được ý nào, API trả \`REJECTED\`. Giao diện cần hiển thị toàn bộ nội dung vì \`ANSWERED\` không đảm bảo tất cả các ý đều có căn cứ.

Chạy \`python -m pytest tests/eval/test_multipart_chat.py -q\` để kiểm tra riêng. Đặt \`RUN_MULTIPART_RAG_EVAL=1\` để chạy thêm hội thoại thật với Qwen và Qdrant local có văn bản TNDN đã duyệt cho năm 2026. Kết quả phụ thuộc dữ liệu được lập chỉ mục. Không cần đặt biến này khi triển khai.

## Hội thoại tính thuế TNDN theo năm

Biến môi trường `CIT_CONVERSATION_MODE` nhận ba giá trị. `active` là mặc định, `shadow` chạy phân loại và ghi log thời gian nhưng vẫn trả lời theo luồng cũ, `off` bỏ qua phân loại. Khi thay đổi biến, khởi động lại tiến trình với cấu hình mới.

Luồng mới xử lý bài tính đơn giản có số tiền. Qwen phân loại các lượt và gắn nhãn, Python đọc số tiền, phần trăm và kỳ thuế từ nội dung gốc. Trạng thái được dựng lại từ tối đa `CIT_HISTORY_MAX_TURNS` lượt người dùng (mặc định 12) trong lịch sử đã lọc. Không có bộ nhớ riêng ngoài lịch sử do client gửi. Câu hỏi có tệp, nhiều kỳ, ưu đãi hoặc điều chỉnh phức tạp dùng luồng hiện có.

Mỗi dữ kiện được gắn với lượt người dùng trong lịch sử đã lọc. Khi thử nhiều kịch bản liên tiếp, bạn có thể lùi một bước hoặc quay lại dữ kiện ban đầu. Qwen trích dẫn phần xác nhận khoản không phát sinh để Python kiểm tra trước khi ghi nhận giá trị 0. Câu trả lời liệt kê riêng các khoản tạm giả định bằng 0 và phân biệt thuế suất do người dùng cung cấp với mức tra được từ văn bản.

Khi gọi Qwen để phân loại phạm vi, hệ thống dùng chung kết quả về mục tiêu, dữ kiện thiếu và quan hệ giữa các sắc thuế cho bước truy xuất, hỏi lại và tính toán trong cùng yêu cầu. Luồng tính theo năm chuyển các trường hợp điều chỉnh phức tạp hoặc không xác định được chi phí sang luồng tra cứu. Các bước xử lý nhanh không gọi model vẫn dùng quy tắc dự phòng. Python kiểm tra riêng bằng chứng phủ định vì model có thể nhầm chi phí chưa biết với chi phí bằng 0.

Kiểm thử bằng `python -m pytest tests/eval/test_cit_conversation.py -q`. Đặt thêm biến môi trường `RUN_CIT_OLLAMA_EVAL=1` để chạy các ca dùng model thật trên Ollama đã cấu hình. Các ca này dùng hội thoại mẫu và không cần dữ liệu doanh nghiệp thật.

Khi mô hình không trả được cấu trúc hợp lệ ở chế độ active, API báo 503 để client thử lại. Nếu dữ kiện mâu thuẫn, chatbot yêu cầu xác nhận. Các phần trăm không có căn cứ là thuế suất không được dùng làm thuế suất. Các ví dụ trong prompt minh họa cấu trúc, không chứa kết quả tính thuế.

Thuế suất người dùng nhập trong chat, công cụ tính và trường `tax_rate` của bản nháp dùng đơn vị phần trăm. Ví dụ `0,5%` hoặc giá trị số `0.5` trong trường thuế suất nghĩa là nửa phần trăm. Dữ liệu cũ lưu theo tỷ lệ thập phân cần đổi sang đơn vị phần trăm trước khi gửi. Hệ thống chỉ dùng nhóm doanh thu hồ sơ khi một mức thuế trong căn cứ bao phủ toàn khoảng. Khi nhóm cắt qua nhiều mức, cần doanh thu thực tế để chọn mức. Các cận của nhóm lấy từ mã hồ sơ trên giao diện. Nhóm từ 3 đến 50 tỷ bao gồm cả hai đầu mút. Các cận này không quyết định biểu thuế.

## Phạm vi kiểm tra nghiệp vụ và giới hạn còn lại

| Nhóm | Cơ chế và giới hạn |
| --- | --- |
| Tính thuế và bản nháp | Các luồng dùng chung hàm tính từ doanh thu và hàm nhân thuế suất theo đơn vị phần trăm trong `core/cit_math.py`. Mỗi đầu ra giữ cách làm tròn của mình. Ghi chú bản nháp xét bậc doanh thu trong văn bản. Nếu chưa rõ số lỗ đã được trừ hay chưa, công cụ cần xác nhận trước khi trừ. |
| Kiểm tra số tiền | Với phép tính TNDN, công cụ đối chiếu các khoản tiền trong câu hỏi với dữ liệu dùng trong công thức, kể cả số tiền xuất hiện nhiều lần. Khi thiếu khoản, công cụ chỉ cung cấp hướng dẫn công thức. |
| Hạn mức khoản chi | Tên khoản chi phải khớp với đối tượng của điều khoản. Các hạn mức mâu thuẫn hoặc thiếu thông tin về thời gian và số người không tạo ra kết quả tính. Quỹ lương được chia theo số tháng đã xác nhận. |
| Khấu hao và phúc lợi | Bộ tính dự phòng dùng lại công cụ chính. Python chỉ lấy hạn mức và số tháng từ điều khoản truy xuất được. Khi gặp nhiều mức xung đột, hệ thống dừng phép tính tương ứng. Khi điều khoản xe có ngoại lệ mà bộ trích xuất dự phòng không kiểm tra được, luồng này không trả số. |
| Chọn công thức | Khi tắt gọi công cụ, bộ trích xuất dữ kiện chọn trong các công thức có căn cứ. Kết quả thiếu dữ kiện mang mã phân loại để xử lý riêng từng ý, kể cả khi đổi lời nhắn. |
| Phân loại và hội thoại | Mẫu từ vẫn có mặt ở bước xác định đường xử lý nhanh, kiểm tra phủ định, nhận biết dữ kiện phức tạp và các hàm gọi trực tiếp khi chưa có nhãn. Những quy tắc này có thể bỏ sót cách diễn đạt mới. |
| Trích dẫn | Giữ kiểm tra nguyên văn, số liệu, chủ đề, điều kiện và ngoại lệ. Cụm đồng nghĩa ngoài danh mục vẫn có thể bị loại. |
| Nhập liệu, bản nháp và CV | Giữ giới hạn tài nguyên, định dạng mã văn bản, trường mẫu cũ và kiểm tra ngày chứng chỉ. Các ví dụ trong prompt không phải dữ liệu đầu vào đã xác minh. |

CI chạy riêng `tests/test_semantic_policy.py` rồi chạy phần còn lại của bộ test. Kiểm tra cây cú pháp bao phủ các file Python trong `app/`, tìm một số ngưỡng số, điều kiện trên câu hỏi và quyết định dựa vào lời nhắn. Điều kiện gián tiếp qua biến, các mẫu regex hay nội dung prompt vẫn cần được xem xét khi review. Các ca dùng Ollama thật chạy riêng tại máy có model.

## Cấu hình dữ liệu và kiểm thử hồi quy

`app/business_metadata.json` lưu tên thay thế của trường trên mẫu cũ và danh mục loại văn bản. Mẫu mới nên khai báo `semanticRole` và `fillMode`. Tên đầu tiên trong mỗi nhóm là khóa chuẩn. Loại văn bản khai báo được ưu tiên, sau đó mới đối chiếu mã và tiêu đề. Service kiểm tra metadata lúc khởi động. Thay đổi danh mục loại văn bản chỉ áp dụng cho các lần nhập liệu tiếp theo. Bảng `term_aliases` phục vụ đối chiếu cụm từ tương đương khi truy xuất và kiểm chứng từng ý. Trích đoạn gốc vẫn phải xuất hiện trong đúng nguồn được dẫn.

Với Ollama local có model chat và embedding, đặt `RUN_CIT_OLLAMA_EVAL=1` để kiểm tra thêm phân loại và hội thoại. Đặt `RUN_LOCAL_CHAT_EVAL=1` rồi chạy `python -m pytest tests/test_kb_approve_e2e.py -k local_chat -q` để kiểm tra từ nhập liệu đến trả lời qua API. Test này dùng Qdrant trong bộ nhớ và dữ liệu mẫu, không ghi vào kho đang triển khai.

## Tham số vận hành

Cấu hình trong `BE/docker/.env.example` và `BE/ai-service/.env.example` có cùng mặc định. Khi đổi cấu hình, tạo lại container để nhận biến môi trường mới. Không bắt buộc thêm biến nếu dùng mặc định.

- `RAG_BASE_SCORE_FLOOR` đặt ngưỡng tìm kiếm ban đầu. `RAG_DENSE_KEEP_SCORE` giữ kết quả có điểm vector cao khi xếp hạng lại. `RAG_SPLIT_PART_MIN_SCORE` đặt ngưỡng cho từng phần câu hỏi. Các ngưỡng nhận giá trị từ 0 đến 1.
- `RAG_REWRITE_MIN_SECONDS` là thời gian tối thiểu còn lại để viết lại câu hỏi. `CHAT_HISTORY_TURN_CHARS` giới hạn ký tự mỗi tin nhắn sau lọc. Lịch sử chat giữ tối đa hai tin nhắn cho mỗi lượt cấu hình trong `CIT_HISTORY_MAX_TURNS`.
- `RAG_STRICT_MIN_HITS`, `RAG_STRICT_MIN_SCORE` điều chỉnh khi nào cần mở rộng tìm kiếm.
- `RAG_RERANK_WEIGHT`, `RAG_FALLBACK_RRF_WEIGHT` và `RAG_RRF_WEIGHT` nằm trong khoảng từ 0 đến 1. Mỗi trọng số đi kèm phần bù để tổng hai thành phần bằng 1. `RAG_RRF_K` điều chỉnh mức ảnh hưởng của thứ hạng.
- Các biến `RAG_*_BOOST` điều chỉnh ưu tiên văn bản, mẫu và chỉ tiêu đích danh. `RAG_EXPLICIT_HIT_LIMIT`, `RAG_TRANSITION_CANDIDATES` và `RAG_PROMPT_MIN_CHUNKS` giới hạn các nhóm kết quả tương ứng.
- `RAG_SCOPE_TOKENS`, `RAG_INTENT_TOKENS` và `OLLAMA_STRUCTURED_TOKENS` giới hạn đầu ra từng loại phân tích. `RAG_RETRY_MIN_SCORE` là ngưỡng để thử lại khi model báo không trả lời được.
- `RAG_RERANK_MIN_PROB`, `RAG_RERANK_SHORTLIST_SIZE`, `RAG_MAX_CHUNKS_PER_DOCUMENT` và các biến `RAG_*_PENALTY` điều chỉnh xếp hạng và số đoạn của mỗi văn bản.
- `RAG_GENERATION_ATTEMPTS` tính cả lần sinh đầu, mặc định 2. `RAG_REPAIR_TIMEOUT_SHARE` là phần thời gian còn lại dành cho lần sửa khi đã có ý đạt yêu cầu.
- `RAG_PART_MAX_CHARS` giới hạn cụm từ trích từ câu hỏi. `CIT_HISTORY_MAX_CHARS` và `CIT_HISTORY_MAX_TURNS` giới hạn dữ liệu đầu vào cho bộ phân loại hội thoại tính thuế.

Chạy `python -m pytest tests/test_semantic_policy.py -q` để kiểm tra biểu thuế thay đổi, dữ kiện thiếu, đơn vị phần trăm và việc tái đưa mức thuế cố định vào phân loại.

Các biến tùy chỉnh trong .env.example được đọc khi khởi động. CIT_RETRIEVAL_CANDIDATES kiểm soát số kết quả của từng truy vấn. RAG_MAX_PROMPT_CHUNKS, RAG_MAX_PROMPT_CHARS và RAG_QUOTE_MIN_SCORE kiểm soát ngân sách ngữ cảnh và ngưỡng trích dẫn. CV_MAX_TEXT_CHARS giới hạn văn bản CV. INGESTION_BATCH_SIZE điều chỉnh số điểm cho mỗi lần ghi Qdrant.

## Chuẩn bị

- Python 3.11 và môi trường `.venv` có các dependency trong `requirements.txt`.
- Docker Desktop đang chạy với Linux containers để chạy Qdrant.
- Ollama đang chạy tại `http://localhost:11434`, có model `bge-m3:latest` và model theo cấu hình `LLM_MODEL` (mặc định là `qwen3:8b`).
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

## Đọc tệp Chatbox trên Linux

`rag-query` gọi API nội bộ của trình đọc. Trình đọc nhận tệp, gửi từng tệp qua Unix socket cho tiến trình điều phối trên cùng máy, lọc dữ liệu riêng tư rồi trả đoạn trích. Tiến trình điều phối quét đúng dữ liệu sẽ đưa vào [worker FIX-03](../docker/file-workers/README.md). Chỉ tiến trình điều phối cần quyền chạy worker Docker. Không gắn Docker socket vào trình đọc, API hay worker.

| Tiến trình | Cấu hình cần truyền trực tiếp vào môi trường |
| --- | --- |
| RAG Query | `ChatDocumentReader__BaseUrl` trỏ tới trình đọc nội bộ, ví dụ `http://chat-document-reader:8010`. Đặt `ChatDocumentReader__InternalKey` trùng khóa của trình đọc. |
| Trình đọc, chạy từ `BE/ai-service` bằng `python -m uvicorn app.chat_document_reader:app --host 0.0.0.0 --port 8010` trên mạng nội bộ | `APP_ENV=production`, `CHAT_DOCUMENT_READER_KEY` riêng, `CHAT_DOCUMENT_WORKER_SOCKET` là đường dẫn tuyệt đối tới socket. Chỉ chia sẻ thư mục chứa socket với trình đọc, dạng chỉ đọc. |
| Tiến trình điều phối, chạy từ gốc repo bằng `python3 BE/docker/scripts/chat_document_worker.py` | Python 3.11+, Docker CLI cục bộ, `CHAT_DOCUMENT_WORKER_SOCKET`, `FILE_WORKER_IMAGE` và đúng một cấu hình quét bên dưới. Dùng cùng phiên bản mã nguồn với trình đọc. |

- Đặt socket trong thư mục riêng do tài khoản điều phối sở hữu, ví dụ `/run/caps-reader/worker.sock`. Thư mục có quyền `0750`, socket `0660`. Cấp quyền nhóm cho trình đọc. Hai tiến trình cần truy cập cùng socket. Không công khai cổng đọc tệp.
- Chuẩn bị sẵn image Python của FIX-03 đã kiểm chứng trên Docker cục bộ. Tiến trình điều phối cố định ID của image khi khởi động và không tự tải image. Không dùng image của API làm worker.
- Chọn `FILE_WORKER_SCAN_MANIFEST` khi có scanner FIX-03 và manifest hợp lệ với scanner truy cập được qua loopback của tiến trình điều phối. Hoặc, nếu đã dùng ClamD trên Linux, đặt `CHAT_DOCUMENT_CLAMD_SOCKET` tới Unix socket của ClamD có hỗ trợ [INSTREAM](https://docs.clamav.net/manual/Usage/ClamdProtocol.html#instream). Không cần chạy cả hai. Khi chưa có bộ quét, không bật luồng nhận tệp. Không dùng cổng thử nghiệm thay cho cấu hình quét.
- Tiến trình điều phối chỉ nhận tác vụ Chatbox, một tệp mỗi lượt, tối đa 5 MiB/tệp và 6.000 ký tự. Giữ các giới hạn ở trình đọc trong phạm vi đó. Không lưu bản gốc vào thư mục dùng chung.

### Kiểm tra kết nối

Gọi `GET /api/v1/chat/documents/capabilities` trên trình đọc từ mạng RAG Query, truyền khóa qua `X-Internal-Key`. Kết quả `chat-document-reader-v1` xác nhận đường kết nối và giao thức. `/healthz` chỉ xác nhận tiến trình HTTP còn chạy. Kiểm tra tiếp bằng DOCX giả qua Gateway và hỏi lại trong cùng cuộc trò chuyện. Khi scanner lỗi hoặc worker mất kết nối, trình đọc trả 503 và không tự đọc tệp trong API. Tệp bị bộ quét từ chối trả 400.

Chạy `python -m pytest tests/unit/test_chat_worker.py -q` từ `BE/ai-service`. Linux chạy thêm các ca Unix socket với bộ quét mô phỏng. Đặt `CAPS_RUN_CHAT_WORKER_TEST=1` để thử worker Docker thật bằng DOCX giả và bộ quét mô phỏng khi đã có image `caps-file-python:fix03d`. Các kiểm tra này không thay thế việc thử scanner thật trên môi trường triển khai.
