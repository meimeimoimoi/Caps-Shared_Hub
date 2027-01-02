using System.Globalization;
using System.Text.Encodings.Web;
using Caps.Contracts;
using Caps.Notification.Email;

namespace Caps.Notification.Features.ExpertDecisions;

/// <summary>
/// Email telling an expert a Gate 1 or Gate 2 result. Same layout as the auth emails (tables + inline styles,
/// embedded logo). The recipient opens Shared Hub for case details.
/// </summary>
public static class ExpertDecisionEmailTemplate
{
    private const string Brand = "Shared Hub";
    private const string Accent = "#cc4a00";
    private const string Ink = "#1c2833";
    private const string Body = "#4a4f57";
    private const string Line = "#ece6df";
    private const string Muted = "#7a7f87";
    private const string Font = "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

    // Vietnam has no daylight saving time, so use a fixed UTC+7 regardless of the server time zone.
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    /// <summary>Subject, HTML and plain-text body of one email.</summary>
    public sealed record Content(string Subject, string Html, string Text);

    private sealed record Copy(string Subject, string Heading, string Intro, string Button);

    private static Copy For(string outcome, string? reapply) =>
        outcome switch
        {
            "ELIGIBLE" => new(
                $"Hồ sơ chuyên gia đã qua vòng xét duyệt điều kiện – {Brand}",
                "Hồ sơ của bạn đã đạt điều kiện",
                "Chúc mừng! Hồ sơ đăng ký chuyên gia của bạn đáp ứng các điều kiện ban đầu. Bước tiếp theo: nộp minh chứng năng lực trong Cổng chuyên gia.",
                "Mở Cổng chuyên gia"
            ),
            "NEED_MORE_INFORMATION" => new(
                $"Hồ sơ chuyên gia cần bổ sung thông tin – {Brand}",
                "Hồ sơ của bạn cần bổ sung",
                "Người xét duyệt cần thêm thông tin. Hãy mở hồ sơ để xem các mục cần bổ sung.",
                "Bổ sung hồ sơ"
            ),
            _ => new(
                $"Kết quả xét duyệt hồ sơ chuyên gia – {Brand}",
                "Hồ sơ chưa đạt điều kiện",
                reapply == null
                    ? "Rất tiếc, hồ sơ đăng ký chuyên gia của bạn chưa đáp ứng các điều kiện ban đầu."
                    : $"Rất tiếc, hồ sơ đăng ký chuyên gia của bạn chưa đáp ứng các điều kiện ban đầu. Bạn có thể nộp hồ sơ mới từ ngày {reapply}.",
                "Xem kết quả"
            ),
        };

    private static Copy ForCompetency(string outcome, string service, string? reapply) =>
        outcome switch
        {
            "PENDING_FINAL_APPROVAL" => new(
                $"Đã qua đánh giá năng lực dịch vụ {service} – {Brand}",
                "Bạn đã qua đánh giá năng lực",
                $"Chúc mừng! Bạn đã đạt đánh giá năng lực cho dịch vụ {service}. Hồ sơ đang chờ Quản trị hệ thống phê duyệt cuối.",
                "Xem tiến độ"
            ),
            "NEED_MORE_INFORMATION" => new(
                $"Cần bổ sung bằng chứng năng lực cho dịch vụ {service} – {Brand}",
                "Hồ sơ năng lực cần bổ sung",
                $"Người đánh giá cần thêm bằng chứng cho dịch vụ {service}. Hãy mở hồ sơ để xem và bổ sung.",
                "Bổ sung bằng chứng"
            ),
            _ => new(
                $"Kết quả đánh giá năng lực dịch vụ {service} – {Brand}",
                "Chưa đạt đánh giá năng lực",
                reapply == null
                    ? $"Rất tiếc, bạn chưa đạt đánh giá năng lực cho dịch vụ {service}."
                    : $"Rất tiếc, bạn chưa đạt đánh giá năng lực cho dịch vụ {service}. Bạn có thể đăng ký lại dịch vụ này từ ngày {reapply}.",
                "Xem kết quả"
            ),
        };

    /// <summary>Gate 2 result for one service.</summary>
    public static Content Build(ExpertCompetencyDecidedEvent m, string link)
    {
        var copy = ForCompetency(m.Outcome, m.ServiceName, Day(m.EarliestReapplyAt));
        return Render(copy, "bạn", m.Email, m.DecidedAt, link, []);
    }

    // Same codes and wording as the fields on the public profile
    private static readonly Dictionary<string, string> FieldNames = new()
    {
        ["CORPORATE_INCOME_TAX"] = "Thuế thu nhập doanh nghiệp",
        ["TAX_FINALIZATION"] = "Quyết toán thuế TNDN",
        ["CORPORATE_ACCOUNTING"] = "Kế toán doanh nghiệp",
        ["FINANCIAL_REPORTING"] = "Báo cáo tài chính",
        ["AUDIT"] = "Kiểm toán",
        ["TAX_ADVISORY"] = "Tư vấn thuế",
    };

    /// <summary>Decision on a request to add or replace a field, listing what to supplement or was not met.</summary>
    public static Content Build(ExpertFieldChangeDecidedEvent m, string link)
    {
        var field = FieldNames.GetValueOrDefault(m.Field, m.Field);
        var reapply = Day(m.EarliestReapplyAt);
        var copy = m.Outcome switch
        {
            "APPROVED" => new Copy(
                $"Lĩnh vực {field} đã được duyệt – {Brand}",
                "Lĩnh vực mới đã được duyệt",
                m.ReplacesField == null
                    ? $"Lĩnh vực {field} đã hiện trên hồ sơ công khai của bạn. Nếu lĩnh vực này mở thêm loại văn bản, hãy đặt giá để khách hàng có thể chọn bạn."
                    : $"Lĩnh vực {field} đã thay cho {FieldNames.GetValueOrDefault(m.ReplacesField, m.ReplacesField)} trên hồ sơ công khai của bạn. Nếu lĩnh vực này mở thêm loại văn bản, hãy đặt giá để khách hàng có thể chọn bạn.",
                "Xem hồ sơ công khai"
            ),
            "NEED_MORE_INFORMATION" => new Copy(
                $"Cần bổ sung minh chứng cho lĩnh vực {field} – {Brand}",
                "Yêu cầu đổi lĩnh vực cần bổ sung",
                $"Người đánh giá cần thêm minh chứng cho lĩnh vực {field}. Hãy xem các mục bên dưới và bổ sung. Trong lúc chờ, bạn vẫn nhận hồ sơ với các lĩnh vực hiện có.",
                "Bổ sung minh chứng"
            ),
            "REVOKED" => new Copy(
                $"Lĩnh vực {field} đã bị gỡ khỏi hồ sơ – {Brand}",
                "Quản trị viên đã gỡ một lĩnh vực của bạn",
                $"Lĩnh vực {field} không còn trên hồ sơ công khai của bạn. Lý do: {m.Note?.TrimEnd('.', ' ')}. Yêu cầu đang chờ cần lĩnh vực này được hoàn tiền cho khách; hồ sơ đang làm, khách có thể chọn dừng và được hoàn toàn bộ phí. Muốn có lại lĩnh vực này, hãy gửi yêu cầu kèm minh chứng mới.",
                "Xem lĩnh vực"
            ),
            _ => new Copy(
                $"Kết quả đánh giá lĩnh vực {field} – {Brand}",
                "Lĩnh vực chưa được duyệt",
                $"Rất tiếc, bạn chưa đạt đánh giá cho lĩnh vực {field}. Các lĩnh vực hiện có của bạn giữ nguyên."
                    + (
                        reapply == null
                            ? ""
                            : $" Bạn có thể gửi lại từ ngày {reapply}, kèm minh chứng mới."
                    ),
                "Xem kết quả"
            ),
        };
        var issues = m
            .Issues.Select(i => new Issue(
                i.Code switch
                {
                    "C1" => $"Kiến thức về {field}",
                    "C4" => $"Phân tích và áp dụng quy định về {field}",
                    _ => i.Code,
                },
                i.Result == "FAIL" ? "Chưa đạt" : "Cần bổ sung",
                i.Note
            ))
            .ToList();
        return Render(copy, m.DisplayName, m.Email, m.DecidedAt, link, issues);
    }

