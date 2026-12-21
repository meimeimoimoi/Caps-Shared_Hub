using System.Text.Json;
using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

/// <summary>One error the client listed when sending the result back, and the expert's answer once given.</summary>
/// <param name="Fixed">True when the expert corrected it, false when they kept the result; null before the answer.</param>
/// <param name="Reply">What was corrected, or why the result stands.</param>
public sealed record FixItem(string Error, bool? Fixed = null, string? Reply = null);

/// <summary>The expert's answer to one listed error, in the order the client listed them.</summary>
public sealed record FixReply(bool Fixed, string? Reply);

// The one fix round between a delivery and a dispute (2026-12-18)
public sealed partial class ReviewCase
{
    public const int WorkingDaysToFix = 1;
    public const int MaxFixItems = 20;

    /// <summary>Contracts signed before the fix round existed: their clients may dispute a delivery at once.</summary>
    private static readonly string?[] ContractsWithoutFix = [null, "1.0", "1.1"];

    /// <summary>The errors the client listed, locked once sent; null when no fix was requested.</summary>
    public FixItem[]? FixItems { get; private set; }
    public DateTimeOffset? FixRequestedAt { get; private set; }
    public DateTimeOffset? FixDeadline { get; private set; }

    /// <summary>When the expert answered the fix request; DeliveredAt stays the first delivery, which decides lateness.</summary>
    public DateTimeOffset? FixedAt { get; private set; }

    /// <summary>The expert's autosaved work during the fix, kept apart so the client still sees the first delivery.</summary>
    public string? FixDraft { get; private set; }

    /// <summary>The contract both sides signed includes the fix round and the client has not used it.</summary>
    public bool FixAvailable =>
        FixRequestedAt is null && !ContractsWithoutFix.Contains(AgreedContractVersion);

    /// <summary>
    /// The client sends the result back once, listing every error; the fee stays held and the expert has
    /// WorkingDaysToFix to correct each one or explain why the result stands.
    /// </summary>
    public ReviewStatusHistory RequestFix(
        Guid requesterUserId,
        string[]? errors,
        DateTimeOffset now,
        WorkCalendar? calendar = null
    )
    {
        EnsureRequester(requesterUserId);
        EnsureStep(ReviewCaseStatus.AwaitingAcceptance, AcceptanceDeadline, now);
        if (!FixAvailable)
        {
            throw WorkflowErrors.FixNotAvailable();
        }
        var listed = (errors ?? []).Where(x => !string.IsNullOrWhiteSpace(x)).ToArray();
        if (listed.Length is 0 or > MaxFixItems)
        {
            throw WorkflowErrors.FixItemsInvalid(MaxFixItems);
        }
        FixItems = [.. listed.Select(x => new FixItem(RequiredText(x, "Error")))];
        FixRequestedAt = now;
        FixDeadline = (calendar ?? WorkCalendar.WeekendsOnly).AddWorkingDays(now, WorkingDaysToFix);
        return MoveTo(ReviewCaseStatus.AwaitingFix, requesterUserId, null, now);
    }

    // Every listed error needs its own answer, so the client and the admin see what was done about each
    private FixItem[] AnswerFix(FixReply[]? replies)
    {
        if (replies?.Length != FixItems!.Length)
        {
            throw WorkflowErrors.FixRepliesInvalid();
        }
        return
        [
            .. FixItems.Zip(
                replies,
                (item, r) =>
                    r is null
                        ? throw WorkflowErrors.FixRepliesInvalid()
                        : item with
                        {
                            Fixed = r.Fixed,
                            Reply = RequiredText(r.Reply, "Reply"),
                        }
            ),
        ];
    }

    // By value: jsonb gives the stored copy back with other spacing and key order
    private static bool SameJson(string? a, string? b)
    {
        if (a is null || b is null)
        {
            return a == b;
        }
        using var x = JsonDocument.Parse(a);
        using var y = JsonDocument.Parse(b);
        return JsonElement.DeepEquals(x.RootElement, y.RootElement);
    }

    /// <summary>
    /// The expert left the fix request unanswered: the case goes to a system admin as a dispute about the listed
    /// errors. Null when not overdue, so a job that runs twice changes nothing.
    /// </summary>
    public (ReviewDispute Dispute, ReviewStatusHistory History)? EscalateUnansweredFix(
        DateTimeOffset now,
        WorkCalendar? calendar = null
    )
    {
        if (Status != ReviewCaseStatus.AwaitingFix || now < FixDeadline)
        {
            return null;
        }
        var dispute = ReviewDispute.Create(
            Id,
            ReviewDispute.FixNotDelivered,
            string.Join("\n", FixItems!.Select((x, i) => $"{i + 1}. {x.Error}")),
            now,
            calendar ?? WorkCalendar.WeekendsOnly
        );
        return (
            dispute,
            MoveTo(ReviewCaseStatus.Disputed, null, ReviewDispute.FixNotDelivered, now)
        );
    }
}
