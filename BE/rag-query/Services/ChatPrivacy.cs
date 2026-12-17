using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Caps.RagQuery.Services;

internal static partial class ChatPrivacy
{
    public static string Filter(string text) =>
        PrivateNumber()
            .Replace(EmailAddress().Replace(PrivateField().Replace(text, ""), "[đã ẩn]"), "[đã ẩn]")
            .Trim();

    public static HashSet<string> Terms(string text)
    {
        var folded = string.Concat(
            text.ToLowerInvariant()
                .Replace('đ', 'd')
                .Normalize(NormalizationForm.FormD)
                .Where(ch =>
                    CharUnicodeInfo.GetUnicodeCategory(ch) != UnicodeCategory.NonSpacingMark
                )
        );
        return Word()
            .Matches(folded)
            .Select(match => match.Value)
            .ToHashSet(StringComparer.Ordinal);
    }

    [GeneratedRegex(
        @"^.*(?:mã số thuế|số tài khoản|tên doanh nghiệp|tên người nộp thuế|căn cước|hộ chiếu|địa chỉ|điện thoại|mst|cccd)\s*[:=].*$",
        RegexOptions.IgnoreCase | RegexOptions.Multiline
    )]
    private static partial Regex PrivateField();

    [GeneratedRegex(@"\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b", RegexOptions.IgnoreCase)]
    private static partial Regex EmailAddress();

    [GeneratedRegex(@"(?<![\w.,])(?:\+84[ .-]?)?(?:\d[ -]?){8,19}\d(?![\w.,])")]
    private static partial Regex PrivateNumber();

    [GeneratedRegex(@"\p{L}{3,}")]
    private static partial Regex Word();
}
