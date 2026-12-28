# 07 – Flow 5: bàn giao để sửa booking trước hội đồng lần 2

- Cập nhật: **08/12/2026**. Code đối chiếu: `prod` commit `0d9a0765` (đọc code, không chạy).
- Người mở session mới: **chỉ cần đọc file này**. Chi tiết luật về bồi thường và dữ liệu nằm ở [file 06](06-customer-and-data-protection-research.md).
- Phục vụ đồ án, không phải tư vấn pháp lý.

| Nhãn | Nghĩa |
|---|---|
| **[Luật]** | Đã đọc nguyên văn trên Công báo; link ở mục 11 |
| **[Code]** | Đã đọc trong code `prod` |
| **[Đề xuất]** | Nhóm tự đặt ra, luật không ghi sẵn, nhóm chưa duyệt |
| **[Cần xác nhận]** | Chưa đủ căn cứ, **không nói trước hội đồng như sự thật** |

---

## 1. Trạng thái

| Việc | Trạng thái |
|---|---|
| Nghiên cứu luật hợp đồng, dữ liệu, thuế TNDN | Xong (mục 11 và file 06) |
| Thiết kế đầu vào, hợp đồng, việc của chuyên gia, tiêu chí đầu ra | Xong, **chờ duyệt** (mục 3–6) |
| Rà soát ràng buộc lần 2, cho cả khách, chuyên gia, nền tảng | Xong: **chưa đủ**, xem mục 8 |
| Hướng dẫn cho khách không biết thuế | Xong, **chờ duyệt** (mục 6A) |
| Code | **Chưa viết dòng nào.** Plan ở mục 9, Trí yêu cầu lập plan trước |
| Cập nhật 6 file nghiệp vụ trên Google Drive | Chưa; chỉ làm sau khi nhóm duyệt |

**Trí đã quyết (08/12/2026):** trước khi nhận và ký, chuyên gia chỉ xem **phiếu đầu vào**, không xem file. Quyết định này **trái POL-REV-01** trong file 03 mục 8.4 ("Expert xem và ACCEPT đúng gói đã khóa"), nên phải sửa file 03.

**Trí chưa duyệt:** thêm migration vào DB `workflow`.

**Người phụ trách:** Trí (marketplace, review case, khiếu nại), Thịnh (thanh toán), Phúc (xét duyệt chuyên gia).

**Hội đồng chê ngày 07/12/2026:**

| # | Lời chê | Trả lời ở |
|---|---|---|
| 1 | Booking chưa định nghĩa đầu vào, đầu ra, ràng buộc | Mục 3, 5, 6, 6A |
| 2 | Xếp theo đánh giá thì chuyên gia mới không có khách | Mục 8.6, U11 |
| 3 | Không có hợp đồng; trễ hoặc sai thì ai chịu | Mục 4; file 06 mục 3 |
| 4 | Lộ CCCD, file đặt lịch không ràng buộc | Mục 3.4; file 06 mục 4 |
| 5 | Đề tài luật nên thông tin phải đúng tuyệt đối | Mục 7, 8, 10 (đặc biệt U18) |

---

## 2. Vì sao hiện tại chưa gọi là booking

| Một booking phải trả lời | Hiện tại **[Code]** | Hậu quả |
|---|---|---|
| Khách đưa gì? | 1 tài liệu + 1 ô chữ tự do ≤ 1.000 ký tự | Chuyên gia không biết hạn nộp, mục đích, câu hỏi cần kiểm tra |
| Chứng từ đâu để kiểm tra? | Lúc đặt **không** tải được chứng từ; khách chỉ gửi file khi chuyên gia hỏi hoặc khi khiếu nại | T1 "rà soát bằng chứng" không làm được ngay. Muốn có chứng từ phải tốn 1 trong 2 lượt hỏi |
| Hai bên cam kết gì? | 1 ô tích ở giao diện, không gửi về máy chủ | Không có hợp đồng, không có chứng cứ |
| Kết quả thế nào là đạt? | Chuyên gia chọn VERIFIED/CANNOT_VERIFY, viết tóm tắt, dẫn luật, tích cam kết | Không có tiêu chí. Khiếu nại không biết dựa vào đâu để phân xử |
| Ai thấy dữ liệu? | Trả tiền xong là chuyên gia mở được mọi file, kể cả sau khi từ chối | Đúng chỗ hội đồng lo |

### Flow mới

```
KHÁCH                          HỆ THỐNG                        CHUYÊN GIA
1. Chọn chuyên gia
2. Lập bộ hồ sơ (3.5)    →  kiểm tra đủ giấy tờ, hạn nộp
3. Đọc, xác nhận hợp đồng → khóa hồ sơ, nội dung + mã băm
   (đề nghị giao kết)
4. Trả tiền (15 phút)    →  giữ tiền                     →  5. Xem PHIẾU, chưa thấy file
                            hạn trả lời 1 ngày làm việc     6a. Từ chối / im lặng → hoàn 100%, không có hợp đồng
                            HỢP ĐỒNG HÌNH THÀNH          ←  6b. "Nhận và ký"
                            mở file                      →  7. Chấm từng tiêu chí (1 ngày làm việc)
8. Bổ sung (nếu bị hỏi)                                     T4: hỏi tối đa 2 lần
                            kiểm tra đủ tiêu chí         ←  9. Bàn giao
10. Nhận bảng tiêu chí, kết luận → nghiệm thu hoặc khiếu nại (1 ngày làm việc)
```

---

## 3. Đầu vào **[Đề xuất]**

### 3.1 Phiếu đầu vào

| Trường | Bắt buộc | Ràng buộc | Để làm gì |
|---|---|---|---|
| Loại tài liệu | Có | `CIT_FINALIZATION` (tờ khai 03/TNDN) hoặc `EXPLANATION_LETTER` (công văn giải trình) | Chọn bộ tiêu chí. Code hiện không biết file tải lên thuộc loại nào |
| Tên và mã số thuế doanh nghiệp | Có | 10 số, hoặc 10 số + `-` + 3 số **[Cần xác nhận]** định dạng | Chuyên gia kiểm tra xung đột lợi ích; tên bên ký |
| Kỳ tính thuế | Có | Lấy từ tài liệu, không nhập lại | Xác định luật áp dụng |
| Mục đích | Có | Trước khi nộp / khai bổ sung / trả lời cơ quan thuế | Cách kiểm tra khác nhau |
| **Hạn với cơ quan thuế** | Có | Ngày, hoặc "không có hạn" / "đã quá hạn" (để khách khai bổ sung vẫn đặt được). Chặn nếu còn **dưới 4 ngày làm việc** (1 trả lời + 1 làm + 1 trễ tối đa + 1 để khách nộp). Cảnh báo nếu dưới 10 (thêm 2 lần hỏi × 3 ngày) | Khách không bị lỡ hạn vì đặt quá sát |
| Khối lượng | Có | 1 tờ khai của 1 kỳ, hoặc 1 công văn với tối đa 20 khoản chi **[Cần xác nhận]** | Chuyên gia không nhận nhầm việc quá sức (U27) |
| Câu hỏi cần kiểm tra | Có | 30–1.000 ký tự | Chuyên gia phải trả lời |
| Danh mục chứng từ (3.2) | Có | Mỗi dòng: có kèm / không phát sinh / không có | Khách biết trước thiếu gì thì dễ nhận CANNOT_VERIFY |
| Người ký: họ tên, tư cách | Có | Đại diện theo pháp luật / được ủy quyền | Người không có quyền đại diện ký thì công ty không bị ràng buộc **[Luật]** BLDS Đ142 |
| 3 cam kết | Có | Tích riêng từng ô, không tích sẵn | Mục 3.4 |

Tên, mã số thuế, người đại diện đã có sẵn trong hồ sơ doanh nghiệp (`BE/auth/Domain/Business/BusinessProfile.cs`), dùng để điền trước.

### 3.2 Danh mục chứng từ – **[Cần xác nhận]** với chuyên gia thuế

| Tờ khai 03/TNDN | Công văn giải trình |
|---|---|
| Báo cáo tài chính năm | **Văn bản yêu cầu của cơ quan thuế** (không có thì chặn) |
| Bảng cân đối phát sinh hoặc sổ cái doanh thu, chi phí | Tờ khai đã nộp của kỳ bị hỏi |
| Bảng các khoản điều chỉnh chi phí không được trừ | Hợp đồng, hóa đơn của khoản chi bị hỏi |
| Chứng từ tạm nộp 4 quý | Chứng từ thanh toán của khoản chi đó |
| Theo dõi lỗ các năm trước (nếu có lỗ) | |
| Hồ sơ ưu đãi (nếu áp dụng ưu đãi) | |

**[Luật] Bộ nộp cơ quan thuế** (TT 89/2026, Phụ lục I, điểm 6.2.b): tờ khai **03/TNDN**; phụ lục nào phát sinh thì nộp (03-2 chuyển lỗ, 03-3A/3C/3D ưu đãi, 03-4, 03-5, 03-6, 03-8, 03-8A/B/C, 03-9); **báo cáo tài chính năm**, kèm báo cáo kiểm toán nếu bắt buộc; phụ lục **giao dịch liên kết** nếu có (NĐ 255/2026). Các dòng còn lại trong bảng trên là giấy tờ **để kiểm tra**, do nhóm đề xuất.

### 3.3 Khi nào tải chứng từ

**Trước khi gửi yêu cầu**, lúc còn là bản nháp nên không bị ép giờ. Danh sách file (tên, dung lượng, mã băm) **khóa lúc khách gửi** và là một phần hợp đồng: chuyên gia bấm nhận là nhận đúng bộ hồ sơ khách đã gửi. Chuyên gia chỉ thấy tên dòng và trạng thái cho tới khi nhận.

Giới hạn **[Đề xuất]**: 30 file mỗi bộ hồ sơ, 50 MB mỗi file. **[Code]** hai chỗ phải sửa:
- Chỉ nhận PDF, JPEG, PNG, WebP, DOCX; **không nhận Excel**, trong khi sổ sách kế toán thường là Excel. Cần thêm `.xlsx`.
- Giới hạn 10 file/bên dùng chung cho cả trả lời câu hỏi và chứng cứ khiếu nại. Nộp hết 10 file lúc đặt thì sau này không còn chỗ nộp chứng cứ. File của bộ hồ sơ phải **tính riêng**.

### 3.4 Ba cam kết của khách

1. Tôi có quyền dùng các tài liệu này và chịu trách nhiệm về tính đúng, thật của số liệu.
2. Tôi đã che CCCD, số tài khoản, SĐT, địa chỉ nhà của người khác; không tải ảnh CCCD.
3. Tôi đồng ý giao tài liệu cho **đúng chuyên gia [tên]** để thẩm định yêu cầu này.

### 3.5 Bộ hồ sơ booking hoàn chỉnh (5 phần)

| Phần | Nội dung | Ai điền | Chung hay riêng |
|---|---|---|---|
| A. Doanh nghiệp và người ký | Tên, mã số thuế, họ tên và tư cách người ký | Hệ thống điền sẵn, khách kiểm lại | Chung |
| B. Yêu cầu | Loại tài liệu, kỳ thuế, mục đích, hạn, khối lượng, câu hỏi | Khách | Chung |
| C. Tài liệu chính | Bản nháp AI hoặc file khách có sẵn, đúng 1 tài liệu | Khách chọn | Riêng |
| D. Giấy tờ kèm theo | Theo danh mục của loại tài liệu | Khách tải lên | Riêng |
| E. Cam kết và hợp đồng | 3 ô cam kết, xác nhận hợp đồng | Khách | Chung |

**Giấy tờ phần D, và thiếu thì sao [Cần xác nhận] với chuyên gia thuế:**

| | Bắt buộc: thiếu thì **không gửi được** | Nên có: thiếu vẫn gửi được, nhưng **cảnh báo** dễ nhận CANNOT_VERIFY |
|---|---|---|
| Tờ khai 03/TNDN | D1 Báo cáo tài chính; D2 Sổ doanh thu, chi phí | D3 Khoản chi không được trừ; D4 Chứng từ tạm nộp; D5 Tờ khai năm trước; D6 Theo dõi lỗ; D7 Hồ sơ ưu đãi; D8 Báo cáo kiểm toán (nếu bắt buộc); D9 Giao dịch liên kết (nếu có) |
| Công văn giải trình | D1 Văn bản của cơ quan thuế; D2 Tờ khai của kỳ bị hỏi | D3 Mỗi khoản chi **một file PDF gộp**: hợp đồng, hóa đơn, chứng từ thanh toán |

Mỗi dòng "nên có" phải chọn một: **có kèm / không phát sinh / không có**. Không được bỏ trống.

**Thứ tự:** lưu nháp và tải giấy tờ thoải mái → hệ thống báo còn thiếu gì → đủ mới bấm được "Gửi" → đọc, xác nhận hợp đồng → trả tiền trong 15 phút. Gửi xong là **khóa bộ hồ sơ**; chỉ bổ sung khi chuyên gia hỏi.

**Chuyên gia thấy trước khi nhận:** A, B, E và tên + trạng thái từng dòng ở C, D. **Không mở được file** cho tới khi bấm nhận.

### 3.6 Hai bộ hồ sơ mẫu (dữ liệu giả định)

