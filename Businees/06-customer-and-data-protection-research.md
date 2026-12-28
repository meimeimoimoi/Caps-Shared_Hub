# 06 – Nghiên cứu: bảo vệ khách hàng và bảo vệ dữ liệu người dùng

- Ngày kiểm tra nguồn: **08/12/2026**. Code đối chiếu: nhánh `prod`, commit `0d9a0765` (đọc code, không chạy).
- Trạng thái: **ĐỀ XUẤT**. Chưa thay thế quy định trong các file 00–05 và chưa sửa code.
- Phạm vi: giữ nguyên MVP (thuế TNDN, dịch vụ Human Verification, hai loại hồ sơ).
- Tài liệu phục vụ đồ án, không phải ý kiến tư vấn pháp lý.

**Cách đọc nhãn**

| Nhãn | Nghĩa |
|---|---|
| **[Luật]** | Đã đọc nguyên văn điều luật trên Công báo điện tử Chính phủ; link ở mục 10 |
| **[Code]** | Đã đọc trong code `prod` |
| **[Đề xuất]** | Quy tắc nhóm đề nghị, luật không ghi sẵn con số này |
| **[Cần xác nhận]** | Chưa đủ căn cứ, không được trình bày như sự thật (mục 8) |

---

## 1. Kết luận

1. **Khách hàng chưa được bảo vệ đúng mức rủi ro.** Một lỗi thẩm định có thể làm khách thiệt hại trăm triệu đồng, còn hệ thống chỉ hoàn 50% phí và cho khiếu nại trong 1 ngày làm việc. Chưa có hợp đồng nào nói ai bồi thường.
2. **Nền tảng đang được nhiều tiền hơn khi khách bị hại.** Hồ sơ bình thường nền tảng giữ 40% phí (mức đang áp dụng); khiếu nại đúng thì nền tảng giữ 50%. Người quyết định khiếu nại lại là admin của nền tảng.
3. **Hồ sơ khách mở quá rộng.** Chuyên gia xem được file gốc trước khi nhận việc, sau khi từ chối và sau khi hồ sơ đóng, không có thời hạn. Không có nhật ký ai đã mở file.
4. **Chưa có bằng chứng khách đã đồng ý.** Ô đồng ý chỉ nằm ở giao diện, không gửi về máy chủ; trang điều khoản ghi "Bản nháp — chưa có hiệu lực". Luật đặt nghĩa vụ chứng minh sự đồng ý lên phía nền tảng.
5. **Điều kiện chuyên gia đang lệch luật ở tiêu chí EV-03.** Thông tư 109/2026 bắt buộc cập nhật kiến thức tối thiểu 24 giờ mỗi năm; hệ thống cho phép chấm "Không áp dụng" và tính như Đạt.
6. **Không ai cam kết trung thực được "kết quả đúng tuyệt đối".** Cam kết làm được: mỗi thông tin pháp luật có điều khoản và link nguồn chính thức, điều gì chưa kiểm chứng thì ghi rõ là chưa.

---

## 2. Phải tách hai loại dữ liệu

Hội đồng nói "CCCD, thông tin nhạy cảm". Luật chia thành hai chế độ khác nhau, tài liệu hiện tại chưa tách.

| Loại | Ví dụ trong hồ sơ | Luật bảo vệ |
|---|---|---|
| **Dữ liệu cá nhân** (gắn với một con người) | Tên, SĐT, email, ngày sinh; bảng lương nhân viên; người ký hóa đơn; ảnh CCCD | [Luật 91/2025][bvdlcn], [NĐ 356/2025][nd356]; mức phạt ở [NĐ 330/2026][nd330] |
| **Thông tin của doanh nghiệp** (người nộp thuế) | Doanh thu, chi phí, hợp đồng, số liệu tờ khai | Nghĩa vụ giữ bí mật của người làm dịch vụ thuế: [NĐ 252/2026][nd252] Đ64.2.b.2; [BLDS][blds] Đ387, Đ517.5–6 |

Hai điểm dễ nói sai trước hội đồng:

- **Số** định danh cá nhân là dữ liệu **cơ bản**; **ảnh** căn cước/CCCD là dữ liệu **nhạy cảm** **[Luật]** (NĐ 356 Đ3.7, Đ4.1.i).
- Người bị lộ có thể **không phải khách hàng**. Công ty tải bảng lương lên thì dữ liệu là của nhân viên họ, những người chưa từng đồng ý với Shared Hub.

---

## 3. Vấn đề A – Sai hoặc trễ thì ai chịu trách nhiệm

Nguồn gốc: *Committee Finding* (hội đồng nêu ngày 07/12/2026).

### 3.1 Bằng chứng

**Chênh lệch số tiền.** Ví dụ khai thiếu 500 triệu đồng tiền thuế, bị phát hiện sau 365 ngày:

| Khoản | Cách tính | Số tiền |
|---|---|---|
| Phạt khai sai | 20% × 500 triệu ([Luật QLT][qlt] Đ44.3.b) | 100 triệu |
| Tiền chậm nộp | 0,03%/ngày × 365 × 500 triệu (Luật QLT Đ16) | 54,75 triệu |
| **Tổng phát sinh thêm** | | **154,75 triệu** |
| Shared Hub hoàn hiện nay | 50% × phí 2 triệu (giả định) | **1 triệu** |

500 triệu tiền thuế là khoản khách vốn phải nộp nên không tính là thiệt hại. Tiền chậm nộp có được bồi thường hay không còn tranh luận được, vì khách đã giữ khoản tiền đó **[Cần xác nhận]**.

**Chênh lệch thời gian:**

