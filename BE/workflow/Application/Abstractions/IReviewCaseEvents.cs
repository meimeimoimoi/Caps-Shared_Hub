using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Tells other services about review case steps (notifications); never fails the caller.</summary>
public interface IReviewCaseEvents
{
    /// <summary>The case was paid and now waits for the expert.</summary>
    Task RequestedAsync(ReviewCase reviewCase, CancellationToken ct);

    /// <summary>The expert asked the client for information; the client is told and emailed.</summary>
    Task InfoRequestedAsync(ReviewCase reviewCase, InfoRequest request, CancellationToken ct);

    /// <summary>The case moved to another status; called after the step is committed.</summary>
    Task StatusChangedAsync(
        ReviewCase reviewCase,
        ReviewStatusHistory history,
        CancellationToken ct
    );

    /// <summary>A waiting request is close to its response deadline; called once per case.</summary>
    Task ResponseDueAsync(
        Guid reviewCaseId,
        Guid expertUserId,
        DateTimeOffset responseDeadline,
        string? expertEmail,
        CancellationToken ct
    );

    /// <summary>A delivered result is close to its acceptance deadline; called once per delivery.</summary>
    Task AcceptanceDueAsync(
        Guid reviewCaseId,
        Guid requesterUserId,
        string? requesterEmail,
        DateTimeOffset acceptanceDeadline,
        CancellationToken ct
    ) => Task.CompletedTask;

    /// <summary>
    /// The client's answer or the expert's delivery or fix, as status tells, is close to its deadline; called once
    /// per deadline.
    /// </summary>
    Task WorkDueAsync(
        Guid reviewCaseId,
        string status,
        Guid userId,
        string? email,
        DateTimeOffset dueAt,
        CancellationToken ct
    ) => Task.CompletedTask;

    /// <summary>An open dispute is close to the end of the expert's statement window; called once per dispute.</summary>
    Task StatementDueAsync(
        Guid reviewCaseId,
        Guid expertUserId,
        DateTimeOffset statementDueBy,
        CancellationToken ct
    ) => Task.CompletedTask;

    /// <summary>The expert asked the client for more working days; the client is told and emailed.</summary>
    Task ExtensionRequestedAsync(ReviewCase reviewCase, CancellationToken ct) => Task.CompletedTask;

    /// <summary>The client answered the expert's extension request; the expert is told.</summary>
    Task ExtensionDecidedAsync(ReviewCase reviewCase, CancellationToken ct) => Task.CompletedTask;

    /// <summary>
    /// An open dispute is past its decision deadline; called every day until it is decided, with first set on
    /// the first call for a deadline.
    /// </summary>
    Task DisputeOverdueAsync(
        Guid reviewCaseId,
        Guid requesterUserId,
        Guid expertUserId,
        DateTimeOffset decideBy,
        bool extended,
        bool first,
        CancellationToken ct
    ) => Task.CompletedTask;

    /// <summary>An admin extended an open dispute's decision deadline; the client and the expert are told.</summary>
    Task DisputeExtendedAsync(ReviewCase reviewCase, ReviewDispute dispute, CancellationToken ct) =>
        Task.CompletedTask;

    /// <summary>The client reported the expert; the operations inbox is emailed.</summary>
    Task ExpertReportedAsync(
        ReviewCase reviewCase,
        ExpertReport report,
        string? expertName,
        string? expertEmail,
        CancellationToken ct
    ) => Task.CompletedTask;
}
