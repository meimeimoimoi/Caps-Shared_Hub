using System.Text.Json.Serialization;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Coordinates an approved erasure request with evidence holds and per-copy confirmations.</summary>
public static class DocumentErasure
{
    /// <summary>Current disposition of a single copy in the request.</summary>
    public enum CopyStatus
    {
        Pending,
        Held,
        NeedsRetry,
        Confirmed,
        AwaitingDispute,
        ManualReview,
        Retained,
    }

    /// <summary>A copy in the approved erasure scope, identified independently of its file name.</summary>
    public sealed record Copy(Guid Id, Guid VersionId, CopyStatus Status = CopyStatus.Pending)
    {
        public int Failures { get; init; }
        public DateTimeOffset? NextAttempt { get; init; }
    }

    /// <summary>A hold scoped to one case and one document version.</summary>
    public sealed record Hold(
        Guid Id,
        Guid CaseId,
        Guid VersionId,
        Guid ProposedBy,
        string Reason,
        DateTimeOffset ProposedAt,
        DateTimeOffset ReviewAt,
        bool Emergency,
        Guid? ApprovedBy = null,
        DateTimeOffset? ApprovedAt = null,
        Guid? ReleasedBy = null,
        DateTimeOffset? ReleasedAt = null
    )
    {
        /// <summary>The original deadline for deciding an emergency hold.</summary>
        public DateTimeOffset? EmergencyReviewBy { get; init; }

        /// <summary>Auditable decisions to keep the hold after approval.</summary>
        public HoldReview[] Reviews { get; init; } = [];

        /// <summary>Emergency holds remain active until reviewed or released by an authorized reviewer.</summary>
        public bool IsActive => ReleasedAt is null && (Emergency || ApprovedAt is not null);

        public HoldWorkKind? WorkDue(DateTimeOffset now, DateTimeOffset? disputeClosedAt)
        {
            if (ReleasedAt is not null)
                return null;

            if (ApprovedAt is null)
            {
                return Emergency && now >= (EmergencyReviewBy ?? ReviewAt)
                    ? HoldWorkKind.Escalated
                    : HoldWorkKind.AwaitingApproval;
            }

            var lastReviewedAt = Reviews.LastOrDefault()?.At ?? ApprovedAt.Value;
            return now >= ReviewAt || disputeClosedAt > lastReviewedAt
                ? HoldWorkKind.ReviewDue
                : null;
        }
    }

    /// <summary>Records a reviewer's decision to continue an existing hold.</summary>
    public sealed record HoldReview(Guid ReviewerId, DateTimeOffset At, string Reason);

    /// <summary>Identifies the review action currently due for a hold.</summary>
    public enum HoldWorkKind
    {
        Escalated,
        ReviewDue,
        AwaitingApproval,
    }

    /// <summary>Identifies a case hold requiring action and the associated deadline.</summary>
    public sealed record HoldWork(
        Guid CaseId,
        Guid HoldId,
        Guid VersionId,
        HoldWorkKind Kind,
        DateTimeOffset ReviewAt
    );

    /// <summary>Specifies where a copy outside the Workflow inventory is recorded.</summary>
    [JsonConverter(typeof(JsonStringEnumConverter<ExternalLocation>))]
    public enum ExternalLocation
    {
        Chatbox,
        Backup,
        Recipient,
        Download,
    }

    /// <summary>Describes the current verification status of an external copy.</summary>
    [JsonConverter(typeof(JsonStringEnumConverter<ExternalState>))]
    public enum ExternalState
    {
        Pending,
        Confirmed,
        NotPresent,
        Retained,
        OutsideControl,
    }

    /// <summary>Identifies an external copy by location and reference and records its status.</summary>
    public sealed record ExternalCopy(
        ExternalLocation Location,
        Guid ReferenceId,
        ExternalState State
    );

    /// <summary>Records an independent reviewer's external-copy attestation at a given time.</summary>
    public sealed record ExternalReview(
        Guid ReviewerId,
        DateTimeOffset At,
        ExternalCopy[] Copies,
        int? VerifiedRevision = null
    );

    /// <summary>The erasure request, its exact copy inventory, and persistent hold history.</summary>
    public sealed record Request(
        Guid Id,
        Guid OwnerId,
        DateTimeOffset RequestedAt,
        Copy[] Copies,
        Hold[] Holds
    )
    {
        /// <summary>False when staff recorded a hold before the owner submitted a request.</summary>
        public bool IsSubmitted { get; init; } = true;

        /// <summary>Whether all storage locations were available for inventory.</summary>
        public bool InventoryVerified { get; init; } = true;

        /// <summary>Changes whenever the observed copy inventory is reopened or expanded.</summary>
        public int InventoryRevision { get; init; }

        /// <summary>Staff attestations for copies outside the Workflow inventory.</summary>
        public ExternalReview[] ExternalReviews { get; init; } = [];

        /// <summary>Every copy in the approved scope has been confirmed absent.</summary>
        public bool IsComplete =>
            IsSubmitted
            && InventoryVerified
            && Copies.All(copy => copy.Status == CopyStatus.Confirmed);

        public bool ExternalScopeComplete =>
            ExternalReviews.LastOrDefault() is { Copies: { } copies } review
            && review.VerifiedRevision == InventoryRevision
            && review.At >= RequestedAt
            && review.ReviewerId != Guid.Empty
            && review.ReviewerId != OwnerId
            && copies.Select(copy => copy.ReferenceId).Distinct().Count() == copies.Length
            && copies.All(copy => copy.ReferenceId != Guid.Empty && Enum.IsDefined(copy.Location))
            && copies
                .GroupBy(copy => copy.Location)
                .All(group =>
                    group.Count() == 1 || group.All(copy => copy.State != ExternalState.NotPresent)
                )
            && Enum.GetValues<ExternalLocation>()
                .All(location => copies.Any(copy => copy.Location == location))
            && copies.All(copy =>
                copy.State is ExternalState.Confirmed or ExternalState.NotPresent
            );

        public bool IsFullyComplete =>
            IsComplete && ExternalScopeComplete && Holds.All(hold => !hold.IsActive);
    }