| | Mẫu 1: Tờ khai 03/TNDN | Mẫu 2: Công văn giải trình |
|---|---|---|
| A. Doanh nghiệp | Công ty TNHH A, MST 0100000000 | Công ty TNHH B, MST 0200000000 |
| A. Người ký | Nguyễn Văn X, đại diện theo pháp luật | Trần Thị Y, được ủy quyền |
| B. Kỳ thuế | 01/01/2026 – 31/12/2026 | 01/01/2026 – 31/12/2026 |
| B. Mục đích | Trước khi nộp | Trả lời cơ quan thuế |
| B. Hạn | 31/03/2027 | 20/07/2027 (ghi trong văn bản) |
| B. Khối lượng | 1 tờ khai, 1 kỳ | 1 công văn, 3 khoản chi |
| B. Câu hỏi | "Công ty có 30 triệu tiền phạt và vài khoản trả tiền mặt, có được tính vào chi phí không?" | "Cơ quan thuế hỏi 3 khoản chi tiếp khách, công văn trả lời đã đủ và đúng chưa?" |
| C. Tài liệu chính | Bản nháp tờ khai, phiên bản 2 | Bản nháp công văn, phiên bản 1 |
| D. Bắt buộc | D1 bao-cao-tai-chinh-2026.pdf; D2 so-thu-chi-2026.pdf | D1 van-ban-co-quan-thue.pdf; D2 to-khai-2026.pdf |
| D. Nên có | D3 có kèm; D4 có kèm; D5 có kèm; D6 không phát sinh; D7 không phát sinh | D3: khoản 1 có kèm, khoản 2 có kèm, khoản 3 **không có** → cảnh báo |
| E. Cam kết | Tích đủ 3 ô | Tích đủ 3 ô |

---

## 4. Hợp đồng ký khi nào

### 4.1 Câu trả lời một dòng

> Khách **đề nghị** khi bấm gửi yêu cầu. Hợp đồng **hình thành khi chuyên gia bấm "Nhận và ký"**. Trước thời điểm đó không có hợp đồng, chuyên gia không thấy file, khách được hoàn 100%.

### 4.2 Căn cứ từng bước **[Luật]**

| Bước | Ý nghĩa | BLDS 2015 |
|---|---|---|
| Khách xác nhận nội dung đã khóa và gửi | Đề nghị giao kết, gửi tới một người xác định | Đ386.1 |
| Chuyên gia có 1 ngày làm việc | Thời hạn trả lời; chấp nhận chỉ có hiệu lực trong hạn | Đ394.1 |
| Chuyên gia bấm "Nhận và ký" | Chấp nhận **toàn bộ** nội dung | Đ393.1 |
| | Thời điểm giao kết: bên sau cùng ký hoặc chấp nhận trên văn bản | Đ400.4 |
| | Có hiệu lực từ lúc giao kết; sửa phải có thỏa thuận | Đ401 |
| Chuyên gia im lặng | Im lặng không phải là chấp nhận | Đ393.2 |
| Chuyên gia từ chối / quá hạn | Đề nghị chấm dứt | Đ391.2–3 |
| Chuyên gia muốn đổi giá, đổi hạn | Là đề nghị **mới**, nên hệ thống không cho sửa, chỉ nhận hoặc từ chối | Đ392 |
| Khách rút trước khi chuyên gia nhận | Được hủy **nếu đề nghị đã ghi rõ quyền này** → bắt buộc ghi vào hợp đồng | Đ390 |

**Hợp lệ vì sao:** thông điệp dữ liệu được coi là giao dịch bằng văn bản (BLDS Đ119.1); đề nghị và chấp nhận được làm qua thông điệp dữ liệu (Luật GDĐT Đ35.2); dịch vụ thuế cung cấp "theo hợp đồng" (Luật QLT Đ40.5.c).

**Cá nhân có được ký không?** Có. Luật QLT Đ40.5.b và NĐ 252 Đ64.1.b cho phép **hộ kinh doanh, cá nhân** đủ tiêu chuẩn cung cấp dịch vụ; Đ64 ghi "không phải đăng ký với cơ quan thuế". Cá nhân vẫn phải "thực hiện hoạt động theo quy định của pháp luật có liên quan"; có cần đăng ký kinh doanh không **[Cần xác nhận]**.

### 4.3 Vì sao không chọn thời điểm khác

| Thời điểm | Vì sao không |
|---|---|
| Lúc đăng ký tài khoản | Chưa biết hồ sơ nào, chuyên gia nào |
| Lúc khách trả tiền | Chuyên gia chưa đồng ý; khách thành người tự ký một mình |
| Lúc bàn giao | Chuyên gia đã đọc hết dữ liệu mà chưa bị ràng buộc gì |

Lý do thứ hai nằm ở dữ liệu: chuyển giao dữ liệu cá nhân phải có thỏa thuận với bên nhận (NĐ 356 Đ7.1); trường hợp có thu phí, thỏa thuận phải có **trước khi chuyển** và chủ thể phải đồng ý **từng lần**, biết rõ bên nhận (Đ7.3.a, e). Đ7.3 có áp dụng trọn cho mô hình này không **[Cần xác nhận]**; làm theo mức chặt hơn thì không sai.

### 4.4 "Ký" là gì – điểm dễ bị bắt lỗi

Bấm nút + gõ họ tên **không phải chữ ký số**: chữ ký số phải có chứng thư (Luật GDĐT Đ22.3). Gọi đúng là **xác nhận chấp thuận điện tử** (Đ22.4). Nó vẫn là chứng cứ, mạnh hay yếu tùy độ tin cậy của cách tạo, lưu, giữ nguyên vẹn và xác định người gửi (Đ11.2). Vì vậy hệ thống lưu: nội dung nguyên văn, mã băm SHA-256, phiên bản mẫu, tài khoản, họ tên gõ vào, thời điểm máy chủ.

### 4.5 Nội dung hợp đồng (bám BLDS Đ398)

0. **Số và ngày hợp đồng**, hệ thống tự sinh. **[Luật]** Mẫu 03/TNDN có sẵn ô [08] người cung cấp dịch vụ làm thủ tục về thuế, [09] mã số thuế của họ, [10] **số và ngày hợp đồng dịch vụ**, và chỗ ghi số chứng chỉ của người làm ("nếu có"). Khách chỉ nhờ thẩm định rồi tự nộp thì có phải điền không **[Cần xác nhận]** với cơ quan thuế.
1. **Các bên**: khách (tên, mã số thuế, người ký); chuyên gia (**tên pháp lý đã duyệt**, không phải tên hiển thị tự đổi được); Shared Hub là nền tảng trung gian.
2. **Đối tượng**: tài liệu, phiên bản, mã băm; kỳ thuế; câu hỏi của khách.
3. **Việc phải làm**: bộ tiêu chí mục 6. **Không làm**: giám định hóa đơn thật/giả, giao dịch ngoài hồ sơ, nộp thay, cam kết cơ quan thuế chấp nhận.
4. **Hạn**: bàn giao 1 ngày làm việc từ lúc ký; hạn với cơ quan thuế của khách; tạm dừng khi hỏi thông tin.
5. **Tiền**: phí; giữ tiền; các mức hoàn **đang có trong code**; CANNOT_VERIFY đúng quy trình vẫn tính phí; hết hạn nghiệm thu mà không phản hồi thì coi như đồng ý.
6. **Quyền hủy** trước khi chuyên gia nhận.
7. **Trách nhiệm**: khách chịu về số liệu và trước cơ quan thuế; chuyên gia chịu về nội dung thẩm định (Luật QLT Đ40.5.d); không giao người khác làm thay (BLDS Đ517.2); báo ngay khi thiếu tài liệu (Đ517.4); giữ bí mật (Đ517.5–6); không đưa tài liệu vào công cụ AI bên ngoài.
8. **Phụ lục dữ liệu**, đủ 7 mục NĐ 356 Đ7.1: mục đích; chủ thể và loại dữ liệu; thời hạn và xóa; cơ sở pháp lý; trách nhiệm bảo vệ; quyền chủ thể; phối hợp khi vi phạm.
9. **Khiếu nại và tòa án**: quyết định của admin, hoặc việc hết hạn khiếu nại trên nền tảng, không loại bỏ quyền khởi kiện của **cả hai bên**.
10. **Bảo vệ chuyên gia**: khách phải cung cấp tài liệu (BLDS Đ515.1); chuyên gia không chịu về số liệu sai do khách đưa; được trả lại không lỗi (U27); được dừng khi khách vi phạm nghiêm trọng (Đ520.2).

Viết phải **rõ**: hợp đồng theo mẫu không rõ thì bên soạn chịu bất lợi (BLDS Đ405.2); điều khoản miễn trách nhiệm cho bên soạn có thể vô hiệu (Đ405.3). Mức bồi thường ghi theo code hiện tại, **không** tự thêm con số nhóm chưa duyệt.

---

## 5. Chuyên gia làm gì với đầu vào **[Đề xuất]**

| Bước | Thấy gì | Làm gì | Hệ thống chặn gì |
|---|---|---|---|
| 1. Trước khi nhận (≤ 1 ngày làm việc) | Phiếu đầu vào, hợp đồng. **Không thấy file, bản nháp, chứng từ** | Kiểm tra: đúng chuyên môn, kịp hạn, có xung đột lợi ích không | Phải xác nhận không xung đột, tự làm, rồi mới nhận được |
| 2. Mở hồ sơ (T1) | Toàn bộ file | Đối chiếu phiếu với file; thiếu thì hỏi ngay; khác hẳn phiếu thì **trả lại không lỗi** trong 2 giờ (U27) | Chỉ mở file khi đang làm, chờ nghiệm thu, đang khiếu nại |
| 3. Chấm tiêu chí (T1–T3) | Bộ tiêu chí theo loại tài liệu | Chấm từng dòng, ghi vị trí, lỗi, căn cứ, đề nghị | Bàn giao thiếu dòng nào bị từ chối |
| 4. Hỏi (T4) | | Tối đa 2 lần; khách có 3 ngày làm việc mỗi lần | Giới hạn lượt đã có trong code; thêm: câu hỏi phải ghi mã tiêu chí và tài liệu thiếu |
| 5. Sửa (T5) | | Sửa bản nháp AI, hoặc đính kèm bản sửa nếu là file khách | Chấm "Đã sửa" mà không có bản sửa thì bị từ chối |
| 6. Kết luận (T6) | | VERIFIED hoặc CANNOT_VERIFY | VERIFIED khi còn dòng chưa đạt bị từ chối |

Sau khi từ chối, hết hạn, rút lui hoặc hồ sơ đóng: **mất quyền mở file**.

---

## 6. Tiêu chí đánh giá đầu ra **[Đề xuất]**

Tiêu chí rút từ luật; **phải có chuyên gia thuế đọc lại trước khi dùng thật**.

### 6.1 Tờ khai quyết toán 03/TNDN

| Mã | Tiêu chí | Căn cứ **[Luật]** |
|---|---|---|
| Q01 | Đúng người nộp thuế, đúng kỳ | Luật TNDN Đ5 |
| Q02 | Đúng mẫu và phụ lục: kỳ 2026 dùng 03/TNDN của TT 89/2026; chỉ phụ lục có phát sinh | TT 89/2026, Phụ lục I điểm 6.2.b (đã đọc bản ký) |
| Q03 | Doanh thu tính thuế khớp sổ sách | Luật TNDN Đ8; NĐ 320 Đ8 |
| Q04 | Chi phí được trừ đủ điều kiện: thực chi và liên quan kinh doanh; đủ hóa đơn chứng từ; từng lần **từ 5 triệu đồng** có chứng từ không dùng tiền mặt | Luật TNDN Đ9.1; NĐ 320 Đ9.1 |
| Q05 | Đã loại các khoản không được trừ (phạt hành chính, khấu hao sai, lương chủ DNTN…) | Luật TNDN Đ9.2; NĐ 320 Đ10 |
| Q06 | Thu nhập miễn thuế, ưu đãi đủ điều kiện | Luật TNDN Đ4, Đ12–15, Đ18 |
| Q07 | **Miễn thuế** nếu tổng doanh thu kỳ trước ≤ 1 tỷ (trừ công ty con, công ty liên kết với doanh nghiệp không đủ điều kiện). Không được miễn thì đúng thuế suất: 20%; **15%** nếu doanh thu kỳ trước ≤ 3 tỷ; **17%** nếu trên 3 đến 50 tỷ; loại trừ công ty con/liên kết không đủ điều kiện và các khoản thu nhập ở Đ18.3 (chuyển nhượng vốn, bất động sản…) | Luật TNDN Đ4.14a, Đ10, Đ18.3–4; NĐ 320 Đ4.15 (NĐ 141/2026), Đ11 |
| Q08 | Chuyển lỗ liên tục, không quá 5 năm | Luật TNDN Đ16; NĐ 320 Đ7 |
| Q09 | Tạm nộp 4 quý không dưới 80% số quyết toán | NĐ 252 Đ24.3.a |
| Q10 | Cộng trừ khớp giữa các chỉ tiêu; kịp hạn nộp (ngày cuối tháng thứ 3 sau khi kết thúc kỳ) | NĐ 252 Đ10.5.a |
| Q11 | Trả lời đủ câu hỏi của khách | Hợp đồng |

### 6.2 Công văn giải trình chi phí

| Mã | Tiêu chí | Căn cứ |
|---|---|---|
| G01 | Đúng nơi nhận, số, ngày văn bản yêu cầu; kịp hạn trong văn bản | Văn bản của cơ quan thuế |
| G02 | Trả lời đủ từng điểm bị hỏi | Văn bản của cơ quan thuế |
| G03 | Số tiền khớp tờ khai và sổ sách | Luật QLT Đ12.1 |
| G04 | Khoản chi thực tế, liên quan kinh doanh | Luật TNDN Đ9.1.a; NĐ 320 Đ9.1.a |
| G05 | Đủ hóa đơn, chứng từ | NĐ 320 Đ9.1.b |
| G06 | Từ 5 triệu đồng có chứng từ không tiền mặt | NĐ 320 Đ9.1.c |
| G07 | Không thuộc khoản không được trừ | Luật TNDN Đ9.2; NĐ 320 Đ10 |
| G08 | Luật dẫn ra **có hiệu lực cho đúng kỳ bị hỏi** | NĐ 320 Đ24; TT 20 Đ10 |
| G09 | Trả lời đủ câu hỏi của khách | Hợp đồng |

