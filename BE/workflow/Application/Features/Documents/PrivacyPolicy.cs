namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Validates versioned development policies and calculates the impact on sample inventories.</summary>
public static class PrivacyPolicy
{
    /// <summary>Defines limits and the business event from which a parameter is measured.</summary>
    public sealed record Rule(
        int Group,
        string Key,
        int DefaultValue,
        int Minimum,
        int Maximum,
        string Unit,
        string Label,
        string Anchor
    );

    public static readonly IReadOnlyList<Rule> Rules =
    [
        new(1, "draft", 90, 30, 365, "ngày", "Bản nháp", "Lưu thay đổi hoặc gia hạn"),
        new(1, "first", 14, 7, 30, "ngày", "Nhắc lần đầu", "Trước hạn nháp"),
        new(1, "last", 3, 1, 7, "ngày", "Nhắc lần cuối", "Trước hạn nháp"),
        new(1, "renew", 1, 0, 1, "bật", "Cho gia hạn", "Khi nháp chưa hết hạn"),
        new(2, "working", 180, 30, 365, "ngày", "Hồ sơ làm việc", "Đóng hồ sơ"),
        new(2, "workingNotice", 14, 1, 29, "ngày", "Nhắc hồ sơ làm việc", "Trước hạn lưu"),
        new(2, "official", 10, 10, 10, "năm", "Hồ sơ chính thức", "Quyết toán"),
        new(2, "officialNotice", 30, 7, 90, "ngày", "Nhắc tải hồ sơ", "Trước hạn tải"),
        new(2, "expertView", 7, 0, 7, "ngày", "Quyền xem của chuyên gia", "Kết thúc hồ sơ"),
        new(
            3,
            "evidence",
            10,
            10,
            10,
            "năm",
            "Bằng chứng chính thức",
            "Quyết toán hoặc kết thúc tranh chấp, mốc muộn hơn"
        ),
        new(
            3,
            "secondary",
            180,
            90,
            365,
            "ngày",
            "Tài liệu phụ",
            "Sau giải quyết và hết hạn khiếu nại"
        ),
        new(3, "review", 30, 7, 90, "ngày", "Rà soát lệnh giữ", "Lần rà gần nhất"),
        new(3, "emergency", 2, 1, 2, "ngày", "Duyệt khẩn cấp", "Ngày làm việc từ lúc đặt giữ"),
        new(4, "identity", 24, 1, 24, "giờ", "Ảnh định danh chưa nộp", "Tải lên"),
        new(4, "pending", 7, 1, 14, "ngày", "Nhắc xác minh", "Nộp giấy tờ"),
        new(4, "backlog", 30, 7, 30, "ngày", "Rà soát tồn đọng", "Nộp giấy tờ"),
        new(4, "viewer", 5, 1, 10, "phút", "Đóng trình xem", "Ngừng thao tác"),
        new(4, "sweep", 5, 1, 15, "phút", "Dọn ảnh còn sót", "Lần quét trước"),
        new(5, "history", 90, 30, 365, "ngày", "Lịch sử Chatbox", "Tin cuối của người dùng"),
        new(5, "chatNotice", 7, 1, 14, "ngày", "Nhắc hết hạn chat", "Trước hạn lưu"),
        new(5, "tempEnabled", 1, 0, 1, "bật", "Cho phép chat tạm", "Tạo cuộc trò chuyện"),
        new(5, "temporary", 60, 15, 60, "phút", "Phiên chat tạm", "Ngừng hoạt động"),
        new(6, "pairs", 6, 3, 12, "cặp", "Lượt hỏi đáp", "Lượt gần nhất"),
        new(6, "idle", 60, 15, 60, "phút", "Tệp không hoạt động", "Lần dùng thực tế"),
        new(6, "absolute", 4, 1, 8, "giờ", "Hạn tối đa của tệp", "Tải lên lần đầu"),
        new(6, "fileSweep", 5, 1, 15, "phút", "Dọn tệp", "Lần quét trước"),
        new(7, "checkout", 5, 1, 15, "phút", "Dọn URL PayOS", "Chu kỳ quét dự phòng"),
        new(8, "log", 30, 7, 90, "ngày", "Log thường", "Ghi nhận"),
        new(8, "error", 30, 7, 90, "ngày", "Log lỗi", "Ghi nhận"),
        new(8, "logSweep", 24, 1, 24, "giờ", "Dọn log", "Lần quét trước"),
        new(8, "logLimit", 80, 70, 90, "%", "Cảnh báo log", "Dung lượng đã dùng"),
        new(9, "backup", 14, 7, 30, "ngày", "Bản sao phục hồi", "Tạo bản sao"),
        new(9, "schedule", 120, 0, 1439, "phút", "Lịch sao lưu", "Số phút từ 00 giờ Việt Nam"),
        new(9, "drill", 30, 7, 90, "ngày", "Diễn tập", "Lần diễn tập trước"),
        new(9, "capacity", 80, 70, 90, "%", "Cảnh báo sao lưu", "Dung lượng đã dùng"),
        new(10, "application", 90, 30, 180, "ngày", "Hồ sơ ứng tuyển", "Lưu thay đổi"),
        new(10, "rejected", 90, 0, 90, "ngày", "Bị từ chối", "Hết hạn giải trình"),
        new(10, "withdrawn", 30, 0, 30, "ngày", "Đã rút", "Xác nhận rút"),
        new(10, "cv", 180, 0, 180, "ngày", "CV đã duyệt", "Phê duyệt"),
        new(10, "certificate", 180, 0, 180, "ngày", "Minh chứng chuyên môn", "Chấm dứt mục đích"),
        new(11, "failed", 90, 30, 180, "ngày", "Giao dịch không phát sinh tiền", "Đối soát xong"),
    ];

