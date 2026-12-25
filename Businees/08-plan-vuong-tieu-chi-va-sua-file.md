# 08 – Plan cho Vương: tiêu chí đầu ra 4 mẫu và cách chuyên gia sửa file của khách

- Lập ngày **17/12/2026**, đối chiếu code nhánh `feature/review-checklist` (commit `f214cd41`).
- Người giao: Trí. Người làm: Vương. Mọi chỗ ghi **[Cần Trí duyệt]** thì hỏi Trí trước khi code.
- Nhãn dùng như [file 07](07-flow5-booking-handoff.md): **[Luật]** đã đọc nguyên văn, **[Code]** đã đọc trong code, **[Đề xuất]** nhóm tự đặt, **[Cần xác nhận]** chưa đủ căn cứ, không nói trước hội đồng như sự thật.
- Đề tài là luật, hội đồng yêu cầu đúng tuyệt đối. Mỗi dòng tiêu chí phải có căn cứ **trích nguyên văn**. Không tìm được căn cứ thì ghi rõ là đề xuất của nền tảng.

## 0. Đọc trước (30 phút)

| File | Đọc phần |
|---|---|
| [07-flow5-booking-handoff.md](07-flow5-booking-handoff.md) | Mục 5 (chuyên gia làm gì), 6 (tiêu chí 03/TNDN và cách chấm), 9 bước 2 |
| [Xac-nhan-4-mau-thue-TNDN-v11.docx](Xac-nhan-4-mau-thue-TNDN-v11.docx) | Cả file: 4 mẫu, giấy tờ kèm theo từng mẫu, căn cứ, link văn bản |
| `BE/workflow/Domain/Review/ReviewChecklist.cs`, `ReviewDossier.cs` | Danh mục giấy tờ theo loại văn bản + năm, bản đã công bố không sửa được, hồ sơ giữ `ChecklistId` |
| `FE/src/features/review-case/components/ExpertLiveCase.tsx`, `FilePreview.tsx` | Màn hình chuyên gia làm việc, xem file trong trang |

**4 mẫu của MVP** (kỳ tính thuế 2026, Thông tư 89/2026): `03/TNDN` tờ khai quyết toán, `03-2/TNDN` chuyển lỗ, `03-5/TNDN` chuyển nhượng bất động sản, `03-8/TNDN` phân bổ thuế cho cơ sở sản xuất.

---

## Việc 1 – Tiêu chí đầu ra cho 4 mẫu

### 1.1 Hiện trạng **[Code]**

- Chuyên gia bàn giao chỉ cần tick 3 ô T1–T3 (`ATTESTED_TASKS` trong `ExpertLiveCase.tsx`), cộng tóm tắt và căn cứ. Không có bảng tiêu chí theo mẫu.
- Bảng `review.review_task` (mã, trạng thái, ghi chú; `ReviewTask.cs`) **đã có, chưa ai dùng**. Dùng nó để lưu kết quả chấm từng dòng của một hồ sơ, không cần bảng mới.
- `ChecklistItem.Code` đã ghi chú "review criteria refer to": tiêu chí sẽ trỏ tới mã giấy tờ trong danh mục.
- Mới có tiêu chí cho 03/TNDN (file 07 mục 6.1, Q01–Q11). File 07 mục 6.2 là "Công văn giải trình", **không còn thuộc 4 mẫu**: bỏ khỏi phạm vi.

### 1.2 Cách đọc bảng

- **Chỉ tiêu, công thức:** chép từ mẫu in trong Thông tư 89/2026, cụ thể là các file mẫu nhóm đang dùng làm template: 03/TNDN trang 270–273, 03-2 trang 274, 03-5 trang 286, 03-8 trang 289–290. Công thức in trên mẫu là một phần của Thông tư, nên dòng nào chỉ dựa vào công thức đó thì ghi căn cứ là "mẫu in".
- **Đối chiếu với:** tên giấy tờ trong file docx xác nhận 4 mẫu. Khi nhập lên trang admin, đổi thành mã giấy tờ.
- **Căn cứ:**
  - Dòng có số điều đã nằm trong file 07 mục 6.1 hoặc trong file docx (có trích nguyên văn ở đó).
  - Dòng ghi **[Cần xác nhận]** chưa có căn cứ đọc được.
  - Dòng ghi **[Đề xuất]** là phép kiểm nhóm tự thêm, mẫu không in sẵn.

### 1.3 Khối chung (cả 4 mẫu)

| Mã | Tiêu chí | Cách kiểm | Chỉ tiêu | Đối chiếu với | Căn cứ |
|---|---|---|---|---|---|
| C01 | Đúng người nộp thuế, mã số thuế, kỳ tính thuế | Tờ khai và mọi phụ lục cùng tên, cùng mã số thuế, cùng kỳ | 03: `[01]` `[06]` `[07]`; phụ lục: `[01]` `[02]` `[03]` | Báo cáo tài chính năm | Luật TNDN Đ5 (file 07 Q01) |
| C02 | Đúng mẫu theo kỳ | Dòng đầu mẫu ghi "Kèm theo Thông tư số 89/2026/TT-BTC" | Đầu mẫu | – | TT 89/2026 Đ100.1; ghi chú 3 mẫu 03/TNDN lấy ví dụ kỳ 2026 (mục 1.8a). **[Cần xác nhận]**: câu 4 gửi thầy |
| C03 | Mọi công thức in trên mẫu đúng | Tính lại từng công thức ở bảng của từng mẫu dưới đây | Xem từng mẫu | – | Mẫu in |
| C04 | Số trên phụ lục chuyển sang tờ khai khớp | 03-2 `[04]` → C3a, D2b; 03-2 `[05]` → D2a, C3b; 03-5 `[12]` → B15; 03-8 `[06]` → G1; 03-8 `[07]` → G2 | Như cột trước | Các phụ lục cùng bộ | Ghi chú in cuối mỗi phụ lục. "Tổng hợp vào" hiểu là C3a + D2b = `[04]`, D2a + C3b = `[05]`: **[Cần xác nhận]** |
| C05 | Ký đúng | Có người nộp thuế hoặc đại diện hợp pháp ký. Có đại lý thuế thì đủ `[08]`–`[10]` và số chứng chỉ của người thực hiện | Phần ký; 03: `[08]`–`[10]` | – | Mẫu in |
| C06 | Trả lời đủ câu hỏi khách ghi khi đặt | – | – | Phiếu đặt | Hợp đồng |

