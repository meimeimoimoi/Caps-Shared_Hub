# Plan: Hỗ trợ Client Upload bản nháp `.docx` / `.pdf` cho Expert chỉnh sửa trực tiếp

## 1. Bối cảnh & Mục tiêu

### Hiện trạng
- **Luồng tạo tài liệu trên nền tảng:** Admin tạo template (tìm ô trống từ `.docx` qua `docxBlocks` trong `renderDocx.ts` + `fieldsFromDocx` trong `docxFields.ts`) → Client điền form → Tạo `DocumentVersion` có `Content` dạng JSON object phẳng (`{ [fieldKey]: value }`) → Khi tạo Review Case, `ReviewCaseResponse` trả về `sourceContent` → Expert mở `ExpertLiveCase.tsx` để chỉnh sửa (`SaveRevision`) và bàn giao (`Deliver`).
- **Luồng upload file ngoài (`ReviewRequestPage.tsx`):** Client upload file qua `POST /api/v1/documents/upload` → `Document.Upload(...)` chỉ lưu metadata (`{ fileName, contentType, sizeBytes }`) vào `DocumentVersion.Content` và đẩy bytes gốc lên object storage. `DocumentVersion.DraftContent()` trả về `null` khi `FileUrl != null`, nên `ExpertLiveCase.tsx` chỉ cho tải file gốc (`GET /api/v1/review-cases/{caseId}/source-file`), Expert **không thể chỉnh sửa bản nháp trên hệ thống**.

### Mục tiêu
Cho phép client upload **cả `.docx` và `.pdf`** (có format giống các mẫu trên nền tảng hoặc văn bản thường) tại trang Gửi yêu cầu thẩm định (`ReviewRequestPage`), hệ thống tự đọc/trích xuất nội dung đã điền thành bản nháp có cấu trúc `Record<string, unknown>`, lưu vào `DocumentVersion` (song song với file gốc), để Expert mở ca ra có thể chỉnh sửa (`SaveRevision`) và bàn giao (`Deliver`) giống tài liệu điền từ template.

---

## 2. Kiến trúc đề xuất

Cả `.docx` và `.pdf` đều được **parse ở Frontend** (không cần gọi `BE/ai-service` cho PDF). Cấu trúc trung gian `DocxBlock = string | string[][][]` dùng chung cho cả hai loại file, nhưng **không dùng `fieldsFromDocx()`** (vì hàm đó chỉ tìm ô trống có `...` / `{{...}}` / `☐` cho Admin tạo template) mà viết hàm trích xuất giá trị đã điền `extractDraftFromBlocks(blocks): Record<string, unknown> | null`:

```
  [.docx upload] ──► docx-preview + docxBlocks() ──┐
                                                    ├──► DocxBlock[] ──► extractDraftFromBlocks() ──► Record<string, unknown> | null
  [.pdf upload]  ──► pdfjs-dist trích text/bảng ────┘
                                                               │
                                                               ▼
  POST /api/v1/documents/upload (file gốc + parsedContent JSON) ──► Storage (file gốc) + DocumentVersion.Content (JSON)
                                                                                               │
                                                                                               ▼
                                                      ExpertLiveCase.tsx ◄── ReviewCaseResponse.sourceContent
```

---

## 3. Kế hoạch triển khai chi tiết

### Giai đoạn 1: FE — Parser `.docx`/`.pdf` và hàm trích xuất bản nháp
> **Lưu ý quy tắc repo (`AGENTS.md`):** Cần hỏi xác nhận người dùng trước khi cài đặt package `pdfjs-dist` vào `FE/package.json`. Mọi comment trong code mới phải viết bằng tiếng Anh.

1. **Thêm package `pdfjs-dist` vào `FE/package.json`** (sau khi được xác nhận).
2. **Tách tiện ích dùng chung sang `FE/src/lib/` (hoặc `FE/src/utils/`):**
   - Tách `DocxBlock` và `docxBlocks(root)` (hiện ở `FE/src/features/knowledgeAdmin-templates/utils/`) để `review-case` không import chéo sâu từ `knowledgeAdmin-templates`.
   - Tạo hàm trích xuất giá trị đã điền `extractDraftFromBlocks(blocks: DocxBlock[]): Record<string, unknown> | null`:
     - Đọc các cặp `Label: Value`, `[mã] Label: Value`, bảng `Chỉ tiêu | Mã chỉ tiêu | Số tiền`, và fallback các đoạn văn bản tự do.
     - **Key của object phải là nhãn tiếng Việt đọc được** (vì với `EXTERNAL_FILE`, `SourceFields` là `null` nên `ExpertLiveCase.tsx` hiển thị trực tiếp key của `sourceContent` làm nhãn).
     - **Không dùng các key bị `HIDDEN_FIELDS` ẩn** (`title`, `sections` trong `ExpertLiveCase.tsx`).
     - Nếu không trích xuất được trường nào có giá trị, trả về `null` (không trả `{}`).
