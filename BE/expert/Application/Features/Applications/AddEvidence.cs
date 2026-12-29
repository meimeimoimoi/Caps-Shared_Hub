using System.Security.Cryptography;
using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Features.Applications;

/// <summary>Uploads one evidence file to the applicant's open application.</summary>
/// <param name="Code">CV, EV-01…EV-05, or SUPPLEMENT while more information is requested.</param>
public sealed record AddEvidenceCommand(
    Applicant Applicant,
    string Code,
    string FileName,
    byte[] Content,
    Guid? ReplaceCvId = null
);

/// <summary>Validates an upload by its content, stores it and records it on the application.</summary>
public sealed class AddEvidenceHandler(
    IApplicantLock locks,
    IApplicationLoader loader,
    IExpertEvidenceRepository evidences,
    IEligibilityCheckRepository eligibility,
    IObjectStorage storage,
    IApplicationDescriber describer,
    IScreeningWakeup wakeup,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime,
    IAuditTrail? audit = null
) : ICommandHandler<AddEvidenceCommand, ExpertApplicationResponse>
{
    public async Task<ExpertApplicationResponse> HandleAsync(
        AddEvidenceCommand command,
        CancellationToken ct
    )
    {
        // Reject a bad file before touching the database
        command.Applicant.EnsureVerified();
        var contentType = ApplicationRules.ValidateFile(command.Code, command.Content);
        var supplement = command.Code == ApplicationRules.SupplementCode;

        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(command.Applicant.UserId, ct);
        var (profile, application) = await loader.OpenOrCreateAsync(command.Applicant, ct);
        application.EnsureAcceptsFile(supplement);
        if (application.NeedsInformation)
        {
            ApplicationRules.EnsureGroupRequested(
                command.Code,
                await eligibility.ListLatestAsync(application.Id, ct)
            );
        }
        // Check stored bytes, not names, under the applicant lock to serialize repeated uploads.
        // Any group: the same file is never evidence twice in one application
        var contentHash = SHA256.HashData(command.Content);
        var existingFiles = await evidences.ListAsync(application.Id, ct);
        foreach (
            var existing in existingFiles.Where(x =>
                !x.IsLink && x.SizeBytes == command.Content.Length
            )
        )
        {
            await using var stream = await storage.OpenAsync(existing.FileUrl, ct);
            var existingHash = await SHA256.HashDataAsync(stream, ct);
            if (contentHash.AsSpan().SequenceEqual(existingHash))
                throw ExpertErrors.EvidenceDuplicate();
        }
        var replaced = ApplicationRules.ResolveCvReplacement(
            application,
            existingFiles,
            command.Code,
            command.ReplaceCvId
        );
        if (replaced == null)
            ApplicationRules.EnsureRoomForFile(await evidences.CountAsync(application.Id, ct));
        var now = clock.GetUtcNow();
        var evidence = ExpertEvidence.Create(
            application,
            command.Applicant.UserId,
            command.Code,
            command.FileName,
            contentType,
            command.Content.Length,
            now
        );
        await storage.PutAsync(evidence.FileUrl, command.Content, contentType, ct);
        try
        {
            evidences.Add(evidence);
            application.Touch(now);
            if (replaced != null)
            {
                evidences.Remove(replaced);
                audit?.Record(
                    "EXPERT_APPLICATION",
                    application.Id,
                    "EVIDENCE_REMOVED",
                    command.Applicant.UserId,
                    now,
                    new { versionId = replaced.Id, result = "SUCCESS" }
                );
            }
            audit?.Record(
                "EXPERT_APPLICATION",
                application.Id,
                "EVIDENCE_UPLOADED",
                command.Applicant.UserId,
                clock.GetUtcNow(),
                new
                {
                    versionId = evidence.Id,
                    result = "SUCCESS",
                    scanResult = storage.ScansUploads ? "PASSED" : "NOT_SCANNED",
                }
            );
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch
        {
            // The row was not saved, so the stored file would never be reachable
            await storage.DeleteQuietlyAsync(evidence.FileUrl);
            throw;
        }
        // Keep the previous object reachable until the database swap is committed.
        if (replaced is { IsLink: false })
            await storage.DeleteQuietlyAsync(replaced.FileUrl);
        // Start one-time extraction immediately after commit, even while DRAFT (Section 4 #1).
        if (evidence.RequiresAiExtraction)
            wakeup.Notify();
        // Reviewers see new or removed evidence without reloading
        await realtime.ChangedAsync(
            ExpertRealtimeTopics.Applications,
            [command.Applicant.UserId],
            [Permission.ExpertReview],
            ct
        );
        return await describer.DescribeAsync(command.Applicant, profile, application, ct);
    }
}