**Bẫy G06/G08:** mức 5 triệu đồng chỉ áp dụng từ ngày NĐ 320 có hiệu lực, **15/12/2025** (Đ24.1.b). Khoản chi trước ngày đó theo quy định cũ. Kỳ 2025 có thể phải dùng hai mức trong cùng một năm.

### 6.3 Cách chấm và điều kiện kết luận

| Mức | Nghĩa | Bắt buộc ghi |
|---|---|---|
| `PASS` Đạt | Đã kiểm tra, không thấy lỗi | Đã đối chiếu với tài liệu nào (chứng cứ bảo vệ cả hai bên) |
| `FIXED` Đã sửa | Có lỗi và chuyên gia đã sửa | Sửa gì + có bản sửa |
| `NOT_APPLICABLE` Không phát sinh | Doanh nghiệp không có khoản này | Vì sao |
| `ISSUE` Còn lỗi | Có lỗi khách phải tự sửa | Vị trí, lỗi, căn cứ, đề nghị |
| `CANNOT_CONFIRM` Chưa đủ căn cứ | Thiếu chứng từ | Thiếu gì; chỉ được chọn khi **đã hỏi khách** hoặc khách đã khai "không có" (U24) |

- **VERIFIED** chỉ khi **mọi** dòng là Đạt, Đã sửa hoặc Không phát sinh.
- Còn **một** dòng Còn lỗi hoặc Chưa đủ căn cứ → chỉ được **CANNOT_VERIFY**.
- Thiếu dòng nào chưa chấm → không bàn giao được.

**Khách nhận:** kết luận, bảng tiêu chí, bản sửa (nếu có), căn cứ, ngày bàn giao.

**Câu phải đi kèm VERIFIED:** "Đã kiểm tra các tiêu chí trên theo tài liệu khách cung cấp và quy định có hiệu lực cho kỳ này. Không thay quyết định của cơ quan thuế."

**Khiếu nại dựa vào bảng này:** dòng chưa chấm hoặc chấm sơ sài → thiếu kết quả; dòng chấm Đạt nhưng sai → sai chuyên môn, chỉ rõ mã dòng.

---

## 6A. Khách không biết gì về thuế **[Đề xuất]**

Câu hỏi: người không biết thuế thì biết nộp gì, và làm sao biết kết quả đúng hay sai?

**Hiện tại [Code]:** không có chỗ nào giúp chọn loại giấy tờ; khi tải file lên, khách chỉ nhập tên và kỳ, hệ thống không hỏi đó là thuế gì; không có danh mục giấy tờ cần nộp; kết quả chỉ có kết luận và căn cứ bằng chữ chuyên môn. Người không biết thuế **không tự dùng được**.

### 6A.1 Nguyên tắc: một bảng tiêu chí dùng cho cả bốn việc

Mỗi tiêu chí ở mục 6 sinh ra: **giấy tờ khách nộp → việc chuyên gia kiểm → điều khách đọc → căn cứ khiếu nại**. Lĩnh vực nào chưa có bảng này được chuyên gia duyệt thì **không mở bán**. Đó là cách mở rộng sang lĩnh vực khác mà vẫn có ràng buộc.

### 6A.2 Trước khi trả tiền: 4 câu hỏi

Câu nào cũng có "Tôi không biết"; khi đó hệ thống chỉ cách tìm, không đoán thay.

| Hỏi | Trả lời | Hệ thống làm gì |
|---|---|---|
| 1. Bạn làm cho ai? | Công ty, hợp tác xã | Đi tiếp |
| | Hộ kinh doanh, cá nhân | **Dừng.** Thuế TNDN là của doanh nghiệp, tổ chức (**[Luật]** Luật TNDN Đ2) |
| 2. Chuyện gì đang xảy ra? | Cơ quan thuế gửi giấy hỏi về **chi phí** | Chọn giúp: **công văn giải trình** |
| | Hết năm, phải quyết toán | Chọn giúp: **tờ khai 03/TNDN** |
| | Đã nộp rồi mới thấy sai | Tờ khai, mục đích "khai bổ sung". **[Luật]** được trong 5 năm, nhưng có giới hạn khi đã bị thanh tra, kiểm tra (Luật QLT Đ12.5) |
| | Hóa đơn, GTGT, lương, chuyện khác | **Dừng**, chưa phục vụ |
| 3. Đã có sổ sách, báo cáo tài chính năm đó chưa? | Có | Đi tiếp |
| | Chưa | **Dừng với tờ khai**: thẩm định là kiểm tra hồ sơ, không phải làm kế toán thay |
| 4. Hạn nộp hay hạn trả lời ngày nào? | Có ngày / không biết | Không biết thì chỉ chỗ xem: trong giấy của cơ quan thuế |

### 6A.3 Nộp gì, lấy ở đâu

Danh mục **[Cần xác nhận]** với chuyên gia thuế. Giấy tờ đã nộp điện tử thì khách có quyền tra cứu, xem, in lại (**[Luật]** Luật QLT Đ37.1.b).

| Tờ khai: cần có | Nói đơn giản | Lấy ở đâu |
|---|---|---|
| Báo cáo tài chính | Cả năm thu bao nhiêu, chi bao nhiêu | Kế toán |
| Sổ doanh thu, chi phí | Danh sách từng khoản | Kế toán |
| Danh sách khoản chi không được trừ | Tiền phạt, chi không có hóa đơn… | Kế toán; không có thì chọn "không có", chuyên gia sẽ hỏi |
| Giấy nộp thuế trong năm | Đã đóng trước bao nhiêu | Ngân hàng hoặc tài khoản thuế điện tử |
| Tờ khai năm trước | Để biết thuế suất và lỗ còn lại | Tài khoản thuế điện tử |

| Công văn: cần có | Nói đơn giản | Lấy ở đâu |
|---|---|---|
| **Giấy của cơ quan thuế** (bắt buộc) | Họ hỏi gì, hạn nào | Giấy hoặc thư đã nhận |
| Tờ khai của năm bị hỏi | Đã khai khoản đó thế nào | Tài khoản thuế điện tử |
| Hợp đồng, hóa đơn của khoản bị hỏi | Mua gì, của ai | Người mua hàng, kế toán |
| Chứng từ chuyển khoản | Trả tiền bằng cách nào | Sao kê ngân hàng |

### 6A.4 Làm sao biết kết quả đúng hay sai

Phải nói thật: **người không biết thuế không thể tự biết kết quả đúng luật hay không.** Nên chia bốn lớp, mỗi lớp một người chịu:

| Lớp | Ai kiểm | Kiểm gì |
|---|---|---|
| 1 | **Khách** | 6 câu có/không bên dưới, không cần biết thuế |
| 2 | **Hệ thống** | Chấm đủ mọi dòng; còn dòng lỗi thì không cho VERIFIED; máy tính lại phép tính |
| 3 | **Chuyên gia** | Đúng luật theo bảng mục 6, chịu trách nhiệm về nội dung thẩm định |
| 4 | **Cơ quan thuế** | Quyết định cuối cùng |

**6 câu khách tự trả lời khi nghiệm thu.** Một câu "Không" thì bấm vào dòng đó để hỏi lại hoặc khiếu nại:

1. Tên công ty, mã số thuế, năm có đúng của tôi không?
2. Mọi dòng đều được chấm, không bỏ trống?
3. Câu hỏi tôi ghi lúc đặt có được trả lời thẳng không?
4. Số trong kết quả có trùng giấy tờ tôi nộp không? Khác thì có giải thích không?
5. Mỗi dòng có ghi đã xem tài liệu nào, và đó có phải tài liệu tôi đã nộp?
6. Mỗi lỗi có ghi: sai ở đâu, ảnh hưởng bao nhiêu tiền, theo điều luật nào, tôi phải làm gì?

**Kết quả trình bày cho người không biết thuế:** trên cùng là một câu "Dùng để nộp được" hoặc "Chưa nộp được, bạn cần làm N việc", rồi danh sách việc, rồi mới tới bảng chi tiết. "Dùng để nộp được" = không thấy lỗi trong phạm vi tài liệu đã đưa.

### 6A.5 Thế nào là "sai"

| Là lỗi của chuyên gia | Không phải lỗi của chuyên gia |
|---|---|
| Chấm "Đạt" nhưng trái một điều luật **đang có hiệu lực cho kỳ đó**, dù tài liệu đã có đủ | Khách không đưa hoặc đưa sai tài liệu |
| Bỏ sót dòng, không trả lời câu hỏi | Luật đổi sau ngày bàn giao |
| Dẫn luật không có thật hoặc hết hiệu lực | Điểm còn nhiều cách hiểu **và** chuyên gia đã ghi cảnh báo |

**Bằng chứng được nhận:** điều luật cụ thể; văn bản của cơ quan thuế; ý kiến chuyên gia thuế thứ hai. Không nhận: "tôi nghĩ vậy", câu trả lời của AI.

**Hở lớn:** 1 ngày nghiệm thu chỉ đủ để phát hiện lỗi **nhìn thấy được**. Lỗi sai luật thường chỉ lộ khi cơ quan thuế kiểm tra, có thể sau nhiều năm. Phải tách hai hạn (U41).

**Khách muốn chắc hơn nữa:** hỏi cơ quan thuế bằng văn bản. **[Luật]** Luật QLT Đ37.1.o: thực hiện nghĩa vụ theo văn bản của cơ quan quản lý thuế thì **không bị phạt và không tính tiền chậm nộp**. Shared Hub không thay được văn bản đó.

### 6A.6 Ví dụ để trình bày (số giả định)

Công ty A, năm 2026. Doanh thu năm 2025 là 2 tỷ nên thuế suất 15% (**[Luật]** Luật TNDN Đ10.2). Giả định: không có lỗ cũ, ưu đãi, giao dịch liên kết hay thu nhập khác; chưa xét chính sách miễn giảm khác.

| | Bản nháp của khách | Chuyên gia kiểm | Vì sao |
|---|---|---|---|
| Doanh thu | 2.500 triệu | 2.500 triệu | Khớp báo cáo tài chính (Q03 Đạt) |
| Chi phí được trừ | 2.200 triệu | **2.150 triệu** | Loại 30 triệu tiền phạt hành chính (Q05, Luật TNDN Đ9.2.b) và 20 triệu mua hàng trả **tiền mặt** một lần (Q04, NĐ 320 Đ9.1.c) |
| Thu nhập tính thuế | 300 triệu | **350 triệu** | Doanh thu − chi phí được trừ (Luật TNDN Đ7) |
| Thuế 15% | 45 triệu | **52,5 triệu** | Khai thiếu **7,5 triệu** |

Khách không cần biết luật, chỉ cần đọc: *"Bạn khai thiếu 7,5 triệu tiền thuế vì tính cả tiền phạt và một khoản trả tiền mặt vào chi phí. Đã sửa trong bản kèm theo."* Rồi tự đối chiếu hai khoản 30 triệu và 20 triệu với sổ của mình.

---

## 7. Tình huống giả định thời đại số

26 tình huống cơ bản ở [file 06 mục 7](06-customer-and-data-protection-research.md). Dưới đây là phần thêm. Cột "Không làm được" là giới hạn phải **nói thật** nếu hội đồng hỏi.