3. **Tạo `FE/src/features/review-case/utils/pdfParser.ts`:**
   - **Lazy-load `pdfjs-dist`** chỉ khi user chọn file `.pdf` để tránh làm phình bundle ban đầu.
   - **Cấu hình worker cục bộ cho Vite** (`GlobalWorkerOptions.workerSrc` trỏ tới worker qua `?url` của Vite, không gọi CDN ngoài).
   - Hàm `parsePdfToDocxBlocks(file: File): Promise<DocxBlock[]>` đọc từng trang, nhóm `TextItem` theo tọa độ `y` (dòng) và `x` (cột), trả về `string` (đoạn văn) và `string[][][]` (bảng).
   - Hàm `extractPdfDraft(file: File): Promise<{ draftContent: Record<string, unknown> | null; isScanned: boolean }>`: phát hiện PDF scan (text layer rỗng → `isScanned = true`, `draftContent = null`), ngược lại gọi `extractDraftFromBlocks(blocks)`.
4. **Tạo hàm đọc `.docx` đã điền** (dùng `docx-preview` render vào container ẩn hoặc đọc DOM → `docxBlocks()` → `extractDraftFromBlocks()`).

### Giai đoạn 2: BE/workflow — Validate, lưu `draftContent` và sửa `DraftContent()`
1. **Sửa `BE/workflow/Api/DTOs/Requests/DocumentRequests.cs`:**
   - Thêm `[MaxLength(100_000)] string? ParsedContent` vào `UploadDocumentRequest` (tương đương giới hạn của `CreateSnapshotRequest`).
2. **Sửa `BE/workflow/Api/Controllers/DocumentController.cs`:**
   - Truyền `request.ParsedContent` vào `UploadDocumentCommand`.
   - Kiểm tra lại `UploadLimit` (`ReviewAttachment.MaxBytes + 64 KB`): nâng phần đệm multipart thêm (ví dụ `+ 256 KB`) để file gần 50 MB kèm `ParsedContent` 100 KB không bị `413 Payload Too Large`.
3. **Sửa `BE/workflow/Application/Features/Documents/UploadDocument.cs`:**
   - Thêm `string? ParsedContent` vào `UploadDocumentCommand`, truyền vào `Document.Upload`.
4. **Sửa `BE/workflow/Domain/Workspace/Document.cs`:**
   - Thêm tham số `string? parsedContent = null` vào `Document.Upload`.
   - Nếu `parsedContent` khác null/blank: parse bằng `JsonDocument.Parse` và kiểm tra `RootElement.ValueKind == JsonValueKind.Object` (nếu JSON lỗi hoặc không phải object thì ném `AppException` / `WorkflowErrors`, không để lỗi 500).
   - Serialize `Content` của version 1 với `draftContent` lưu dưới dạng **`JsonElement` (object thật trong JSON)**, **không lưu dưới dạng `string` bị escape**:
     `{ fileName, contentType, sizeBytes, draftContent }` (khi không có thì `draftContent = null` hoặc bỏ qua property).
5. **Sửa `BE/workflow/Domain/Workspace/DocumentVersion.cs`:**
   - Sửa `DraftContent()`: khi `FileUrl is not null`, parse `Content`, nếu có property `"draftContent"` với `ValueKind == JsonValueKind.Object` thì trả về `draft.GetRawText()`, ngược lại trả về `null`.
   - Giữ nguyên `IsEmptyDraft()` và `RequestReviewHandler` (`RequestReview.cs`): khi file không parse được (PDF scan / lỗi), FE gửi `parsedContent = null` nên `DraftContent()` trả `null` → `IsEmptyDraft()` trả `false` → không bị `DraftEmpty()` chặn.
6. **Giữ nguyên** `SaveRevisionHandler`, `DeliverHandler`, và `GetReviewCaseHandler` (`GetReviewCaseHandler` gọi `source?.DraftContent()` và `ReviewCaseResponse.From` sẽ tự trả `sourceContent`).