### 1.4 Mẫu 03/TNDN – tờ khai quyết toán

**Công thức in trên mẫu (kiểm ở C03):**
- B1 = B2 + B3 + B4 + B5 + B6 + B7
- B8 = B9 + B10 + B11 + B12
- B13 = A1 + B1 − B8
- C1 = B14
- C3 = C3a + C3b
- C4 = C1 − C2 − C3
- C6 = C4 − C5 = C7 + C8
- C9 = C7 × C7a + C8 × C8a
- C10 = C11 + C12 + C13
- C17 = C9 − C10 − C14 − C15 − C16
- D1 = B15
- D2 = D2a + D2b
- D3 = D1 − D2
- D5 = D3 − D4
- D8 = D6 − D7
- E = E1 + E2 + E5
- E2 = E3 + E4
- G = G1 + … + G5
- H1 = E1 + E5 − G2
- H2 = E3 − G4
- H3 = E4 − G5
- I = E − G = I1 + I2
- I1 = E1 + E5 − G1 − G2
- I2 = E2 − G3 − G4 − G5

**Lỗi trên mẫu cần báo thầy:** ghi chú 3 của mẫu nhắc "Chỉ tiêu D11", nhưng phần D chỉ có tới D8. Đã xem bản ký trang 271–273: **lỗi nằm trong chính Thông tư**, file mẫu của nhóm chép đúng.

| Mã | Tiêu chí | Cách kiểm | Chỉ tiêu | Đối chiếu với | Căn cứ |
|---|---|---|---|---|---|
| Q03 | Lợi nhuận kế toán, doanh thu khớp sổ sách | A1 bằng lợi nhuận kế toán trước thuế trên báo cáo tài chính; doanh thu điều chỉnh có lý do | A1, B2, B9 | Báo cáo tài chính năm, báo cáo kiểm toán, sổ doanh thu | Luật TNDN Đ8; NĐ 320 Đ8 |
| Q04 | Chi phí được trừ đủ điều kiện | Khoản thiếu hóa đơn, hoặc từ 5 triệu đồng mà trả tiền mặt, phải nằm trong B4 | B4 | Sổ chi phí, hóa đơn, chứng từ thanh toán | Luật TNDN Đ9.1; NĐ 320 Đ9.1 |
| Q05 | Đã loại các khoản không được trừ | Các khoản thuộc NĐ 320 Đ10 (phạt hành chính…) có trong B4 | B4 | Sổ chi phí | Luật TNDN Đ9.2; NĐ 320 Đ10 |
| Q06 | Miễn thuế, ưu đãi đủ điều kiện | Có ghi "Loại thu nhập miễn thuế"; ưu đãi có điều kiện kèm theo | C2, C10–C13, C14, C15 | Giấy tờ ưu đãi (nếu có) | Luật TNDN Đ4, Đ12–15, Đ18 |
| Q07 | Đúng thuế suất | C7a và C8a đúng mức theo doanh thu kỳ trước (file 07 Q07) | C7a, C8a, C9 | Báo cáo tài chính năm trước | Như file 07 Q07 |
| Q08 | Chuyển lỗ khớp phụ lục 03-2 | Xem C04 và mục 1.5 | C3a, C3b, D2a, D2b | 03-2/TNDN | NĐ 320 Đ7 |
| Q09 | Tạm nộp đủ | G2 khớp chứng từ nộp; tổng 4 quý không thấp hơn 80% số phải nộp theo quyết toán | G1–G5 | Chứng từ nộp thuế tạm nộp | NĐ 252 Đ24.3.a **[Luật]** (mục 1.10) |
| Q10 | Kịp hạn nộp | Chậm nhất ngày cuối cùng của tháng thứ 3 kể từ ngày kết thúc kỳ quyết toán | `[01]` | – | NĐ 252 Đ10.5.a; Luật 108 Đ12.8 giao Chính phủ quy định hạn **[Luật]** |
| Q11 | Thu nhập bất động sản tách riêng | B15 lấy từ 03-5 (C04); thuế bất động sản tính ở phần D, không trộn vào phần C | B15, D1–D8, E3 | 03-5/TNDN | Mẫu in |

### 1.5 Mẫu 03-2/TNDN – chuyển lỗ

Các cột in trên mẫu:

| Cột | Nội dung |
|---|---|
| (2) | Năm phát sinh lỗ |
| (3) | Số lỗ phát sinh |
| (4) | Số lỗ đã chuyển trong các kỳ tính thuế trước |
| (5) | Số lỗ được chuyển trong kỳ tính thuế này |
| (6) | Số lỗ còn được chuyển sang các kỳ sau |

Phần I là lỗ sản xuất kinh doanh, tổng ở `[04]`. Phần II là lỗ chuyển nhượng bất động sản, tổng ở `[05]`.

| Mã | Tiêu chí | Cách kiểm | Chỉ tiêu | Đối chiếu với | Căn cứ |
|---|---|---|---|---|---|
| L01 | Số lỗ từng năm đúng | Cột (3) bằng số lỗ trên tờ khai quyết toán của năm đó | Cột (3) | Tờ khai quyết toán từng năm lỗ | NĐ 320 Đ7.2 |
| L02 | Không quá 5 năm | Năm kỳ này − năm ở cột (2) ≤ 5; năm quá hạn thì cột (5) = 0 | Cột (2), (5) | – | NĐ 320 Đ7.2 |
| L03 | Chuyển liên tục, khớp năm trước | Cột (4) bằng tổng số đã chuyển trên các phụ lục 03-2 năm trước | Cột (4) | Phụ lục chuyển lỗ các năm trước | NĐ 320 Đ7.2 |
| L04 | Còn lại tính đúng | (6) = (3) − (4) − (5); (5) không lớn hơn (3) − (4) | Cột (4)–(6) | – | **[Đề xuất]**: mẫu không in công thức này |
| L05 | Theo kết luận kiểm tra, thanh tra | Có kết luận thì cột (3) theo số trong kết luận | Cột (3) | Kết luận kiểm tra, thanh tra | NĐ 320 Đ7.2.b1 |
| L06 | Đúng phần, bù trừ đúng | Lỗ sản xuất kinh doanh ở phần I, lỗ bất động sản ở phần II. Lỗ bất động sản **không** bù vào thu nhập đang được ưu đãi | Phần I, II; C3b, D2b | Tờ khai các năm lỗ | NĐ 320 Đ6.2, Đ6.3 **[Luật]**. Phần còn lại **[Cần xác nhận]**: mẫu có C3b, D2b (bù trừ hai chiều), nhưng NĐ 320 Đ16.2 có thể chỉ cho trừ lỗ bất động sản; xem mục 1.10 |

