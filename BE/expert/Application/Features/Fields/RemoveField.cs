using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>The signed-in expert takes one field off the public profile.</summary>
public sealed record RemoveFieldCommand(Applicant Applicant, string Field);

/// <summary>Takes effect at once; getting the field back needs a reviewed request.</summary>
public sealed class RemoveFieldHandler(
    IApplicantLock locks,
    IExpertProfileRepository profiles,
    IQualificationRepository qualifications,
    IFieldChangeRequests requests,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<RemoveFieldCommand>
{
    public async Task HandleAsync(RemoveFieldCommand command, CancellationToken ct)
    {
        command.Applicant.EnsureVerified();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(command.Applicant.UserId, ct);
        var profile =
            await profiles.FindByUserAsync(command.Applicant.UserId, ct)
            ?? throw ExpertErrors.ExpertNotFound();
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
            AuditActions.FieldRemoved,
            command.Applicant.UserId,
            now,
            new { field = command.Field }
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