    /// <summary>
    /// Review cases reuse this layout: the expert asked the client something, and the case ends if they do not
    /// answer in time.
    /// </summary>
    public static Content Build(ReviewCaseInfoRequestedEvent m, string email, string link)
    {
        var due = m
            .DueAt.ToOffset(VietnamOffset)
            .ToString("HH:mm dd/MM/yyyy", CultureInfo.InvariantCulture);
        var copy = new Copy(
            $"Chuyên gia cần bạn bổ sung thông tin – {Brand}",
            "Chuyên gia cần bạn bổ sung thông tin",
            $"Chuyên gia có câu hỏi trong hồ sơ. Vui lòng mở hồ sơ và trả lời trước {due}. Nếu quá hạn, hồ sơ sẽ kết thúc và bạn chỉ được hoàn một phần phí.",
            "Trả lời chuyên gia"
        );
        return Render(copy, "bạn", email, m.OccurredAt, link, []);
    }

    /// <summary>
    /// The expert asked for more working days; only the client's yes moves the deadline, silence keeps it.
    /// </summary>
    public static Content Build(ReviewCaseExtensionRequestedEvent m, string email, string link)
    {
        var due = m
            .DeliveryDeadline.ToOffset(VietnamOffset)
            .ToString("HH:mm dd/MM/yyyy", CultureInfo.InvariantCulture);
        var copy = new Copy(
            $"Chuyên gia xin gia hạn giao kết quả – {Brand}",
            "Chuyên gia xin thêm thời gian",
            $"Chuyên gia đang rà soát hồ sơ của bạn và xin thêm {m.Days} ngày làm việc để giao kết quả. Vui lòng đồng ý hoặc từ chối trước {due}; nếu bạn không trả lời, hạn giao kết quả giữ nguyên.",
            "Trả lời chuyên gia"
        );
        return Render(copy, "bạn", email, m.OccurredAt, link, []);
    }

    public static Content Build(ReviewCaseAcceptanceDueEvent m, string email, string link)
    {
        var due = m
            .AcceptanceDeadline.ToOffset(VietnamOffset)
            .ToString("HH:mm dd/MM/yyyy", CultureInfo.InvariantCulture);
        var copy = new Copy(
            $"Kết quả thẩm định sắp tự xác nhận – {Brand}",
            "Bạn chưa nghiệm thu kết quả thẩm định",
            $"Chuyên gia đã bàn giao kết quả. Vui lòng nghiệm thu hoặc báo cáo vấn đề trước {due}; quá hạn, hệ thống tự xác nhận hoàn tất và không nhận khiếu nại nữa.",
            "Xem kết quả"
        );
        return Render(copy, "bạn", email, m.OccurredAt, link, []);
    }

    public static Content Build(ReviewCaseWorkDueEvent m, string email, string link)
    {
        var due = m
            .DueAt.ToOffset(VietnamOffset)
            .ToString("HH:mm dd/MM/yyyy", CultureInfo.InvariantCulture);
        var copy = m.Status switch
        {
            "AWAITING_USER_INFORMATION" => new Copy(
                $"Sắp hết hạn bổ sung thông tin – {Brand}",
                "Chuyên gia đang chờ bạn trả lời",
                $"Vui lòng trả lời câu hỏi của chuyên gia trước {due}; quá hạn, hồ sơ kết thúc và bạn có thể mất toàn bộ phí.",
                "Trả lời chuyên gia"
            ),
            "AWAITING_FIX" => new Copy(
                $"Sắp hết hạn sửa kết quả – {Brand}",
                "Khách hàng đang chờ bản sửa",
                $"Vui lòng gửi bản sửa trước {due}; quá hạn, hồ sơ chuyển thành khiếu nại cho quản trị viên quyết định và bạn bị cộng 1 điểm vi phạm.",
                "Xem hồ sơ"
            ),
            _ => new Copy(
                $"Sắp hết hạn giao kết quả – {Brand}",
                "Hồ sơ sắp đến hạn giao",
                $"Vui lòng giao kết quả trước {due}. Nếu không thể hoàn thành, hãy báo ngay, trước hạn giao ít nhất 12 giờ làm việc: bạn bị cộng 2 điểm vi phạm; báo muộn hơn được coi là không giao, 3 điểm. Giao trễ trong 24 giờ làm việc bị cộng 1 điểm.",
                "Xem hồ sơ"
            ),
        };
        return Render(copy, "bạn", email, m.OccurredAt, link, []);
    }

    public static Content Build(ReviewCaseRequestedEvent m, string email, string link)
    {
        var due = m
            .ResponseDeadline.ToOffset(VietnamOffset)
            .ToString("HH:mm dd/MM/yyyy", CultureInfo.InvariantCulture);
        var copy = new Copy(
            $"Bạn có yêu cầu thẩm định mới – {Brand}",
            "Có khách hàng gửi hồ sơ cho bạn",
            $"Khách đã thanh toán phí cho một hồ sơ cần thẩm định. Vui lòng nhận hoặc từ chối trước {due}; quá hạn, hồ sơ tự hủy, phí được hoàn cho khách và bạn bị cộng 1 điểm vi phạm. Từ chối thì không bị tính điểm.",
            "Xem yêu cầu"
        );
        return Render(copy, "bạn", email, m.OccurredAt, link, []);
    }

    public static Content Build(ReviewCaseResponseDueEvent m, string email, string link)
    {
        var due = m
            .ResponseDeadline.ToOffset(VietnamOffset)
            .ToString("HH:mm dd/MM/yyyy", CultureInfo.InvariantCulture);
        var copy = new Copy(
            $"Yêu cầu thẩm định sắp hết hạn phản hồi – {Brand}",
            "Bạn chưa phản hồi yêu cầu thẩm định",
            $"Một hồ sơ vẫn đang chờ bạn nhận hoặc từ chối. Vui lòng phản hồi trước {due}; quá hạn, hồ sơ tự hủy, phí được hoàn cho khách và bạn bị cộng 1 điểm vi phạm. Từ chối thì không bị tính điểm.",
            "Xem yêu cầu"
        );
        return Render(copy, "bạn", email, m.OccurredAt, link, []);
    }