### Giai đoạn 3: FE — `ReviewRequestPage` gửi `parsedContent`
1. **Sửa `FE/src/features/review-case/api/reviewCaseApi.ts`:**
   - Thêm tham số `parsedContent?: Record<string, unknown> | null` vào `uploadDocument`.
   - Nếu `parsedContent != null`, append `parsedContent` (`JSON.stringify(parsedContent)`) vào `FormData`.
2. **Sửa `FE/src/pages/review-case/ReviewRequestPage.tsx`:**
   - Khi user chọn file `.pdf`/`.docx`: hiển thị loader `"Đang đọc nội dung..."`.
   - Chạy parser tương ứng (`.pdf` dùng `extractPdfDraft`, `.docx` dùng `extractDocxDraft`).
   - Nếu phát hiện PDF scan hoặc không nhận diện được nội dung (`draftContent == null`): hiển thị cảnh báo / `HelpTip` đúng chuẩn (không thêm dòng mô tả xám lặp lại tiêu đề theo `AGENTS.md`), vẫn cho phép user upload file gốc với `parsedContent = null`.
   - Nếu parse lỗi: bắt lỗi ở FE, thông báo nhẹ, fallback gửi `parsedContent = null` để BE vẫn lưu file gốc.

### Giai đoạn 4: FE — `ExpertLiveCase` (verify & kiểm tra nhãn hiển thị)
- `ExpertLiveCase.tsx` đã hỗ trợ `source` (`sourceContent`):
  - Dòng 196: `tasks = ATTESTED_TASKS.filter((k) => k !== 'T2' || source)`.
  - Dòng 232: autosave chỉ chạy khi `source` có giá trị.
  - Dòng 329: render form chỉnh sửa khi `source && groups.length > 0`.
- Verify trường hợp `schema == null` và `source != null`:
  - Đảm bảo mọi key từ `extractDraftFromBlocks` hiển thị rõ nghĩa bằng tiếng Việt trong nhóm `"Các trường khác"`, cho phép sửa, autosave (`SaveRevision`), và `Deliver` bình thường.

### Giai đoạn 5: Kiểm thử
- **BE Unit Tests (`BE/tests/Caps.Workflow.UnitTests`):**
  - `Document.Upload` không có `parsedContent`, có `parsedContent` hợp lệ (lưu `draftContent` là JSON object, không phải string), và `parsedContent` sai định dạng / không phải object (ném `AppException`).
  - `DocumentVersion.DraftContent()` trả JSON object cho `EXTERNAL_FILE` có `draftContent`, trả `null` khi không có.
  - `RequestReviewHandler` không ném `DraftEmpty()` cho `EXTERNAL_FILE` có `draftContent` hợp lệ và cho `EXTERNAL_FILE` có `draftContent = null` (PDF scan).
  - `ReviewCaseResponse.From` trả về `SourceContent` đúng kiểu `JsonElement` object.
- **FE & Build (`dotnet build Caps.sln`, `dotnet test Caps.sln`, `npm run build`):**
  - Upload `.docx` đã điền, `.pdf` có text/bảng, và `.pdf` scan trên `ReviewRequestPage`.
  - Tạo case, đăng nhập Expert, xác nhận mở editor trên `ExpertLiveCase`, `SaveRevision`, `Deliver`.

---

## 4. Rủi ro & Điểm cần lưu ý
- **Bundle size & Worker (`pdfjs-dist`):** Lazy-load `pdfjs-dist` khi chọn `.pdf` và trỏ worker cục bộ qua `?url` của Vite để không gọi CDN ngoài.
- **PDF scan (ảnh):** Không có text layer, `pdf.js` không OCR được → phát hiện text layer trống, cảnh báo user, gửi `parsedContent = null` (chỉ lưu file gốc), Expert tải về xem.
- **Layout PDF/DOCX tự do:** Không theo mẫu chuẩn → fallback trích xuất các đoạn văn bản theo key tiếng Việt dễ đọc (`Đoạn 1`, `Đoạn 2`...; tránh `title`/`sections`), Expert vẫn chỉnh sửa văn bản trực tiếp.
- **File lỗi/hỏng:** Bắt lỗi ở FE, thông báo và cho phép upload file gốc với `parsedContent = null`.
- **Bảo mật:** Giữ nguyên `ReviewAttachment.DetectType` (magic bytes), kiểm tra kích thước multipart, validate JSON object và `[MaxLength]` ở BE, phân quyền sở hữu `Document`.