| Mốc | Thời hạn |
|---|---|
| Khiếu nại trên Shared Hub | **1 ngày làm việc** **[Code]** |
| Khiếu nại theo [Luật Thương mại][ltm] khi các bên không thỏa thuận | 9 tháng (Đ318.3) |
| Khởi kiện theo Luật Thương mại | 2 năm từ khi quyền bị xâm phạm (Đ319) |
| Khởi kiện hợp đồng theo BLDS | 3 năm từ khi biết hoặc phải biết (Đ429) |
| Khai bổ sung hồ sơ thuế | 5 năm (Luật QLT Đ12.5) |
| Cơ quan thuế phạt khai sai | 5 năm (Luật QLT Đ44.7) |
| Truy thu thuế thiếu và tiền chậm nộp | 10 năm (Luật QLT Đ44.8) |

Sai sót thuế thường lộ ra khi cơ quan thuế kiểm tra, tức là sau khi cửa khiếu nại đã đóng từ lâu.

### 3.2 Luật đã quy định gì

- **Khách vẫn chịu trách nhiệm trước cơ quan thuế**: phải khai chính xác, trung thực, đầy đủ (Luật QLT Đ12.1). Kết quả của chuyên gia không chuyển trách nhiệm này đi. Luật chỉ miễn phạt khi làm theo văn bản của **cơ quan thuế/cơ quan nhà nước**, không nhắc tới ý kiến chuyên gia tư nhân ([NĐ 125/2020][nd125] Đ9.2).
- **Chuyên gia chịu trách nhiệm với khách** về nội dung dịch vụ đã cung cấp (Luật QLT Đ40.5.d). Khách có quyền **vừa** giảm tiền **vừa** đòi bồi thường khi kết quả không đạt hoặc trễ (BLDS Đ519.4). Hoàn một phần phí không làm mất quyền đòi bồi thường.
- **Nền tảng chịu trách nhiệm bồi thường hoặc liên đới bồi thường** nếu không làm đủ nghĩa vụ của mình mà gây thiệt hại cho người mua ([Luật TMĐT][tmdt] Đ17.2.k). Ví dụ: không xác thực danh tính chuyên gia.
- **Điều khoản "Shared Hub không chịu trách nhiệm" có thể vô hiệu**: điều khoản theo mẫu miễn trách nhiệm cho bên soạn hoặc loại bỏ quyền chính đáng của bên kia thì không có hiệu lực, trừ khi có thỏa thuận khác (BLDS Đ405.3, Đ406.3).
- **Quyết định khiếu nại của admin không phải phán quyết.** Khách vẫn được hòa giải, trọng tài hoặc kiện ra tòa (Luật Thương mại Đ317).

### 3.3 Nguyên nhân gốc

Thiết kế coi tranh chấp là chuyện "chia lại tiền phí", chưa coi đó là trách nhiệm hợp đồng. Không có văn bản nào ràng buộc ba bên theo từng hồ sơ.

### 3.4 Các phương án

| Phương án | Ưu điểm | Nhược điểm |
|---|---|---|
| A. Shared Hub tự ký và tự cung cấp dịch vụ thuế | Khách chỉ làm việc với một bên | Trở thành bên cung cấp dịch vụ thuế: doanh nghiệp phải có ít nhất 02 người đủ tiêu chuẩn làm toàn thời gian (NĐ 252 Đ64.1.a) |
| **B. Nền tảng trung gian + thỏa thuận điện tử ba bên cho từng hồ sơ** | Đúng mô hình marketplace; rõ phần việc mỗi bên; có chứng cứ | Phải soạn mẫu và lưu phiên bản; phải hiện tên thật của hai bên |
| C. Chỉ giới thiệu, hai bên tự lo | Ít việc nhất | Không trả lời được câu hỏi của hội đồng; nền tảng đang thu tiền và giữ tiền nên khó nói là chỉ giới thiệu |

**Chọn B.** Hợp đồng điện tử được pháp luật công nhận ([Luật GDĐT][gddt] Đ34–36) và thông điệp dữ liệu được dùng làm chứng cứ, giá trị tùy độ tin cậy của cách tạo, gửi, lưu (Đ11).

### 3.5 Ma trận trách nhiệm **[Đề xuất]**

| Tình huống | Khách nhận | Chuyên gia | Nền tảng |
|---|---|---|---|
| Không bàn giao | Hoàn 100% | 0, tính vi phạm | 0 |
| Trễ ≤ 24 giờ, không gây hậu quả | Giảm 20% (giữ nguyên) | 60% | 20% |
| Trễ làm khách lỡ hạn với cơ quan thuế | Hoàn 100% + thiệt hại thực tế có chứng từ | Bồi thường phần do lỗi mình | 0 phí |
| Kết quả sai trong phạm vi T1–T6 | Hoàn 100% + thiệt hại thực tế có chứng từ | Bồi thường phần do lỗi mình | 0 phí; liên đới nếu chính nền tảng vi phạm nghĩa vụ |
| Khách đưa giấy tờ sai/giả, chuyên gia không thể biết | Không hoàn | Nhận đủ | Nhận đủ |
| Hai bên cùng có lỗi | Chia theo mức lỗi (BLDS Đ363) | Theo mức lỗi | 0 phí nếu chuyên gia có lỗi |
| Chuyên gia làm lộ hồ sơ | Bồi thường (BLDS Đ517.6) | Chịu toàn bộ, khóa tài khoản | Liên đới nếu bảo mật kém |
| Hệ thống bị lộ dữ liệu | Bồi thường theo luật | Không | Chịu ([Luật 91/2025][bvdlcn] Đ37.1.g) |

Kèm theo bốn quy tắc:

1. **Khiếu nại đúng thì nền tảng không hưởng phí.** Code hiện tại `new(refund, Fee - refund, 0)` để nền tảng giữ 50% ([ReviewCase.Closing.cs](../BE/workflow/Domain/Review/ReviewCase.Closing.cs)).
2. **Khiếu nại 5 ngày làm việc** thay cho 1.
3. **Bảo hành chuyên môn 9 tháng** từ ngày bàn giao, mở khi có văn bản của cơ quan thuế hoặc chứng cứ sai trong phạm vi T1–T6. Chọn 9 tháng để không thấp hơn mức mặc định của Luật Thương mại Đ318.3. Hết 9 tháng khách vẫn có quyền khởi kiện.
4. **Người xét khiếu nại chuyên môn phải là chuyên gia thuế khác**, admin chỉ lo thủ tục; có một lần xem xét lại.

Mức trần bồi thường: **[Cần xác nhận]** với luật sư vì liên quan BLDS Đ405.3. Dù có trần cũng không áp dụng cho cố ý và làm lộ dữ liệu.

### 3.6 Nội dung thỏa thuận cho từng hồ sơ **[Đề xuất]**

Khách xác nhận trước khi thanh toán, có hiệu lực khi chuyên gia bấm nhận, cả hai xem lại được. Thiết kế chi tiết: [file 07](07-flow5-booking-handoff.md) mục 4.

1. Tên thật các bên, mã số thuế của khách, chứng chỉ của chuyên gia.
2. Tài liệu được kiểm tra: tên, phiên bản, mã băm của file.
3. Phạm vi T1–T6 và **những gì không kiểm tra** (tính thật của hóa đơn, giao dịch ngoài hồ sơ).
4. Hạn bàn giao và **hạn pháp lý của khách**.
5. Phí, cách giữ tiền, hủy, hoàn tiền.
6. Trách nhiệm từng bên theo ma trận 3.5; bất khả kháng.
7. Phụ lục dữ liệu cá nhân, đủ 7 nội dung của NĐ 356 Đ7.1.
8. Khiếu nại, bảo hành, quyền ra trọng tài/tòa.

**Mâu thuẫn phải giải quyết:** file 03 mục 14.6 giấu thông tin liên hệ của hai bên với nhau, trong khi luật yêu cầu công khai tên, địa chỉ người bán (Luật TMĐT Đ17.1.d, Đ21.1.b; [NĐ 248/2026][nd248] Đ18.1.c). Đề xuất: hiện **tên thật và chứng chỉ**, vẫn giấu SĐT/email; phần địa chỉ cư trú **[Cần xác nhận]**.

### 3.7 Nghiệm thu

- Không tạo được hồ sơ trả phí nếu chưa có thỏa thuận được hai bên chấp nhận.
- Khiếu nại đúng → bút toán phí nền tảng bằng 0.
- Khiếu nại đúng → tài liệu **không** còn nhãn VERIFIED. Hiện code vẫn giữ nhãn này khi hoàn 50%.
- Đặt lịch khi hạn pháp lý ngắn hơn tổng thời gian xử lý → bị chặn.

---

## 4. Vấn đề B – Hồ sơ khách mở quá rộng

Nguồn gốc: *Committee Finding* (lo lộ CCCD) và *Internal Gap* (đọc code thấy thêm).

### 4.1 Ai đang xem được file của khách **[Code]**

| Thời điểm | Chuyên gia | Nên là **[Đề xuất]** |
|---|---|---|
| Chưa thanh toán | Không | Không |
| Đã trả tiền, chờ chuyên gia nhận | **Toàn bộ file** | Chỉ tóm tắt: loại hồ sơ, kỳ thuế, số trang, yêu cầu |
| Chuyên gia từ chối, hết hạn, rút lui | **Vẫn toàn bộ file** | Không |
| Đang làm | Toàn bộ | Toàn bộ, xem trên web, có đóng dấu tên người xem |
| Đã đóng | **Vẫn toàn bộ, không thời hạn** | Không; mở lại khi có bảo hành |

Nguyên nhân nằm ở một hàm duy nhất: `EnsureVisibleTo` trong [ReviewCase.cs](../BE/workflow/Domain/Review/ReviewCase.cs) chỉ kiểm tra "đã trả tiền chưa".

Phía quản trị: người có quyền xử lý tranh chấp tải được file của **mọi** hồ sơ, kể cả hồ sơ không tranh chấp ([AdminDisputesController.cs](../BE/workflow/Api/Controllers/AdminDisputesController.cs)). Service workflow **không ghi nhật ký** ai đã mở file hay đọc chat.

### 4.2 Luật yêu cầu gì

| Yêu cầu | Căn cứ | Mức phạt tổ chức (NĐ 330/2026) |
|---|---|---|
| Chỉ xử lý đúng mục đích, không giữ lâu hơn cần thiết | Luật 91 Đ3.2–3 | 20–40 triệu (Đ39.1) |
| Không giao dữ liệu cho người khác khi chưa có sự đồng ý | Luật 91 Đ15, Đ17 | 20–30 triệu, gấp đôi nếu nhạy cảm (Đ49.2) |
| Thỏa thuận với bên nhận dữ liệu, đủ 7 nội dung | NĐ 356 Đ7.1 | 20–30 triệu (Đ52.1) |
| Giao dữ liệu nhạy cảm phải có biện pháp bảo mật | NĐ 356 Đ7.2 | 50–80 triệu (Đ52.3) |
| Quy trình kiểm soát chia sẻ nội bộ | NĐ 356 Đ7.4 | 20–30 triệu (Đ52.1) |
| Dữ liệu trên đám mây phải mã hóa khi lưu và khi truyền | NĐ 356 Đ12.4 | Chưa đối chiếu điểm cụ thể |

