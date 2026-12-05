# Plan: template đủ ngữ cảnh cho AI soạn nháp

Mục tiêu: chuyển việc "đoán" từ LLM sang dữ liệu admin khai báo trên template. LLM chỉ viết phần lời; số liệu do
người dùng nhập hoặc code tính; căn cứ pháp lý lấy từ citations đã kiểm định.

Quyết định đã chốt (2026-12-02):

- Công thức tính ở **workflow (C#)** trước khi gọi AI; ai-service và `DraftReadinessEvaluator` nhận cùng một bộ số
  (`snapshot + giá trị đã tính`), nên số tính ra không bị coi là `unauthorized_numbers`.
- Ngữ cảnh template (mục đích, đối tượng…) nằm trong `legal_metadata.purpose` theo từng version, không thêm cột riêng.
- `topics` chỉ được ghép vào câu truy vấn Qdrant; chunk trong Qdrant chưa có trường topic nên **không lọc** theo topic.
- Chưa làm: ingestion gắn topic cho chunk; trigger bắt buộc chuyên gia duyệt (chặn xuất / ép mở review case).

## PR1 — vai trò field trong `field_schema` (không migration)

Nhánh `feature/template-field-roles` (từ `prod`).

### Dạng field (mọi khóa mới đều tùy chọn, template cũ vẫn chạy)

```json
{
  "id": "c4", "label": "[C4] Thu nhập tính thuế", "group": "C. ...", "type": "money", "required": false,
  "fillMode": "computed", "semanticRole": "taxable_income", "formula": "c1 - c2 - c3",
  "options": ["..."], "min": 0, "max": 100
}
```

| Khóa | Quy tắc |
|---|---|
| `id` | Bắt buộc, không trùng trong template. Nhãn dạng `[A1] ...` sinh id `a1` để công thức đọc giống tờ khai. |
| `fillMode` | `user_input` (mặc định) · `computed` · `legal_basis` · `ai_narrative` |
| `semanticRole` | Một trong: `revenue`, `profit_before_tax`, `deductible_expense`, `non_deductible_expense`, `expense_amount`, `assessable_income`, `exempt_income`, `loss_carryforward`, `taxable_income`, `tax_rate`, `tax_amount`. Mỗi role tối đa một field, trừ `expense_amount`. |
| `formula` | Bắt buộc khi và chỉ khi `computed`. Chỉ gồm id field, số, `+ - * /`, ngoặc. Id phải tồn tại, không tự tham chiếu vòng. |
| `type: "select"` + `options` | `options` là mảng chuỗi không rỗng, không trùng; bắt buộc khi `select`. |
| `min` / `max` | Số, chỉ cho `money`/`year`, `min <= max`. |

### BE workflow

1. `Domain/Workspace/FieldFormula.cs`: parser công thức (đệ quy xuống), trả về danh sách id và hàm tính `decimal?`
   (thiếu số hoặc chia 0 → `null`). Có unit test.
2. `Domain/Workspace/TemplateFields.cs`: đọc + kiểm tra `field_schema` theo bảng trên (thay `ValidSchema` trong
   `TemplateVersion`), kiểm tra vòng lặp công thức; trả các field theo thứ tự tính.
3. `CreateInputSnapshot`: kiểm tra `data` theo schema của version đã ghim (`metadata.templateVersionId`, nếu không có
   thì bản published): giá trị `select` phải thuộc `options`, số trong `min`/`max`; lỗi `INPUT_INVALID` (400).
4. `GenerateDraft`: tính các field `computed` (làm tròn đồng, `AwayFromZero`), gộp vào snapshot rồi gửi AI và đưa vào
   evaluator. Snapshot lưu DB vẫn chỉ là dữ liệu người dùng nhập.

### ai-service

5. `semanticRole` được dùng trước khi đoán theo id (các bộ `*_KEYS` trong `tax_calculator.py`).
6. `fillMode`: `user_input`/`computed` luôn lấy từ snapshot, LLM không được ghi đè hay bịa khi snapshot trống;
   `legal_basis` điền từ citations; prompt chỉ giao cho LLM các field `ai_narrative`. Field không khai báo giữ hành vi cũ.

### FE

7. `SchemaField`: thêm các khóa trên + `type: 'select'`; `toSchemaFields` đọc chúng.
8. Form người dùng (`SchemaForm`) chỉ hiện field `user_input`; `select` hiện danh sách; kiểm tra `min`/`max`/`options`.
9. Màn admin tạo template: mỗi field chọn `fillMode`, `semanticRole`; nhập `formula` (khi computed), `options` (khi
   select), `min`/`max` (khi money/year). `toFieldId` lấy mã `[A1]` làm id.

## PR2 — `legal_metadata` trên `TemplateVersion` (có migration)

Nhánh `feature/template-legal-metadata` (từ nhánh PR1).

```json
{
  "purpose": "Tờ khai quyết toán thuế TNDN năm, áp dụng cho doanh nghiệp kê khai theo phương pháp khấu trừ...",
  "topics": ["quyết toán thuế TNDN", "thuế suất TNDN", "chi phí được trừ"],
  "anchorDocuments": ["80/2021/TT-BTC"],
  "expertReviewTriggers": [
    { "when": "c3a > 0", "message": "Có chuyển lỗ: nên để chuyên gia rà soát." },
    { "when": "co_giao_dich_lien_ket == 'Có'", "message": "Có giao dịch liên kết." }
  ]
}
```

1. Migration: `workspace.template_version.legal_metadata jsonb not null default '{}'`.
2. Domain: `TemplateVersion.LegalMetadata`, kiểm tra khi lưu draft (purpose ≤ 4000 ký tự, topics/anchorDocuments là
   mảng chuỗi ngắn, `when` là phép so sánh `biểu_thức op biểu_thức` với `> >= < <= == !=`, chuỗi chỉ dùng với
   `== !=`, id phải có trong field_schema).
3. API admin: `SaveTemplateDraftRequest.legalMetadata`, trả lại trong `GET /admin/templates/{id}`.
4. `GenerateDraft`: trigger đúng → issue `EXPERT_REVIEW_RECOMMENDED` (Warning, `READY_WITH_WARNINGS`); gửi
   `template_context` (`name`, `description`, `taxYear`, `purpose`, `topics`, `anchorDocuments`) sang ai-service.
5. ai-service: `GenerateDraftRequest.template_context` (tùy chọn); ghép `topics` vào câu truy vấn; ưu tiên hit có
   `document_number` thuộc `anchorDocuments` (vẫn qua lọc APPROVED + hiệu lực); đưa `name/description/purpose` vào
   prompt như ngữ cảnh do admin khai báo.
6. FE admin: khối "Ngữ cảnh pháp lý" (mục đích, chủ đề, văn bản gốc, điều kiện cần chuyên gia).

## Trạng thái (2026-12-02)

- PR1 xong trên `feature/template-field-roles`; PR2 xong trên `feature/template-legal-metadata` (migration
  `TemplateLegalMetadata`). Chưa push, chưa chạy 76 integration test.
- Khác plan: `min`/`max` backend nhận cho mọi kiểu (form admin chỉ hiện cho money/year); id field từ mã chỉ lấy mã bắt
  đầu bằng chữ (`[A1]` → `a1`, `[01] ...` giữ tên vì công thức đọc số đầu là hằng số); snapshot chỉ được kiểm tra khi
  tài liệu đã ghim version (app luôn ghim).

## Kiểm tra

- `dotnet csharpier format .`, `dotnet build Caps.sln -warnaserror`, `dotnet test Caps.sln` (BE).
- `npm run build`, `npm run lint`, `npm test` (FE).
- `python -m pytest tests -q` (ai-service).

## Rủi ro

- Contract workflow → ai-service đổi ở PR2: phải deploy hai bên cùng lúc (khóa mới đều tùy chọn nên bên cũ bỏ qua).
- Template v1 đang dùng không có khóa mới: hành vi giữ nguyên cho tới khi admin publish v2.
- Id field đổi theo `toFieldId` mới chỉ áp dụng cho version tạo sau; tài liệu cũ vẫn trỏ version cũ.
