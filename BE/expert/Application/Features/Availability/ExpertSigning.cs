using System.Security.Cryptography;
using System.Text;
using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Application.Features.Availability;

/// <summary>Returns a preview or the exact signed documents and their receipt.</summary>
public sealed record AgreementView(
    bool Enabled,
    string? Version = null,
    string? Number = null,
    string? Signer = null,
    string? Email = null,
    string? Contract = null,
    string? Nda = null,
    string? Digest = null,
    DateTimeOffset? SignedAt = null,
    string? Method = null,
    DateTimeOffset? ExpiresAt = null
);

/// <summary>Reads the current expert agreement.</summary>
public sealed record GetAgreementQuery(Applicant Applicant);

/// <summary>Requests or verifies a code for the two accepted documents.</summary>
public sealed record SignAgreementCommand(
    Applicant Applicant,
    string Digest,
    bool ContractAccepted,
    bool NdaAccepted,
    string? Code,
    bool RequestCode
);

/// <summary>Returns the preview or signed copy to its owner.</summary>
public sealed class GetAgreementHandler(ExpertSigning signing)
    : IQueryHandler<GetAgreementQuery, AgreementView>
{
    public Task<AgreementView> HandleAsync(GetAgreementQuery query, CancellationToken ct) =>
        signing.ExecuteAsync(query.Applicant, null, ct);
}

/// <summary>Processes the signing challenge under the applicant lock.</summary>
public sealed class SignAgreementHandler(ExpertSigning signing)
    : ICommandHandler<SignAgreementCommand, AgreementView>
{
    public Task<AgreementView> HandleAsync(SignAgreementCommand command, CancellationToken ct) =>
        signing.ExecuteAsync(command.Applicant, command, ct);
}

/// <summary>Coordinates qualification checks, OTP delivery and confirmation of the same document pair.</summary>
public sealed class ExpertSigning(
    IApplicantLock locks,
    IExpertProfileRepository profiles,
    IQualificationRepository qualifications,
    IExpertAgreements agreements,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    ILegalPublicationReader? publications = null,
    IRealtimeNotifier? realtime = null
)
{
    public async Task<AgreementView> ExecuteAsync(
        Applicant applicant,
        SignAgreementCommand? command,
        CancellationToken ct
    )
    {
        if (!agreements.Enabled)
        {
            if (command != null)
                throw ExpertErrors.AgreementUnavailable();
            return new(false);
        }
        applicant.EnsureVerified();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(applicant.UserId, ct);
        var profile =
            await profiles.FindByUserAsync(applicant.UserId, ct)
            ?? throw ExpertErrors.ExpertNotFound();
        var existing = await agreements.FindAsync(profile.Id, ct);
        var number = $"SH-{profile.Id:N}-{DemoTerms.Version}";
        if (existing?.SignedAt != null)
        {
            if (command != null)
                throw ExpertErrors.AgreementChanged();
            return new(
                true,
                existing.Version,
                number,
                existing.Signer,
                existing.Email,
                existing.Contract,
                existing.Nda,
                existing.Digest,
                existing.SignedAt,
                existing.Method
            );
        }
        var latest = await qualifications.ListLatestByProfileAsync(profile.Id, ct);
        if (!latest.Any(q => q.Status == QualificationStatus.ApprovedForService))
            throw ExpertErrors.AgreementRequired();
        var now = clock.GetUtcNow();
        var name = profile.DisplayName ?? applicant.DefaultName;
        var date = now.ToOffset(TimeSpan.FromHours(7))
            .ToString("dd/MM/yyyy", System.Globalization.CultureInfo.InvariantCulture);
        var (contract, nda) = DemoTerms.Render($"{name} ({applicant.Email})", number, date);
        if (publications != null)
        {
            var cooperation = await publications.CurrentAsync("expert-agreement", ct);
            var confidentiality = await publications.CurrentAsync("nda", ct);
            string Render(LegalPublication doc) =>
                $"BẢN DEMO · {number} · v{doc.Version} · {doc.Id}\n{name} ({applicant.Email}) · {date}\n\n{doc.Text}";
            if (cooperation != null)
                contract = Render(cooperation);
            if (confidentiality != null)
                nda = Render(confidentiality);
        }
        var digest = Convert.ToHexString(
            SHA256.HashData(
                Encoding.UTF8.GetBytes($"{applicant.UserId:N}|{DemoTerms.Version}|{contract}|{nda}")
            )
        );
        var view = new AgreementView(
            true,
            DemoTerms.Version,
            number,
            name,
            applicant.Email,
            contract,
            nda,
            digest
        );
        if (command == null)
        {
            return
                existing?.Digest == digest
                && existing.Challenge != null
                && existing.SentAt.AddMinutes(5) > now
                ? view with
                {
                    ExpiresAt = existing.SentAt.AddMinutes(5),
                }
                : view;
        }
        if (!command.ContractAccepted || !command.NdaAccepted || command.Digest != digest)
            throw ExpertErrors.AgreementChanged();
        var agreement =
            existing ?? ExpertAgreement.Create(profile.Id, applicant.UserId, DemoTerms.Version);
        bool valid = true;
        if (command.RequestCode)
        {
            var otp = RandomNumberGenerator
                .GetInt32(100000, 1000000)
                .ToString(System.Globalization.CultureInfo.InvariantCulture);
            agreement.Issue(name, applicant.Email, contract, nda, digest, otp, now);
            if (existing == null)
                agreements.Add(agreement);
            await agreements.SendAsync(applicant.Email, otp, digest, ct);
        }
        else
        {
            if (existing == null || command.Code?.Length != 6)
                throw ExpertErrors.AgreementCode();
            valid = agreement.Confirm(applicant.Email, digest, command.Code, now);
        }
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        if (!valid)
            throw ExpertErrors.AgreementCode();
        if (!command.RequestCode && agreement.SignedAt != null && realtime != null)
            await realtime.ChangedAsync("legal.experts", [], [Permission.UserManage], ct);
        return view with
        {
            SignedAt = agreement.SignedAt,
            Method = agreement.Method,
            ExpiresAt = command.RequestCode ? now.AddMinutes(5) : null,
        };
    }
}