    /// <summary>Describes a proposed value, its scope and the expected revision.</summary>
    public sealed record Proposal(
        string Key,
        int Value,
        int Version,
        bool Retroactive,
        DateTimeOffset EffectiveAt,
        string Reason
    );

    /// <summary>Captures a proposed change and the independent review decision.</summary>
    public sealed record Change(
        Proposal Input,
        int Previous,
        Guid Author,
        DateTimeOffset CreatedAt,
        Guid? Reviewer = null,
        DateTimeOffset? ReviewedAt = null,
        bool Rejected = false,
        Impact? Inventory = null
    );

    /// <summary>Counts affected fixtures and records protected by holds.</summary>
    public sealed record Impact(
        int Users,
        int Records,
        int Files,
        int Due,
        int Protected,
        int DueAtEffective = 0
    );

    /// <summary>Approved notice without staff identifiers, internal reasons or record counts.</summary>
    public sealed record Announcement(
        int Version,
        string Key,
        string Label,
        string Unit,
        int Previous,
        int Value,
        bool Retroactive,
        DateTimeOffset EffectiveAt
    );

    /// <summary>FIX-06.17 option C: the only keys a System Admin may propose; the rest is BE configuration.</summary>
    public static readonly string[] Editable = ["draft", "history", "working"];

    /// <summary>Keys shown on the admin screen: the editable three plus the two locked 10-year minimums.</summary>
    public static readonly string[] Shown = [.. Editable, "official", "evidence"];

    /// <summary>Days between the approval and the effective date of a change.</summary>
    public const int NoticeDays = 7;

    /// <summary>Days before the last approval day at which a pending change is flagged.</summary>
    public const int WarningDays = 2;

    /// <summary>A pending change that has no independent approver or is close to its last approval day.</summary>
    public sealed record ReviewWarning(
        int Version,
        string Key,
        DateTimeOffset ReviewBy,
        bool NoApprover,
        bool Late
    );

    /// <summary>
    /// Flags pending changes nobody can approve in time. A change is never approved automatically: past ReviewBy
    /// it can only be rejected and proposed again.
    /// </summary>
    public static ReviewWarning[] Warnings(
        IEnumerable<Change> history,
        IEnumerable<Guid> approvers,
        DateTimeOffset now
    ) =>
        history
            .Where(c => !c.Reviewer.HasValue)
            .Select(c => new ReviewWarning(
                c.Input.Version,
                c.Input.Key,
                c.Input.EffectiveAt.AddDays(-NoticeDays),
                !approvers.Any(a => a != c.Author),
                now > c.Input.EffectiveAt.AddDays(-NoticeDays)
            ))
            .Where(w => w.NoApprover || now >= w.ReviewBy.AddDays(-WarningDays))
            .ToArray();

    public static bool SupportsInventory(string key) =>
        key is "draft" or "working" or "official" or "evidence" or "history";

    /// <summary>Classified metadata for a synthetic record.</summary>
    public sealed record Sample(
        string Key,
        int Age,
        int Owner,
        int Files,
        bool Held,
        DateTimeOffset? Created = null,
        DateTimeOffset? Anchor = null,
        DateTimeOffset? StartsAt = null
    );