### 1.6 Mẫu 03-5/TNDN – chuyển nhượng bất động sản

| Mã | Tiêu chí | Cách kiểm | Chỉ tiêu | Đối chiếu với | Căn cứ |
|---|---|---|---|---|---|
| B01 | Chỉ bất động sản đã bàn giao trong kỳ | Mỗi khoản có biên bản bàn giao đề ngày trong kỳ | Cả mẫu | Biên bản bàn giao | Dòng đầu mẫu; NĐ 320 Đ17.1.b |
| B02 | Doanh thu đúng | `[04]` theo giá thực tế trên hợp đồng, khớp hóa đơn; giá đất trên hợp đồng thấp hơn bảng giá đất của tỉnh lúc ký thì tính theo bảng giá | `[04]` | Hợp đồng chuyển nhượng, hóa đơn, bảng giá đất | NĐ 320 Đ17.1.a **[Luật]** |
| B03 | Tổng chi phí đúng | `[05]` = `[06]` + … + `[11]` | `[05]`–`[11]` | – | **[Đề xuất]**: mẫu chỉ liệt kê các dòng con |
| B04 | Giá vốn đất có chứng từ | `[06]` khớp chứng từ tiền sử dụng đất, tiền thuê đất, hoặc hợp đồng nhận quyền sử dụng đất | `[06]` | Chứng từ giá vốn đất | NĐ 320 Đ17.2.a1, a2 |
| B05 | Đền bù có hồ sơ | `[07]`, `[08]` khớp hồ sơ bồi thường; khoản doanh nghiệp tự ứng trước phải theo phương án đã được cơ quan có thẩm quyền phê duyệt | `[07]`, `[08]` | Hồ sơ bồi thường, hỗ trợ, tái định cư | NĐ 320 Đ17.2.b **[Luật]** |
| B06 | San lấp, hạ tầng có chứng từ | `[09]`, `[10]` khớp hóa đơn | `[09]`, `[10]` | Hóa đơn san lấp, xây dựng hạ tầng | NĐ 320 Đ17.2.d, đ |
| B07 | Thu nhập tính đúng | `[12]` = `[04]` − `[05]` | `[12]` | – | Mẫu in |
| B08 | Nhà ở xã hội đủ điều kiện ưu đãi | Có `[13]` thì là dự án đầu tư xây dựng nhà ở xã hội để bán, cho thuê, cho thuê mua; thuế suất ưu đãi 10%; khớp D7 trên 03/TNDN | `[13]`, D7 | Giấy tờ dự án nhà ở xã hội: **[Cần xác nhận]** loại giấy tờ | NĐ 320 Đ18.2.s, Đ19.2.b **[Luật]** |
| B09 | Thuế suất bất động sản | D6 tính theo 20%; không dùng mức 15%, 17% cho thu nhập bất động sản (trừ nhà ở xã hội, B08) | D6 | – | NĐ 320 Đ16.4 **[Luật]**; điều khoản loại trừ mức 15%, 17%: **[Cần xác nhận]** số điều (mục 1.10) |

### 1.7 Mẫu 03-8/TNDN – phân bổ thuế

Ô `[04]` là tổng thuế phải phân bổ, `[05]` là tổng chi phí được phân bổ.

Các cột in trên mẫu:

| Cột | Nội dung |
|---|---|
| (3) | Mã số thuế hoặc mã địa điểm |
| (4), (5) | Xã, tỉnh |
| (6) | Cơ quan thuế quản lý |
| (7) | Chi phí của cơ sở sản xuất |
| (8) = (7) / `[05]` | Tỷ lệ phân bổ |
| (9) = (8) × `[04]` | Thuế phải nộp phân bổ |
| (10) | Nộp thừa kỳ trước, tổng ở `[06]` |
| (11) | Đã tạm nộp, tổng ở `[07]` |
| (12) = (9) − (11) | |
| (13) = (9) − (10) − (11) | |

| Mã | Tiêu chí | Cách kiểm | Chỉ tiêu | Đối chiếu với | Căn cứ |
|---|---|---|---|---|---|
| P01 | Đúng trường hợp phải phân bổ | Cơ sở khác tỉnh là cơ sở sản xuất (kể cả gia công, lắp ráp, điện mặt trời mái nhà). **Không** phân bổ cho cơ sở có thu nhập được ưu đãi, khi người nộp thuế là doanh nghiệp siêu nhỏ, hoặc cơ sở đang đầu tư, chưa sản xuất | Dòng 2 | Danh sách cơ sở sản xuất | NĐ 252 Đ15.2.b.b3; TT 89 Đ21.2.c, Đ21.4.b.3 **[Luật]** |
| P02 | Danh sách cơ sở khớp đăng ký | Cột (3)–(6) khớp giấy đăng ký hoạt động | Cột (3)–(6) | Giấy đăng ký hoạt động | TT 89 Đ21.2.c; Luật 108 Đ10.2 |
| P03 | Chi phí từng cơ sở đúng | Cột (7) là chi phí thực tế phát sinh trong kỳ của từng cơ sở; `[05]` là tổng chi phí, **không gồm** chi phí của hoạt động ưu đãi. Cơ sở không tách được chi phí hoạt động khác thì lấy toàn bộ chi phí của cơ sở | Cột (7), `[05]` | Bảng chi phí thực tế từng cơ sở | TT 89 Đ21.4.b.3 **[Luật]** |
| P04 | Công thức đúng | (8), (9), (12), (13) đúng công thức in; tổng (9) = `[04]` | Cột (8)–(13) | – | Mẫu in; "tổng (9) = `[04]`" là **[Đề xuất]** |
| P05 | `[04]` đúng số được phân bổ | `[04]` là thuế phải nộp của hoạt động sản xuất, kinh doanh, không gồm phần ưu đãi và không gồm bất động sản. Trên 03/TNDN đó là phần sản xuất kinh doanh (E1) trừ thuế của hoạt động ưu đãi khai riêng | `[04]`, E1 | 03/TNDN | TT 89 Đ21.4.b.3 **[Luật]**. Ghép vào E1 là cách hiểu của nhóm **[Cần xác nhận]** |
| P06 | Tạm nộp từng tỉnh đúng | Cột (11) khớp chứng từ từng tỉnh; `[07]` → G2 (C04) | Cột (11), `[07]` | Chứng từ tạm nộp từng tỉnh | TT 89 Đ21.4.c.3.2; ghi chú mẫu |
| P07 | Nộp thừa chuyển sang đúng | Cột (10) khớp số nộp thừa kỳ trước; `[06]` → G1 | Cột (10), `[06]` | Chứng từ, thông báo nộp thừa | Ghi chú 3 và 5 của mẫu |