Cá nhân vi phạm chịu một nửa mức của tổ chức. Nếu công khai hoặc mua bán trái phép thông tin riêng trên mạng, thu lợi từ 50 triệu hoặc gây thiệt hại từ 100 triệu hoặc làm giảm uy tín, có thể bị xử lý hình sự ([BLHS][blhs] Đ288).

Cam kết bảo mật hiện có (`PROFESSIONAL_CONDUCT`) được lưu nguyên văn và thời điểm, đây là điểm tốt. Nhưng nó chỉ một câu chung, ký một lần khi nộp hồ sơ, nên chưa đủ 7 nội dung của NĐ 356 Đ7.1.

### 4.3 Quy tắc file khi đặt lịch **[Đề xuất]**

| Quy tắc | Chi tiết |
|---|---|
| Không nhận | Ảnh CCCD/hộ chiếu, thẻ ngân hàng, sổ bảo hiểm, hồ sơ sức khỏe |
| Phải che trước khi tải | Số CCCD, số tài khoản, SĐT, địa chỉ nhà trong bảng lương và danh sách nhân viên |
| Khách phải xác nhận | Có quyền dùng dữ liệu; đã che thông tin người khác; đồng ý giao cho **đúng chuyên gia được chọn** |
| Hệ thống phải làm | Quét mã độc; phát hiện dãy 12 chữ số/ảnh giấy tờ rồi cảnh báo; giới hạn loại và dung lượng |
| Chuyên gia thấy dữ liệu thừa | Bấm "Báo dữ liệu thừa" → khóa file, yêu cầu khách thay bản đã che |

Danh sách "không nhận" dựa trên giả định thẩm định hai loại hồ sơ MVP không cần các giấy tờ đó **[Cần xác nhận]** với chuyên gia thuế.

### 4.4 Phương án

| Phương án | Đánh giá |
|---|---|
| A. Giữ nguyên, thêm cam kết bảo mật | Rẻ nhưng chỉ xử lý được **sau khi** đã lộ |
| **B. Quyền theo trạng thái hồ sơ + nhật ký + che trước khi tải** | **Chọn.** Sửa ở một hàm chung, hiệu quả lớn nhất |
| C. Phòng dữ liệu ảo, cấm tải, DRM | Vượt phạm vi đồ án |

### 4.5 Nghiệm thu

- Chuyên gia chưa nhận / đã từ chối / hồ sơ đã đóng: gọi API mở file trả 404.
- Admin mở file của hồ sơ không có tranh chấp: bị từ chối. Có tranh chấp: phải nhập lý do.
- Mỗi lần mở file sinh một dòng nhật ký: ai, lúc nào, file nào, lý do; không sửa hay xóa được.

---

## 5. Vấn đề C – Đồng ý, quyền của chủ dữ liệu, lưu trữ, sự cố

Nguồn gốc: *Internal Gap*.

| Mã | Chỗ chưa define | Hiện trạng | Luật yêu cầu | Quy tắc đề xuất |
|---|---|---|---|---|
| C1 | Đồng ý khi đăng ký và đặt lịch | Ô tích chỉ ở giao diện; API đăng ký chỉ nhận email, mật khẩu, tên | Phải chứng minh được ai, lúc nào, đồng ý gì; **nghĩa vụ chứng minh thuộc bên kiểm soát**; không mặc định, không gộp (Luật 91 Đ9; NĐ 356 Đ6). Phạt 30–50 triệu (NĐ 330 Đ43.1) | Lưu người, thời điểm, phiên bản văn bản, từng mục đích riêng |
| C2 | Điều khoản và chính sách | "Bản nháp — chưa có hiệu lực" | Phải công khai chính sách bảo mật, quyền và nghĩa vụ, cách giải quyết khiếu nại, hoàn tiền và có cơ chế đồng ý **trước khi mở tài khoản** (Luật TMĐT Đ11; NĐ 248 Đ5, Đ7, Đ16) | Ban hành phiên bản 1.0 có ngày hiệu lực |
| C3 | Quyền xem, sửa, xóa, rút đồng ý | Không có chức năng hay đầu mối | Phản hồi trong **2 ngày làm việc**; ngừng xử lý 15 ngày; xem/sửa 10 ngày; xóa 20 ngày; có trường hợp dài hơn (NĐ 356 Đ5). Phạt 10–20 triệu (NĐ 330 Đ44.1) | Một trang "Dữ liệu của tôi" gửi yêu cầu; admin xử lý có đồng hồ đếm hạn |
| C4 | Thời hạn lưu | Không xóa gì; riêng file 03 ghi 10 năm cho audit và thanh toán | Chỉ lưu trong thời gian cần thiết (Luật 91 Đ3.3), xóa khi xong mục đích (Đ14); dữ liệu hợp đồng phải truy cập được ≥ 3 năm (Luật TMĐT Đ17.2.i) | Bảng 5.1 |
| C5 | Lộ dữ liệu | Không có quy trình | Khi vi phạm có thể xâm phạm danh dự, tài sản… của chủ thể dữ liệu: thông báo cơ quan chuyên trách **chậm nhất 72 giờ** từ khi phát hiện, lập biên bản (Luật 91 Đ23). Không báo: 20–40 triệu; báo muộn: 40–60 triệu (NĐ 330 Đ54) | Quy trình 5.2 |
| C6 | Vai trò các bên | Không nêu | Luật 91 Đ2 chia bên kiểm soát, bên xử lý, bên thứ ba | Shared Hub: kiểm soát và xử lý dữ liệu tài khoản. Khách doanh nghiệp: kiểm soát dữ liệu nhân viên họ. Chuyên gia: bên nhận theo thỏa thuận **[Cần xác nhận]** |
| C7 | AI đọc CV chuyên gia | Tự động, không thấy thông báo hay quyền từ chối | Phải thông báo, giải thích nguyên lý, cho quyền từ chối (NĐ 356 Đ10.3) | Thông báo ngay chỗ tải CV; cho chọn xét duyệt hoàn toàn bằng người |
| C8 | Đăng nhập hai lớp | Không có | Hệ thống AI/đám mây phải có xác thực, kiểm soát truy cập (Luật 91 Đ30) | Bắt buộc với chuyên gia và admin |
| C9 | Mã hóa khi lưu | Không thấy cấu hình cho kho file và CSDL (số tài khoản ngân hàng đã mã hóa riêng) | NĐ 356 Đ12.4 nếu dùng đám mây | Mã hóa ổ đĩa hoặc kho file |
| C10 | Đánh giá tác động, người phụ trách | Chưa có | Hồ sơ trong 60 ngày (Luật 91 Đ21); chỉ định người (Đ33.2); doanh nghiệp nhỏ/khởi nghiệp được miễn có điều kiện, **mất miễn trừ khi trực tiếp xử lý dữ liệu nhạy cảm** (Đ38; NĐ 356 Đ41) | Thêm lý do để không nhận ảnh CCCD |