    public static int Value(
        IEnumerable<Change> history,
        string key,
        DateTimeOffset now,
        DateTimeOffset? created = null
    )
    {
        var rule = Rules.Single(r => r.Key == key);
        return history
                .LastOrDefault(c =>
                    c.Input.Key == key
                    && !c.Rejected
                    && c.Reviewer.HasValue
                    && c.Input.EffectiveAt <= now
                    && (created is null || c.Input.Retroactive || created >= c.Input.EffectiveAt)
                )
                ?.Input.Value
            ?? rule.DefaultValue;
    }

    public static Change Validate(
        IReadOnlyList<Change> history,
        Proposal input,
        Guid actor,
        DateTimeOffset now
    )
    {
        var rule = Rules.SingleOrDefault(r => r.Key == input.Key);
        if (
            rule is null
            || !Editable.Contains(input.Key)
            || (input.Retroactive && !SupportsInventory(input.Key))
            || actor == Guid.Empty
            || input.Value < rule.Minimum
            || input.Value > rule.Maximum
            || input.EffectiveAt < now.AddDays(NoticeDays)
            || string.IsNullOrWhiteSpace(input.Reason)
            || input.Reason.Length > 300
            || input.Version != Revision(history)
        )
        {
            throw new InvalidOperationException("Invalid or stale policy.");
        }
        if (
            history.Any(c =>
                !c.Rejected
                && (!c.Reviewer.HasValue || c.Input.EffectiveAt > now)
                && (
                    c.Input.Key == input.Key
                    || Rules.Single(r => r.Key == c.Input.Key).Group == rule.Group
                )
            )
        )
        {
            throw new InvalidOperationException("A change is already pending for this group.");
        }
        int Get(string key) => key == input.Key ? input.Value : Value(history, key, now);
        int old = Value(history, input.Key, now);
        if (
            old == input.Value
            || Get("last") >= Get("first")
            || Get("first") >= Get("draft")
            || Get("pending") >= Get("backlog")
        )
        {
            throw new InvalidOperationException("Inconsistent thresholds.");
        }
        return new(input, old, actor, now);
    }

    public static int Revision(IReadOnlyList<Change> history) =>
        history.Count + history.Count(c => c.Reviewer.HasValue);

    public static Change Decide(Change change, Guid actor, bool approve, DateTimeOffset now)
    {
        if (actor == Guid.Empty || actor == change.Author || change.Reviewer.HasValue)
            throw new InvalidOperationException("Independent approval required.");
        if (approve && change.Input.EffectiveAt < now.AddDays(NoticeDays))
            throw new InvalidOperationException("Insufficient notice.");
        return change with { Reviewer = actor, ReviewedAt = now, Rejected = !approve };
    }

    public static Impact Preview(
        Change change,
        IEnumerable<Sample> samples,
        IReadOnlyList<Change>? history = null
    )
    {
        var input = change.Input;
        var rows = samples
            .Where(s => s.Key == input.Key && input.Retroactive)
            .Select(s =>
                (
                    Sample: s,
                    Previous: history != null && s.Created.HasValue
                        ? Value(history, input.Key, change.CreatedAt, s.Created)
                        : change.Previous
                )
            )
            .Where(x => x.Previous != input.Value)
            .ToArray();
        DateTimeOffset End(Sample sample, DateTimeOffset anchor, int value) =>
            input.Key switch
            {
                "official" or "evidence" => anchor.AddYears(value),
                "draft" or "history" => RetentionTransition.Due(
                    sample.Created ?? anchor,
                    anchor,
                    sample.StartsAt,
                    value
                ),
                _ => anchor.AddDays(value),
            };
        return new(
            rows.Select(x => x.Sample.Owner).Distinct().Count(),
            rows.Length,
            rows.Sum(x => x.Sample.Files),
            rows.Count(x =>
                !x.Sample.Held
                && x.Sample.Age >= input.Value
                && x.Sample.Age < x.Previous
                && (
                    x.Sample.StartsAt is null
                    || x.Sample.Anchor is not { } at
                    || End(x.Sample, at, input.Value) <= change.CreatedAt
                )
            ),
            rows.Count(x => x.Sample.Held),
            rows.Count(x =>
                !x.Sample.Held
                && x.Sample.Anchor is { } at
                && End(x.Sample, at, input.Value) <= input.EffectiveAt
                && End(x.Sample, at, x.Previous) > input.EffectiveAt
            )
        );
    }
}
