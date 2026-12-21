using System.Text.RegularExpressions;

namespace Caps.RagQuery.Services;

internal static partial class ChatPrivacy
{
    public static bool IsTopicSwitch(string text) => TopicSwitch().IsMatch(text);

    [GeneratedRegex(
        @"^\s*(?:chủ đề khác|đổi chủ đề|chuyển sang|đổi công ty|công ty khác|doanh nghiệp khác|bỏ qua nội dung trước)\b",
        RegexOptions.IgnoreCase
    )]
    private static partial Regex TopicSwitch();

    public static string Filter(string text) =>
        PrivateNumber()
            .Replace(EmailAddress().Replace(PrivateField().Replace(text, ""), "[đã ẩn]"), "[đã ẩn]")
            .Trim();

    [GeneratedRegex(
        @"(?:^|(?<=[.!?])(?=[ \t]))(?:(?![.!?][ \t]).)*(?:mã số thuế|số tài khoản|tên doanh nghiệp|tên người nộp thuế|căn cước|hộ chiếu|địa chỉ|điện thoại|mst|cccd)\s*[:=].*$",
        RegexOptions.IgnoreCase | RegexOptions.Multiline
    )]
    private static partial Regex PrivateField();

    [GeneratedRegex(@"\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b", RegexOptions.IgnoreCase)]
    private static partial Regex EmailAddress();

    [GeneratedRegex(
        @"(?<!\w)(?<!\d[.,])(?:\+84[ .-]?)?(?:\d[ -]?){8,19}\d(?!\w|[.,]\d|\s*(?:đồng|vnd|vnđ|đ|₫)(?!\w))",
        RegexOptions.IgnoreCase
    )]
    private static partial Regex PrivateNumber();
}