    /// <summary>The trusted authorization decision supplied by the host for a staff operation.</summary>
    public sealed record Staff(Guid Id, bool CanResolveDisputes, bool CanReviewHolds);

    /// <summary>Records an owner request against an inventory that the host has already authorized.</summary>
    public static Request Start(
        Guid id,
        Guid ownerId,
        Guid callerId,
        DateTimeOffset now,
        IEnumerable<Copy> inventory
    )
    {
        if (ownerId != callerId)
            throw new UnauthorizedAccessException("Only the owner may request document erasure.");

        var copies = inventory.Select(copy => copy with { Status = CopyStatus.Pending }).ToArray();
        if (
            copies.Length == 0
            || copies.Select(copy => copy.Id).Distinct().Count() != copies.Length
        )
        {
            throw new ArgumentException("The inventory must identify each copy exactly once.");
        }

        return new Request(id, ownerId, now, copies, []);
    }

    /// <summary>Records an assigned staff member's proposal and applies an emergency hold immediately.</summary>
    public static Request ProposeHold(
        Request request,
        Guid holdId,
        Guid caseId,
        Guid assignedStaffId,
        Guid versionId,
        Staff staff,
        string reason,
        bool emergency,
        DateTimeOffset now,
        DateTimeOffset reviewAt
    )
    {
        if (!staff.CanResolveDisputes || assignedStaffId != staff.Id)
            throw new UnauthorizedAccessException("A case assignee must propose the hold.");
        if (string.IsNullOrWhiteSpace(reason) || reviewAt <= now)
            throw new ArgumentException("The hold requires a reason and a future review date.");
        if (!CanHoldVersion(request, versionId) || request.Holds.Any(hold => hold.Id == holdId))
            throw new InvalidOperationException("The hold cannot be placed on that version.");

        var hold = new Hold(holdId, caseId, versionId, staff.Id, reason, now, reviewAt, emergency)
        {
            EmergencyReviewBy = emergency ? reviewAt : null,
        };
        return request with { Holds = [.. request.Holds, hold] };
    }

    /// <summary>Approves a proposed or emergency hold with an independent reviewer.</summary>
    public static Request ApproveHold(
        Request request,
        Guid holdId,
        Staff reviewer,
        DateTimeOffset now,
        int reviewDays = 30
    ) =>
        UpdateHold(
            request,
            holdId,
            reviewer,
            hold =>
            {
                if (hold.ApprovedAt is not null || !CanHoldVersion(request, hold.VersionId))
                {
                    throw new InvalidOperationException(
                        "The hold is no longer eligible for approval."
                    );
                }

                return hold with
                {
                    ApprovedBy = reviewer.Id,
                    ApprovedAt = now,
                    ReviewAt = now.AddDays(Math.Clamp(reviewDays, 7, 90)),
                };
            }
        );

    /// <summary>Records an independent review and sets the next policy review deadline.</summary>
    public static Request RenewHold(
        Request request,
        Guid holdId,
        Staff reviewer,
        string reason,
        DateTimeOffset now,
        int reviewDays = 30
    ) =>
        UpdateHold(
            request,
            holdId,
            reviewer,
            hold =>
            {
                if (hold.ApprovedAt is null || string.IsNullOrWhiteSpace(reason))
                {
                    throw new InvalidOperationException(
                        "An approved hold and a review reason are required."
                    );
                }

                return hold with
                {
                    ReviewAt = now.AddDays(Math.Clamp(reviewDays, 7, 90)),
                    Reviews = [.. hold.Reviews, new(reviewer.Id, now, reason)],
                };
            }
        );