    // Same code as the workflow service sets when an expert gives up an accepted case
    private const string ExpertWithdrew = "EXPERT_WITHDREW";

    // Same code as the workflow service sets when an expert hands a case back within 2 hours of accepting
    private const string ExpertReturned = "EXPERT_RETURNED";

    // Same code as the workflow service sets when it closes the open cases of a locked expert
    private const string ExpertLocked = "EXPERT_LOCKED";

    // Same code as the workflow service sets when an admin took back the field the case needs
    private const string FieldRevoked = "EXPERT_FIELD_REVOKED";

    private static Copy ForStatus(string status, string? note) =>
        status switch
        {
            // The expert accepted, then gave the case up before delivering
            "EXPERT_DECLINED" when note == ExpertWithdrew => new(
                $"Chuyên gia dừng rà soát hồ sơ của bạn – {Brand}",
                "Chuyên gia không thể tiếp tục hồ sơ",
                "Chuyên gia đã dừng rà soát hồ sơ này trước khi giao kết quả. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền; bạn có thể chọn chuyên gia khác.",
                "Xem hồ sơ"
            ),
            // Handed back without fault; the event has no reason code, so the copy names all three (ReturnReasons)
            "EXPERT_DECLINED" when note == ExpertReturned => new(
                $"Chuyên gia trả lại hồ sơ của bạn – {Brand}",
                "Chuyên gia trả lại hồ sơ",
                "Chuyên gia đã trả lại hồ sơ vì một trong các lý do: tài liệu khác loại hoặc khác kỳ tính thuế bạn đã đặt, không đọc được tệp bạn gửi, hoặc chuyên gia có xung đột lợi ích. Lý do cụ thể ghi trong hồ sơ. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền; bạn có thể đặt lại hồ sơ.",
                "Xem hồ sơ"
            ),
            "EXPERT_DECLINED" when note == ExpertLocked => new(
                $"Hồ sơ của bạn đã được đóng và hoàn phí – {Brand}",
                "Chuyên gia không thể tiếp tục hồ sơ",
                "Tài khoản của chuyên gia đã bị khóa nên hồ sơ này đã đóng. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền; bạn có thể chọn chuyên gia khác. Lưu ý: bạn vẫn phải tự nộp tờ khai đúng hạn với cơ quan thuế. Nếu chuyên gia đã nhận hồ sơ và việc dừng giữa chừng gây thiệt hại cho bạn, bạn có thể gửi yêu cầu bồi thường ở trang hồ sơ.",
                "Xem hồ sơ"
            ),
            // A waiting request the system closed, or a running case the client chose to stop
            "EXPERT_DECLINED" when note == FieldRevoked => new(
                $"Hồ sơ của bạn đã dừng và được hoàn phí – {Brand}",
                "Chuyên gia không còn lĩnh vực hồ sơ này cần",
                "Chuyên gia không còn lĩnh vực mà loại hồ sơ này cần, nên hồ sơ đã dừng. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền; bạn có thể chọn chuyên gia khác.",
                "Xem hồ sơ"
            ),
            FieldRevoked => new(
                $"Chuyên gia của hồ sơ không còn lĩnh vực cần thiết – {Brand}",
                "Bạn có thể dừng hồ sơ và được hoàn toàn bộ phí",
                "Chuyên gia đang rà soát hồ sơ của bạn không còn lĩnh vực mà loại hồ sơ này cần. Bạn có thể để chuyên gia làm tiếp, hoặc mở hồ sơ và chọn \"Dừng và hoàn tiền\" để được hoàn toàn bộ phí. Nếu bạn không chọn, hồ sơ vẫn tiếp tục như bình thường.",
                "Xem hồ sơ"
            ),
            "EXPERT_DECLINED" => new(
                $"Chuyên gia chưa nhận hồ sơ của bạn – {Brand}",
                "Chuyên gia chưa nhận hồ sơ",
                "Chuyên gia không thể nhận hồ sơ này. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền; bạn có thể chọn chuyên gia khác.",
                "Xem hồ sơ"
            ),
            // Unpaid bookings the expert can no longer take: no money moved, a late payment is refunded on arrival
            "CANCELLED_UNPAID" when note == ExpertLocked => new(
                $"Yêu cầu rà soát của bạn đã bị hủy – {Brand}",
                "Chuyên gia không thể nhận hồ sơ",
                "Tài khoản của chuyên gia đã bị khóa nên yêu cầu chưa thanh toán này đã được hủy. Bạn chưa bị thu tiền; nếu bạn đã chuyển khoản sau thời điểm hủy, khoản tiền đó sẽ được hoàn lại. Bạn có thể chọn chuyên gia khác.",
                "Xem hồ sơ"
            ),
            "CANCELLED_UNPAID" when note == FieldRevoked => new(
                $"Yêu cầu rà soát của bạn đã bị hủy – {Brand}",
                "Chuyên gia không còn lĩnh vực hồ sơ này cần",
                "Chuyên gia không còn lĩnh vực mà loại hồ sơ này cần nên yêu cầu chưa thanh toán này đã được hủy. Bạn chưa bị thu tiền; nếu bạn đã chuyển khoản sau thời điểm hủy, khoản tiền đó sẽ được hoàn lại. Bạn có thể chọn chuyên gia khác.",
                "Xem hồ sơ"
            ),
            "EXPERT_TIMEOUT" => new(
                $"Chuyên gia chưa phản hồi kịp – {Brand}",
                "Chuyên gia chưa phản hồi kịp",
                "Chuyên gia không phản hồi trong thời hạn. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền; bạn có thể chọn chuyên gia khác.",
                "Xem hồ sơ"
            ),
            "AWAITING_ACCEPTANCE" => new(
                $"Chuyên gia đã gửi kết quả rà soát – {Brand}",
                "Kết quả rà soát đã sẵn sàng",
                "Chuyên gia đã gửi kết quả. Hãy xem và xác nhận, hoặc phản hồi nếu kết quả chưa đạt, trước hạn ghi trong hồ sơ; quá hạn, hệ thống sẽ tự xác nhận.",
                "Xem kết quả"
            ),
            "DELIVERY_OVERDUE" => new(
                $"Hồ sơ quá hạn giao kết quả – {Brand}",
                "Chuyên gia không giao kết quả đúng hạn",
                "Chuyên gia không giao kết quả trong thời hạn cho phép. Phần phí được hoàn theo quy định đã chốt lúc đặt sẽ được chuyển khoản vào tài khoản ngân hàng bạn khai báo.",
                "Xem hồ sơ"
            ),
            "DISPUTED" => new(
                $"Hồ sơ đã chuyển quản trị hệ thống xử lý – {Brand}",
                "Chuyên gia chưa sửa kết quả đúng hạn",
                "Chuyên gia không trả lời yêu cầu sửa trong thời hạn, nên hồ sơ được chuyển cho quản trị hệ thống xem xét. Phí vẫn được giữ; bạn có thể gửi thêm bằng chứng trong hồ sơ.",
                "Xem hồ sơ"
            ),
            "RESOLVED" => new(
                $"Khiếu nại của bạn đã có kết quả – {Brand}",
                "Khiếu nại đã được giải quyết",
                "Quản trị hệ thống đã xem xét khiếu nại của bạn. Số tiền hoàn (nếu có) sẽ được chuyển khoản hoàn lại; chi tiết ở trong hồ sơ.",
                "Xem kết quả"
            ),
            "WITHDRAWN" => new(
                $"Bạn đã rút yêu cầu rà soát – {Brand}",
                "Yêu cầu đã được rút",
                "Bạn đã rút yêu cầu trước khi chuyên gia nhận. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền.",
                "Xem hồ sơ"
            ),
            "AUTO_CONFIRMED" => new(
                $"Hồ sơ rà soát đã tự xác nhận hoàn tất – {Brand}",
                "Hồ sơ đã hoàn tất",
                "Hết hạn nghiệm thu nên hệ thống đã tự xác nhận kết quả. Phí được quyết toán theo tỉ lệ đã chốt lúc đặt; khoản hoàn (nếu có) sẽ được chuyển khoản vào tài khoản ngân hàng bạn khai báo.",
                "Xem kết quả"
            ),
            "CLAIM_REJECTED" => new(
                $"Yêu cầu bồi thường cần bổ sung giấy tờ – {Brand}",
                "Yêu cầu bồi thường chưa đủ giấy tờ",
                "Quản trị hệ thống chưa thể chuyển yêu cầu bồi thường của bạn cho chuyên gia. Lý do ghi bên dưới; bạn có thể gửi lại yêu cầu khi đã có đủ giấy tờ.",
                "Xem hồ sơ"
            ),
            "CLAIM_NEGOTIATING" => new(
                $"Bắt đầu thương lượng bồi thường – {Brand}",
                "Hai bên bắt đầu thương lượng",
                "Chuyên gia đã trả lời, hoặc đã hết hạn trả lời; xem trong hồ sơ. Hai bên có 30 ngày để thương lượng; nếu không thỏa thuận được, bạn có thể chọn hòa giải hoặc khởi kiện. Thương lượng trên Shared Hub không làm dừng thời hiệu khởi kiện (2 năm theo Luật Thương mại hoặc 3 năm theo Bộ luật Dân sự); nếu định khởi kiện, đừng chờ hết thời gian thương lượng.",
                "Xem hồ sơ"
            ),
            "CLAIM_CLOSED" => new(
                $"Yêu cầu bồi thường đã kết thúc trên hệ thống – {Brand}",
                "Đã ghi nhận kết quả thương lượng",
                "Quản trị hệ thống đã ghi nhận kết quả thương lượng bồi thường. Chi tiết ở trong hồ sơ.",
                "Xem hồ sơ"
            ),
            _ => new(
                $"Hồ sơ rà soát đã kết thúc – {Brand}",
                "Hồ sơ đã kết thúc",
                "Hồ sơ kết thúc vì chưa nhận được thông tin bổ sung đúng hạn. Phí được quyết toán theo quy định đã chốt lúc đặt; chi tiết ở trong hồ sơ.",
                "Xem hồ sơ"
            ),
        };