| # | Tình huống | Hiện có **[Code]** | Phương án tốt nhất **[Đề xuất]** | Không làm được | Căn cứ **[Luật]** |
|---|---|---|---|---|---|
| S1 | Khách chối: "tôi không bấm ký", hoặc tài khoản bị chiếm | Khóa khi sai mật khẩu nhiều lần, thu hồi phiên; không có hai lớp | Lưu bộ chứng cứ mục 4.4 (plan). Nhập lại mật khẩu/OTP khi ký: làm sau | Không chứng minh được người ngồi trước máy là ai | GDĐT Đ6.6, Đ11.2 |
| S2 | Kế toán tự ký thay công ty, giám đốc không công nhận | Không hỏi người ký | Khai họ tên, tư cách, cam kết có quyền | Không kiểm tra được giấy ủy quyền thật | BLDS Đ142: công ty không bị ràng buộc, người ký tự chịu, trừ ngoại lệ |
| S3 | Hóa đơn, sao kê **do AI tạo** | T1 không gồm giám định giả mạo | Hợp đồng ghi rõ không giám định; nghi ngờ thì chấm "Chưa đủ căn cứ", không VERIFIED | Không phát hiện chắc chắn file AI tạo | BLHS Đ341 (giả tài liệu cơ quan, tổ chức), Đ203 (mua bán trái phép hóa đơn) |
| S4 | Chuyên gia dán hồ sơ khách vào **ChatGPT** | Không cấm ở đâu | Cấm trong hợp đồng; AI của Shared Hub chạy nội bộ nên có sẵn lựa chọn thay thế | Không chặn được sao chép ra ngoài; chỉ ràng buộc và xử lý sau | NĐ 252 Đ64.2.b.2. Có dữ liệu cá nhân + nền tảng ngoài VN = chuyển xuyên biên giới (Luật 91 Đ20.1.c) |
| S5 | Chuyên gia để **AI làm hết**, dẫn điều luật không có thật | Căn cứ là ô chữ tự do, không ai kiểm | Bắt chấm từng tiêu chí kèm ghi chú (plan). Đối chiếu số hiệu với kho luật: làm sau | Không biết ghi chú do người hay AI viết | Luật QLT Đ40.5.d: chuyên gia chịu trách nhiệm dù dùng công cụ gì |
| S6 | File chứa **mã độc** hoặc **lệnh ẩn** lừa AI | Kiểm tra loại file bằng nội dung; AI soạn thảo có test chống lệnh ẩn; luồng thẩm định không gửi file cho AI | Quét mã độc trước khi cho tải: làm sau | Chưa quét mã độc | |
| S7 | **Deepfake** giả chuyên gia, chứng chỉ giả | Xét duyệt hồ sơ bằng người | Tra kết quả công khai của Cục Thuế trước khi duyệt | | TT 109 Đ8; Luật AI Đ7.2.b; TMĐT Đ17.2.k: nền tảng có thể liên đới |
| S8 | Khách **sửa kết quả** rồi đưa ngân hàng: "Shared Hub chứng nhận" | Không có cách kiểm tra | Câu giới hạn ở 6.3 (plan). Trang tra mã kết quả: làm sau | | GDĐT Đ6.4 cấm giả mạo, làm sai lệch |
| S9 | **Luật đổi** giữa lúc đặt và lúc giao; kho AI ghi sai ngày | AI lọc văn bản theo kỳ | Tiêu chí G08; ghi ngày; người soát lại ngày trong kho. **Đã tìm thấy lỗi thật**: kho ghi TT 20/2026 hiệu lực 10/03/2026, Công báo ghi **12/03/2026** | | TT 20 Đ10.1 |
| S10 | **Hệ thống sập** đúng hạn bàn giao | Không có lý do dừng vì lỗi hệ thống, chuyên gia bị tính trễ | Hợp đồng ghi: lỗi nền tảng thì cộng bù thời gian; admin miễn vi phạm (đã có) | Chưa tự động cộng bù | BLDS Đ351 |
| S11 | Kẻ gian **giả nhân viên Shared Hub**, gửi QR giả | Chat ẩn email và SĐT di động | Cảnh báo cố định: chỉ trả qua trang của yêu cầu | Không ẩn được liên hệ nằm trong ảnh, file | BLHS Đ290 |
| S12 | Chuyên gia tạo **tài khoản phụ** tự đặt, tự khen | Chặn tự đặt cùng tài khoản; chỉ đánh giá được sau khi xong | Cờ cảnh báo khi trùng tài khoản ngân hàng: làm sau (Thịnh) | Không chặn được dùng người quen | TMĐT Đ17.2.h: hiển thị đánh giá đầy đủ, chính xác |
| S13 | Khách **sửa file** sau khi đặt | Khóa phiên bản, có mã băm | Đưa mã băm vào hợp đồng (plan) | | |
| S14 | Khách lấy **ChatGPT cãi** chuyên gia | Khiếu nại chỉ cần mô tả | Phải chỉ mã tiêu chí + điều luật hoặc văn bản cơ quan thuế; câu trả lời AI không phải căn cứ | | |
| S15 | Khách: "tôi bấm mà **không đọc**" | | Hiện toàn văn trước nút ký, câu ngắn rõ, tải lại được bất cứ lúc nào | | BLDS Đ405.1–2; TMĐT Đ12.1, Đ12.3 |
| S16 | Chuyên gia bị **khóa hoặc mất chứng chỉ** giữa chừng | Khóa tài khoản không tự hủy yêu cầu đang làm | Dừng, hoàn 100%, khách chọn người khác: **chờ nhóm duyệt** | | NĐ 252 Đ64.2.a |
| S17 | Khách **chọn sai loại tài liệu**, hoặc không biết là loại gì | Chưa có trường "loại tài liệu" | Hỏi 1 câu ở marketplace, mang sang phiếu 3.1. Khi mở file mới thấy sai loại: chuyên gia trả lại trong ngày đầu, hoàn 100%, không tính vi phạm (**chờ nhóm**) | Không ngăn được khách chọn sai | |
| S18 | **Khai bổ sung năm cũ**; công ty có **năm tài chính khác năm dương lịch** | Draft ép kỳ theo năm của mẫu, luôn 1/1–31/12 (`TemplateVersion.TaxPeriod`). Tải file lên thì kỳ do khách nhập | Loại tài liệu **không** gắn với mẫu, vì mỗi mẫu chỉ dùng cho 1 năm. Kỳ lấy theo file | Draft chưa hỗ trợ năm tài chính lệch: báo người làm phần soạn thảo | Luật Kế toán 2015 Đ12.1.a |
| S19 | Khách chỉ có tờ khai **XML từ eTax/HTKK**, hoặc sổ sách **Excel** | Chỉ nhận PDF, JPEG, PNG, WebP, DOCX | Hướng dẫn xuất ra PDF (**[Cần xác nhận]** cách xuất) | Không đọc XML, XLSX | |
| S20 | Một file **gộp nhiều tờ khai hoặc nhiều kỳ** | Không kiểm | Quy tắc khối lượng ở 3.1; nếu sai thì chuyên gia trả lại như S17 | | |
| S21 | Chuyên gia **tự thêm lĩnh vực** sau khi được duyệt để lọt bộ lọc | Sửa lĩnh vực lúc nào cũng được, không duyệt lại (`ExpertProfile.UpdatePublicProfile`) | Chọn một: ghi rõ "chuyên gia tự khai", hoặc chỉ cho bớt, muốn thêm phải duyệt lại (**chờ nhóm**) | | |
| S22 | Chuyên gia bị ẩn, khóa thì **mở tài khoản mới** để thành "người mới" và xóa điểm vi phạm | Chưa thấy ràng buộc CCCD hay số chứng chỉ phải là duy nhất | Khi duyệt, đối chiếu số chứng chỉ hành nghề với hồ sơ cũ (**hỏi Phúc**) | Không chặn tuyệt đối | |
| S23 | Tài khoản phụ chấm 5 sao để **leo hạng** | Như S12 | Điểm hiệu chỉnh (m = 5) làm vài lượt giả ít tác dụng | Không chặn được dùng người quen | TMĐT Đ17.2.h |
| S24 | Khách và chuyên gia **làm riêng ngoài nền tảng** sau lần đầu (qua Zalo, chuyển khoản thẳng) | Chat ẩn email và SĐT; không có điều khoản cấm | Hợp đồng ghi: làm riêng thì mất bảo vệ (tiêu chí, khiếu nại, hoàn tiền). Upwork cấm làm riêng 24 tháng, trừ khi trả phí chuyển đổi (chỉ thấy qua diễn đàn, chưa đọc được điều khoản gốc) | Không phát hiện được giao dịch ngoài | BLDS Đ3.2 (tự do thỏa thuận) |
| S25 | Năm thứ 4 cơ quan thuế mới kết luận khai sai, khách kiện, nhưng **hồ sơ đã bị xóa** | File 06 mục 5.1 đề xuất giữ 3 năm rồi xóa | **Mâu thuẫn**: phạt khai sai có thời hiệu 5 năm, truy thu 10 năm; thời hiệu kiện 3 năm tính **từ lúc khách biết** bị thiệt. Đề xuất giữ gói hồ sơ đã khóa ít nhất 8 năm (5 + 3), **[Cần xác nhận]** với luật sư vì phải cân với nguyên tắc chỉ giữ khi cần (Luật 91 Đ3.3) | | Luật QLT 108/2025 Đ44.7, Đ44.8; BLDS Đ429 |
| S26 | Hóa đơn giả hoặc đã bị hủy nằm trong chứng từ | Không kiểm | Chuyên gia tra từng hóa đơn trên cổng hoadondientu.gdt.gov.vn; ghi vào tiêu chí. Cổng chỉ cho biết hóa đơn **có trên hệ thống và trạng thái**, không chứng minh giao dịch có thật (bổ sung cho S3) | Không chứng minh được giao dịch thật | NĐ 254/2026 thay NĐ 123/2020 và NĐ 70/2025 từ 01/7/2026 (theo thuvienphapluat, **chưa đối chiếu bản gốc**) |
| S27 | **eTax sập** đúng ngày cuối, khách nộp trễ và đổ lỗi cho nền tảng | | Hợp đồng ghi: nền tảng không chịu lỗi hệ thống của cơ quan thuế; nhắc khách giữ ảnh chụp lỗi | | Luật QLT 108/2025 Đ36.3: lỗi hệ thống thuế thì không phạt, không tính tiền chậm nộp |
| S28 | Chuyên gia **làm việc từ nước ngoài** mở hồ sơ khách | Địa điểm là ô chữ tự do | Coi là chuyển dữ liệu ra nước ngoài: chuyên gia cam kết ở VN, hoặc nền tảng lập hồ sơ đánh giá tác động trong 60 ngày | Không biết được người dùng VPN | Luật 91 Đ20.1.b, Đ20.2 |
| S29 | **AI agent / trình duyệt tự động** bấm đặt và ký thay khách | | Hợp đồng vẫn có giá trị. Bắt buộc có màn hình xem lại và sửa trước khi ký (như S15); nhập lại mật khẩu khi ký (S1) | Không phân biệt được người hay máy bấm | Luật GDĐT 20/2023 Đ34; Đ14.3 (nhập sai mà không có chỗ sửa thì được rút lại) |
| S30 | **Mùa cao điểm**: sát hạn quyết toán, mọi chuyên gia đều kín chỗ | Người hết chỗ đứng cuối, có lọc "đang nhận việc"; chặn đặt khi còn dưới 4 ngày làm việc (3.1) | Hiện rõ "còn x chuyên gia nhận việc"; nhắc khách đặt sớm. Gia hạn nộp tới 60 ngày chỉ dành cho bất khả kháng | Không tạo thêm chuyên gia được | Luật QLT 108/2025 Đ12.4, Đ4.21 |
| S31 | **Công cụ tự động** thu thập toàn bộ hồ sơ chuyên gia | API marketplace trả hết trong 1 lần, có giới hạn theo IP; không có SĐT, email | Giữ như hiện tại; xác nhận chuyên gia **đồng ý công khai** hồ sơ (**hỏi Phúc**) | Dữ liệu đã công khai thì không chặn được việc chép | Luật 91 |
| S32 | Chuyên gia ghi **SĐT, Zalo** trong phần giới thiệu, chức danh, nơi làm để kéo khách ra ngoài (S24, S11) | Chỉ chat ẩn liên hệ (`CaseMessage.Contact`); hồ sơ công khai thì không | Dùng cùng một quy tắc ẩn cho hồ sơ công khai. Hai service cùng cần nên phải đưa vào `BE/common` (**hỏi trước** theo AGENTS.md) | Số viết bằng chữ, link mạng xã hội | |
| S33 | Chuyên gia tự ghi "Big4", "nguyên cán bộ thuế" không đúng | Chức danh, nơi làm, giới thiệu sửa lúc nào cũng được, không duyệt lại. Số năm kinh nghiệm giữ theo lúc duyệt | Như S21: ghi "chuyên gia tự khai", hoặc đổi thì phải duyệt lại (**chờ nhóm**) | | |
| S34 | Khách mở danh sách cũ (tab từ hôm qua): chuyên gia đã tắt nhận, bị ẩn hoặc đổi giá | Lúc đặt kiểm lại điều kiện lên sàn (`GetReviewOffer` gọi lại `ListAsync`); giá đổi thì báo `PRICE_CHANGED` | **Đã đủ** | | |
| S35 | Hai khách cùng đặt **chỗ trống cuối cùng** | Chỗ chỉ bị giữ **khi chuyên gia nhận** (`AcceptReview`), giữ bằng 1 câu UPDATE có điều kiện `active_cases < capacity`. Cả hai khách đều gửi và trả tiền được. Khi chuyên gia nhận người thứ nhất và hết chỗ, các yêu cầu đã trả tiền còn lại được **hoàn ngay** (`ExpertFull`). Mỗi tài liệu chỉ có 1 yêu cầu đang chạy | **Đã đủ**: khách thứ hai không mất tiền, nhưng mất thời gian chờ | | |
| S36 | Chuyên gia mới có 1–4 đánh giá **xấu** nhưng nhãn "Mới" che mất | | **Đính chính 10A.1**: nhãn đặt cạnh số sao thật, không thay thế | | TMĐT Đ17.2.h |
| S37 | Chuyên gia hỏi "vì sao tôi ở trang 3" | Chuyên gia xem được vi phạm của mình (`ListMyViolations`) | Công khai tiêu chí xếp hạng; trong cổng chuyên gia ghi rõ "mới đến hết ngày…" | | NĐ 248 Đ11 |
| S38 | Khách chấm **1 sao trả đũa** sau khi khiếu nại không thành | Không có phần trả lời của chuyên gia | Giữ nguyên đánh giá; cho chuyên gia trả lời công khai 1 lần (**đề xuất, cần code mới**). Điểm hiệu chỉnh đã làm giảm tác động của 1 lượt | Chỉ được gỡ đánh giá khi vi phạm pháp luật hoặc đạo đức | TMĐT Đ17.2.h |

---

## 8. Rà soát lần 2 (08/12/2026): đã đủ ràng buộc chưa?

**Chưa đủ.** Bản 07 đầu tiên chủ yếu bảo vệ khách và **thiếu phần bảo vệ chuyên gia, nền tảng**. Rà soát này đọc code và luật, **không chạy thử hệ thống**, nên không khẳng định là đã tìm hết.

### 8.1 Từng bước của flow

| Bước | Đã chặn được **[Code]** | Còn hở |
|---|---|---|
| Đặt lịch | Một yêu cầu đang mở trên mỗi tài liệu; chặn tự đặt; khóa giá và phiên bản | U01, U09, U27, U33 |
| Trả tiền | Hạn 15 phút; trả muộn được hoàn | U32 |
| Chuyên gia nhận | Chỉ nhận trong hạn; không nhận thì hoàn 100% | U02, U04, U27, U36 |
| Thẩm định | Gia hạn 1 lần, khách phải đồng ý; hỏi tối đa 2 lần | U03, U20, U22, U28 |
| Bàn giao | Trễ thì hoàn tiền, trừ vào phần nền tảng | U05, U19, U24, U35 |
| Nghiệm thu, khiếu nại | Hai bên được nộp chứng cứ; admin chờ lời giải trình | **U18**, U06, U07, U23, U29 |
| Trả tiền chuyên gia | Giữ 7 ngày; nhân viên duyệt tài khoản ngân hàng | U32, U34 |
| Sau khi đóng | Không xóa được tài liệu đã có yêu cầu thẩm định | U13, U30, U31 |

