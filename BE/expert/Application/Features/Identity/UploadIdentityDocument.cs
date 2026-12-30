using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Features.Identity;

/// <summary>Uploads one EV-01 identity image; a newer image of the same kind replaces the older one.</summary>
/// <param name="Kind">IDENTITY_FRONT, IDENTITY_BACK, PASSPORT, or RESIDENCE when the reviewer asked for EV-01.</param>
public sealed record UploadIdentityDocumentCommand(
    Applicant Applicant,
    string Kind,
    byte[] Content
);

/// <summary>Stores the image in the identity store only; no file name or image data reaches the database.</summary>
public sealed class UploadIdentityDocumentHandler(
    IApplicantLock locks,
    IApplicationLoader loader,
    IIdentityDocumentRepository identity,
    IEligibilityCheckRepository eligibility,
    IIdentityDocumentStorage storage,
    IApplicationDescriber describer,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime,
    IAuditTrail? audit = null
) : ICommandHandler<UploadIdentityDocumentCommand, ExpertApplicationResponse>
{
    public async Task<ExpertApplicationResponse> HandleAsync(
        UploadIdentityDocumentCommand command,
        CancellationToken ct
    )
    {
        command.Applicant.EnsureVerified();
        var kind = command.Kind.Trim().ToUpperInvariant();
        var contentType = IdentityDocument.ValidateImage(command.Content);

        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(command.Applicant.UserId, ct);
        var (profile, application) = await loader.OpenOrCreateAsync(command.Applicant, ct);
        IdentityDocument.EnsureAccepted(
            application,
            kind,
            application.NeedsInformation
                ? await eligibility.ListLatestAsync(application.Id, ct)
                : []
        );
        var documents = await identity.ListTrackedAsync(application.Id, ct);
        var now = clock.GetUtcNow();
        IdentityDocument.EnsureCompatible(documents, kind, now);
        var previous = documents.Where(x => x.Kind == kind && !x.IsErased).ToList();
        foreach (var older in previous)
        {
            if (await identity.IsHeldAsync(older.Id, ct))
                throw ExpertErrors.EvidenceLocked();
        }
        var document = IdentityDocument.Create(
            application,
            command.Applicant.UserId,
            kind,
            contentType,
            command.Content.Length,
            now
        );
        await storage.PutAsync(document.StorageKey, command.Content, contentType, ct);
        try
        {
            // The older image of this kind goes first, so one kind never has two live images
            foreach (var older in previous)
            {
                await storage.DeleteAsync(older.StorageKey, ct);
                older.MarkErased(IdentityDocument.EraseReasons.Replaced, now);
                audit?.Record(
                    "EXPERT_APPLICATION",
                    application.Id,
                    "IDENTITY_REPLACED",
                    command.Applicant.UserId,
                    now,
                    new
                    {
                        versionId = older.Id,
                        replacementId = document.Id,
                        result = "SUCCESS",
                    }
                );
            }
            identity.Add(document);
            application.Touch(now);
            audit?.Record(
                "EXPERT_APPLICATION",
                application.Id,
                "IDENTITY_UPLOADED",
                command.Applicant.UserId,
                clock.GetUtcNow(),
                new
                {
                    versionId = document.Id,
                    result = "SUCCESS",
                    scanResult = storage.ScansUploads ? "PASSED" : "NOT_SCANNED",
                }
            );
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch
        {
            // The row was not saved, so the stored image would never be reachable; the sweep cannot see it
            await storage.DeleteQuietlyAsync(document.StorageKey);
            throw;
        }
        await realtime.ChangedAsync(
            ExpertRealtimeTopics.Applications,
            [command.Applicant.UserId],
            [Permission.ExpertReview],
            ct
        );
        return await describer.DescribeAsync(command.Applicant, profile, application, ct);
    }
}