**Ngoài phạm vi MVP (khuyên):** dòng 3, nhà máy thủy điện nằm trên nhiều tỉnh. Theo ghi chú 7 của mẫu, trường hợp này phải khai thêm Phụ lục 03-8B/TNDN, mà 03-8B không thuộc 4 mẫu. **Trí quyết.**

### 1.8 Việc của Vương với các bảng trên

1. Thông tư 89/2026 và 4 mẫu đã đối chiếu xong (mục 1.8a). Không cần làm lại.
2. Với mọi dòng có số điều, chép nguyên văn vào cột "Trích nguyên văn": phần đã đối chiếu lấy từ mục 1.8a; phần còn lại theo V1–V4.
3. Tìm căn cứ cho các dòng **[Cần xác nhận]**. Không tìm được thì giữ nhãn, rồi đưa vào danh sách hỏi thầy.
4. Gộp vào file 07 mục 6, thay mục 6.1 và 6.2 cũ.
5. **Chưa code** phần dữ liệu tiêu chí cho tới khi Trí duyệt bảng.

**Để sau:** với bản nháp AI, hệ thống đã biết số từng chỉ tiêu, nên tự tính được các công thức ở C03, B07, P04. Chuyên gia khi đó chỉ chấm phần cần đối chiếu giấy tờ.

### 1.8a Đối chiếu văn bản (17/12/2026)

Đã đọc thẳng văn bản, không qua bài tóm tắt. Vương **không cần đọc lại** các dòng "Đã khớp", chỉ chép phần trích này sang cột "Trích nguyên văn".

**Nguồn đã đọc**

| Văn bản | Bản đã đọc | Ghi chú |
|---|---|---|
| Luật Quản lý thuế 108/2025/QH15 | Bản Công báo số 38, ngày 22/01/2026 (PDF có chữ ký số, link trong file docx) | Đọc toàn văn |
| NĐ 320/2025/NĐ-CP | [Cổng Pháp luật quốc gia](https://phapluat.gov.vn/legal-documents/186493?tabName=noidung) | Hiệu lực 15/12/2025, áp dụng từ kỳ tính thuế 2025. Trang ghi **"Hết hiệu lực một phần"**: Vương kiểm điều nào đã bị thay, ít nhất là NĐ 141/2026 |
| NĐ 252/2026/NĐ-CP | [LawPlayer](https://lawplayer.com/vn/act/vn-congbao-469958), trang ghi nguồn vbpl.vn và Công báo | Ban hành 30/06/2026, hiệu lực 01/07/2026 (Đ74.1). Thay cho nguồn "trang đăng lại" trong file docx |
| Thông tư 89/2026/TT-BTC | [Bản ký trên datafiles.chinhphu.vn](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/7/89-btc.signed.pdf), 17,3 MB, xem trực tiếp từng trang | Bản quét, không chép chữ ra được; xem chi tiết ở bảng Thông tư 89 bên dưới |

**Luật Quản lý thuế 108/2025**

| Điều | Trích nguyên văn | Dùng cho | Kết quả |
|---|---|---|---|
| Đ10.2 | "Doanh nghiệp, hợp tác xã, liên hiệp hợp tác xã, tổ hợp tác, đơn vị phụ thuộc, tổ chức khác, hộ kinh doanh, cá nhân kinh doanh thực hiện đăng ký thuế cùng với việc đăng ký doanh nghiệp, […] đăng ký hoạt động, kinh doanh theo cơ chế một cửa liên thông." | P02 | Đã khớp |
| Đ12.1 | "Người nộp thuế phải khai chính xác, trung thực, đầy đủ các nội dung trong hồ sơ khai thuế, khoản thu khác đối với từng loại thuế, khoản thu khác và tự tính số tiền thuế, khoản thu khác phải nộp, […]" | C01, C03 | Đã khớp |
| Đ12.8 | "Chính phủ quy định chi tiết […] kỳ tính thuế; thời hạn nộp hồ sơ khai thuế, khoản thu khác, trừ trường hợp quy định tại khoản 9 Điều này; […]" | Q10 | Luật giao Chính phủ quy định hạn, xem NĐ 252 Đ10.5.a |
| Đ37.2.d, đ, e, g | d) "Tuân thủ chế độ kế toán, thống kê, sử dụng hóa đơn, chứng từ theo quy định;" đ) "Ghi chép, ghi nhận chính xác, trung thực, đầy đủ những hoạt động phát sinh nghĩa vụ thuế, khấu trừ thuế và giao dịch phải kê khai thông tin về thuế;" e) "Lập và giao hóa đơn, chứng từ cho người mua theo đúng số lượng, chủng loại, giá trị thực thanh toán […]" g) "Cung cấp chính xác, đầy đủ, kịp thời thông tin, tài liệu liên quan đến việc xác định nghĩa vụ thuế dưới dạng văn bản giấy hoặc điện tử; […]" | Giấy tờ đối chiếu (file docx) | Đã khớp |

**NĐ 252/2026**