### 5.1 Lịch lưu trữ **[Đề xuất]**

| Dữ liệu | Thời hạn | Lý do |
|---|---|---|
| File và chat của hồ sơ hoàn thành | Khóa lại, giữ 3 năm rồi xóa | Luật TMĐT Đ17.2.i; trùng thời hiệu BLDS Đ429 |
| File của hồ sơ chuyên gia không nhận | Chuyên gia mất quyền ngay | Hết mục đích |
| Hồ sơ ứng viên chuyên gia bị loại | 12 tháng | Cho nộp lại, xử lý khiếu nại |
| Giao dịch tiền | 10 năm như file 03 | Theo kế toán **[Cần xác nhận]** |
| Bằng chứng đồng ý | Bằng thời gian giữ dữ liệu + 3 năm | Nghĩa vụ chứng minh |

### 5.2 Quy trình lộ dữ liệu **[Đề xuất]**

Giờ 0 phát hiện, ghi nhận → giờ 4 khóa tài khoản/khóa truy cập → giờ 24 xác định ai, dữ liệu nào → **trước giờ 72 gửi thông báo cho cơ quan chuyên trách** → báo người bị ảnh hưởng kèm hướng dẫn tự bảo vệ → khắc phục, báo cáo.

---

## 6. Vấn đề D – "Thông tin pháp luật phải đúng"

Nguồn gốc: *Committee Finding*.

### 6.1 Lỗi tìm được khi đối chiếu tài liệu với luật

| # | Đang ghi | Luật ghi | Mức |
|---|---|---|---|
| D1 | EV-03 được chấm "Không áp dụng", tính như Đạt ([appsettings.json](../BE/expert/Api/appsettings.json), file 03 dòng 47) | Người làm dịch vụ thuế phải cập nhật kiến thức **hằng năm, tối thiểu 24 giờ**, trừ năm dự đánh giá năng lực ([TT 109/2026][tt109] Đ10.2, Đ12.1). Chuyển tiếp tới 31/12/2026 chỉ ghi cho **nhân viên đại lý thuế** đang hoạt động trước 24/07/2026 (Đ17.3) | **Cao, gấp**: từ 01/01/2027 phần chuyển tiếp hết, đúng mùa quyết toán |
| D2 | Hạn nộp kỳ 2026 là "cuối tháng thứ 3 năm 2027" (file 00 dòng 437) | Ngày cuối cùng của tháng thứ 03 **kể từ ngày kết thúc kỳ quyết toán**; kỳ này theo kỳ kế toán năm của doanh nghiệp (NĐ 252 Đ10) | Trung bình: chỉ đúng khi kỳ kế toán trùng năm dương lịch |
| D3 | Chỉ dẫn luật về thuế | Không dẫn luật nào về dữ liệu cá nhân, TMĐT, hợp đồng, AI | Cao |
| D4 | Mẫu 03/TNDN theo TT 89/2026 và phụ lục 03-2, 03-5, 03-8 | Thông tư có thật, hiệu lực 01/07/2026; **chưa mở được nội dung mẫu**. QĐ 2551/QĐ-BTC đính chính thông tư này nhưng chỉ ở mẫu hộ kinh doanh | **[Cần xác nhận]** |

### 6.2 Quy tắc đúng nguồn **[Đề xuất]**

1. Kho AI chỉ nạp văn bản từ nguồn nhà nước, có số hiệu, ngày hiệu lực, tình trạng.
2. Mỗi câu trả lời về luật phải dẫn điều, khoản, link; không tìm thấy thì trả lời "chưa đủ căn cứ" và gợi ý chuyên gia.
3. Văn bản bị sửa hoặc thay: gắn cờ mọi câu trả lời và mẫu đang dùng nó, tạm khóa tới khi kiểm duyệt.
4. Ghi rõ **ngày dữ liệu luật được cập nhật** trên từng kết quả.
5. Nhãn VERIFIED phải kèm câu: "Đã kiểm tra theo T1–T6 trên phiên bản …, theo luật hiệu lực ngày …; không thay quyết định của cơ quan thuế".
6. Người dùng luôn biết mình đang dùng AI ([Luật AI][ai] Đ11.1).

**Mức rủi ro AI.** Danh mục rủi ro cao ([QĐ 33/2026][qd33]) gồm giáo dục, dân tộc và tôn giáo, y tế, ngân hàng, tố tụng, giao thông; **không có tư vấn thuế**. Rủi ro trung bình khi người dùng không nhận ra mình đang dùng AI ([NĐ 142/2026][nd142] Đ9), nên gắn nhãn AI rõ là cách giảm rủi ro. Nhóm vẫn phải tự phân loại và chịu trách nhiệm.

