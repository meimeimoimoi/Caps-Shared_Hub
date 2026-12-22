using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Pricing;

namespace Caps.Expert.Application.Features.Services;

/// <summary>Whether the expert takes one document type of a service, and at what price (required to take it).</summary>
public sealed record SetMyDocumentTypeCommand(
    Guid UserId,
    string ServiceCode,
    string DocumentType,
    long? Fee,
    bool Accepting
);

/// <summary>
/// Saves the choice for new requests; booked cases keep their frozen price. The service offering is opened with
/// the first priced type and keeps the lowest open price as its "from" price.
/// </summary>
public sealed class SetMyDocumentTypeHandler(
    IExpertProfileRepository profiles,
    IQualificationRepository qualifications,
    IServiceOfferingRepository offerings,
    IPlatformFeeRepository fees,
    IExpertPolicyProvider policies,
    IDocumentTypeCatalog catalog,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime
) : ICommandHandler<SetMyDocumentTypeCommand, DocumentTypeOfferResponse>
{
    public async Task<DocumentTypeOfferResponse> HandleAsync(
        SetMyDocumentTypeCommand command,
        CancellationToken ct
    )
    {
        var now = clock.GetUtcNow();
        var code = command.ServiceCode.Trim().ToUpperInvariant();
        var profile =
            await profiles.FindByUserAsync(command.UserId, ct)
            ?? throw ExpertErrors.PricingNotAllowed("NOT_REGISTERED");
        var qualification = await qualifications.FindLatestAsync(profile.Id, code, ct);
        var rate =
            await fees.FindCurrentAsync(code, now, ct) ?? throw ExpertErrors.PlatformFeeNotSet();
        var policy = await policies.GetPricingAsync(ct);
        var documentType = DocumentTypeOffer.Normalize(command.DocumentType);
        // Stopping a type needs no check, so a price left from a lost field can always be turned off
        if (command.Accepting)
        {
            var needed = await catalog.FieldsOfAsync(documentType, ct);
            DocumentTypeOffer.EnsureCanTake(needed, profile.Fields);
        }
        var saved = await offerings.FindTypeAsync(profile.Id, code, documentType, ct);
        var type = saved ?? DocumentTypeOffer.Create(profile.Id, code, documentType);
        var change = type.Set(
            qualification,
            command.Fee,
            command.Accepting,
            policy,
            command.UserId,
            now
        );
        if (change == null)
        {
            return DocumentTypeOfferResponse.From(type);
        }
        if (saved == null)
        {
            offerings.AddType(type);
        }
        offerings.AddTypeChange(change);

        // The lowest open price over this service's types, this one as just saved
        var lowest = (await offerings.ListTypesAsync([profile.Id], ct))
            .Where(t => t.ServiceCode == code && t.DocumentType != documentType)
            .Append(type)
            .Where(t => t.IsOpen(policy))
            .Select(t => t.Fee!.Value)
            .DefaultIfEmpty()
            .Min();
        if (lowest > 0)
        {
            var offering = await offerings.FindAsync(profile.Id, code, ct);
            var offeringChange =
                offering == null
                    ? AddOffering(qualification, rate, lowest, policy, command.UserId, now)
                    : offering.Reprice(
                        qualification,
                        lowest,
                        offering.TurnaroundHours,
                        policy,
                        command.UserId,
                        now
                    );
            if (offeringChange != null)
                offerings.AddChange(offeringChange);
        }
        try
        {
            await unitOfWork.SaveChangesAsync(ct);
        }
        catch (UniqueConstraintException)
        {
            throw ExpertErrors.OfferingConflict();
        }
        // The expert's other open tabs refresh the prices and readiness at once
        await realtime.ChangedAsync(ExpertRealtimeTopics.Pricing, [command.UserId], [], ct);
        return DocumentTypeOfferResponse.From(type);
    }

    // Every case is due one working day after acceptance, the shortest the policy allows
    private ServiceOfferingChange AddOffering(
        Domain.Qualifications.ExpertServiceQualification? qualification,
        PlatformFee rate,
        long fee,
        PricingPolicy policy,
        Guid actor,
        DateTimeOffset now
    )
    {
        var (offering, change) = ServiceOffering.Create(
            qualification,
            rate,
            fee,
            policy.MinTurnaroundDays * PricingPolicy.HoursPerDay,
            policy,
            actor,
            now
        );
        offerings.Add(offering);
        return change;
    }
}