### 8.2 Code đang sai hoặc thiếu, hướng sửa đã rõ

| # | Đang xảy ra **[Code]** | Ai thiệt | Hướng sửa |
|---|---|---|---|
| **U18** | **Khách thắng khiếu nại mà tài liệu vẫn thành VERIFIED.** Chỉ mất VERIFIED khi hoàn 100%, nhưng thắng khiếu nại chỉ được hoàn 50% nên không bao giờ mất (`ReviewCase.Closing.cs:156`) | Cả ba | Thắng khiếu nại **về chuyên môn** thì không VERIFIED. **Chờ nhóm quyết trước khi sửa**: file 00, 03, 04 đang ghi "Dispute không tự đổi Review Result", nên không chỉ là lỗi code |
| U19 | **Lịch làm việc không có Tết Âm lịch, Giỗ Tổ, ngày nghỉ bù.** Mọi hạn vẫn chạy trong Tết, sát mùa quyết toán: khách mất lượt trả lời, chuyên gia bị tính trễ | Cả ba | Thêm vào cấu hình `workflow` và `billing`: **04–10/02** (Tết), **16/04** (Giỗ Tổ), **03/05** (nghỉ bù 01/05), **03/09**. Tết và 03/09 theo lịch nhà nước (Thông báo 11483/TB-BNV, đọc qua cổng tỉnh Hà Tĩnh, chưa thấy bản gốc); doanh nghiệp được chọn lịch khác nên hợp đồng ghi rõ dùng lịch nào. Cấu hình chỉ lưu ngày-tháng nên **phải thay mỗi năm**. Lâu dài: màn hình admin |
| U20 | Sau khi khách bổ sung, hạn bàn giao được cộng theo giờ đồng hồ, nên có thể rơi vào Chủ nhật; hỏi lúc còn 1 phút thì khách trả lời xong vẫn còn 1 phút | Chuyên gia | Rơi ngày nghỉ thì dời sang ngày làm việc kế tiếp; luôn còn tối thiểu 4 giờ **[Đề xuất]** |
| U21 | Chuyên gia không giao gì: mặc định hoàn 100%, nhưng admin chỉnh được 0–100%, và thiếu dữ liệu thì hệ thống dùng 50% | Khách | Khóa cứng 100% |

### 8.3 Chưa có quy tắc: bảo vệ khách

| # | Chưa define | Hướng giải quyết **[Đề xuất]** | Ai quyết |
|---|---|---|---|
| U22 | Khách không trả lời 3 ngày làm việc → khách **mất 100%**, chuyên gia nhận 60%, nền tảng 40% (mức mặc định). Câu hỏi chỉ cần 1 ký tự, nên chuyên gia có thể hỏi qua loa rồi chờ nhận tiền. Dễ bị coi là loại bỏ quyền lợi chính đáng (BLDS Đ405.3) | Câu hỏi phải ghi mã tiêu chí + tài liệu còn thiếu; nhắc khách mỗi ngày. Khách vẫn im thì chuyên gia **phải giao phần đã làm** (CANNOT_VERIFY) mới được trả tiền | Nhóm (đổi quyết định 11/11) |
| U23 | Nền tảng khóa tài khoản khách thì hạn vẫn chạy: khách không vào được mà vẫn bị tự nghiệm thu hoặc mất tiền | Dừng mọi hạn khi nền tảng khóa tài khoản | Nhóm |
| U24 | CANNOT_VERIFY được trả tiền như VERIFIED, nên có thể chọn cho nhanh | Chỉ được chấm "Chưa đủ căn cứ" khi **đã hỏi khách** hoặc khách đã khai "không có" | Nhóm (trong plan) |
| U25 | Khách mất quyền khiếu nại sau 1 ngày có mất quyền kiện không | Không. Hợp đồng ghi rõ: hết hạn chỉ đóng kênh trên nền tảng | Trong plan |
| U38 | Khách không biết thuế không biết chọn gì, nộp gì | Mục 6A.2, 6A.3 | Nhóm (trong plan) |
| U39 | Kết quả viết chữ chuyên môn, khách không hiểu | Mục 6A.4 | Nhóm (trong plan) |
| U40 | **Nhận kỳ nào?** File 00 chốt chỉ soạn hồ sơ kỳ 2026, nhưng giải trình thường là năm **đã nộp** **[Cần xác nhận]**; file tải lên thì nhập kỳ nào cũng được | Nhóm chốt danh sách kỳ được nhận cho từng loại tài liệu | Nhóm |
| U41 | Lỗi sai luật chỉ lộ sau nhiều năm, khiếu nại chỉ 1 ngày | Hai hạn: lỗi nhìn thấy được theo hạn nghiệm thu; lỗi sai luật theo hạn bảo hành (file 06 mục 3.5) | Nhóm + luật sư (gộp U06) |
| U42 | Khách hàng thân thiết: chưa có gì trong tài liệu và code | Mục 10A.3 | Nhóm |

### 8.4 Chưa có quy tắc: bảo vệ chuyên gia

| # | Chưa define | Hướng giải quyết **[Đề xuất]** | Ai quyết |
|---|---|---|---|
| **U27** | **Hệ quả của việc chỉ xem phiếu:** nhận xong mới thấy file sai loại, không đọc được, quá nhiều, xung đột lợi ích. Lối ra duy nhất hiện nay là rút lui, bị 2 điểm vi phạm | (a) **17/12/2026:** phạm vi là 1 văn bản của 1 kỳ (BR-M63); bỏ giới hạn số khoản chi vì hệ thống không đếm được trong file, khối lượng do khách mô tả trong phiếu. Phần (b) chưa làm: giới hạn MVP. (b) **Trả lại không lỗi** trong 2 giờ sau khi nhận, chọn lý do có sẵn; khách hoàn 100%. Quá 3 lần trong 90 ngày thì admin xem, tránh nhận để xem trộm file | Nhóm (trong plan) |
| U28 | Khách ép làm sai, đưa giấy tờ giả, xúc phạm: chuyên gia **không có nút báo cáo**, dừng thì bị 2 điểm | Nút "Dừng vì khách vi phạm": admin xét, đúng thì không điểm và trả theo phần đã làm. Căn cứ BLDS Đ520.2 | Nhóm |
| U29 | Khiếu nại chỉ cần 1 ký tự, không cần chứng cứ; chuyên gia được giải trình 1 lần trong 1 ngày; thua là 2 điểm, không có phúc tra | Khiếu nại phải chỉ mã tiêu chí + lý do; mỗi bên được xin xét lại 1 lần, do chuyên gia thuế độc lập xem | Nhóm |
| U30 | Từ 6 điểm bị ẩn, từ 9 điểm bị ngưng **ngay lập tức**. **[Luật]** TMĐT Đ17.2.g: phải báo trước ít nhất **5 ngày** trước mọi hạn chế; Đ17.2.đ: bị khóa vẫn phải tải được dữ liệu hợp đồng trong 3 năm | Đủ điểm thì báo, 5 ngày sau mới ẩn/ngưng, trong lúc đó được giải trình | Trí + Phúc |
| U31 | Bị 1 sao thì không được trả lời | Cho chuyên gia phản hồi công khai 1 lần; không xóa đánh giá (TMĐT Đ17.2.h) | Nhóm |

### 8.5 Chưa có quy tắc: bảo vệ nền tảng

| # | Chưa define | Hướng giải quyết **[Đề xuất]** | Ai quyết |
|---|---|---|---|
| **U32** | **Khấu trừ thuế thay chuyên gia.** **[Luật]** NĐ 252 Đ43.1: nền tảng TMĐT có đặt hàng và thanh toán phải khấu trừ, khai, nộp thay thuế GTGT và TNCN cho **từng giao dịch** của cá nhân kinh doanh; lúc khấu trừ là khi giao dịch thành công (Đ44.1.b), khai theo tháng (Đ45.2). Cá nhân doanh thu năm từ 1 tỷ đồng trở xuống được hoàn phần nộp thừa (NĐ 68 Đ12.1, sửa bởi NĐ 141). **[Code]** hệ thống không có khoản này | Thêm dòng "thuế khấu trừ" khi chia tiền; sao kê chuyên gia hiện trước thuế / thuế / thực nhận. **[Luật] Mức cho dịch vụ: GTGT 5% + TNCN 2%** trên doanh thu chuyên gia được hưởng (Luật GTGT Đ12.2.b2; Luật TNCN Đ7.3.c; NĐ 252 Đ44.2). **[Cần xác nhận]**: Shared Hub có thuộc diện này không; tính trên 100% phí hay 60% chuyên gia nhận; GTGT có đang được giảm không | Thịnh + chuyên gia thuế |
| U33 | **Danh tính chuyên gia.** **[Luật]** phải xác thực điện tử họ tên, ngày sinh, số định danh trước khi cho bán (TMĐT Đ17.1.c, NĐ 248 Đ18.1.a); không làm mà khách thiệt hại thì nền tảng có thể **liên đới bồi thường** (Đ17.2.k). **[Code]** chuyên gia tự đổi được tên hiển thị sau khi duyệt | Hợp đồng dùng **tên pháp lý đã duyệt**, đổi tên phải duyệt lại. Xác thực điện tử: làm thật thì nối VNeID, đồ án ghi là giới hạn. Luật còn bắt công khai địa chỉ cư trú người bán (NĐ 248 Đ18.1.c): hỏi luật sư mức chi tiết | Phúc + luật sư |
| U34 | Đã trả tiền chuyên gia sau 7 ngày, khách bị thiệt hại sau đó thì nền tảng lấy gì bồi hoàn | Hợp đồng với chuyên gia ghi nghĩa vụ hoàn lại và quyền trừ vào khoản trả sau | Nhóm + luật sư |
| U35 | Hệ thống sập: chạy lại là mọi hồ sơ quá hạn bị xử lý ngay (chuyên gia 3 điểm, khách tự nghiệm thu) | Admin "bù giờ": dời mọi hạn đúng bằng thời gian sập trước khi chạy lại | Nhóm |
| U36 | Lúc bấm nhận, hệ thống không kiểm tra lại chuyên gia còn đủ điều kiện (chứng chỉ, bị ngưng) | Kiểm tra lại khi nhận | Phúc + Trí |
| U37 | Nền tảng đặt hạn, giữ tiền, xử khiếu nại, và còn **hưởng 50% khi chuyên gia sai**: khó nói "chỉ là trung gian" | Chuyên gia sai thì nền tảng không hưởng lợi (gộp U06); hợp đồng ghi rõ vai trò | Nhóm + luật sư |

### 8.6 Còn từ lần 1

| # | Chỗ hở | Hướng giải quyết **[Đề xuất]** | Ai quyết |
|---|---|---|---|
| U01–U04, U17 | Đầu vào, hợp đồng, tiêu chí, quyền xem file, cờ T1–T3 | Mục 3–6, trong plan | Nhóm duyệt; chuyên gia thuế đọc mục 6 |
| U05 | 1 ngày làm việc cho 11 tiêu chí quyết toán; cùng giá cho hai loại tài liệu rất khác nhau | **17/12/2026:** giá riêng theo loại văn bản đã làm (BR-M64). Thời hạn giữ 1 ngày cho mọi loại vì phạm vi Case là 1 văn bản/1 kỳ và Expert được từ chối trước khi nhận (BR-M63); thời hạn riêng theo loại để khi vận hành thật | Nhóm + chuyên gia thuế |
| U06 | Sai gây thiệt hại thì bồi thường bao nhiêu; thắng khiếu nại chỉ hoàn 50% | Lỗi của chuyên gia: hoàn 100%; mức bồi thường theo file 06 mục 3.5 | Nhóm + luật sư |
| U07 | Người xét khiếu nại chuyên môn là admin | Chuyên gia thuế thứ ba cho ý kiến, admin quyết định | Nhóm |
| U08 | Khách đưa file riêng: bản VERIFIED chỉ lưu kết luận, không gắn với file chuyên gia đã sửa | Bản VERIFIED phải ghi mã băm của file được kết luận | Trí |
| U09 | Trang đặt lịch không hiện thuế. **[Luật]** phải hiện chi tiết tiền **gồm thuế** trước khi đặt (TMĐT Đ12.1.d) | Hiện phí, thuế, tổng | Thịnh + kế toán |
| U10 | Điều khoản, chính sách bảo mật còn là bản nháp | Viết theo mục 4.5 và file 06 | Cả nhóm |
| U11 | Xếp theo còn chỗ → điểm đánh giá, người mới thiệt (`MarketplaceListing.cs:101`) | Mục 10A.1, sửa từ thiết kế ở file 03 mục 8.1 | Trí |
| U12 | EV-03 cho "Không áp dụng" 24 giờ cập nhật kiến thức, lệch TT 109 Đ10.2, Đ12.1 | Sửa trước 01/01/2027 | Phúc |
| U13 | Admin mở được file mọi hồ sơ, không có nhật ký | Chỉ mở khi có khiếu nại; ghi nhật ký | Trí |
| U14 | Hủy sau khi chuyên gia nhận: hệ thống không cho, BLDS Đ520.1 cho | Cho hủy, trả tiền theo phần đã làm | Nhóm |
| U15 | Kho AI ghi sai ngày hiệu lực TT 20/2026 (Công báo: 12/03/2026) | Sửa dữ liệu, soát lại các ngày khác | Người phụ trách kho |
| U16 | Chưa đối chiếu **màn hình soạn 03/TNDN của hệ thống** với mẫu bản gốc. Mẫu gốc đã đọc: phần A–I, chỉ tiêu A1 đến I2; phần kết quả kinh doanh chỉ còn A1 | So từng chỉ tiêu | Cả nhóm |
| U43 | Hồ sơ cấp độ an ninh hệ thống: khi vận hành thật **bắt buộc** (mục 10A.4) | Đồ án ghi là giới hạn; vận hành thật thì lập hồ sơ | Nhóm |