---

## 7. Các tình huống giả định

### 7.1 Kết quả sai hoặc trễ

| # | Tình huống | Ai chịu trách nhiệm | Shared Hub xử lý **[Đề xuất]** |
|---|---|---|---|
| 1 | Chuyên gia trễ, khách lỡ hạn nộp | Khách với cơ quan thuế; chuyên gia với khách (BLDS Đ351, Đ519.4) | Hoàn 100% + thiệt hại có chứng từ. Phòng ngừa: bắt nhập hạn pháp lý, chặn đặt sát hạn |
| 2 | VERIFIED nhưng cơ quan thuế kết luận khai thiếu | Khách nộp phạt 20% + chậm nộp (Luật QLT Đ44.3.b, Đ16); chuyên gia bồi thường nếu lỗi nằm trong T1–T6 (Đ40.5.d) | Mở bảo hành, chuyên gia thuế độc lập xét, gỡ VERIFIED |
| 3 | Khách phát hiện sai **trước** khi có quyết định kiểm tra | Không bị phạt nếu khai bổ sung và nộp đủ (Luật QLT Đ44.2.a); vẫn phải nộp tiền chậm nộp | **Báo khách khai bổ sung ngay**, chuyên gia sửa miễn phí. Khách có nghĩa vụ hạn chế thiệt hại (Luật Thương mại Đ305) |
| 4 | Luật thay đổi sau khi bàn giao | Chuyên gia không có lỗi nếu đúng luật lúc bàn giao | Kết quả ghi ngày luật áp dụng; cảnh báo khách |
| 5 | CANNOT_VERIFY, khách đòi lại tiền | Tùy hợp đồng: nếu chuyên gia đã làm đủ và nêu lý do thì đã thực hiện nghĩa vụ | Phải nêu rõ **trước thanh toán** rằng CANNOT_VERIFY là kết quả hợp lệ; thiếu lý do thì hoàn |
| 6 | AI soạn sai, khách tự nộp, không qua chuyên gia | Khách chịu với cơ quan thuế; nền tảng có thể bị đòi bồi thường dân sự (Luật AI Đ29.1) | Nhãn AI, bản nháp có dấu "chưa thẩm định" |
| 7 | AI sai gây thiệt hại đáng kể về tài sản | Nhà cung cấp/bên triển khai báo sơ bộ trong **05 ngày làm việc**, báo chính thức trong 15 ngày tiếp theo (NĐ 142 Đ19) | Bổ sung vào quy trình sự cố |

### 7.2 Gian dối và trốn thuế

| # | Tình huống | Ai chịu trách nhiệm | Shared Hub xử lý **[Đề xuất]** |
|---|---|---|---|
| 8 | Khách đưa hóa đơn giả, chuyên gia không biết | Khách: phạt 1–3 lần số thuế trốn (Luật QLT Đ44.3.c), từ 100 triệu có thể hình sự (BLHS Đ200) | Không hoàn phí; chuyên gia không bị điểm vi phạm nếu đã kiểm đủ T1–T6 |
| 9 | Chuyên gia **cố ý** giúp trốn thuế | Chuyên gia chịu trách nhiệm pháp luật và bồi thường theo hợp đồng (NĐ 252 Đ64.2.b.1); có thể là đồng phạm (BLHS Đ17, đòi hỏi cố ý). Sai sót vô ý không phải đồng phạm | Khóa tài khoản, giữ tiền, lưu chứng cứ |
| 10 | Chuyên gia phát hiện khách trốn thuế | Vừa phải giữ bí mật (NĐ 252 Đ64.2.b.2), vừa có nhiệm vụ tố giác vi phạm thuế (Luật QLT Đ40.3.c). Riêng **tội** không tố giác: Điều 390 BLHS viện dẫn Đ389 và Đ14, hai danh sách này **không có** Đ200 trốn thuế | Dừng, không cấp VERIFIED, ghi lý do, trả phần việc đã làm. Có báo cơ quan hay không: **[Cần xác nhận]** với luật sư |
| 11 | Chứng chỉ chuyên gia là giả | Nền tảng có thể liên đới (Luật TMĐT Đ17.2.k) | Tra kết quả đánh giá công khai trên trang Cục Thuế (TT 109 Đ8), lưu ảnh tra cứu trước khi duyệt |
| 12 | Chuyên gia thuê người khác làm | Cấm nếu khách không đồng ý (BLDS Đ517.2); lộ dữ liệu cho người thứ ba | Cam kết tự làm; vi phạm nặng |
| 13 | Chuyên gia làm cho đối thủ hoặc người nhà của khách | Phải giữ bí mật thông tin của khách (NĐ 252 Đ64.2.b.2; BLDS Đ517.5) | Khai xung đột lợi ích trước khi nhận; code hiện chưa có bước này |

### 7.3 Dữ liệu