| Điều | Trích nguyên văn | Dùng cho | Kết quả |
|---|---|---|---|
| Đ10.5.a | "Chậm nhất là ngày cuối cùng của tháng thứ 03 kể từ ngày kết thúc kỳ quyết toán thuế;" (Đ9.2.đ.1: "Kỳ quyết toán thuế được xác định theo kỳ kế toán năm theo quy định của pháp luật về kế toán") | Q10 | Đã khớp |
| Đ15.2.b.b3 | "Đơn vị phụ thuộc, địa điểm kinh doanh là cơ sở sản xuất (bao gồm cả cơ sở gia công, lắp ráp và cơ sở sản xuất điện mặt trời mái nhà), trừ đơn vị phụ thuộc, địa điểm kinh doanh có thu nhập được hưởng ưu đãi thuế thu nhập doanh nghiệp và đơn vị phụ thuộc, địa điểm kinh doanh của người nộp thuế là doanh nghiệp siêu nhỏ" | P01 | Đã khớp; thêm hai trường hợp loại trừ vào P01 |
| Đ24.3.a | "Người nộp thuế phải tự xác định số thuế, khoản thu khác tạm nộp hằng quý nhưng tổng số thuế, khoản thu khác đã tạm nộp của 04 quý không được thấp hơn 80% số thuế, khoản thu khác phải nộp theo quyết toán năm của người nộp thuế tự kê khai;" | Q09 | Đã khớp |

**NĐ 320/2025**

| Điều | Trích nguyên văn | Dùng cho | Kết quả |
|---|---|---|---|
| Đ6.2 | "Trường hợp doanh nghiệp có hoạt động sản xuất, kinh doanh bị lỗ thì được bù trừ số lỗ vào thu nhập chịu thuế của các hoạt động sản xuất, kinh doanh có thu nhập do doanh nghiệp tự lựa chọn" (áp dụng trừ khoản 3, 4) | L06 | Đã khớp |
| Đ6.3 | "Trường hợp doanh nghiệp có hoạt động chuyển nhượng bất động sản, chuyển nhượng dự án đầu tư […] bị lỗ thì không bù trừ với thu nhập chịu thuế của hoạt động sản xuất, kinh doanh đang được hưởng ưu đãi thuế có thu nhập." | L06 | Đã khớp |
| Đ7.2 | "Doanh nghiệp sau khi quyết toán thuế mà bị lỗ thì chuyển toàn bộ và liên tục số lỗ vào thu nhập chịu thuế những năm tiếp theo. Thời gian chuyển lỗ tính liên tục không quá 05 năm, kể từ năm tiếp theo năm phát sinh lỗ." | L01–L03 | Đã khớp |
| Đ7.2.b1, b2 | b1: số lỗ do kiểm tra, thanh tra xác định khác thì "số lỗ được chuyển xác định theo kết luận của cơ quan kiểm tra, thanh tra". b2: lỗ quá 5 năm "thì sẽ không được chuyển vào thu nhập của các năm tiếp theo." | L02, L05 | Đã khớp |
| Đ8.1 | "Doanh thu để tính thu nhập chịu thuế là toàn bộ tiền bán hàng, tiền gia công, tiền cung ứng dịch vụ kể cả trợ giá, phụ thu, phụ trội mà doanh nghiệp được hưởng, không phân biệt đã thu được tiền hay chưa thu được tiền." | Q03 | Đã khớp |
| Đ9.1.a, b, c, c1 | a) "Khoản chi thực tế phát sinh liên quan đến hoạt động sản xuất, kinh doanh của doanh nghiệp" b) "Khoản chi có đủ hóa đơn, chứng từ theo quy định của pháp luật." c) "Khoản chi có chứng từ thanh toán không dùng tiền mặt đối với trường hợp mua hàng hóa, dịch vụ và các khoản thanh toán khác từng lần có giá trị từ 05 triệu đồng trở lên." c1) mua của một người bán dưới 5 triệu "nhưng mua nhiều lần trong cùng một ngày có tổng giá trị từ 05 triệu đồng trở lên" thì cũng phải có chứng từ không dùng tiền mặt | Q04 | Đã khớp. Đ24.1.b: quy định ở điểm c áp dụng từ ngày nghị định có hiệu lực (15/12/2025) |
| Đ10 | Tên điều: "Các khoản chi không được trừ khi xác định thu nhập chịu thuế". Khoản 1: chi không đủ điều kiện Đ9.1. Khoản 2: "Các khoản tiền phạt về vi phạm hành chính […] vi phạm pháp luật về thuế bao gồm cả tiền chậm nộp thuế […]". Khoản 3: chi được bù bằng nguồn khác. Khoản 4: phần chi vượt mức. Khoản 5: trích lập dự phòng sai quy định | Q05 | Đã khớp |
| Đ17.1.a, b | a) "Doanh thu từ hoạt động chuyển nhượng bất động sản được xác định theo giá thực tế chuyển nhượng bất động sản theo hợp đồng chuyển nhượng" (giá đất thấp hơn bảng giá đất thì theo bảng giá). b) "Thời điểm xác định doanh thu tính thuế là thời điểm bên bán bàn giao bất động sản cho bên mua, không phụ thuộc việc bên mua đã đăng ký quyền sở hữu tài sản, quyền sử dụng đất […]" | B01, B02 | Đã khớp |
| Đ17.2.a1, a2, b, d, đ | a1) đất Nhà nước giao, cho thuê: giá vốn là tiền sử dụng đất, tiền thuê đất đã nộp. a2) đất nhận của người khác: "căn cứ vào hợp đồng và chứng từ trả tiền hợp pháp", không có thì theo bảng giá đất. b) "Chi phí bồi thường, hỗ trợ, tái định cư do doanh nghiệp tự nguyện ứng trước theo phương án bồi thường tái định cư đã được cơ quan nhà nước có thẩm quyền phê duyệt […]" d) "Chi phí cải tạo đất, san lấp mặt bằng;" đ) "Chi phí đầu tư xây dựng kết cấu hạ tầng như đường giao thông, điện, cấp nước, thoát nước, bưu chính viễn thông;" | B04–B06 | Đã khớp |
| Đ16.4 | "Thuế suất thuế thu nhập doanh nghiệp đối với hoạt động chuyển nhượng bất động sản là 20%." | B09 | Đã khớp |
| Đ18.2.s; Đ19.2.b | s) "Đầu tư xây dựng nhà ở xã hội để bán, cho thuê, cho thuê mua đối với các đối tượng quy định tại Luật Nhà ở;" Đ19.2.b: "Áp dụng thuế suất 10% trong suốt thời gian hoạt động" cho thu nhập thuộc các điểm i, r, s khoản 2 Điều 18 | B08 | Đã khớp |