### 8.7 Phát hiện thêm khi liệt kê lại (08/12/2026): chưa có quy tắc nào

| # | Chưa define | Hướng giải quyết **[Đề xuất]** | Ai quyết |
|---|---|---|---|
| **U44** | **Shared Hub là ai trên hợp đồng?** Chưa có tên pháp nhân, nên chưa rõ ai chịu trách nhiệm thay nền tảng | Đồ án ghi "Công ty vận hành Shared Hub (giả định)", nêu là giới hạn | Nhóm + thầy |
| **U45** | **Chuyên gia thứ hai xét khiếu nại:** chọn ai, ai trả tiền, hạn bao lâu. File 02–04 ghi "chờ nhóm quyết" | Chuyên gia đã duyệt, không liên quan hai bên, 1 ngày làm việc; bên thua chịu phí, nền tảng ứng trước | Nhóm |
| **U46** | **"Trả theo phần đã làm" tính thế nào** (dùng khi khách hủy, khách vi phạm) | Phí × số tiêu chí đã chấm ÷ tổng số tiêu chí, tối đa 100% | Nhóm + Thịnh |
| **U47** | **Còn lỗi, khách sửa xong muốn kiểm lại** có phải trả tiền nữa không | Đặt yêu cầu mới, trả phí mới; báo rõ **trước khi trả tiền lần đầu**. Trong lúc yêu cầu còn mở thì sửa được qua 2 lượt hỏi | Nhóm |


---

## 9. Plan code – **chờ Trí duyệt**

Nhánh mới từ `prod`: `feature/review-case-agreement`. Không commit hay push khi chưa được yêu cầu. Không thêm package, không sửa `BE/common`, không đổi route gateway, không đổi message.

### Bước 0 – Sửa lỗi ở mục 8.2 (không đụng DB)

- U18 (**chỉ làm khi nhóm đã quyết**): `VerifiedOutcome` đòi `DisputeRefundPct == 0`. U20: `ProvideInformation` dời hạn khỏi ngày nghỉ, còn tối thiểu 4 giờ. U21: cố định hoàn 100%. U19: thêm ngày nghỉ năm 2027 vào cấu hình.
- **Test:** thắng khiếu nại → không VERIFIED; hạn rơi Chủ nhật → sang thứ Hai.

### Bước 1 – Khóa file tới khi ký (không đụng DB)

- `ReviewCase.cs`: thêm `EnsureFilesVisibleTo(userId)`. Khách luôn được; chuyên gia chỉ khi `IN_REVIEW`, `AWAITING_USER_INFORMATION`, `AWAITING_ACCEPTANCE`, `DISPUTED`.
- Gọi ở `OpenSourceFile`, `OpenAttachment`, `ListAttachments`; `GetReviewCase` không trả nội dung bản nháp và bản sửa khi chưa được xem.
- Chứng từ tải **trước** khi tạo yêu cầu, dùng lại kho tài liệu sẵn có (`UploadDocument`, đã có mã băm); phiếu ghi mã các file này. Nhờ vậy không đụng giới hạn 10 file. Thêm `.xlsx` vào loại file được nhận; chặn xóa file đã nằm trong bộ hồ sơ. Phần gắn file vào phiếu đi cùng bước 3.
- Trả lại không lỗi trong 2 giờ: lý do có sẵn, không ghi vi phạm, hoàn 100% (U27).
- **Test:** trả lại trong 2 giờ → 0 điểm, quá 2 giờ → không cho; chuyên gia chờ nhận / đã từ chối / đã đóng → 404; đang làm → mở được; khách luôn mở được.

### Bước 2 – Tiêu chí đầu ra (không đụng DB)

Bảng `review.review_task` **đã có sẵn và chưa ai dùng** (mã, trạng thái, ghi chú; duy nhất theo hồ sơ + mã).

- `ReviewCriteria.cs`: danh sách mã theo loại tài liệu, hàm kiểm tra quy tắc 6.3.
- `Deliver(...)` nhận thêm bảng chấm; API `/deliver` nhận `criteria[]`; API chi tiết trả về.
- FE `ExpertLiveCase.tsx`: bảng chấm thay 3 ô T1–T3. `ReviewResultView.tsx`: hiện bảng cho khách.
- **Test:** thiếu dòng → từ chối; VERIFIED còn lỗi → từ chối; "Đã sửa" không có bản sửa → từ chối; đủ → qua.

### Bước 3 – Phiếu đầu vào + hợp đồng (**cần 1 migration**)

Một bảng mới `review.review_agreement`, **không sửa cột cũ**:

| Cột | Nội dung |
|---|---|
| `review_case_id` | khóa chính, trỏ tới hồ sơ |
| `brief` (jsonb) | phiếu đầu vào, gồm khối lượng |
| `files` (jsonb) | danh sách file và mã băm, khóa lúc khách gửi |
| `terms`, `terms_hash`, `terms_version` | nguyên văn, SHA-256, phiên bản mẫu |
| `client_name`, `client_signed_at` | khách xác nhận |
| `expert_name`, `expert_signed_at` | trống tới khi chuyên gia nhận |

| API | Việc |
|---|---|
| `POST /review-cases/agreement` | Soạn hợp đồng từ phiếu, trả nguyên văn + mã băm, chưa lưu |
| `POST /review-cases` | Nhận thêm phiếu, họ tên, mã băm. Máy chủ soạn lại; khác mã băm (giá, quy tắc vừa đổi) → báo lỗi, bắt đọc lại |
| `POST /review-cases/{id}/accept` | Nhận thêm họ tên, mã băm, xác nhận không xung đột |
| `GET /review-cases/{id}/agreement` | Hai bên xem lại |

- FE khách: 4 câu hỏi mục 6A.2 trước phiếu, "lấy ở đâu" cạnh từng giấy tờ (6A.3), 6 câu tự kiểm khi nghiệm thu (6A.4).
- FE khách: `ReviewRequestPage.tsx` thêm phiếu, xem hợp đồng, ký. FE chuyên gia: xem phiếu, hợp đồng, "Nhận và ký". Cả hai: nút xem/in hợp đồng.
- Hồ sơ cũ không có hợp đồng: vẫn chạy như trước.
- **Test:** thiếu giấy tờ bắt buộc → từ chối; hạn dưới 4 ngày làm việc → từ chối; thiếu cam kết → từ chối; sai mã băm → từ chối; nhận xong có đủ hai thời điểm; nội dung không đổi sau khi ký.

### Bước 4 – Kiểm tra

`dotnet csharpier format .` → `dotnet build Caps.sln -warnaserror` → `dotnet test Caps.sln` → `npm run lint`, `build`, `test` → chạy thử một hồ sơ từ đặt tới bàn giao → `graphify update .`

### Bước 5 – Xếp hạng theo 10A.1 (không đụng DB, chưa duyệt)

- `MarketplaceListing.cs`:
  - thứ tự = còn chỗ → điểm vi phạm (đã tải sẵn) → điểm hiệu chỉnh → xáo theo ngày;
  - chèn người mới vào vị trí 3, 6, 9;
  - trả thêm cờ `IsNew`.
- `MarketplacePage.tsx`:
  - "Đề xuất" giữ thứ tự server trả về;
  - nhãn người mới;
  - công khai tiêu chí ở ô giải thích cạnh ô sắp xếp **và** mục "Cách xếp chuyên gia" trong `/terms` (vi + en, cùng một câu).
- **Test:**
  - 1 lượt 5 sao không đứng trên 40 lượt 4,9 sao, kể cả khi cả sàn toàn 5 sao;
  - người mới nằm ở vị trí 3, 6, 9;
  - quá 90 ngày thì mất cờ mới;
  - cùng ngày thì cùng thứ tự.

### Không làm trong plan này

U05–U16 (trừ phần đã ghi), U22, U23, U28–U37: chờ nhóm quyết hoặc của người khác; OTP khi ký; chữ ký số; quét mã độc; trang tra mã kết quả; xuất PDF (dùng in của trình duyệt).

**Phụ thuộc:** bước 1 và 2 làm được ngay khi Trí đồng ý plan. Bước 2 cần biết loại tài liệu, lấy từ phiếu ở bước 3; nếu **không** cho migration thì chuyên gia chọn loại lúc bàn giao.

---

## 10. Trả lời hội đồng

| Câu hỏi | Trả lời |
|---|---|
| Hợp đồng ký khi nào? | Khách đề nghị khi gửi yêu cầu; hình thành khi chuyên gia bấm nhận (BLDS Đ400). Trước đó chuyên gia chưa thấy file |
| Bấm nút có phải chữ ký không? | Không phải chữ ký số. Là xác nhận chấp thuận điện tử; hợp đồng điện tử được pháp luật công nhận, giá trị chứng cứ tùy độ tin cậy nên hệ thống lưu nguyên văn và mã băm |
| Đầu vào là gì? | Bộ hồ sơ 5 phần (mục 3.5, mẫu ở 3.6). Phiếu có loại tài liệu, kỳ, mục đích, hạn với cơ quan thuế, câu hỏi, danh mục chứng từ, người ký. Dưới 4 ngày làm việc thì không cho đặt |
| Không biết thuế thì nộp gì? | Trả lời 4 câu hỏi thường, hệ thống chọn loại tài liệu, đưa danh mục giấy tờ kèm chỗ lấy; không phù hợp thì dừng **trước khi trả tiền** (mục 6A) |
| Không biết thuế sao biết kết quả đúng? | Không tự biết hết được, nên có 4 lớp: khách kiểm 6 câu dễ, hệ thống chặn thiếu dòng, chuyên gia chịu phần luật, cơ quan thuế quyết định cuối (mục 6A.4). Đưa ví dụ 6A.6 |
| Thế nào là kết quả sai? | Chấm "Đạt" nhưng trái điều luật có hiệu lực cho kỳ đó, khi tài liệu đã đủ (mục 6A.5) |
| Chuyên gia làm gì? | Xem phiếu → nhận và ký → mở file → chấm từng tiêu chí → hỏi/sửa → kết luận |
| Đánh giá đầu ra bằng gì? | 11 tiêu chí tờ khai, 9 tiêu chí công văn, mỗi tiêu chí có căn cứ. Một dòng chưa đạt thì không VERIFIED |
| VERIFIED mà vẫn bị phạt? | Khách chịu trước cơ quan thuế (Luật QLT Đ12.1); chuyên gia chịu với khách về nội dung đã thẩm định (Đ40.5.d). **Mức bồi thường: đang chờ nhóm chốt (U06)** |
| Cá nhân có được làm dịch vụ thuế? | Được, nếu đủ tiêu chuẩn (Luật QLT Đ40.5.b; NĐ 252 Đ64) |
| Có cam kết đúng 100% không? | Không ai cam kết được kết quả thuế đúng 100%. Nhóm cam kết: mọi thông tin luật có điều khoản và nguồn; chưa chắc thì ghi chưa chắc; thiếu căn cứ thì hệ thống **không cho** VERIFIED |
| Nền tảng bảo vệ chuyên gia thế nào? | Khách chịu về số liệu; khối lượng ghi trong phiếu; được trả lại không lỗi nếu file khác phiếu; mỗi tiêu chí có ghi chú làm chứng cứ; được dừng khi khách vi phạm. **Đây là thiết kế, chưa có trong code** |
| Nền tảng tự bảo vệ thế nào? | Hợp đồng có mã băm, lưu ≥ 3 năm, tên chuyên gia đã duyệt, nghĩa vụ hoàn lại của chuyên gia. Nền tảng **không** miễn được mọi trách nhiệm (TMĐT Đ17.2.k) |
| Có khấu trừ thuế cho chuyên gia không? | **Chưa.** NĐ 252 Đ43 đặt nghĩa vụ này cho nền tảng có đặt hàng và thanh toán; nhóm đã nhận ra và đưa vào việc phải làm (U32) |
| Chuyên gia chép file ra ngoài thì sao? | Phần mềm không chặn được tuyệt đối. Nhóm giảm rủi ro: chỉ mở khi đã ký, cấm trong hợp đồng, khóa lại khi xong |

**Đừng nói:** "chữ ký số" • "được pháp luật bảo đảm" • "đúng 100%" • "Shared Hub không chịu trách nhiệm" • "hạn quyết toán là 31/3" (chỉ đúng khi kỳ kế toán trùng năm dương lịch) • "hệ thống đã có hợp đồng" **khi code chưa xong** • "đã đủ ràng buộc" • "VERIFIED là chắc chắn đúng".

---

## 10A. Đối chiếu 4 ghi chú của hội đồng

| Ghi chú | Trả lời được chưa? | Còn thiếu |
|---|---|---|
| Xếp theo đánh giá thì người mới không được đặt | Thiết kế: **rồi**. Code: **có trên nhánh, chưa commit** (BE + FE, test pass) | Nhóm duyệt 10A.1; file 03 bản local đã sửa (10/12), cần đưa lên Drive; đã xem trên trình duyệt local 10/12 (dữ liệu thử chỉ có người mới nên chưa thấy vị trí 3, 6, 9, phần này có test) |
| Hợp đồng, cam kết thiệt hại | Thiết kế: **rồi**. Code: **chưa** | Nhóm duyệt 10A.2; luật sư xem hợp đồng; cách thu tiền từ chuyên gia |
| Nhiều giai đoạn, khách thân thiết | Giai đoạn: **rồi**. Khách thân thiết: **mới đề xuất** | Nhóm chốt khách thân thiết là gì |
| Cơ chế bảo mật | Luật yêu cầu gì: **rõ rồi**. Hệ thống: **một nửa** | Mục 10A.4 |

### 10A.1 Xếp hạng chuyên gia **[Đề xuất]** (cập nhật 10/12/2026)