    /// <summary>Reassesses the request without deleting storage objects.</summary>
    public static Request Reassess(
        Request request,
        IReadOnlySet<Guid> versionsInOpenDisputes,
        IReadOnlySet<Guid>? retained = null
    )
    {
        if (!request.IsSubmitted)
            return request;

        var heldVersions = request
            .Holds.Where(hold => hold.IsActive)
            .Select(hold => hold.VersionId)
            .ToHashSet();
        var copies = request
            .Copies.Select(copy =>
            {
                if (copy.Status == CopyStatus.Confirmed)
                    return copy;
                if (heldVersions.Contains(copy.VersionId))
                    return copy with { Status = CopyStatus.Held };
                if (versionsInOpenDisputes.Contains(copy.VersionId))
                    return copy with { Status = CopyStatus.AwaitingDispute };
                if (retained?.Contains(copy.VersionId) == true)
                    return copy with { Status = CopyStatus.Retained };
                return copy.Status is CopyStatus.Held or CopyStatus.AwaitingDispute
                    ? copy with
                    {
                        Status = CopyStatus.Pending,
                    }
                    : copy;
            })
            .ToArray();

        return copies.SequenceEqual(request.Copies) ? request : request with { Copies = copies };
    }

    /// <summary>Releases one hold and retains its decision history.</summary>
    public static Request ReleaseHold(
        Request request,
        Guid holdId,
        Staff reviewer,
        DateTimeOffset now
    ) =>
        UpdateHold(
            request,
            holdId,
            reviewer,
            hold => hold with { ReleasedBy = reviewer.Id, ReleasedAt = now }
        );

    /// <summary>
    /// Runs one pass under the host's exclusive request lock. The supplied adapter must confirm absence and
    /// be idempotent so an interrupted pass can be resumed from the last saved request.
    /// </summary>
    public static async Task<Request> ProcessAsync(
        Request request,
        Func<Guid, CancellationToken, Task<bool>> eraseAndConfirmAsync,
        Func<Request, CancellationToken, Task> saveAsync,
        CancellationToken ct,
        DateTimeOffset? attemptAt = null,
        DateTimeOffset? deadline = null,
        bool scheduledOnly = false
    )
    {
        if (!request.IsSubmitted)
            return request;

        for (var index = 0; index < request.Copies.Length; index++)
        {
            ct.ThrowIfCancellationRequested();
            var copy = request.Copies[index];
            if (scheduledOnly && !(copy.Status == CopyStatus.NeedsRetry && copy.NextAttempt <= attemptAt))
                continue;
            if (
                copy.Status
                is CopyStatus.Confirmed
                    or CopyStatus.AwaitingDispute
                    or CopyStatus.Retained
            )
            {
                continue;
            }

            var held = request.Holds.Any(hold => hold.VersionId == copy.VersionId && hold.IsActive);
            if (
                !held
                && (
                    copy.Status == CopyStatus.ManualReview
                    || (
                        attemptAt.HasValue
                        && copy.NextAttempt > attemptAt
                        && (deadline is null || copy.NextAttempt < deadline)
                    )
                )
            )
            {
                continue;
            }
            var status =
                held ? CopyStatus.Held
                : await eraseAndConfirmAsync(copy.Id, ct) ? CopyStatus.Confirmed
                : CopyStatus.NeedsRetry;
            var updated = copy with { Status = status, NextAttempt = null };
            if (status == CopyStatus.NeedsRetry && attemptAt is { } now)
            {
                int[] minutes = [1, 5, 15, 60, 360];
                DateTimeOffset? next =
                    copy.Failures < minutes.Length ? now.AddMinutes(minutes[copy.Failures]) : null;
                if (next >= deadline)
                    next = null;
                updated = updated with
                {
                    Failures = copy.Failures + 1,
                    NextAttempt = next,
                    Status = next is null ? CopyStatus.ManualReview : CopyStatus.NeedsRetry,
                };
            }
            if (updated == copy)
                continue;

            var copies = (Copy[])request.Copies.Clone();
            copies[index] = updated;
            request = request with { Copies = copies };
            await saveAsync(request, ct);
        }

        return request;
    }

    /// <summary>Verifies that a quarantined restore respects previously confirmed erasures.</summary>
    public static async Task<bool> ReapplyConfirmedAsync(
        Request currentJournal,
        Func<Guid, CancellationToken, Task<bool>> eraseAndConfirmAsync,
        CancellationToken ct
    )
    {
        foreach (
            var copy in currentJournal.Copies.Where(copy => copy.Status == CopyStatus.Confirmed)
        )
        {
            ct.ThrowIfCancellationRequested();
            if (!await eraseAndConfirmAsync(copy.Id, ct))
                return false;
        }

        return true;
    }

    private static bool CanHoldVersion(Request request, Guid versionId) =>
        !request.IsSubmitted
        || request.Copies.Any(copy =>
            copy.VersionId == versionId && copy.Status != CopyStatus.Confirmed
        );

    private static Request UpdateHold(
        Request request,
        Guid holdId,
        Staff reviewer,
        Func<Hold, Hold> update
    )
    {
        var index = Array.FindIndex(request.Holds, hold => hold.Id == holdId);
        if (index < 0)
            throw new InvalidOperationException("The hold does not exist.");

        var holds = (Hold[])request.Holds.Clone();
        var hold = holds[index];
        if (!reviewer.CanReviewHolds || reviewer.Id == hold.ProposedBy)
            throw new UnauthorizedAccessException("An independent reviewer must decide the hold.");
        if (hold.ReleasedAt is not null)
            throw new InvalidOperationException("The hold has already been released.");

        holds[index] = update(hold);
        return request with { Holds = holds };
    }
}