    /// <summary>A review case step the client must know about: a refund, a delivery to accept, or an ending.</summary>
    public static Content Build(ReviewCaseStatusChangedEvent m, string email, string link)
    {
        return Render(ForStatus(m.ToStatus, m.Note), "bạn", email, m.OccurredAt, link, []);
    }

    /// <summary>
    /// Tells the expert to answer a fix request or a dispute within one working day, that a missed delivery ended
    /// the case, or that a compensation claim moved on. The client's words stay in the case, out of the email.
    /// </summary>
    public static Content BuildForExpert(ReviewCaseStatusChangedEvent m, string email, string link)
    {
        var copy = m switch
        {
            { ToStatus: "AWAITING_FIX" } => new Copy(
                $"Khách hàng yêu cầu sửa kết quả – {Brand}",
                "Khách hàng yêu cầu bạn sửa kết quả",
                "Khách hàng đã gửi lại kết quả kèm danh sách lỗi. Bạn có 1 ngày làm việc để sửa, hoặc giải thích vì sao giữ nguyên từng lỗi; hạn chính xác ghi trong hồ sơ. Quá hạn, hồ sơ chuyển cho quản trị hệ thống quyết định và bạn bị cộng 1 điểm vi phạm.",
                "Xem danh sách lỗi"
            ),
            { ToStatus: "DELIVERY_OVERDUE" } => new Copy(
                $"Hồ sơ kết thúc vì không giao kết quả – {Brand}",
                "Hồ sơ đã kết thúc vì không có kết quả",
                "Hệ thống ghi nhận bạn không giao kết quả trong thời hạn, nên phí được hoàn cho khách hàng và bạn bị cộng điểm vi phạm.",
                "Xem hồ sơ"
            ),
            { ToStatus: "CLAIM_ACCEPTED" } => new Copy(
                $"Khách hàng yêu cầu bồi thường thiệt hại – {Brand}",
                "Có yêu cầu bồi thường cho hồ sơ bạn đã rà soát",
                "Khách hàng yêu cầu bồi thường thiệt hại liên quan đến hồ sơ bạn đã rà soát, và quản trị hệ thống đã kiểm tra giấy tờ kèm theo. Bạn có 5 ngày làm việc để trả lời trong hồ sơ; hạn chính xác ghi trong hồ sơ. Không trả lời không có nghĩa là bạn thừa nhận, nhưng hai bên vẫn chuyển sang thương lượng khi hết hạn.",
                "Trả lời yêu cầu"
            ),
            { ToStatus: "CLAIM_NEGOTIATING" } => new Copy(
                $"Bắt đầu thương lượng bồi thường – {Brand}",
                "Hai bên bắt đầu thương lượng",
                "Yêu cầu bồi thường đã chuyển sang thương lượng. Hai bên có 30 ngày để thương lượng; nếu không thỏa thuận được, khách hàng có thể chọn hòa giải hoặc khởi kiện. Quản trị hệ thống không quyết định ai đúng ai sai trong bước này.",
                "Xem hồ sơ"
            ),
            { ToStatus: "CLAIM_CLOSED" } => new Copy(
                $"Yêu cầu bồi thường đã kết thúc trên hệ thống – {Brand}",
                "Đã ghi nhận kết quả thương lượng",
                "Quản trị hệ thống đã ghi nhận kết quả thương lượng bồi thường. Chi tiết ở trong hồ sơ.",
                "Xem hồ sơ"
            ),
            { FromStatus: "AWAITING_FIX" } => new Copy(
                $"Hồ sơ đã chuyển quản trị hệ thống xử lý – {Brand}",
                "Bạn chưa trả lời yêu cầu sửa đúng hạn",
                "Hồ sơ đã chuyển cho quản trị hệ thống quyết định và bạn bị cộng 1 điểm vi phạm. Bạn có 1 ngày làm việc để gửi giải trình, chỉ được gửi một lần; hạn chính xác ghi trong hồ sơ. Quá hạn, quản trị hệ thống quyết định mà không có giải trình của bạn.",
                "Gửi giải trình"
            ),
            _ => new Copy(
                $"Khách hàng khiếu nại kết quả – {Brand}",
                "Khách hàng đã khiếu nại kết quả của bạn",
                "Bạn có 1 ngày làm việc để gửi giải trình, chỉ được gửi một lần; hạn chính xác ghi trong hồ sơ. Quá hạn, quản trị hệ thống quyết định mà không có giải trình của bạn. Phí vẫn được giữ cho đến khi có quyết định.",
                "Gửi giải trình"
            ),
        };
        return Render(copy, "bạn", email, m.OccurredAt, link, []);
    }

