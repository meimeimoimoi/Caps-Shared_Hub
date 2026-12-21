using System.Text.RegularExpressions;
using Caps.Workflow.Application.Abstractions;

namespace Caps.Workflow.Application.Features.AiChat;

/// <summary>Rebuilds bounded numeric context only from the user's eligible turns, never from files or answers.</summary>
internal static partial class ChatWorkingFacts
{
    [GeneratedRegex(
        @"^\s*(?:chủ đề khác|đổi chủ đề|chuyển sang|đổi công ty|công ty khác|doanh nghiệp khác|bỏ qua nội dung trước)\b",
        RegexOptions.IgnoreCase
    )]
    private static partial Regex Reset();

    [GeneratedRegex(
        @"\b(?:giả sử|nếu|giả định|giả thuyết|ví dụ|ước tính|dự kiến|giả dụ|giả thiết)\b",
        RegexOptions.IgnoreCase
    )]
    private static partial Regex Hypothesis();

    [GeneratedRegex(
        @"\b(?<label>doanh thu|chi phí|thu nhập|tiền lương|giá trị|lợi nhuận|vốn điều lệ|lãi vay|thuế suất|khấu hao)\s*(?:(?:thực tế|đúng|mới|là|bằng|năm \d{4}|:|=)\s*){0,4}(?<amount>\d[\d.,]{0,23}\s*(?:triệu|tỷ|tỉ|nghìn|ngàn)?\s*(?:đồng|vnd|vnđ|đ|₫|%|triệu|tỷ|tỉ))(?!\w)",
        RegexOptions.IgnoreCase
    )]
    private static partial Regex Money();

    [GeneratedRegex(@"\b(?:19|20)\d{2}\b")]
    private static partial Regex Year();

    internal static List<RagHistoryTurn>? Window(
        List<RagHistoryTurn> turns,
        string question,
        int limit
    )
    {
        if (Reset().IsMatch(question))
            return null;
        var reset = turns.FindLastIndex(t => t.Role == "user" && Reset().IsMatch(t.Content));
        if (reset > 0)
            turns.RemoveRange(0, reset);
        if (turns.Count <= limit)
            return turns;
        var boundary = turns.Count - limit;
        var facts = new Dictionary<(string, string), (int Index, string Value)>();
        for (var i = 0; i <= turns.Count; i++)
        {
            var item = i < turns.Count ? turns[i] : new RagHistoryTurn("user", question);
            if (
                item.Role != "user"
                || Hypothesis().IsMatch(item.Content)
                || item.Content.Contains('?')
            )
            {
                continue;
            }
            var years = Year().Matches(item.Content).Select(m => m.Value).Distinct().ToArray();
            if (years.Length > 1)
                continue;
            var period =
                years.FirstOrDefault()
                ?? item.PeriodStart?.Year.ToString(
                    System.Globalization.CultureInfo.InvariantCulture
                )
                ?? "";
            foreach (Match match in Money().Matches(item.Content))
            {
                var label = match.Groups["label"].Value.ToLowerInvariant();
                facts[(label, period)] = (i, $"{label} {period} = {match.Groups["amount"].Value}");
            }
        }
        var previous = facts
            .Values.Where(f => f.Index < boundary)
            .OrderBy(f => f.Index)
            .TakeLast(4)
            .Select(f => $"{f.Value} (lượt {f.Index + 1})")
            .ToArray();
        var result = turns.TakeLast(limit).ToList();
        if (previous.Length > 0)
        {
            var first = result.FindIndex(t => t.Role == "user");
            if (first >= 0)
            {
                result[first] = result[first] with
                {
                    Content =
                        "[Dữ kiện cũ do người dùng nêu, ưu tiên đính chính mới hơn: "
                        + string.Join("; ", previous)
                        + "]\n"
                        + result[first].Content,
                };
            }
        }
        return result;
    }
}