**Hiện tại [Code]:** còn chỗ trống → điểm đánh giá trung bình (`MarketplaceListing.cs:101`; trang marketplace xếp y như vậy). Người mới có 0 điểm nên luôn đứng cuối. Người có 1 lượt 5 sao lại đứng trên người có 40 lượt 4,9 sao. Cả hai đều không công bằng.

**Nền tảng lớn làm gì (chỉ ghi điều họ tự công bố):**

| Nền tảng | Tiêu chí họ công bố | Với người mới |
|---|---|---|
| Airbnb | Chất lượng, độ được quan tâm, giá, vị trí; khuyến khích **đa dạng** kết quả | Thuật toán "thiết kế để tin mới xuất hiện tốt" |
| Fiverr | Khớp từ khóa, kết quả cũ, mức hài lòng, tốc độ trả lời; trễ hạn, hủy đơn **làm giảm** hiển thị | Không công bố (diễn đàn đồn có "đẩy người mới", chưa xác minh) |
| Thumbtack | Tốc độ trả lời, đánh giá, hồ sơ, giá mua khách; mục "3 người hợp nhất" cần **≥ 3 đánh giá** và 4,5 sao | Blog kỹ thuật 2016: vẫn gửi yêu cầu cho người mới tới khi biết họ hợp việc gì |
| Upwork | Hồ sơ khớp yêu cầu, thói quen thuê trong từng nhóm việc | Huy hiệu Rising Talent (trang trợ giúp có nhiều bản, tiêu chí lệch nhau) |

Điểm chung: (1) **lọc theo đúng việc trước**, (2) phạt trễ hạn và hủy, (3) không tin điểm của người có quá ít đánh giá, (4) có cơ chế riêng cho người mới. **Không nền tảng nào công bố tỷ lệ chỗ cho người mới**, nên con số dưới đây là của nhóm.

**Đề xuất – chỉ dùng dữ liệu service `expert` đã có, không migration, không gọi thêm service:**

1. **Khách chọn "Cần kiểm tra gì?"** → loại dịch vụ. Đã có: chỉ hiện người được duyệt dịch vụ đó (`serviceCode`).
   - **Không** lọc theo hạn nộp ở marketplace: mọi việc đều hạn 1 ngày làm việc sau khi nhận (FE không hiện SLA, `model.ts`), nên hạn nộp không phân biệt được chuyên gia. Hạn nộp được chặn ở phiếu 3.1.
2. **Lọc 7 điều kiện** (đã có). Người còn chỗ trống đứng trước (đã có).
3. **Nhóm thường:** ít **điểm vi phạm** trong 90 ngày → **điểm đánh giá đã hiệu chỉnh** → xáo theo ngày.
   - Điểm vi phạm đã gồm trễ hạn 1, rút lui 2, khiếu nại đúng 2, không bàn giao 3 (`ViolationRules.cs`), nên một tiêu chí thay được "ít khiếu nại đúng" và "đúng hạn" của bản cũ. Hết 90 ngày thì lỗi cũ không còn tính, nên người cũ không bị phạt mãi.
   - Điểm hiệu chỉnh = (5 × 3 + điểm trung bình × số lượt) ÷ (5 + số lượt): coi như ai cũng có sẵn 5 lượt 3 sao. Đây là cách "trung bình Bayes" (Algolia, Evan Miller), nhưng mốc là **3 cố định**, không lấy trung bình toàn sàn.
   - Vì sao cố định: nếu mốc là trung bình sàn C thì 1 lượt 5 sao vượt 40 lượt 4,9 sao khi C > 4,877 (từ (5C + 5)/6 > (5C + 196)/45). Sàn đánh giá cao (thường 4,8–4,9) sẽ gặp đúng chuyện này. Mốc 3: 1 lượt 5 sao = 3,33, 40 lượt 4,9 = 4,69, đúng với mọi sàn (có test). Cần 28 lượt 5 sao mới vượt 40 lượt 4,9.
   - Phạm vi đúng của câu "1 lượt 5 sao không vượt 40 lượt 4,9 sao": giữa hai người **cũ**, cùng còn chỗ, cùng điểm vi phạm. Người có 1 lượt mà mới duyệt chưa quá 90 ngày là **người mới**, có thể đứng ở vị trí 3 (cố ý, mục 4). Ít điểm vi phạm hơn thì đứng trước bất kể sao (cố ý).
   - Điểm trung bình lưu 2 chữ số thập phân (`numeric(3,2)`), nên "điểm trung bình × số lượt" có thể lệch tổng sao thật tối đa 0,005 × số lượt.
   - Xáo theo ngày: hai người bằng điểm thì đổi chỗ mỗi ngày, tính từ mã chuyên gia + ngày, không lưu gì.
4. **Người mới** = được duyệt dịch vụ chưa quá 90 ngày **và** dưới 5 lượt đánh giá. Mỗi 10 vị trí giữ vị trí **3, 6, 9** cho người mới, **xoay vòng** theo ngày (không ngẫu nhiên): mỗi ngày dịch 3 người, nên có n người mới thì ai cũng lên trang đầu trong ⌈n/3⌉ ngày. Ví dụ duyệt cùng lúc 100 người → tối đa 34 ngày (có test). Thiếu người mới thì nhóm thường lấp vào.
   - Có hạn 90 ngày nên không ai được ưu tiên mãi. Người cũ vẫn giữ 7/10 chỗ.
   - Nhãn "Mới tham gia, đã duyệt hồ sơ" đặt **cạnh** số sao và số lượt thật, không thay thế. Chưa có lượt nào thì ghi "Chưa có đánh giá" thay cho 0 sao. Không được ẩn đánh giá thật (TMĐT Đ17.2.h).
5. **Khách vẫn tự chọn** xếp theo đánh giá, giá, thời gian (đã có).
6. **Không bán vị trí.** Nếu sau này có thì phải công khai (NĐ 248 Đ11.2.b).

**"Phân tích dữ liệu người dùng" – làm đến đâu:**
- **Dùng:** 2 câu trả lời ở bước 1. Khách tự nhập cho chính lần đặt này, và đó là thông tin của doanh nghiệp.
- **Không dùng** lịch sử xem, tìm, đặt của từng người. Nếu dùng thì phải công khai tiêu chí (NĐ 248 Đ11.2.c) và, khi là dữ liệu cá nhân, phải báo trước, giải thích thuật toán và cho khách từ chối (NĐ 356 Đ10.3). Hiện cũng chưa đủ dữ liệu để việc đó có ích.
- **Phân tích ở mức sàn (không theo từng người), mỗi tháng:**
  - tỷ lệ lượt xem và lượt đặt của người mới;
  - số ngày tới lượt đặt đầu tiên;
  - phần lượt đặt của người cũ có giảm không;
  - tỷ lệ khiếu nại đúng của người mới so với người cũ.

  Dùng các số này để chỉnh con số 3/10, không đoán.

**[Luật]** Phải công khai các tiêu chí chính, kể cả 3 vị trí giữ chỗ và cách xáo (TMĐT Đ15.1.đ; NĐ 248 Đ11.1). Phải hiện đánh giá đầy đủ, chính xác (TMĐT Đ17.2.h). EU có quy định tương tự (P2B 2019/1150 Điều 5), dùng để đối chiếu, không áp dụng ở VN.

**Giới hạn:**
- Bảo đảm người mới **được nhìn thấy**, không bảo đảm được đặt.
- Điểm vi phạm tính tuyệt đối, chưa chia theo số việc đã làm, nên người làm nhiều việc dễ có điểm hơn. Muốn chia thì workflow phải gửi số việc hoàn tất sang expert (đổi contract, phải hỏi trước). Chưa làm.
- Chưa ghép theo **ngành** của khách (sản xuất, xây dựng…), vì chuyên gia chưa khai ngành. Thêm khi có trường đó.
- Lĩnh vực của chuyên gia (`ExpertProfile.Fields`) chỉ có 6 mã về thuế và kế toán, và ai được duyệt cũng có `CORPORATE_INCOME_TAX` (`ApplicationRules.cs:29`). Vì vậy lọc theo dịch vụ đã đủ, lọc thêm theo lĩnh vực không loại được ai.