    /// <summary>Tells the operations inbox a client opened a dispute; it must be decided within 2 working days.</summary>
    public static Content BuildDisputeAlert(
        ReviewCaseStatusChangedEvent m,
        string email,
        string link
    )
    {
        var copy = new Copy(
            $"Có khiếu nại mới cần xử lý – {Brand}",
            "Có khiếu nại mới",
            "Một khách hàng vừa khiếu nại kết quả rà soát. Khiếu nại cần được quyết định trong 2 ngày làm việc.",
            "Mở khiếu nại"
        );
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, []);
    }

    /// <summary>Tells the operations inbox a new compensation claim waits for its papers to be checked.</summary>
    public static Content BuildClaimAlert(ReviewCaseStatusChangedEvent m, string email, string link)
    {
        var copy = m.ToStatus switch
        {
            "CLAIM_CHECK_DUE" => new Copy(
                $"Yêu cầu bồi thường quá hạn kiểm tra – {Brand}",
                "Yêu cầu bồi thường chưa được kiểm tra",
                "Đã hết 2 ngày làm việc để kiểm tra văn bản của cơ quan thuế mà yêu cầu bồi thường này chưa được xử lý. Vui lòng kiểm tra và báo cho chuyên gia hoặc từ chối.",
                "Mở yêu cầu"
            ),
            "CLAIM_NEGOTIATION_ENDED" => new Copy(
                $"Hết 30 ngày thương lượng bồi thường – {Brand}",
                "Hết thời hạn thương lượng",
                "Đã hết 30 ngày để hai bên thương lượng yêu cầu bồi thường này. Vui lòng ghi nhận kết quả: hai bên đã thỏa thuận hay không. Hệ thống không tự đóng và không chuyển tiền.",
                "Mở yêu cầu"
            ),
            _ => new Copy(
                $"Có yêu cầu bồi thường mới – {Brand}",
                "Có yêu cầu bồi thường mới",
                "Một khách hàng yêu cầu bồi thường thiệt hại. Vui lòng kiểm tra văn bản của cơ quan thuế trước khi báo cho chuyên gia.",
                "Mở yêu cầu"
            ),
        };
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, []);
    }

    /// <summary>Tells the operations inbox a dispute passed its decision deadline without a decision.</summary>
    public static Content BuildDisputeOverdueAlert(
        ReviewCaseDisputeOverdueEvent m,
        string email,
        string link
    )
    {
        var due = m
            .DecideBy.ToOffset(VietnamOffset)
            .ToString("HH:mm dd/MM/yyyy", CultureInfo.InvariantCulture);
        var copy = new Copy(
            $"Khiếu nại quá hạn chưa được quyết định – {Brand}",
            "Khiếu nại đã quá hạn",
            m.Extended
                ? $"Khiếu nại đã quá hạn gia hạn lúc {due} mà chưa có quyết định. Không thể gia hạn thêm; vui lòng quyết định ngay."
                : $"Khiếu nại đã quá hạn quyết định lúc {due}. Vui lòng quyết định, hoặc gia hạn một lần thêm 2 ngày làm việc.",
            "Mở khiếu nại"
        );
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, []);
    }

    public static Content BuildExpertReported(ExpertReportedEvent m, string email, string link)
    {
        // The workflow service files its own reports with this prefix, e.g. a locked expert or repeated returns
        if (m.Reason.StartsWith("Hệ thống:", StringComparison.Ordinal))
        {
            return Render(
                new Copy(
                    $"Hệ thống cảnh báo về một hồ sơ – {Brand}",
                    "Có cảnh báo cần bạn xem",
                    $"Hệ thống gửi cảnh báo cho hồ sơ {m.ReviewCaseId.ToString()[..8]}. Vui lòng mở báo cáo và quyết định; hệ thống không tự xử lý.",
                    "Mở báo cáo"
                ),
                "Quản trị viên",
                email,
                m.OccurredAt,
                link,
                [new Issue("Nội dung cảnh báo", "", m.Reason)]
            );
        }
        var copy = new Copy(
            $"Khách hàng báo cáo chuyên gia – {Brand}",
            "Có báo cáo về chuyên gia",
            "Có báo cáo cần xem xét. Mở báo cáo để kiểm tra nội dung và quyết định bước xử lý.",
            "Mở báo cáo"
        );
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, []);
    }

    public static Content BuildAccountAppealed(AccountAppealedEvent m, string email, string link)
    {
        var copy = new Copy(
            $"Giải trình khóa tài khoản – {Brand}",
            "Có giải trình mới",
            "Có giải trình cho quyết định khóa tài khoản. Mở Shared Hub để xem xét và trả lời người dùng.",
            "Mở trang người dùng"
        );
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, []);
    }

    public static Content BuildTemplateSubmitted(
        TemplateSubmittedEvent m,
        string email,
        string link
    )
    {
        var copy = new Copy(
            $"Mẫu văn bản chờ duyệt – {Brand}",
            "Có mẫu văn bản chờ duyệt",
            $"Mẫu {m.Code} (năm thuế {m.TaxYear}) vừa được gửi duyệt. Mẫu chỉ mở cho khách sau khi System Admin duyệt.",
            "Mở danh sách chờ duyệt"
        );
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, []);
    }

    public static Content BuildPayoutDigest(PayoutDigestEvent m, string email, string link)
    {
        var lines = new List<Issue>();
        if (m.Overdue > 0)
        {
            lines.Add(
                new Issue(
                    "Quá hạn chót",
                    $"{m.Overdue} lệnh",
                    $"Tổng {Vnd(m.OverdueAmount)}; cần chuyển ngay."
                )
            );
        }
        if (m.DueSoon > 0)
        {
            lines.Add(
                new Issue(
                    "Sắp đến hạn chót",
                    $"{m.DueSoon} lệnh",
                    "Hạn chót trong 1 ngày làm việc."
                )
            );
        }
        if (m.Ready > 0)
        {
            lines.Add(
                new Issue(
                    "Sẵn sàng chuyển",
                    $"{m.Ready} lệnh",
                    "Đã sẵn sàng chuyển (chi trả đã qua 7 ngày giữ, hoàn tiền có tài khoản đã xác minh)."
                )
            );
        }
        if (m.HeldPastReview > 0)
        {
            lines.Add(
                new Issue(
                    "Tạm giữ quá hạn rà soát",
                    $"{m.HeldPastReview} lệnh",
                    "Đã quá hạn rà soát; cần quyết định bỏ tạm giữ hoặc xử lý tiếp."
                )
            );
        }
        if (m.WaitingForAccount > 0)
        {
            lines.Add(
                new Issue(
                    "Chờ tài khoản quá 30 ngày",
                    $"{m.WaitingForAccount} lệnh",
                    "Người nhận chưa có tài khoản đã xác minh; cần liên hệ riêng."
                )
            );
        }
        // The orders behind the counts, earliest deadline first, so staff know which to send now
        foreach (var item in m.Urgent ?? [])
        {
            var kind =
                item.PayoutType == "USER_REFUND" ? "Hoàn phí khách hàng" : "Chi trả chuyên gia";
            var code = item.ReviewCaseId is { } id
                ? $"RC-{id.ToString("N")[^8..].ToUpperInvariant()}"
                : "Không gắn case";
            var due = item
                .DueAt.ToOffset(VietnamOffset)
                .ToString("HH:mm dd/MM/yyyy", CultureInfo.InvariantCulture);
            // Before tomorrow's summary arrives: send it today
            var state =
                item.Overdue ? "Quá hạn"
                : item.DueAt <= m.OccurredAt.AddDays(1) ? "Hạn trong 24 giờ"
                : "Sẵn sàng chuyển";
            lines.Add(new Issue($"{code} · {kind}", state, $"{Vnd(item.Amount)}; hạn chót {due}."));
        }
        var copy = new Copy(
            $"Tổng hợp chi trả và hoàn tiền – {Brand}",
            "Các lệnh cần xử lý hôm nay",
            "Lệnh chi trả cho chuyên gia và hoàn tiền cho khách chưa chuyển, theo hạn chót 2 ngày làm việc kể từ khi sẵn sàng chuyển.",
            "Mở bảng chi trả"
        );
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, lines);
    }

    public static Content BuildExcuseRequestAlert(
        ExpertExcuseRequestedEvent m,
        string email,
        string link
    )
    {
        var kind = m.Kind switch
        {
            "NO_RESPONSE" => "không trả lời yêu cầu trong hạn",
            "LATE" => "giao trễ",
            "FIX_IGNORED" => "không trả lời yêu cầu sửa trong hạn",
            "WITHDREW" => "báo không thể hoàn thành hồ sơ",
            "DISPUTE_UPHELD" => "khiếu nại được chấp nhận",
            _ => "không bàn giao",
        };
        var copy = new Copy(
            $"Chuyên gia xin miễn vi phạm – {Brand}",
            "Có đơn xin miễn vi phạm mới",
            $"Có yêu cầu miễn vi phạm {kind}. Mở hồ sơ để xem và xử lý.",
            "Mở danh sách đơn"
        );
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, []);
    }

    public static Content BuildSupplementAlert(
        ExpertApplicationSupplementedEvent m,
        string email,
        string link
    )
    {
        var copy = new Copy(
            $"Hồ sơ chuyên gia đã được bổ sung – {Brand}",
            "Hồ sơ bạn yêu cầu đã được bổ sung",
            "Hồ sơ có thông tin bổ sung. Mời bạn mở Shared Hub để đánh giá tiếp.",
            "Mở hồ sơ"
        );
        return Render(copy, "Người đánh giá", email, m.OccurredAt, link, []);
    }

    public static Content BuildFinalApprovalAlert(
        ExpertCompetencyDecidedEvent m,
        string email,
        string link
    )
    {
        var copy = new Copy(
            $"Hồ sơ chờ phê duyệt cuối – {Brand}",
            "Có hồ sơ năng lực chờ phê duyệt cuối",
            "Hồ sơ đã qua đánh giá năng lực và đang chờ phê duyệt cuối. Mở Shared Hub để kiểm tra.",
            "Mở hàng đợi phê duyệt"
        );
        return Render(copy, "Quản trị viên", email, m.DecidedAt, link, []);
    }

    public static Content BuildSuspensionAlert(
        ExpertServiceAccessChangedEvent m,
        string email,
        string link
    )
    {
        var copy =
            m.Change == "SUSPENDED"
                ? new Copy(
                    $"Dịch vụ của chuyên gia bị tạm ngưng – {Brand}",
                    "Một dịch vụ vừa bị tạm ngưng",
                    $"Dịch vụ {m.ServiceName} đã bị tạm ngưng. Mở Shared Hub để xem hồ sơ và quyết định có mở lại dịch vụ hay không.",
                    "Mở danh sách chuyên gia"
                )
                : new Copy(
                    $"Chuyên gia sắp bị hạn chế dịch vụ – {Brand}",
                    "Chuyên gia đã đủ điểm vi phạm",
                    $"Dịch vụ {m.ServiceName}: {m.Note} Hệ thống đã báo trước cho chuyên gia. Hãy xét đơn xin miễn (nếu có) trước thời điểm trên.",
                    "Mở danh sách chuyên gia"
                );
        return Render(copy, "Quản trị viên", email, m.ChangedAt, link, []);
    }

    private static (Copy Copy, string Label) ForAccess(string change, string service) =>
        change switch
        {
            "APPROVED" => (
                new(
                    $"Bạn được cung cấp dịch vụ {service} – {Brand}",
                    "Hồ sơ năng lực đã được phê duyệt",
                    $"Chúc mừng! Quản trị hệ thống đã phê duyệt để bạn cung cấp dịch vụ {service}. Bước tiếp theo là thiết lập giá dịch vụ.",
                    "Mở Cổng chuyên gia"
                ),
                "Đã phê duyệt"
            ),
            "RETURNED_FOR_REVIEW" => (
                new(
                    $"Hồ sơ năng lực dịch vụ {service} được đánh giá lại – {Brand}",
                    "Hồ sơ được chuyển đánh giá lại",
                    $"Quản trị hệ thống đã trả hồ sơ năng lực dịch vụ {service} về bước đánh giá năng lực. Bạn không cần làm gì thêm lúc này.",
                    "Xem hồ sơ"
                ),
                "Đánh giá lại"
            ),
            "SUSPENDED" => (
                new(
                    $"Dịch vụ {service} tạm ngưng – {Brand}",
                    "Dịch vụ của bạn đang tạm ngưng",
                    $"Dịch vụ {service} tạm thời không hiển thị trên Marketplace. Các hồ sơ đang thực hiện vẫn tiếp tục. Quản trị viên sẽ xem xét lịch sử vi phạm trước khi mở lại; nếu vi phạm do bất khả kháng, hoặc do khách gian dối hay yêu cầu trái luật, hãy gửi đơn xin miễn ở trang Vi phạm.",
                    "Xem chi tiết"
                ),
                "Tạm ngưng"
            ),
            "HIDE_NOTICE" => (
                new(
                    $"Dịch vụ {service} sắp bị ẩn khỏi Marketplace – {Brand}",
                    "Dịch vụ của bạn sắp bị ẩn",
                    $"Bạn đã đủ điểm vi phạm để dịch vụ {service} bị ẩn khỏi Marketplace. Thời điểm áp dụng và lý do ở bên dưới. Nếu tiếp tục vi phạm và đủ 9 điểm, dịch vụ sẽ bị tạm ngưng. Nếu vi phạm do bất khả kháng, hoặc do khách gian dối hay yêu cầu trái luật, hãy gửi đơn xin miễn trong 2 ngày kể từ lúc vi phạm.",
                    "Xem vi phạm của tôi"
                ),
                "Báo trước"
            ),
            "SUSPEND_NOTICE" => (
                new(
                    $"Dịch vụ {service} sắp bị tạm ngưng – {Brand}",
                    "Dịch vụ của bạn sắp bị tạm ngưng",
                    $"Bạn đã đủ điểm vi phạm để dịch vụ {service} bị tạm ngưng nhận hồ sơ mới. Thời điểm áp dụng và lý do ở bên dưới. Nếu vi phạm do bất khả kháng, hoặc do khách gian dối hay yêu cầu trái luật, hãy gửi đơn xin miễn trong 2 ngày kể từ lúc vi phạm.",
                    "Xem vi phạm của tôi"
                ),
                "Báo trước"
            ),
            _ => (
                new(
                    $"Dịch vụ {service} hoạt động trở lại – {Brand}",
                    "Dịch vụ của bạn đã được mở lại",
                    $"Quản trị hệ thống đã mở lại dịch vụ {service} cho bạn.",
                    "Mở Cổng chuyên gia"
                ),
                "Mở lại"
            ),
        };

    /// <summary>Final approval, return for review, suspension or reinstatement of one service.</summary>
    public static Content Build(ExpertServiceAccessChangedEvent m, string link)
    {
        var (copy, _) = ForAccess(m.Change, m.ServiceName);
        return Render(copy, "bạn", m.Email, m.ChangedAt, link, []);
    }

    public static Content Build(PlatformFeeChangeAnnouncedEvent m, string link)
    {
        var day = Day(m.EffectiveFrom);
        var copy = m.Cancelled
            ? new Copy(
                $"Thay đổi phí nền tảng đã được hủy – {Brand}",
                "Phí nền tảng giữ nguyên",
                $"Thay đổi phí nền tảng của dịch vụ {m.ServiceName} dự kiến áp dụng từ {day} đã được hủy. Phí vẫn là {m.CurrentPercent}%: với giá {Vnd(m.Fee)}, bạn tiếp tục nhận {Vnd(m.NetNow)} mỗi hồ sơ.",
                "Xem bảng giá"
            )
            : new Copy(
                $"Phí nền tảng sắp thay đổi – {Brand}",
                "Phí nền tảng sắp thay đổi",
                $"Từ {day}, phí nền tảng của dịch vụ {m.ServiceName} đổi từ {m.CurrentPercent}% thành {m.NewPercent}%. Với giá hiện tại {Vnd(m.Fee)}, bạn đang nhận {Vnd(m.NetNow)} mỗi hồ sơ; từ {day} sẽ nhận {Vnd(m.NetNew)}. Hồ sơ đặt trước ngày đó giữ mức phí cũ. Bạn có thể điều chỉnh giá hoặc tạm ngưng nhận hồ sơ trước ngày áp dụng.",
                "Xem bảng giá"
            );
        return Render(copy, "bạn", m.Email, m.OccurredAt, link, []);
    }

    private static string Vnd(long amount) =>
        amount.ToString("#,0", CultureInfo.InvariantCulture).Replace(',', '.') + " đ";

    public static Content Build(ExpertPriceOutOfRangeEvent m, string link)
    {
        var copy = new Copy(
            $"Dịch vụ của bạn đang bị ẩn khỏi sàn – {Brand}",
            "Giá của bạn nằm ngoài khoảng giá mới",
            $"Khoảng giá cho phép vừa đổi thành {Vnd(m.MinFee)} – {Vnd(m.MaxFee)}. Giá {Vnd(m.Fee)} của bạn cho dịch vụ {m.ServiceName} nằm ngoài khoảng này, nên dịch vụ đang tạm ẩn khỏi sàn và không nhận yêu cầu mới. Hồ sơ khách đã đặt vẫn giữ giá cũ. Hãy chỉnh giá về trong khoảng mới để dịch vụ hiện lại trên sàn.",
            "Chỉnh giá"
        );
        return Render(copy, "bạn", m.Email, m.OccurredAt, link, []);
    }

    public static Content Build(ExpertDocumentTypeActiveChangedEvent m, string link)
    {
        var type = $"{m.DocumentTypeName} ({m.DocumentType})";
        var copy = m.Active
            ? new Copy(
                $"Mẫu {m.DocumentType} đã mở lại – {Brand}",
                "Khách đã đặt lại được loại văn bản này",
                $"Loại văn bản {type} đã mở lại. Khách đặt được với giá bạn đã lưu, bạn không cần nhập lại.",
                "Xem bảng giá"
            )
            : new Copy(
                $"Mẫu {m.DocumentType} tạm dừng nhận đặt mới – {Brand}",
                "Loại văn bản này đang tạm dừng",
                $"Loại văn bản {type} đang tạm dừng. Khách chưa đặt mới được và loại này tạm ẩn khỏi sàn. Giá của bạn vẫn được giữ và tự áp dụng lại khi mẫu mở. Yêu cầu đang chờ và hồ sơ đang làm vẫn tiếp tục bình thường.",
                "Xem bảng giá"
            );
        return Render(copy, "bạn", m.Email, m.OccurredAt, link, []);
    }

    public static Content Build(ExpertPayoutNoticeEvent m, string link)
    {
        var amount = Vnd(m.Amount);
        var copy = m.Change switch
        {
            "EXTRA_RECORDED" => new Copy(
                $"Shared Hub sẽ hoàn khoản bạn chuyển dư – {Brand}",
                "Bạn đã chuyển dư hoặc sai số tiền",
                $"Shared Hub nhận được {amount} không khớp với phí hồ sơ cần thanh toán, ví dụ bạn đã thanh toán hai lần hoặc chuyển sai số tiền. Khoản này sẽ được chuyển khoản hoàn lại. Hãy kiểm tra bạn đã thêm tài khoản ngân hàng nhận tiền ở trang Thanh toán và hoàn tiền.",
                "Xem khoản hoàn"
            ),
            "SUCCEEDED" when m.PayoutType == "USER_REFUND" => new Copy(
                $"Đã hoàn tiền cho bạn – {Brand}",
                "Tiền hoàn đã được chuyển",
                $"Shared Hub đã chuyển khoản hoàn {amount} vào tài khoản ngân hàng đã xác minh của bạn.",
                "Xem khoản hoàn"
            ),
            "SUCCEEDED" => new Copy(
                $"Đã chuyển tiền cho bạn – {Brand}",
                "Tiền đã được chuyển",
                $"Shared Hub đã chuyển {amount} vào tài khoản ngân hàng đã xác minh của bạn.",
                "Xem thu nhập"
            ),
            "FAILED" => new Copy(
                $"Chuyển tiền chưa thành công – {Brand}",
                "Chuyển tiền chưa thành công",
                "Giao dịch chuyển tiền chưa thành công. Shared Hub sẽ kiểm tra và chuyển lại.",
                "Xem thu nhập"
            ),
            "ACCOUNT_NEEDED" => new Copy(
                $"Cần cập nhật tài khoản nhận tiền – {Brand}",
                "Cần tài khoản nhận tiền khác",
                "Hãy thêm một tài khoản ngân hàng khác đứng tên bạn để Shared Hub chuyển lại khoản tiền sau khi xác minh.",
                "Cập nhật tài khoản"
            ),
            "HELD" => new Copy(
                $"Khoản thu nhập đang được rà soát – {Brand}",
                "Khoản thu nhập đang được rà soát",
                "Shared Hub đang rà soát giao dịch trước khi chuyển tiền.",
                "Xem thu nhập"
            ),
            "RELEASED" => new Copy(
                $"Khoản thu nhập đã rà soát xong – {Brand}",
                "Khoản thu nhập đã rà soát xong",
                "Shared Hub đã rà soát xong và sẽ chuyển tiền vào tài khoản đã xác minh của bạn.",
                "Xem thu nhập"
            ),
            "ACCOUNT_MISSING" => new Copy(
                $"Bạn chưa có tài khoản nhận tiền – {Brand}",
                "Hãy thêm tài khoản nhận tiền",
                "Hãy thêm tài khoản ngân hàng đứng tên bạn để nhận tiền.",
                "Thêm tài khoản"
            ),
            _ => new Copy(
                $"Thu nhập mới đã được ghi nhận – {Brand}",
                "Bạn có khoản thu nhập mới",
                $"Khoản thu nhập mới đã được ghi nhận và có thể chuyển từ ngày {Day(m.TransferableFrom)}. Hãy kiểm tra tài khoản nhận tiền trong Shared Hub.",
                "Xem thu nhập"
            ),
        };
        return Render(copy, "bạn", m.Email!, m.OccurredAt, link, []);
    }

    public static Content Build(ExpertBankAccountRejectedEvent m, string link)
    {
        var copy = new Copy(
            $"Tài khoản nhận tiền chưa được xác minh – {Brand}",
            "Tài khoản nhận tiền chưa được xác minh",
            "Hãy mở Shared Hub để xem kết quả xác minh và cập nhật tài khoản nhận tiền.",
            "Thêm tài khoản"
        );
        return Render(copy, "bạn", m.Email!, m.OccurredAt, link, []);
    }

    public static Content Build(ClientRefundAccountRejectedEvent m, string link)
    {
        var copy = new Copy(
            $"Thông tin nhận hoàn tiền cần cập nhật – {Brand}",
            "Thông tin nhận hoàn tiền cần cập nhật",
            "Hãy mở Shared Hub để xem kết quả xác minh và cập nhật tài khoản nhận hoàn tiền.",
            "Cập nhật tài khoản"
        );
        return Render(copy, "bạn", m.Email!, m.OccurredAt, link, []);
    }

    private static string? Day(DateTimeOffset? at) =>
        at?.ToOffset(VietnamOffset).ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);

    private static Content Render(
        Copy copy,
        string name,
        string email,
        DateTimeOffset decidedAt,
        string link,
        IReadOnlyList<Issue> issues
    )
    {
        var year = decidedAt.ToOffset(VietnamOffset).Year;
        return new(
            copy.Subject,
            Html(copy, name, link, email, year, issues),
            Text(copy, name, link, email, year, issues)
        );
    }

    public static Content Build(ExpertEligibilityDecidedEvent m, string link)
    {
        var copy = For(m.Outcome, Day(m.EarliestReapplyAt));
        return Render(copy, "bạn", m.Email, m.DecidedAt, link, []);
    }

    private sealed record Issue(string Name, string Result, string? Note);

    private static string Text(
        Copy c,
        string name,
        string link,
        string email,
        int year,
        IReadOnlyList<Issue> issues
    )
    {
        var list = string.Concat(
            issues.Select(i =>
                $"- {i.Name} ({i.Result}){(string.IsNullOrWhiteSpace(i.Note) ? "" : $": {i.Note}")}\n"
            )
        );
        return $"""
            {Brand} · {c.Heading}

            Chào {name},

            {c.Intro}

            {(list.Length == 0 ? "" : list + "\n")}{c.Button}: {link}

            —
            Email tự động gửi tới {email}, vui lòng không trả lời.
            © {year} {Brand}
            """;
    }

    private static string Html(
        Copy c,
        string name,
        string link,
        string email,
        int year,
        IReadOnlyList<Issue> issues
    )
    {
        var e = HtmlEncoder.Default;
        var rows = string.Concat(
            issues.Select(i =>
                $"""<tr><td style="padding:12px 0;border-top:1px solid {Line};text-align:left;font-size:14px;line-height:1.6;color:{Body};"><strong style="color:{Ink};">{e.Encode(
                    i.Name
                )}</strong> <span style="color:{Accent};">· {e.Encode(i.Result)}</span>{(
                    string.IsNullOrWhiteSpace(i.Note)
                        ? ""
                        : $"<br>{e.Encode(i.Note)}"
                )}</td></tr>"""
            )
        );
        var issueTable =
            rows.Length == 0
                ? ""
                : $"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px;border-bottom:1px solid {Line};">{rows}</table>""";
        var href = e.Encode(link);
        // One centered column: logo, heading, greeting and result, reviewer notes, the action, small print
        return $"""
            <!doctype html>
            <html lang="vi">
            <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <meta name="color-scheme" content="light">
            <title>{e.Encode(c.Subject)}</title>
            </head>
            <body style="margin:0;padding:0;background:#f6f3ef;-webkit-text-size-adjust:100%;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f6f3ef;">
              <tr><td align="center" style="padding:40px 16px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
                  <tr><td align="center" style="background:#ffffff;border-radius:12px;border:1px solid {Line};padding:36px 40px;font-family:{Font};text-align:center;">
                    <img src="cid:{EmailAssets.LogoContentId}" width="140" height="33" alt="{Brand}" style="display:block;margin:0 auto;border:0;outline:none;width:140px;height:auto;">
                    <h1 style="margin:32px 0 12px;font-size:22px;line-height:1.3;font-weight:700;color:{Ink};">{e.Encode(
                c.Heading
            )}</h1>
                    <p style="margin:0 0 8px;font-size:15px;line-height:1.7;color:{Body};">Chào {e.Encode(name)},</p>
                    <p style="margin:0 0 28px;font-size:15px;line-height:1.7;color:{Body};">{e.Encode(
                c.Intro
            )}</p>
                    {issueTable}
                    <table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr>
                      <td bgcolor="{Accent}" style="border-radius:8px;background:{Accent};">
                        <a href="{href}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:{Font};font-size:15px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:8px;">{e.Encode(
                c.Button
            )}</a>
                      </td>
                    </tr></table>
                    <p style="margin:28px 0 0;font-size:12px;line-height:1.6;color:{Muted};">Nút không bấm được? Mở <a href="{href}" target="_blank" style="color:{Accent};text-decoration:underline;">liên kết này</a>.</p>
                  </td></tr>
                  <tr><td align="center" style="padding:20px 24px 0;font-family:{Font};font-size:12px;line-height:1.7;color:{Muted};">
                    Email tự động gửi tới {e.Encode(email)}, vui lòng không trả lời. © {year} {Brand}
                  </td></tr>
                </table>
              </td></tr>
            </table>
            </body>
            </html>
            """;
    }
}