| # | Tình huống | Ai chịu trách nhiệm | Shared Hub xử lý **[Đề xuất]** |
|---|---|---|---|
| 14 | Chuyên gia tải hồ sơ khách rồi phát tán | Chuyên gia: phạt hành chính 20–30 triệu nếu gây thiệt hại cho người có dữ liệu (NĐ 330 Đ42.2), bồi thường, có thể hình sự (BLHS Đ288) | Nhật ký và dấu tên người xem là chứng cứ; khóa; thông báo 72 giờ |
| 15 | Khách tải ảnh CCCD không cần thiết rồi bị lộ | Nền tảng vẫn là bên đang lưu dữ liệu nhạy cảm | Chặn từ lúc tải; lỡ có thì xóa bản gốc, yêu cầu bản che |
| 16 | Hệ thống bị hack | Nền tảng; 72 giờ (Luật 91 Đ23) | Quy trình 5.2 |
| 17 | Admin tò mò mở hồ sơ | Nền tảng thiếu kiểm soát nội bộ (NĐ 356 Đ7.4) | Chỉ mở khi có tranh chấp, có lý do, có nhật ký |
| 18 | Nhân viên của công ty khách yêu cầu xóa tên mình khỏi bảng lương | Họ là chủ thể dữ liệu, có quyền (Luật 91 Đ4) | Trả lời trong 2 ngày làm việc, chuyển công ty khách cùng xử lý, che dữ liệu |
| 19 | Khách đòi xóa khi đang tranh chấp | Không xóa được thì phải thông báo lý do (Luật 91 Đ14) | Khóa truy cập, giữ tới khi xong, rồi xóa theo lịch |
| 20 | Cơ quan thuế/công an yêu cầu cung cấp hồ sơ | Được chuyển giao theo yêu cầu cơ quan có thẩm quyền (Luật 91 Đ17.1.đ) | Chỉ theo **văn bản**, đúng phạm vi, ghi sổ; báo khách nếu luật không cấm |
| 21 | Tài khoản khách bị chiếm | Phụ thuộc lỗi bên nào | Đăng nhập hai lớp, báo đăng nhập lạ, thu hồi phiên (đã có) |

### 7.4 Nền tảng

| # | Tình huống | Căn cứ | Shared Hub xử lý **[Đề xuất]** |
|---|---|---|---|
| 22 | Khách muốn hủy giữa chừng (hiện không hủy được sau khi chuyên gia nhận) | Khách có quyền đơn phương chấm dứt, trả phần đã làm và bồi thường (BLDS Đ520.1); nền tảng phải công khai chính sách chấm dứt và hoàn tiền (Luật TMĐT Đ11.3.c) | Cho hủy; trả theo tiến độ đã ghi nhận |
| 23 | Khách lạm dụng khiếu nại để lấy tiền | Bên khiếu nại phải chứng minh | Bắt buộc chỉ ra lỗi T1–T6 + chứng cứ; khiếu nại sai nhiều lần thì giới hạn |
| 24 | Khách kiện sau khi admin đã quyết định | Quyền khởi kiện vẫn còn | Xuất bộ chứng cứ: thỏa thuận, file, lịch sử, nhật ký |
| 25 | Nền tảng tạm khóa hoặc ẩn chuyên gia ngay | Phải báo trước **ít nhất 05 ngày**, trừ khi cơ quan nhà nước yêu cầu (Luật TMĐT Đ17.2.g) | Thêm bước báo trước; khóa khẩn cấp vì an toàn dữ liệu **[Cần xác nhận]** |
| 26 | Nền tảng giữ tiền rồi ngừng hoạt động | Cơ chế giữ tiền, đối soát, rút tiền phải ghi trong hợp đồng điện tử với người bán (NĐ 248 Đ26.2.b) | Điều khoản giữ tiền và phương án hoàn khi đóng cửa |

---

## 8. Chưa xác minh được – không trình bày như sự thật

**Cần luật sư:** Shared Hub thuộc mô hình TMĐT nào và thủ tục đăng ký (nền tảng trung gian là ngành nghề kinh doanh có điều kiện, [Luật Đầu tư][dautu] Phụ lục IV); áp dụng Luật Thương mại hay BLDS; khách doanh nghiệp có được coi là người tiêu dùng không (định nghĩa loại trừ mục đích thương mại, [Luật BVQLNTD][ntd] Đ3.1); hiệu lực của trần bồi thường; có phải "dịch vụ xử lý dữ liệu cá nhân" cần giấy chứng nhận không (NĐ 356 Đ21); giữ tiền có cần giấy phép trung gian thanh toán không ([NĐ 52/2024][nd52]); công khai địa chỉ chuyên gia; nghĩa vụ tố giác ở tình huống 10; vai trò dữ liệu của chuyên gia.

**Cần chuyên gia thuế:** nội dung mẫu 03/TNDN và phụ lục trong TT 89/2026; hồ sơ tối thiểu, có cần giấy tờ tùy thân không; nền tảng có phải khấu trừ, nộp thay thuế của chuyên gia cá nhân không (NĐ 252 Đ43, Đ46).

**Chưa đọc:** Luật Kế toán (thời hạn lưu chứng từ), Luật Luật sư, sửa đổi BLHS sau bản hợp nhất 05/09/2025 (nếu có).

**Vận hành thật hay đồ án:** các mức phạt trên áp dụng khi vận hành thật. Với đồ án: **chỉ dùng dữ liệu giả khi demo**, không nhận CCCD hay hồ sơ thuế thật.

---

## 9. Thứ tự làm **[Đề xuất]**

| Ưu tiên | Việc | Ai | Đụng DB/hợp đồng message |
|---|---|---|---|
| **P0** | Chuyên gia chỉ mở file khi đang làm; admin chỉ khi có tranh chấp | Trí | Không |
| **P0** | Khiếu nại đúng: phí nền tảng = 0 và gỡ VERIFIED | Trí + Thịnh | Cần kiểm tra billing |
| **P0** | EV-03: yêu cầu giấy xác nhận 24 giờ (hoặc bằng chứng dự đánh giá năng lực trong năm), kiểm tra lại mỗi năm, kịp trước 01/01/2027 | Phúc | Không (cấu hình) |
| **P0** | Lưu bằng chứng đồng ý; ban hành Điều khoản và Chính sách 1.0 | Cả nhóm | Có |
| **P1** | Thỏa thuận theo hồ sơ + phụ lục dữ liệu; nhập hạn pháp lý | Trí | Có |
| **P1** | Nhật ký mở file; quy tắc file khi đặt lịch | Trí | Có |
| **P1** | Khiếu nại 5 ngày, bảo hành 9 tháng, người xét độc lập | Trí + Thịnh | Có |
| **P2** | Trang "Dữ liệu của tôi", lịch xóa, hai lớp, quét mã độc, mã hóa | Chia sau | Có |

