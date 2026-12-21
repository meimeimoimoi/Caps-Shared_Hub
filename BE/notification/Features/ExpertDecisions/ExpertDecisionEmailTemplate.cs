using System.Globalization;
using System.Text.Encodings.Web;
using Caps.Contracts;
using Caps.Notification.Email;

namespace Caps.Notification.Features.ExpertDecisions;

/// <summary>
/// Email telling an expert a Gate 1 or Gate 2 result. Same layout as the auth emails (tables + inline styles,
/// embedded logo); reviewer notes are shown so the applicant knows what to do next.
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

    private static readonly Dictionary<string, string> CriterionNames = new()
    {
        ["EV-01"] = "Thông tin cá nhân",
        ["EV-02"] = "Lĩnh vực chuyên môn",
        ["EV-03"] = "Kinh nghiệm làm việc",
        ["EV-04"] = "Bằng cấp, chứng chỉ",
        ["EV-05"] = "Tài liệu minh chứng",
        ["EV-06"] = "Cam kết và điều khoản",
    };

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
                "Người xét duyệt cần thêm thông tin để đánh giá hồ sơ của bạn. Hãy xem các mục bên dưới và bổ sung trong hồ sơ.",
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

    private static readonly Dictionary<string, string> CompetencyNames = new()
    {
        ["C1"] = "Kiến thức Thuế TNDN phù hợp phạm vi dịch vụ",
        ["C2"] = "Rà soát và hiệu chỉnh AI Draft",
        ["C3"] = "Rà soát thông tin và bằng chứng",
        ["C4"] = "Phân tích và áp dụng quy định Thuế TNDN",
        ["C5"] = "Xét đoán nghề nghiệp và kết luận xác minh",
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
                $"Người đánh giá cần thêm bằng chứng để đánh giá năng lực của bạn cho dịch vụ {service}. Hãy xem các mục bên dưới và bổ sung.",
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

    /// <summary>Gate 2 result for one service, listing the competencies to supplement or not met.</summary>
    public static Content Build(ExpertCompetencyDecidedEvent m, string link)
    {
        var copy = ForCompetency(m.Outcome, m.ServiceName, Day(m.EarliestReapplyAt));
        var issues = m
            .Issues.Select(i => new Issue(
                $"{i.Code} · {CompetencyNames.GetValueOrDefault(i.Code, i.Code)}",
                i.Result == "FAIL" ? "Chưa đạt" : "Cần bổ sung",
                i.Note
            ))
            .ToList();
        return Render(copy, m.DisplayName, m.Email, m.DecidedAt, link, issues);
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
            $"Chuyên gia đang rà soát hồ sơ của bạn và có câu hỏi bên dưới. Vui lòng trả lời trước {due}; quá hạn, hồ sơ sẽ kết thúc và bạn chỉ được hoàn một phần phí.",
            "Trả lời chuyên gia"
        );
        return Render(
            copy,
            "bạn",
            email,
            m.OccurredAt,
            link,
            [new Issue("Câu hỏi của chuyên gia", $"hạn {due}", m.Message)]
        );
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
        return Render(
            copy,
            "bạn",
            email,
            m.OccurredAt,
            link,
            [new Issue("Lý do của chuyên gia", $"thêm {m.Days} ngày làm việc", m.Reason)]
        );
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

    // Same code as the workflow service sets when an admin ends the case of a locked expert
    private const string ExpertLocked = "EXPERT_LOCKED";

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
            // The files were not what the booking said, e.g. a pricier document type than the one picked
            "EXPERT_DECLINED" when note == ExpertReturned => new(
                $"Chuyên gia trả lại hồ sơ của bạn – {Brand}",
                "Hồ sơ không khớp yêu cầu đã đặt",
                "Chuyên gia đã trả lại hồ sơ vì tài liệu không khớp với yêu cầu bạn đặt, ví dụ khác loại tài liệu hoặc khác kỳ tính thuế bạn chọn. Lý do ghi trong hồ sơ. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền; bạn có thể đặt lại với đúng loại tài liệu và kỳ tính thuế.",
                "Xem hồ sơ"
            ),
            "EXPERT_DECLINED" when note == ExpertLocked => new(
                $"Hồ sơ của bạn đã được đóng và hoàn phí – {Brand}",
                "Chuyên gia không thể tiếp tục hồ sơ",
                "Quản trị hệ thống đã đóng hồ sơ này vì chuyên gia không còn tiếp tục làm việc trên hệ thống. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền; bạn có thể chọn chuyên gia khác.",
                "Xem hồ sơ"
            ),
            "EXPERT_DECLINED" => new(
                $"Chuyên gia chưa nhận hồ sơ của bạn – {Brand}",
                "Chuyên gia chưa nhận hồ sơ",
                "Chuyên gia không thể nhận hồ sơ này. Toàn bộ phí sẽ được chuyển khoản hoàn lại vào tài khoản ngân hàng bạn khai báo ở trang Thanh toán và hoàn tiền; bạn có thể chọn chuyên gia khác.",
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
                "Chuyên gia không giao kết quả trong thời hạn cho phép. Phần phí được hoàn theo quy định đã chốt lúc đặt sẽ được chuyển khoản vào tài khoản ngân hàng bạn khai báo, sau khi hết 1 ngày làm việc dành cho chuyên gia yêu cầu xem lại.",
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
                "Hết hạn nghiệm thu nên hệ thống đã tự xác nhận kết quả. Phí được quyết toán theo tỉ lệ đã chốt lúc đặt; khoản hoàn (nếu có) sẽ được chuyển khoản vào tài khoản ngân hàng bạn khai báo. Nếu không đồng ý, bạn có 7 ngày để gửi yêu cầu xem lại trong hồ sơ; quản trị hệ thống sẽ quyết định.",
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
                "Chuyên gia đã trả lời, hoặc đã hết hạn trả lời; xem trong hồ sơ. Hai bên có 30 ngày để thương lượng; nếu không thỏa thuận được, bạn có thể chọn hòa giải hoặc khởi kiện.",
                "Xem hồ sơ"
            ),
            "CLAIM_CLOSED" => new(
                $"Yêu cầu bồi thường đã kết thúc trên hệ thống – {Brand}",
                "Đã ghi nhận kết quả thương lượng",
                "Quản trị hệ thống đã ghi nhận kết quả thương lượng bồi thường. Chi tiết ở trong hồ sơ.",
                "Xem hồ sơ"
            ),
            "OUTCOME_REVIEW_REQUESTED" => new(
                $"Chuyên gia yêu cầu xem lại kết quả hồ sơ – {Brand}",
                "Khoản hoàn của bạn đang chờ quản trị viên",
                "Chuyên gia không đồng ý với cách hồ sơ kết thúc và đã yêu cầu quản trị hệ thống xem lại. Khoản hoàn cho bạn tạm chưa được chuyển cho đến khi có quyết định, dự kiến trong 2 ngày làm việc.",
                "Xem hồ sơ"
            ),
            "OUTCOME_REVIEW_DECIDED" => new(
                $"Đã có quyết định cho yêu cầu xem lại – {Brand}",
                "Quản trị viên đã quyết định",
                "Quản trị hệ thống đã xem lại cách hồ sơ kết thúc. Lý do ghi bên dưới; số tiền cuối cùng ghi trong hồ sơ. Quyết định này là quyết định cuối cùng trên hệ thống.",
                "Xem hồ sơ"
            ),
            _ => new(
                $"Hồ sơ rà soát đã kết thúc – {Brand}",
                "Hồ sơ đã kết thúc",
                "Hồ sơ kết thúc vì chưa nhận được thông tin bổ sung đúng hạn. Phí được quyết toán theo quy định đã chốt lúc đặt; chi tiết ở trong hồ sơ. Nếu không đồng ý, bạn có 7 ngày để gửi yêu cầu xem lại trong hồ sơ; quản trị hệ thống sẽ quyết định.",
                "Xem hồ sơ"
            ),
        };

    /// <summary>A review case step the client must know about: a refund, a delivery to accept, or an ending.</summary>
    public static Content Build(ReviewCaseStatusChangedEvent m, string email, string link)
    {
        // Codes such as EXPERT_WITHDREW or FIX_NOT_DELIVERED are explained by the copy, not notes to show
        var issues =
            string.IsNullOrWhiteSpace(m.Note)
            || m.Note.All(c => char.IsAsciiLetterUpper(c) || c == '_')
                ? new List<Issue>()
                : [new Issue("Ghi chú", "", m.Note)];
        return Render(ForStatus(m.ToStatus, m.Note), "bạn", email, m.OccurredAt, link, issues);
    }

    /// <summary>
    /// Tells the expert to answer a fix request or a dispute, or that they may contest a missed delivery, within one
    /// working day; or what a review decided. The client's words stay in the case, out of the email.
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
                "Hệ thống ghi nhận bạn không giao kết quả trong thời hạn, nên phí được hoàn cho khách hàng và bạn bị cộng điểm vi phạm. Nếu không đồng ý, bạn có 1 ngày làm việc để gửi yêu cầu xem lại trong hồ sơ; quản trị hệ thống sẽ quyết định.",
                "Xem hồ sơ"
            ),
            { ToStatus: "OUTCOME_REVIEW_DECIDED" } => ForStatus(m.ToStatus, m.Note),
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
        List<Issue> issues =
            m.ToStatus == "OUTCOME_REVIEW_DECIDED" && !string.IsNullOrWhiteSpace(m.Note)
                ? [new Issue("Lý do của quản trị viên", "", m.Note)]
                : [];
        return Render(copy, "bạn", email, m.OccurredAt, link, issues);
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

    /// <summary>Tells the operations inbox a party contests how a case ended; its money waits for the decision.</summary>
    public static Content BuildOutcomeReviewAlert(
        ReviewCaseStatusChangedEvent m,
        string email,
        string link
    )
    {
        var copy = new Copy(
            $"Có yêu cầu xem lại kết quả hồ sơ – {Brand}",
            "Có yêu cầu xem lại mới",
            $"{(m.FromStatus == "DELIVERY_OVERDUE" ? "Chuyên gia" : "Khách hàng")} không đồng ý với cách hệ thống kết thúc hồ sơ. Tiền của hồ sơ đang được giữ lại chờ quyết định của bạn, trong 2 ngày làm việc.",
            "Mở yêu cầu"
        );
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, []);
    }

    /// <summary>Tells the operations inbox a new compensation claim waits for its papers to be checked.</summary>
    public static Content BuildClaimAlert(ReviewCaseStatusChangedEvent m, string email, string link)
    {
        var copy = new Copy(
            $"Có yêu cầu bồi thường mới – {Brand}",
            "Có yêu cầu bồi thường mới",
            "Một khách hàng yêu cầu bồi thường thiệt hại. Vui lòng kiểm tra văn bản của cơ quan thuế trước khi báo cho chuyên gia.",
            "Mở yêu cầu"
        );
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
            // Older cases have no expert email; the report page shows the expert's name, never a raw id here
            $"Khách hàng của case {m.ReviewCaseId.ToString()[..8]} báo cáo chuyên gia{(m.ExpertName, m.ExpertEmail) switch
            {
                ({ Length: > 0 } name, { Length: > 0 } mail) => $" {name} ({mail})",
                ({ Length: > 0 } name, _) => $" {name}",
                (_, { Length: > 0 } mail) => $" {mail}",
                _ => " phụ trách case",
            }} có dấu hiệu gian lận hoặc lạm dụng. Mở báo cáo để xem tên chuyên gia và tin nhắn trong case; giữ payout của chuyên gia nếu cần, và báo System Admin nếu phải khóa tài khoản.",
            "Mở báo cáo"
        );
        return Render(
            copy,
            "Quản trị viên",
            email,
            m.OccurredAt,
            link,
            [new Issue("Nội dung báo cáo", "", m.Reason)]
        );
    }

    public static Content BuildAccountAppealed(AccountAppealedEvent m, string email, string link)
    {
        var copy = new Copy(
            $"Giải trình khóa tài khoản – {Brand}",
            "Có giải trình mới",
            $"Tài khoản {m.Email} đã gửi giải trình cho quyết định khóa. Vui lòng xem xét, mở khóa hoặc giữ nguyên, rồi trả lời người dùng qua email.",
            "Mở trang người dùng"
        );
        var lines = new List<Issue>();
        if (!string.IsNullOrWhiteSpace(m.Reason))
            lines.Add(new Issue("Lý do khóa", "", m.Reason));
        lines.Add(new Issue("Giải trình", "", m.Appeal));
        return Render(copy, "Quản trị viên", email, m.OccurredAt, link, lines);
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
            $"{m.ExpertName ?? "Một chuyên gia"} xin miễn vi phạm {kind}, kèm {m.FileCount} tệp bằng chứng. Lý do: {m.Reason}",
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
            $"{m.ExpertName ?? "Chuyên gia"} đã gửi thông tin bổ sung theo yêu cầu của bạn. Hồ sơ vẫn do bạn giữ, mời bạn mở để đánh giá tiếp.",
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
            $"{m.DisplayName} đã đạt đánh giá năng lực cho dịch vụ {m.ServiceName}. Hồ sơ đang chờ System Admin phê duyệt cuối để mở dịch vụ.",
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
                    $"Dịch vụ {m.ServiceName} của {m.DisplayName} đã bị tạm ngưng. Lý do: {m.Note ?? "không ghi"}. Chỉ System Admin mở lại được, sau khi xem xét.",
                    "Mở danh sách chuyên gia"
                )
                : new Copy(
                    $"Chuyên gia sắp bị hạn chế dịch vụ – {Brand}",
                    "Chuyên gia đã đủ điểm vi phạm",
                    $"Dịch vụ {m.ServiceName} của {m.DisplayName}: {m.Note} Hệ thống đã báo trước cho chuyên gia. Hãy xét đơn xin miễn (nếu có) trước thời điểm trên.",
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
        var (copy, label) = ForAccess(m.Change, m.ServiceName);
        var issues = string.IsNullOrWhiteSpace(m.Note)
            ? new List<Issue>()
            : [new Issue(m.ServiceName, label, m.Note)];
        return Render(copy, m.DisplayName, m.Email, m.ChangedAt, link, issues);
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
        var issues =
            m.Cancelled || string.IsNullOrWhiteSpace(m.Reason)
                ? new List<Issue>()
                : [new Issue(m.ServiceName, "Lý do thay đổi", m.Reason)];
        return Render(copy, m.DisplayName, m.Email, m.OccurredAt, link, issues);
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
        return Render(
            copy,
            m.DisplayName,
            m.Email,
            m.OccurredAt,
            link,
            [new Issue(m.ServiceName, "Lý do thay đổi", m.Reason)]
        );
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
            "SUCCEEDED" => new Copy(
                $"Đã chuyển tiền cho bạn – {Brand}",
                "Tiền đã được chuyển",
                $"Shared Hub đã chuyển {amount} vào tài khoản ngân hàng đã xác minh của bạn.",
                "Xem thu nhập"
            ),
            "FAILED" => new Copy(
                $"Chuyển tiền chưa thành công – {Brand}",
                "Chuyển tiền chưa thành công",
                $"Lần chuyển {amount} vào tài khoản ngân hàng của bạn chưa thành công. Shared Hub sẽ kiểm tra và chuyển lại; bạn chưa cần làm gì.",
                "Xem thu nhập"
            ),
            "ACCOUNT_NEEDED" => new Copy(
                $"Cần cập nhật tài khoản nhận tiền – {Brand}",
                "Cần tài khoản nhận tiền khác",
                $"Shared Hub đã chuyển {amount} nhiều lần nhưng chưa thành công. Hãy thêm một tài khoản ngân hàng khác đứng tên bạn; sau khi tài khoản được xác minh, khoản tiền sẽ được chuyển lại.",
                "Cập nhật tài khoản"
            ),
            "HELD" => new Copy(
                $"Khoản thu nhập đang được rà soát – {Brand}",
                "Khoản thu nhập đang được rà soát",
                $"Khoản {amount} đang được Shared Hub rà soát trước khi chuyển. Chúng tôi sẽ báo bạn ngay khi rà soát xong.",
                "Xem thu nhập"
            ),
            "RELEASED" => new Copy(
                $"Khoản thu nhập đã rà soát xong – {Brand}",
                "Khoản thu nhập đã rà soát xong",
                $"Khoản {amount} đã được rà soát xong và sẽ được chuyển vào tài khoản ngân hàng đã xác minh của bạn.",
                "Xem thu nhập"
            ),
            "ACCOUNT_MISSING" => new Copy(
                $"Bạn chưa có tài khoản nhận tiền – {Brand}",
                "Hãy thêm tài khoản nhận tiền",
                $"Khoản {amount} đã chuyển được từ {Day(m.TransferableFrom)} nhưng bạn chưa có tài khoản ngân hàng đã được xác minh. Hãy thêm tài khoản đứng tên bạn để nhận tiền.",
                "Thêm tài khoản"
            ),
            _ => new Copy(
                $"Thu nhập mới đã được ghi nhận – {Brand}",
                "Bạn có khoản thu nhập mới",
                $"Khoản {amount} từ một hồ sơ đã hoàn tất đã được ghi nhận. Tiền được giữ 7 ngày để đối soát, chuyển được từ {Day(m.TransferableFrom)} vào tài khoản ngân hàng đã xác minh của bạn. Hãy kiểm tra tài khoản nhận tiền đã được xác minh.",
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
            $"Tài khoản {m.BankName} •••• {m.AccountLast4} của bạn chưa được xác minh. Hãy thêm một tài khoản ngân hàng khác đứng tên bạn để nhận tiền.",
            "Thêm tài khoản"
        );
        var reason = string.IsNullOrWhiteSpace(m.Reason)
            ? new List<Issue>()
            : [new Issue($"{m.BankName} •••• {m.AccountLast4}", "Lý do", m.Reason)];
        return Render(copy, "bạn", m.Email!, m.OccurredAt, link, reason);
    }

    public static Content Build(ClientRefundAccountRejectedEvent m, string link)
    {
        var copy = new Copy(
            $"Tài khoản nhận hoàn tiền chưa được xác minh – {Brand}",
            "Tài khoản nhận hoàn tiền chưa được xác minh",
            $"Tài khoản {m.BankName} •••• {m.AccountLast4} bạn cung cấp chưa được xác minh. Vui lòng cung cấp lại tài khoản ngân hàng đứng tên bạn để chúng tôi hoàn tiền.",
            "Cập nhật tài khoản"
        );
        var reason = string.IsNullOrWhiteSpace(m.Reason)
            ? new List<Issue>()
            : [new Issue($"{m.BankName} •••• {m.AccountLast4}", "Lý do", m.Reason)];
        return Render(copy, "bạn", m.Email!, m.OccurredAt, link, reason);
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
        var issues = m
            .Issues.Select(i => new Issue(
                CriterionNames.GetValueOrDefault(i.Code, i.Code),
                i.Result == "FAIL" ? "Chưa đạt" : "Cần bổ sung",
                i.Note
            ))
            .ToList();
        return Render(copy, m.DisplayName, m.Email, m.DecidedAt, link, issues);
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