**Thông tư 89/2026/TT-BTC** (bản ký trên datafiles.chinhphu.vn, 839 trang, bản quét)

Đã xem trực tiếp trang 44, 46, 199, 271–274, 286, 289–290. Riêng Đ21.3.c, d và Đ21.4.c.3.2 lấy từ bản chữ của cùng thông tư; bản chữ này khớp từng chữ với các trang 44 và 46 đã xem.

| Điều, trang | Trích nguyên văn | Dùng cho | Kết quả |
|---|---|---|---|
| Đ21.2.c (tr. 44) | "Trường hợp người nộp thuế hạch toán tập trung có đơn vị phụ thuộc, địa điểm kinh doanh tại tỉnh khác nơi có trụ sở chính thì thực hiện khai thuế, tính thuế và nộp hồ sơ khai thuế thu nhập doanh nghiệp cho cơ quan thuế quản lý trực tiếp và phân bổ số thuế phải nộp cho từng tỉnh nơi có hoạt động kinh doanh theo quy định tại khoản 4 Điều này. Trường hợp người nộp thuế là doanh nghiệp siêu nhỏ theo quy định của pháp luật về hỗ trợ doanh nghiệp nhỏ và vừa thì không phải phân bổ số thuế phải nộp;" | P01, P02 | Đã khớp |
| Đ21.3.c | "Số thuế thu nhập doanh nghiệp đã tạm nộp (bao gồm cả tạm phân bổ số thuế thu nhập doanh nghiệp cho địa bàn tỉnh nơi có đơn vị phụ thuộc, địa điểm kinh doanh, nơi có bất động sản chuyển nhượng khác với nơi người nộp thuế đóng trụ sở chính) được trừ với số phải nộp theo quyết toán thuế năm;" | Q09, P06 | Đã khớp |
| Đ21.3.d | Tạm nộp 1% trên tiền thu theo tiến độ mà "chưa bàn giao cơ sở hạ tầng, nhà và chưa tính vào doanh thu tính thuế thu nhập doanh nghiệp trong năm thì người nộp thuế không tổng hợp vào hồ sơ khai quyết toán thuế thu nhập doanh nghiệp năm mà tổng hợp vào hồ sơ khai quyết toán thuế thu nhập doanh nghiệp khi bàn giao bất động sản đối với từng phần hoặc toàn bộ dự án." | B01, Q11 (E4, G5, H3) | Đã khớp |
| Đ21.4.b.3 (tr. 46) | "Số thuế thu nhập doanh nghiệp phải nộp tại từng tỉnh nơi có cơ sở sản xuất bằng (=) số thuế thu nhập doanh nghiệp phải nộp của hoạt động sản xuất, kinh doanh nhân (x) với tỷ lệ (%) chi phí của từng cơ sở sản xuất trên tổng chi phí của người nộp thuế (không bao gồm chi phí của hoạt động được hưởng ưu đãi thuế thu nhập doanh nghiệp). Chi phí để xác định tỷ lệ phân bổ là chi phí thực tế phát sinh của kỳ tính thuế." Cơ sở có cả hoạt động khác mà không tách được chi phí thì dùng "toàn bộ chi phí thực tế phát sinh của đơn vị phụ thuộc, địa điểm kinh doanh trong kỳ tính thuế". "Số thuế thu nhập doanh nghiệp phải nộp của hoạt động sản xuất, kinh doanh không bao gồm số thuế thu nhập doanh nghiệp phải nộp cho hoạt động được hưởng ưu đãi […]". Cơ sở đang đầu tư, chưa sản xuất thì chưa phân bổ | P03, P04, P05 | Đã khớp. Trả lời P05: số được phân bổ là thuế của **hoạt động sản xuất, kinh doanh**, không gồm phần ưu đãi và không gồm bất động sản (bất động sản phân bổ riêng theo b.2: doanh thu × 1%) |
| Đ21.4.c.3.2 | Khai quyết toán chung tại trụ sở chính và nộp số phân bổ cho từng tỉnh. "Trường hợp số thuế đã tạm nộp theo quý nhỏ hơn số thuế phải nộp phân bổ cho từng tỉnh theo quyết toán thuế thì người nộp thuế phải nộp số thuế còn thiếu cho từng tỉnh. Trường hợp số thuế đã tạm nộp theo quý lớn hơn số thuế phân bổ cho từng tỉnh thì được xác định là số thuế nộp thừa […]" | P06, P07 | Đã khớp |
| Đ100.1 (tr. 199) | "Đối với các hồ sơ khai thuế có kỳ tính thuế trước ngày 01 tháng 7 năm 2026, người nộp thuế thực hiện theo mẫu biểu áp dụng trước thời điểm Thông tư này có hiệu lực." | C02 | Đã khớp. Câu chữ vẫn không nói rõ kỳ năm 2026 (01/01–31/12/2026) theo mẫu nào. Nhưng **ghi chú 3 của chính mẫu 03/TNDN mới** lấy ví dụ "kỳ tính thuế từ 01/01/2026 đến 31/12/2026", nghĩa là mẫu mới tính tới kỳ 2026. Vẫn hỏi thầy (câu 4) |
| Mẫu 03/TNDN (tr. 270–273) | Mọi mã chỉ tiêu và công thức ở mục 1.4 khớp bản ký. Phần D chỉ có D, D1 tới D8. Ghi chú 3: "Chỉ tiêu D11, G2, G4, G5: NNT kê khai số thuế TNDN đã tạm nộp vào NSNN tính đến thời hạn nộp hồ sơ khai quyết toán." | C03, Q09 | **Lỗi nằm trong chính Thông tư**: ghi chú nhắc D11, nhưng mẫu không có chỉ tiêu D11. Quyết định đính chính 2551/QĐ-BTC chỉ sửa Đ99.5, chưa sửa chỗ này. Khi chấm, bỏ qua D11 và ghi rõ lý do |
| Mẫu 03-2/TNDN (tr. 274) | Cột (2)–(6) và ghi chú "[04] … vào chỉ tiêu C3a và chỉ tiêu D2b", "[05] … vào chỉ tiêu D2a và chỉ tiêu C3b" khớp mục 1.5 | C04, L01–L06 | Đã khớp |
| Mẫu 03-5/TNDN (tr. 286) | `[04]`–`[13]`, công thức `[12]=[04]-[05]`, ghi chú "[12] được tổng hợp vào chỉ tiêu B15" khớp mục 1.6 | C04, B01–B08 | Đã khớp |
| Mẫu 03-8/TNDN (tr. 289–290) | `[04]` "Tổng số thuế TNDN phải nộp được phân bổ", `[05]` "Tổng chi phí được phân bổ"; công thức cột (8), (9), (12), (13); ghi chú 5, 6: "[06] … vào chỉ tiêu G1", "[07] … vào chỉ tiêu G2"; ghi chú 7: nhà máy thủy điện nhiều tỉnh khai thêm Phụ lục 03-8B/TNDN | C04, P03–P07 | Đã khớp. Nhận dòng thủy điện thì cần thêm mẫu 03-8B, ngoài 4 mẫu: thêm một lý do để **loại khỏi MVP** |