**Nguồn:**
- [Airbnb – thứ hạng tìm kiếm](https://www.airbnb.com/help/article/39)
- [Fiverr – Can't find your Gig](https://help.fiverr.com/hc/en-us/articles/4599361153809-Can-t-find-your-Gig)
- [Thumbtack – rank in search results](https://help.thumbtack.com/article/my-rank-in-search-results)
- [Thumbtack Engineering 2016](https://medium.com/thumbtack-engineering/a-data-driven-approach-to-improving-our-customer-professional-matching-a1e18fe40cc0)
- [Upwork – search features](https://www.upwork.com/resources/how-upwork-search-feature-helps-clients-freelancers-quickly-connect)
- [Upwork – Rising Talent](https://support.upwork.com/hc/en-us/articles/211063228-How-to-become-a-Rising-Talent-on-Upwork)
- [Algolia – Bayesian average](https://www.algolia.com/doc/guides/solutions/ecommerce/relevance-optimization/tutorials/bayesian-average/)
- [Evan Miller](https://evanmiller.org/bayesian-average-ratings.html)
- [Prior-weighted rating và công bằng](https://arxiv.org/html/2207.04369v6)
- [EU P2B 2019/1150](https://eur-lex.europa.eu/eli/reg/2019/1150/oj/eng)

Các trang Fiverr và Upwork chỉ đọc được qua trích đoạn của công cụ tìm kiếm.

#### Bộ lọc marketplace **[Đề xuất]** (10/12/2026)

| Bộ lọc | Hiện trạng | Đề xuất | Lý do |
|---|---|---|---|
| Dịch vụ | Có | Giữ | Điều kiện để được nhận việc |
| Tìm theo tên, chức danh, lĩnh vực, nơi làm | Có | Giữ | File 01 yêu cầu |
| Chỉ người đang nhận việc | Có | Giữ | File 01 yêu cầu |
| **Phí tối đa** | **Có trên nhánh (10/12)**: mọi mức / tối đa 1, 2, 5 triệu | **Thêm** | File 03 có; Upwork và Fiverr đều có lọc theo ngân sách |
| **Kinh nghiệm từ 3/5/10 năm** | **Có trên nhánh (10/12)**; chưa khai số năm thì bị loại khi lọc | **Thêm** | File 03 có; số năm được giữ theo lúc duyệt Gate 1 nên là số đã xác minh; người mới lên sàn nhưng có kinh nghiệm không bị loại |
| Đánh giá từ 4 sao (ít nhất 3 lượt) | Chưa có | **Không làm**, đề nghị sửa file 03 | Loại hết chuyên gia mới (0 lượt), mâu thuẫn với 10A.1; đã có sắp xếp theo điểm hiệu chỉnh |
| Lĩnh vực (danh sách chọn) | Chỉ tìm bằng chữ | Chờ S21 | Lĩnh vực do chuyên gia tự khai |
| Thời gian trả kết quả | Ẩn | Không làm | Mọi việc cùng hạn 1 ngày làm việc (file 01) |
| Tỉnh/thành | Chỉ tìm bằng chữ | Không làm | Ô nhập tự do, không có danh sách chuẩn |

### 10A.2 Cam kết khi khách bị thiệt hại

**[Luật]** Chuyên gia chịu trách nhiệm trước khách về dịch vụ đã cung cấp (Luật QLT Đ40.5.d). Kết quả không đạt hoặc trễ thì khách được **giảm tiền và đòi bồi thường** (BLDS Đ519.4); không thỏa thuận gì khác thì phải bồi thường **toàn bộ** thiệt hại (BLDS Đ360). Nếu theo Luật Thương mại thì phải đủ 3 yếu tố: có vi phạm, có thiệt hại thực tế, vi phạm là nguyên nhân trực tiếp (Đ303), và khách phải chứng minh (Đ304).

| **[Đề xuất]** | |
|---|---|
| Tính là thiệt hại | Tiền phạt do đúng lỗi đó; **tiền chậm nộp** do lỗi đó; chi phí hợp lý để sửa |
| Không tính | Tiền thuế gốc, vì khách vốn phải nộp |
| Trần bồi thường | **Không đặt trần** cho tới khi luật sư xem. Luật mặc định là toàn bộ thiệt hại (BLDS Đ360); tự ghi trần vào hợp đồng mẫu có thể vô hiệu (Đ405.3). Chuyên gia được bảo vệ bằng **phạm vi việc**, không bằng trần |

**Vì sao chọn vậy:** TurboTax, dịch vụ khai thuế lớn ở Mỹ, cam kết: chuyên gia của họ sai làm khách bị phạt thì họ **trả tiền phạt và tiền lãi** ([Expert Responsibility Guarantee](https://turbotax.intuit.com/corp/guarantees.jsp)); phần thuế phát sinh thêm khách tự nộp. Khác nhau phải nói thẳng: bên đó **công ty trả**, còn ở đây **chuyên gia trả**. Tòa Việt Nam có coi tiền chậm nộp là thiệt hại hay không thì chưa rõ, nên phải **ghi thẳng vào hợp đồng**.

**Upwork:** trong điều khoản, Upwork **không phải một bên** của hợp đồng giữa khách và người làm. **Không chép nguyên sang Việt Nam được**: nền tảng ở đây vẫn có thể phải bồi thường hoặc liên đới bồi thường (TMĐT Đ17.2.k).

**Bảo hiểm [Luật]:** chỉ người hành nghề **kế toán** bị buộc mua bảo hiểm trách nhiệm (Luật Kế toán Đ67.6). NĐ 252 Đ64 **không** buộc người làm dịch vụ thuế. Vậy không chắc có quỹ nào sẵn để trả.

| Tình huống | Khách nhận **[Đề xuất]** | Ai chịu | Hiện tại **[Code]** |
|---|---|---|---|
| Không bàn giao | Hoàn 100% | Chuyên gia | Mặc định 100%, admin chỉnh được |
| Trễ, không gây hậu quả | Hoàn 20% | Nền tảng, trừ vào phí | Đã có |
| Trễ làm lỡ hạn thuế | Hoàn 100% + thiệt hại có chứng từ | Chuyên gia | Không có |
| Kết quả sai | Hoàn 100% + thiệt hại có chứng từ | Chuyên gia | Chỉ hoàn 50% |
| Lộ dữ liệu | Bồi thường | Bên làm lộ | Không có |
| Khách đưa giấy tờ sai, chuyên gia không thể biết | Không hoàn | Khách | Không có quy tắc riêng |

**Đòi bồi thường:** khách nộp chứng cứ → chuyên gia giải trình → chuyên gia thuế thứ hai cho ý kiến → Shared Hub quyết định phần **phí** → phần **thiệt hại** hai bên thỏa thuận hoặc ra tòa. Admin không thay được tòa.

**Phải nói thật:** nền tảng **không bảo đảm chắc chắn** thu được tiền từ chuyên gia (U34).

### 10A.3 Các giai đoạn hợp đồng **[Đề xuất]**

| Giai đoạn | Việc xảy ra | Ai bị ràng buộc gì | Dừng ở đây thì sao |
|---|---|---|---|
| 1. Đặt lịch | Khách gửi bộ hồ sơ, xác nhận, trả tiền | Mới là **đề nghị**, chưa có hợp đồng | Hoàn 100% |
| 2. Giao kết | Chuyên gia bấm nhận | **Hợp đồng có hiệu lực** (BLDS Đ400, 401), mở file | Trả lại không lỗi trong 2 giờ: hoàn 100% |
| 3. Thực hiện | Chấm tiêu chí, hỏi thêm | Chuyên gia: đúng hạn, bảo mật. Khách: đưa đủ giấy tờ | Chuyên gia bỏ: hoàn 100%. Khách hủy: trả phần đã làm (BLDS Đ520.1) |
| 4. Bàn giao, nghiệm thu | Khách kiểm 6 câu, đồng ý hoặc khiếu nại | Khách phản hồi đúng hạn | Im lặng: coi như đồng ý, hợp đồng phải ghi rõ |
| 5. Quyết toán | Trả chuyên gia sau 7 ngày, hoặc hoàn khách | Nền tảng | |
| 6. Sau hợp đồng | Khóa file, giữ bí mật, bảo hành chuyên môn | Cả ba | Vẫn có quyền kiện |

**Khách hàng thân thiết:** tài liệu và code **chưa có gì**. Hiểu theo nghĩa khách quay lại nhiều lần **[Đề xuất]**:
- **Là ai:** từ 3 yêu cầu hoàn tất trong 12 tháng, không bị xác định gian dối.
- **Được:** đặt lại chuyên gia cũ bằng một nút, phần A của hồ sơ điền sẵn.
- **Không được:** bỏ qua hợp đồng hay bỏ bước đồng ý giao dữ liệu. Mỗi hồ sơ vẫn xác nhận lại từng lần; làm vậy cũng đáp ứng NĐ 356 Đ7.3.a nếu điều đó áp dụng (xem 4.3).
- **Muốn tặng thưởng thì được, không phải xin phép [Luật]:** từ 26/06/2026, chương trình khách hàng thường xuyên **không phải thông báo** Sở Công Thương (NĐ 239/2026 Đ4.2) và không phải báo cáo kết quả (NĐ 128/2024). Vẫn phải công khai điều kiện (Luật Thương mại Đ97; NĐ 248 Đ10.3).
- **Nhưng đề xuất chưa làm tặng thưởng:** thẻ thành viên phải ghi cả **số CCCD** của khách (NĐ 81/2018 Đ14.2.a), ngược với mục tiêu thu ít dữ liệu. "Đặt lại chuyên gia cũ, điền sẵn" chỉ là tiện ích, không tặng thưởng, nên không rơi vào quy định này.

### 10A.4 Cơ chế bảo mật

| Lớp | Đã có **[Code/cấu hình]** | Chưa có |
|---|---|---|
| Đường truyền | HTTPS ở cổng ngoài; database và kho file không mở ra internet trong cấu hình production | Giữa các service bên trong là HTTP thường |
| Đăng nhập | Mật khẩu băm, khóa khi sai nhiều lần, thu hồi phiên | **Xác thực hai lớp** |
| Quyền xem file | File chỉ mở qua API có kiểm tra quyền | **Chuyên gia mở được trước khi nhận, sau khi từ chối, sau khi đóng; admin có quyền tranh chấp mở được mọi hồ sơ** |
| Lưu trữ | Số tài khoản ngân hàng mã hóa; mỗi service một tài khoản database | **Mã hóa file khách**; lịch xóa; quét mã độc |
| Truy vết | Nhật ký khóa/mở tài khoản | **Nhật ký ai mở file nào** |
| AI | Chạy nội bộ, không gửi hồ sơ ra AI bên ngoài | |
| Pháp lý | | **Bằng chứng đồng ý, chính sách chính thức, quy trình báo lộ dữ liệu 72 giờ** (Luật 91 Đ23) |

**Luật bắt buộc gì [Luật]:**

| Yêu cầu | Căn cứ | Hệ thống |
|---|---|---|
| Ảnh CCCD là dữ liệu **nhạy cảm**: phải phân quyền, giới hạn người xem, có quy trình và biện pháp bảo mật | NĐ 356 Đ4.1.i, Đ4.2 | Phân quyền còn hở |
| Giao dữ liệu nhạy cảm cho người khác phải **mã hóa** khi chuyển | NĐ 356 Đ7.2 | Có HTTPS |
| Dữ liệu cá nhân **trên đám mây** phải mã hóa cả khi **lưu** | NĐ 356 Đ12.4 | **Chưa** (áp dụng nếu thuê máy chủ đám mây) |
| Xác định **cấp độ an ninh** của hệ thống, lập và duyệt hồ sơ; không làm bị phạt 20–30 triệu | NĐ 331/2026 Đ12–13, 18, 21; NĐ 330 Đ24.1 | **Chưa** |
| Báo sự cố: nghiêm trọng trong **24 giờ**, báo cáo trong **72 giờ** | NĐ 331 Đ31.2.d; Luật 91 Đ23 | **Chưa** |

**Shared Hub cấp mấy?** Nếu bị coi là nền tảng TMĐT trung gian (ngành kinh doanh có điều kiện, Luật Đầu tư Phụ lục IV) thì **cấp 3** (NĐ 331 Đ13.2.a); nếu không và dưới 10.000 người có dữ liệu nhạy cảm thì **cấp 2** (Đ12.2). Cấp 2, 3 tự thẩm định, không phải trình Bộ Công an. Đồ án chưa vận hành thương mại nên ghi là giới hạn; **mô hình nào cần luật sư xác nhận**.

**Giữ bí mật không phải tuyệt đối [Luật]:** tổ chức làm dịch vụ thuế phải cung cấp thông tin khi cơ quan thuế yêu cầu bằng văn bản (NĐ 252 Đ60.3); bên khác cũng có nghĩa vụ theo luật (Đ60.5). Hợp đồng phải ghi ngoại lệ này.

**Làm trước 3 việc:** khóa file theo trạng thái (bước 1 của plan), nhật ký mở file, mã hóa file khi lưu.

**Cần kiểm tra:** repo có cấu hình triển khai lai (`docker-compose.tailscale-be.yml`) chạy toàn bộ backend trên **máy cá nhân của thành viên**. Nếu đang dùng thì file khách nằm trên máy đó. Không xem được máy chủ thật nên chưa kết luận.

**Câu nói an toàn:** "Hệ thống đã có HTTPS, phân quyền, AI chạy nội bộ. Nhóm đã đối chiếu NĐ 356 và NĐ 331, tự tìm ra chỗ còn thiếu: quyền xem file, nhật ký, mã hóa file khi lưu, và có kế hoạch sửa." **Không nói** "bảo mật tuyệt đối" hay "đã tuân thủ Luật bảo vệ dữ liệu cá nhân".

---

## 11. Nguồn luật thêm ở file này

Công báo điện tử Chính phủ, đọc ngày 08/12/2026. Các văn bản khác (BLDS, GDĐT, TMĐT, QLT, NĐ 252, NĐ 356, Luật 91, TT 109, Luật AI, BLHS) có link ở [file 06 mục 10](06-customer-and-data-protection-research.md).

| Văn bản | Hiệu lực | Đã đọc |
|---|---|---|
| [Luật Thuế TNDN 67/2025/QH15](https://congbao.chinhphu.vn/van-ban/luat-so-67-2025-qh15-45557.htm) | 01/10/2025, từ kỳ 2025 | Đ5, 8, 9, 10, 16, 18 (một phần), 19, 20 |
| [NĐ 320/2025, hợp nhất 19/VBHN-BTC](https://congbao.chinhphu.vn/van-ban/van-ban-hop-nhat-so-19-vbhn-btc-469710/65708.htm) | 15/12/2025, từ kỳ 2025 | Đ7, 8 và 10 (phần đầu), 9 (khoản 1), 11, 24, 25 (một phần) |
| [TT 20/2026/TT-BTC](https://congbao.chinhphu.vn/van-ban/thong-tu-so-20-2026-tt-btc-469144/63515.htm) | 12/03/2026, từ kỳ 2025; thay TT 78/2014 và 96/2015 | Đ3 (một phần), 10 |
| [NĐ 68/2026/NĐ-CP](https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-68-2026-nd-cp-469047.htm), sửa bởi [NĐ 141/2026](https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-141-2026-nd-cp-469455.htm) | 05/03/2026; NĐ 141 từ 01/01/2026, đổi mức 500 triệu thành 1 tỷ | Đ3–5, 11–14; NĐ 141 Đ1–3. Đ11 còn dẫn NĐ 117/2025, đã bị NĐ 252 thay từ 01/07/2026 |
| NĐ 252/2026 Đ43–46; TMĐT Đ17, 21; NĐ 248 Đ18; BLDS Đ515, 518, 520; Luật TNDN Đ2, 7, 11; Luật QLT Đ12, 37; TMĐT Đ11, 15; NĐ 248 Đ10, 11; Luật Thương mại Đ92, 97, 101, 303–305; BLDS Đ360, 403, 519 | Link ở file 06 | Đọc lại ở lần rà soát 2 |

| [TT 89/2026/TT-BTC](https://vanban.chinhphu.vn/?pageid=27160&docid=218974) (bản ký), [đính chính](https://congbao.chinhphu.vn/van-ban/quyet-dinh-so-2551-qd-btc-470485.htm) | 01/07/2026 | Phụ lục I điểm 6; mẫu 03/TNDN, 03-2 |
| [Luật 09/2026/QH16](https://congbao.chinhphu.vn/van-ban/luat-so-09-2026-qh16-469536.htm) | 24/04/2026; Đ1–3 từ 01/01/2026 | Toàn văn |
| [Luật TNCN 109/2025/QH15](https://congbao.chinhphu.vn/van-ban/luat-so-109-2025-qh15-468671.htm), [NĐ 253/2026](https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-253-2026-nd-cp-469959.htm) | 01/07/2026; thu nhập kinh doanh từ kỳ 2026 | Đ7; NĐ 253 Đ67 |
| [Luật GTGT 48/2024/QH15](https://congbao.chinhphu.vn/van-ban/luat-so-48-2024-qh15-43576.htm) | 01/07/2025 | Đ12 (chưa đối chiếu các luật sửa đổi năm 2025) |
| [NĐ 331/2026/NĐ-CP](https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-331-2026-nd-cp-470334.htm) cấp độ hệ thống | 19/08/2026 | Đ2, 11–13, 18, 20–21, 29–31, 39 |
| [NĐ 81/2018](https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-81-2018-nd-cp-26570.htm), sửa bởi [NĐ 128/2024](https://vanban.chinhphu.vn/?pageid=27160&docid=211405), [NĐ 239/2026](https://vanban.chinhphu.vn/?docid=218591&pageid=27160) khuyến mại | NĐ 239 từ 26/06/2026 | Đ14, 17; NĐ 128, 239 phần điều khoản |
| [Luật Kế toán 88/2015/QH13](https://congbao.chinhphu.vn/thuoc-tinh-van-ban-so-88-2015-qh13-18393) | 01/01/2017 | Đ65, 67 (chưa đối chiếu luật sửa đổi 2024) |

**Nguồn không phải luật:** [lịch nghỉ Tết 2027](https://hatinh.gov.vn/vi/bai-viet/tet-nguyen-dan-2027-cong-chuc-vien-chuc-duoc-nghi-7-ngay-lien-tuc); trang chính thức của TurboTax, Airbnb (đọc được), Upwork (chặn truy cập, chỉ đọc trích đoạn tìm kiếm).

**Mới đọc tiêu đề, chưa đọc nội dung:** Luật TNDN Đ4 (trừ khoản 14a), 12–15. **Chưa đọc:** NĐ 255/2026 về giao dịch liên kết; chính sách giảm thuế GTGT đang áp dụng; miễn giảm thuế TNDN theo nghị quyết riêng.

---

## 12. Dặn session sau

1. Đọc file này, rồi `AGENTS.md`. Trả lời tiếng Việt; code, comment, commit tiếng Anh.
2. **Không nói chắc khi chưa kiểm tra.** Lần trước nói chắc, ra hội đồng bị bác.
3. Hỏi trước khi thêm migration, sửa `BE/common`, đổi message hoặc route.
4. Không đụng các file đang dở: `.vs/*`, `BE/ai-service/.env.example`, `BE/scripts/restart-services.ps1`.
5. Commit không thêm dòng đồng tác giả Claude.
6. Bản gốc file 00–05 ở Google Drive; mọi mục [Đề xuất] phải được nhóm duyệt mới đưa lên.
7. Xong bước nào thì sửa **mục 1 và mục 8** của file này.
