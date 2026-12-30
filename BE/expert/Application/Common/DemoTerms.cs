namespace Caps.Expert.Application.Common;

// Local-only examples derived from the team's working drafts. Never use for production.
/// <summary>Renders the two local-only templates for a single expert.</summary>
public static class DemoTerms
{
    public const string Version = "DEMO-01";

    public static (string Contract, string Nda) Render(string expert, string number, string date)
    {
        const string warning =
            "BẢN DEMO · Chỉ dùng để kiểm thử. Các mục trong ngoặc vuông chưa được chốt. Không áp dụng cho giao dịch thật.\n";
        return (
            warning
                + $"""
HỢP ĐỒNG HỢP TÁC CHUYÊN GIA
Thông tin các bên
Số: {number}; ngày: {date}. Bên A: Shared Hub (mô phỏng). Bên B: {expert}.
Điều 1. Phạm vi hợp tác
Bên A cung cấp nền tảng kết nối và quản lý giao dịch. Bên B thực hiện dịch vụ trong phạm vi chuyên môn đã xác minh: các dịch vụ được phê duyệt tại Gate 2. Không nhận dịch vụ vượt điều kiện hành nghề; Gate 1/2 không thay thế giấy phép/chứng chỉ. Hợp đồng không quyết định bản chất lao động nếu thực tế khác.
Bên B nộp CV và minh chứng cho cả hai vòng xét duyệt bằng tệp tải lên, kể cả khi bổ sung hoặc nộp lại. Nền tảng không nhận đường dẫn ngoài thay tệp. Để xác minh danh tính, Bên B nộp đủ hai mặt thẻ căn cước hoặc CCCD, hoặc riêng trang thông tin cá nhân của hộ chiếu. Giấy tờ cư trú chỉ được yêu cầu bổ sung khi có lý do cụ thể và không thay thế giấy tờ định danh. Bên B che phần không cần thiết, nhất là dữ liệu người cùng hộ, nhưng giữ rõ phần cần xác minh.
Bên B có thể rời phiên sau khi nộp. Nộp đủ tệp không đồng nghĩa đã được duyệt. Người xét duyệt có thẩm quyền tự nhận hồ sơ, chỉ được mở giấy tờ khi còn giữ hồ sơ và phải xác thực lại bằng khóa truy cập (passkey) mỗi lần xem. Nền tảng kiểm tra định dạng, quét mã độc, mã hóa và lưu riêng cả ba loại giấy tờ. Chỉ cho xem trong hệ thống, không cho tải bản gốc, đưa vào AI hoặc lưu trong bản sao phục hồi.
Giấy tờ chưa nộp hết hạn sau tối đa 24 giờ từ lúc tải lên. Hồ sơ chờ xác minh được cảnh báo sau 7 ngày và rà soát mỗi 30 ngày. Khi cần bổ sung hoặc giải trình, chỉ giữ phần cần thiết đến khi hết hạn hoặc thủ tục kết thúc sớm. Khi hết mục đích và không còn căn cứ giữ, nền tảng thu hồi quyền xem và đưa ngay tệp, bản xem trước cùng bản tạm vào quy trình xóa, không giữ thêm 30 ngày. Kết quả xác minh tối thiểu và biên nhận được lưu riêng. Tranh chấp danh tính chỉ tạm giữ phiên bản liên quan.
Kết quả xác minh cũ còn hiệu lực được công nhận. Trường hợp chưa xác minh xong và giấy tờ đang ở kho thường hoặc dưới dạng liên kết, Bên B nộp lại qua kho riêng.
Hồ sơ ứng tuyển chưa nộp được giữ mặc định 90 ngày từ lần chỉnh sửa có lưu gần nhất, riêng giấy tờ xác minh theo hạn 24 giờ trên. Trong thời gian xét duyệt chỉ giữ phần cần thiết. Nếu bị từ chối, hồ sơ được giữ tối đa 90 ngày từ khi hết hạn giải trình nếu còn căn cứ. CV được duyệt có mốc rà soát và dọn mặc định 180 ngày từ ngày duyệt, sớm hơn khi hết căn cứ. Bằng cấp và chứng chỉ được giữ khi còn cần xác minh tư cách và tối đa 180 ngày sau khi mục đích đó chấm dứt nếu còn căn cứ. Bản đã thay được dọn khi xác minh xong bản mới và hết nhu cầu đối chiếu, trừ phần còn căn cứ giữ.
Điều 2. Chất lượng và SLA
Bên B kiểm tra tài liệu, yêu cầu bổ sung, nêu căn cứ và kỳ tính thuế, giao kết quả đúng phạm vi. SLA: [thời hạn phản hồi, xử lý, sửa lỗi; cách tính, điều kiện bắt đầu/tạm dừng]. Gia hạn phải có lý do và xác nhận phù hợp; thông báo xung đột lợi ích hoặc mất điều kiện hành nghề.
Điều 3. Phí và quyết toán
Phí dịch vụ, phí nền tảng, thuế/hóa đơn, số tiền ròng và lịch quyết toán: [bảng phí/phụ lục]. Thanh toán qua [đối tác hợp pháp, tài khoản]. Không khấu trừ ngoài căn cứ hợp đồng/pháp luật; xử lý tranh chấp theo văn bản 09 và chính sách 06 đã chấp thuận.
Bên A công khai biểu phí nền tảng áp dụng cho Bên B, cách tính và thời điểm áp dụng. Khi thay đổi phí này, Bên A công khai trên nền tảng ít nhất 20 ngày trước ngày áp dụng. Hồ sơ đã đặt trước ngày áp dụng giữ mức phí đã chốt.
Điều 4. Bảo mật và hồ sơ
Bên B chỉ truy cập hồ sơ được phân công; không tiết lộ, sao chép hoặc tái sử dụng ngoài mục đích hợp đồng; báo sự cố cho Bên A trong [thời hạn phù hợp luật]. Tuân thủ NDA, chính sách dữ liệu và nghĩa vụ nghề nghiệp; trả lại/xóa dữ liệu khi kết thúc nếu không phải giữ theo luật.
Bên B chỉ xem tài liệu của khách hàng trong hệ thống khi xử lý hồ sơ và tối đa 7 ngày sau khi hồ sơ kết thúc. Bên B không được tải bản gốc hoặc lưu bản sao bên ngoài. Sau thời hạn này, việc truy cập để giải trình cần quyền riêng theo vụ, có phạm vi và thời hạn cụ thể. Bên B vẫn được xem lịch sử công việc và thu nhập trong phạm vi được phép.
Điều 5. Vi phạm, bồi thường và chấm dứt
Bên vi phạm phải khắc phục và chịu trách nhiệm theo thiệt hại, căn cứ hợp đồng và pháp luật. Mức phạt (nếu có): [mức, căn cứ, giới hạn luật định]. Có thể tạm ngừng hoặc chấm dứt khi mất điều kiện hành nghề, gian lận, vi phạm nghiêm trọng; thông báo và cơ hội giải trình phù hợp; xử lý các Review Case đang thực hiện, tiền và hồ sơ tồn đọng.
Điều 6. Hiệu lực và tranh chấp
Có hiệu lực từ [thời điểm hai bên giao kết hợp lệ/điều kiện khác], thời hạn [ ], sửa đổi bằng phụ lục được xác nhận. Áp dụng pháp luật Việt Nam; thương lượng, hòa giải; tòa án có thẩm quyền hoặc trọng tài nếu có thỏa thuận hợp lệ. Không hạn chế quyền theo luật.
Xác nhận các bên
Chấp thuận điện tử: xem biên nhận xác nhận của chuyên gia đính kèm khi hoàn tất.
""",
            warning
                + $"""
THỎA THUẬN BẢO MẬT THÔNG TIN (NDA)
Thông tin các bên
Số {number}; Bên tiết lộ: Shared Hub (mô phỏng); Bên nhận: {expert}; thông tin đại diện [ ]. Mục đích tiếp cận: [thẩm định/Review Case/kiểm duyệt].
Điều 1. Thông tin được bảo mật
Thông tin chưa công khai hợp pháp gồm hồ sơ thuế, dữ liệu cá nhân, chứng chỉ, thông tin tài chính, tài liệu nghiệp vụ, nội dung trao đổi và thông tin kỹ thuật được tiếp cận trong phạm vi công việc. Không bao gồm thông tin đã công khai hợp pháp, nhận hợp pháp từ nguồn độc lập hoặc tự phát triển mà không sử dụng thông tin bí mật.
Điều 2. Sử dụng và tiếp cận
Chỉ dùng cho mục đích được giao; giới hạn truy cập theo Case và quyền; không sao chép, chia sẻ, tải lên công cụ AI bên ngoài, phát tán hoặc sử dụng để huấn luyện mô hình nếu chưa được phép và có căn cứ xử lý phù hợp. Không cung cấp tài khoản cho người khác; bảo vệ thiết bị và tài liệu.
Điều 3. Tiết lộ bắt buộc
Nếu pháp luật hoặc cơ quan có thẩm quyền yêu cầu cung cấp, chỉ cung cấp trong phạm vi cần thiết; thông báo bên tiết lộ khi được pháp luật cho phép. Không ngăn cản tố giác, báo cáo hoặc thực hiện nghĩa vụ luật định.
Điều 4. Sự cố và kết thúc
Thông báo sự cố qua [đầu mối/thời hạn phù hợp pháp luật], phối hợp hạn chế thiệt hại và lưu chứng cứ. Khi kết thúc, ngừng truy cập, trả lại hoặc xóa tài liệu không cần giữ; tài liệu buộc lưu theo luật được giới hạn truy cập và sử dụng.
Điều 5. Hiệu lực và trách nhiệm
Hiệu lực từ [thời điểm xác nhận] đến [thời hạn], nghĩa vụ bảo mật tiếp tục theo [thời hạn/cơ sở pháp lý] sau khi kết thúc. Vi phạm phải khắc phục, chịu phạt nếu có thỏa thuận hợp lệ [mức] và bồi thường theo pháp luật. Tranh chấp giải quyết theo pháp luật Việt Nam tại cơ quan có thẩm quyền hoặc trọng tài có thỏa thuận hợp lệ.
Xác nhận các bên
Chấp thuận điện tử: xem biên nhận xác nhận của chuyên gia đính kèm khi hoàn tất.
"""
        );
    }
}