**Còn vướng, Vương xử lý tiếp**

| # | Vấn đề | Việc cần làm |
|---|---|---|
| V1 | ~~Thông tư 89/2026 chưa đọc được~~: **đã xong**, xem bảng Thông tư 89 ở trên | – |
| V2 | Q07 (miễn thuế khi doanh thu ≤ 1 tỷ, mức 15%, 17%): lượt đọc Luật 67/2025 chỉ ra bản tóm tắt, **không đọc được nguyên văn** từ Điều 4 trở đi. Bản đó không thấy mức miễn ≤ 1 tỷ. Trang luật còn ghi hai luật sửa đổi: Luật 33/2026/QH16 và 09/2026/QH16 | Đọc Luật 67/2025 bản Công báo, hai luật sửa đổi và NĐ 141/2026; xác định điều khoản đang có hiệu lực cho kỳ 2026. Tới lúc đó Q07 giữ **[Cần xác nhận]** |
| V3 | Mẫu cho bù trừ hai chiều (C3b: lỗ bất động sản bù lãi sản xuất kinh doanh; D2b: ngược lại). Bản tóm tắt NĐ 320 Đ16.2 thì nói thu nhập bất động sản chỉ trừ lỗ bất động sản chuyển sang | Đọc nguyên văn NĐ 320 Đ16.2 và luật sửa đổi. Nếu đúng là mâu thuẫn thì đưa vào danh sách hỏi thầy |
| V4 | Điều nào nói mức 15%, 17% không áp dụng cho thu nhập bất động sản: bản đọc được ghi "Điều 23 khoản 9a", lạ với cấu trúc nghị định (có thể là phần NĐ 141/2026 sửa) | Kiểm lại số điều trên bản hợp nhất |

### 1.9 Code **[Cần Trí duyệt: 1 migration]**

| Lớp | Việc |
|---|---|
| Lưu tiêu chí | **Khuyên:** thêm cột `criteria` (jsonb) vào `review.review_checklist`. Tiêu chí đi cùng danh mục giấy tờ: cùng loại văn bản, cùng năm, cùng phiên bản, cùng nút công bố trên trang admin sẵn có. Hồ sơ đã giữ `ChecklistId` nên biết đúng bộ tiêu chí lúc đặt mà không phải chép. **Cách không cần migration:** viết cứng trong `ReviewCriteria.cs`, nhưng luật đổi thì phải deploy lại |
| Domain | `CriterionItem(Code, Text, Basis, PaperCodes[], FieldCodes[])`; kiểm tra mã không trùng, giấy tờ trỏ tới phải có trong cùng danh mục |
| Bàn giao | `Deliver(...)` nhận `criteria[]` (mã, mức, ghi chú). Từ chối khi: thiếu dòng; VERIFIED mà còn `ISSUE` hoặc `CANNOT_CONFIRM`; `FIXED` không có bản sửa (xem Việc 2); ghi chú bắt buộc theo mức trống. Lưu vào `review_task` |
| API | `/deliver` nhận thêm `criteria[]`; chi tiết hồ sơ trả bảng tiêu chí và kết quả chấm |
| FE admin | `AdminReviewChecklistsPage.tsx`: thêm tab "Tiêu chí" cạnh danh sách giấy tờ |
| FE chuyên gia | `ExpertLiveCase.tsx`: bảng chấm thay 3 ô T1–T3. Hồ sơ cũ không có tiêu chí thì vẫn dùng T1–T3 |
| FE khách | `ReviewResultView.tsx`: hiện bảng chấm và câu đi kèm VERIFIED (file 07 mục 6.3) |
| Locale | vi và en |

**Test:**
- thiếu dòng → từ chối;
- VERIFIED còn lỗi → từ chối;
- `FIXED` mà không có dòng điều chỉnh → từ chối;
- đủ → qua;
- bản danh mục đã công bố không sửa được tiêu chí;
- hồ sơ cũ (không có tiêu chí) bàn giao như trước.

---

## Việc 2 – Chuyên gia sửa file của khách khi không được tải về

### 2.1 Hiện trạng **[Code]**

| Nguồn tài liệu | Chuyên gia xem | Chuyên gia sửa |
|---|---|---|
| Bản nháp AI (khách điền mẫu trong app) | Từng trường | Sửa, xóa từng trường ngay trong trang. Khách thấy so sánh cũ → mới, dấu * đỏ (`RevisedContentView`) |
| **File khách tự tải lên** (.docx, .pdf, .xlsx, ảnh) | Xem trong trang (`FilePreview`, `XlsxView`), chặn tải, lưu, in. Chỉ để răn đe: không chặn được chụp màn hình bằng điện thoại | **Chưa có cách.** T2 bị bỏ qua. Ô giải thích `live.expert.summaryHelp` (`reviewCase.json`) vẫn bảo chuyên gia "bật Track Changes trong Word rồi đính kèm tệp đã sửa". **Mâu thuẫn với quyết định không cho tải** |

Từ commit `f214cd41`, mọi yêu cầu **bắt buộc chọn loại văn bản**. File tải lên vì thế luôn gắn với một mẫu, và mẫu có danh sách chỉ tiêu (`TemplateVersion.FieldSchema`, lấy mã chỉ tiêu từ file mẫu in).

### 2.2 Cách đề xuất: bảng điều chỉnh theo chỉ tiêu **[Đề xuất]**

Chuyên gia **không sửa file**. Chuyên gia lập **bảng điều chỉnh**, mỗi dòng gồm:

| Cột | Ví dụ |
|---|---|
| Chỉ tiêu (chọn từ danh sách chỉ tiêu của mẫu, hoặc "Khác") | `[C4]` Chi phí không được trừ |
| Trên file của khách | 120.000.000 |
| Sửa thành | 135.500.000 |
| Tiêu chí liên quan | Q05 |
| Lý do, căn cứ | Phạt vi phạm hành chính 15.500.000 chưa loại (NĐ 320 Đ10) |

- "Khác": lỗi không nằm ở một chỉ tiêu, ví dụ sai mẫu hoặc thiếu chữ ký. Bắt buộc ghi vị trí (trang, ô) và mô tả.
- Với file của khách, "có bản sửa" ở mục 6.3 nghĩa là: **dòng tiêu chí `FIXED` phải có ít nhất một dòng điều chỉnh** trỏ tới nó.
- Khách nhận bảng này, sửa trong phần mềm khai thuế của mình (ví dụ HTKK), rồi tự nộp. Nền tảng không nộp thay (file docx đã ghi). Muốn chuyên gia xem lại bản đã sửa thì gửi yêu cầu mới, đúng câu `caseScope` đang hiện ở trang đặt.
- Chuyên gia vẫn được **đính kèm** file của chính mình, ví dụ bảng tính lại phân bổ. Đó là tải **lên**, không phải tải file của khách về.

**Vì sao chọn cách này:**
- Không cần tải về, không thêm package hay hạ tầng.
- Dùng lại danh sách chỉ tiêu của mẫu.
- Khớp với bảng tiêu chí ở Việc 1.
- Khách biết chính xác sửa ô nào, bao nhiêu, vì sao. Đó cũng là chứng cứ khi khiếu nại.

**Cách đã loại:**

| Cách | Lý do loại |
|---|---|
| Cho tải về, sửa bằng Word Track Changes | Trái quyết định không cho tải |
| Trình soạn Office trong trình duyệt (OnlyOffice, Collabora…) | Thêm hạ tầng và package, giấy phép phải kiểm tra **[Cần xác nhận]**; quá nặng cho MVP |
| Chuyên gia gõ lại cả file rồi tải lên | Tốn công, dễ sai thêm, file mới không còn là của khách |
| Bắt mọi khách dùng bản nháp AI | Mất khách đã có file từ phần mềm kế toán, HTKK |

**Để sau:** nhập file XML xuất từ HTKK vào các trường của mẫu. Khi đó file của khách thành bản nháp, chuyên gia sửa từng trường như bản nháp AI. Cần nghiên cứu định dạng XML trước **[Cần xác nhận]**.

### 2.3 Code (không cần migration nếu dùng cột sẵn có)

| Lớp | Việc |
|---|---|
| Lưu | Đọc `BE/workflow/Infrastructure/Persistence/CaseDocuments.cs` (bàn giao tạo phiên bản `EXPERT_REVIEWED`) và cột `review_case.revised_content` (jsonb). **Khuyên:** file tải lên lưu `{ "kind": "corrections", "rows": [...] }` vào cùng cột, không thêm cột. Nếu thấy không ổn thì hỏi Trí trước khi thêm migration |
| Domain | `CorrectionRow(FieldCode?, Location?, Before, After, CriterionCode, Reason)`. Kiểm tra: `FieldCode` có trong `FieldSchema` của phiên bản mẫu, hoặc "Khác" thì `Location` bắt buộc; giới hạn số dòng, độ dài |
| Bàn giao | `/deliver` nhận `corrections[]` khi nguồn là file tải lên. Bản nháp AI giữ cách cũ |
| FE chuyên gia | `ExpertLiveCase.tsx`: khi không có `sourceContent`, hiện bảng điều chỉnh cạnh `FilePreview`, ô chọn chỉ tiêu có tìm kiếm |
| FE khách | `ReviewResultView.tsx`: bảng "Chỉ tiêu – Trên file của bạn – Sửa thành – Lý do" |
| Copy | Sửa `live.expert.summaryHelp` (vi, en): bỏ câu Track Changes. Rà các chỗ khác còn nói "tệp đã sửa của chuyên gia" |

**Test:**
- chỉ tiêu không có trong mẫu → từ chối;
- "Khác" mà thiếu vị trí → từ chối;
- `FIXED` không có dòng điều chỉnh → từ chối;
- bản nháp AI bàn giao như cũ;
- khách thấy đủ bảng.

---

## 3. Thứ tự, phân việc

| # | Việc | Ai | Phụ thuộc |
|---|---|---|---|
| 1 | Kiểm và hoàn thiện bảng tiêu chí 4 mẫu (Việc 1.8) | Vương | – |
| 2 | Duyệt bảng; gom câu **[Cần xác nhận]** hỏi thầy | Trí | 1 |
| 3 | Chọn nơi lưu tiêu chí (migration hay viết cứng) | Trí | – |
| 4 | Bảng điều chỉnh (Việc 2.3) | Vương | Làm song song với 1 được; nối với tiêu chí ở bước 5 |
| 5 | Code tiêu chí (Việc 1.9) | Vương | 2, 3 |
| 6 | Cập nhật file 01–03 trong `Businees/` (BR, flow bước bàn giao) | Vương viết, Trí duyệt | 5 |

**Quy tắc khi code** (AGENTS.md):
- Nhánh mới từ `feature/review-checklist`.
- Hỏi trước khi thêm migration, package, sửa `BE/common`.
- Comment code tiếng Anh, giao diện cập nhật cả vi và en, giải thích đặt trong `HelpTip`.
- Xong là `dotnet csharpier format .`, `dotnet build Caps.sln -warnaserror`, `dotnet test Caps.sln`, `npm run lint`, `npm run build`, `npm test` đều sạch.
- Chạy thử một hồ sơ file tải lên từ đặt tới bàn giao, rồi chạy `graphify update .`

## 4. Còn mở, cần Trí quyết

1. Tiêu chí lưu ở danh mục (1 migration) hay viết cứng? **Khuyên:** danh mục.
2. Bảng điều chỉnh có dùng luôn cho bản nháp AI không? **Khuyên:** không, bản nháp AI đã sửa từng trường được.
3. Câu C02 (dùng mẫu mới hay cũ cho kỳ 2026) chờ thầy trả lời câu 4 trong file docx.
