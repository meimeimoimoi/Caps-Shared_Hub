using Caps.Common.Application;
using Caps.Contracts;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>A System Admin takes one field back from an expert: approved by mistake, or a certificate lost.</summary>
public sealed record RevokeFieldCommand(
    Guid AdminUserId,
    Guid ExpertProfileId,
    string Field,
    string? Reason
);

/// <summary>
/// Same rules as the expert removing it (not the last field, not one an approved service needs). The event tells the
/// expert and lets workflow refund the waiting requests and offer the client a full refund on a running case.
/// </summary>
public sealed class RevokeFieldHandler(
    IApplicantLock locks,
    IExpertProfileRepository profiles,
    IQualificationRepository qualifications,
    IFieldChangeRequests requests,
    IExpertNotificationOutbox outbox,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<RevokeFieldCommand>
{
    public const string Revoked = "REVOKED";

    public async Task HandleAsync(RevokeFieldCommand command, CancellationToken ct)
    {
        var reason = string.IsNullOrWhiteSpace(command.Reason)
            ? throw ExpertErrors.FieldRevokeReasonRequired()
            : command.Reason.Trim();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var userId =
            (await profiles.FindAsync(command.ExpertProfileId, ct))?.UserId
            ?? throw ExpertErrors.ExpertNotFound();
        await locks.AcquireAsync(userId, ct);
        var profile =
            await profiles.FindByUserAsync(userId, ct) ?? throw ExpertErrors.ExpertNotFound();
        var now = clock.GetUtcNow();
        profile.RemoveField(
            command.Field,
            await qualifications.ListApprovedAsync(profile.Id, ct),
            await requests.ListByProfileAsync(profile.Id, ct),
            now
        );
        audit.Record(
            AuditActions.Profile,
            profile.Id,
            AuditActions.FieldRevoked,
            command.AdminUserId,
            now,
            new { field = command.Field, reason }
        );
        // Always sent, even without an email: workflow refunds from it
        outbox.Enqueue(
            new ExpertFieldChangeDecidedEvent(
                Guid.NewGuid(),
                profile.UserId,
                profile.ContactEmail ?? "",
                profile.DisplayName ?? profile.ContactEmail ?? "",
                Guid.Empty,
                command.Field,
                null,
                Revoked,
                now,
                null,
                [],
                profile.Fields,
                reason
            ),
            now
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