---

## 10. Nguồn

Tất cả từ Công báo điện tử Chính phủ, kiểm tra ngày 08/12/2026.

| Văn bản | Hiệu lực | Ghi chú |
|---|---|---|
| [Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15][bvdlcn] | 01/01/2026 | |
| [Nghị định 356/2025/NĐ-CP][nd356] | 01/01/2026 | Chi tiết Luật 91/2025 |
| [Nghị định 330/2026/NĐ-CP][nd330] | 19/08/2026 | Xử phạt |
| [Luật Thương mại điện tử 122/2025/QH15][tmdt] | 01/07/2026 | |
| [Nghị định 248/2026/NĐ-CP][nd248] | 01/07/2026 | Chi tiết Luật TMĐT |
| [Luật Quản lý thuế 108/2025/QH15][qlt] | 01/07/2026 | |
| [Nghị định 252/2026/NĐ-CP][nd252] | 01/07/2026 | Chi tiết Luật QLT |
| [Thông tư 109/2026/TT-BTC][tt109] | 24/07/2026 | Dịch vụ làm thủ tục về thuế |
| [Nghị định 125/2020/NĐ-CP, hợp nhất 03/VBHN-BTC][nd125] | 05/12/2020 | Đã đối chiếu thêm [NĐ 310/2025][nd310] (16/01/2026) và [NĐ 291/2026][nd291] (21/07/2026): Đ9.2 không đổi |
| [Bộ luật Dân sự 91/2015/QH13][blds] | 01/01/2017 | |
| [Luật Thương mại, hợp nhất 113/VBHN-VPQH][ltm] | Bản 27/08/2025 | |
| [Luật Giao dịch điện tử 20/2023/QH15][gddt] | 01/07/2024 | Trang Công báo ghi 22/06/2023, Đ52 của luật ghi 01/07/2024 |
| [Luật Trí tuệ nhân tạo 134/2025/QH15][ai] | 01/03/2026 | |
| [Nghị định 142/2026/NĐ-CP][nd142] | 01/05/2026 | Chi tiết Luật AI |
| [Quyết định 33/2026/QĐ-TTg][qd33] | 15/08/2026 | Danh mục AI rủi ro cao |
| [Bộ luật Hình sự, hợp nhất 135/VBHN-VPQH][blhs] | Bản 05/09/2025 | |
| [Luật BVQL người tiêu dùng, hợp nhất 47/VBHN-VPQH][ntd] | Bản 17/03/2026 | |
| [Luật Đầu tư 143/2025/QH15][dautu] | 01/03/2026 | Phụ lục IV từ 01/07/2026 |
| [Nghị định 52/2024/NĐ-CP][nd52] | | Thanh toán không dùng tiền mặt |
| [Quyết định 2551/QĐ-BTC][qd2551] | 15/09/2026 | Đính chính TT 89/2026 |

[bvdlcn]: https://congbao.chinhphu.vn/noi-dung-van-ban-so-91-2025-qh15-45578?cbid=57730
[nd356]: https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-356-2025-nd-cp-468371.htm
[nd330]: https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-330-2026-nd-cp-470339.htm
[tmdt]: https://congbao.chinhphu.vn/van-ban/luat-so-122-2025-qh15-468683.htm
[nd248]: https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-248-2026-nd-cp-469983.htm
[qlt]: https://congbao.chinhphu.vn/van-ban/luat-so-108-2025-qh15-468670.htm
[nd252]: https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-252-2026-nd-cp-469958.htm
[tt109]: https://congbao.chinhphu.vn/van-ban/thong-tu-so-109-2026-tt-btc-470212.htm
[nd125]: https://congbao.chinhphu.vn/van-ban/van-ban-hop-nhat-so-03-vbhn-btc-41042.htm
[nd310]: https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-310-2025-nd-cp-46755/60183.htm
[nd291]: https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-291-2026-nd-cp-470143/67309.htm
[blds]: https://congbao.chinhphu.vn/van-ban/luat-so-91-2015-qh13-18397.htm
[ltm]: https://congbao.chinhphu.vn/van-ban/van-ban-hop-nhat-so-113-vbhn-vpqh-46050.htm
[gddt]: https://congbao.chinhphu.vn/van-ban/luat-so-20-2023-qh15-39848.htm
[ai]: https://congbao.chinhphu.vn/van-ban/luat-so-134-2025-qh15-468694.htm
[nd142]: https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-142-2026-nd-cp-469480.htm
[qd33]: https://congbao.chinhphu.vn/van-ban/quyet-dinh-so-33-2026-qd-ttg-469951.htm
[blhs]: https://congbao.chinhphu.vn/van-ban/van-ban-hop-nhat-so-135-vbhn-vpqh-46165.htm
[ntd]: https://congbao.chinhphu.vn/van-ban/van-ban-hop-nhat-so-47-vbhn-vpqh-469132/63480.htm
[dautu]: https://congbao.chinhphu.vn/van-ban/luat-so-143-2025-qh15-468703.htm
[nd52]: https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-52-2024-nd-cp-41938.htm
[qd2551]: https://congbao.chinhphu.vn/van-ban/quyet-dinh-so-2551-qd-btc-470485.htm
