using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Appends a draft or announces the current draft.</summary>
public sealed record SaveLegalCommand(
    Guid UserId,
    string Kind,
    Guid? Head,
    LegalCopy? Copy,
    DateTimeOffset? EffectiveAt,
    bool FeeChange,
    string Reason,
    bool Appendix,
    bool RequireAcceptance,
    Guid? Prepared,
    Guid? SourceViId,
    Guid? SourceEnId,
    string? Destination = null,
    Guid? DestinationHead = null
);

/// <summary>Checks the expected head and enforces publication order.</summary>
public sealed class SaveLegalHandler(ILegalStore store, TimeProvider clock, ILegalImports imports)
    : ICommandHandler<SaveLegalCommand>
{
    public async Task HandleAsync(SaveLegalCommand command, CancellationToken ct)
    {
        LegalRevision.ValidateKind(command.Kind);
        if (string.IsNullOrWhiteSpace(command.Reason) || command.Reason.Length > 500)
            throw new AppException(ErrorType.Validation, "LEGAL_REASON", "A reason is required.");
        var now = clock.GetUtcNow();
        var rows = await store.ReadAsync(command.Kind, true, now, ct);
        var head = rows.FirstOrDefault();
        if (head?.Id != command.Head)
        {
            throw new AppException(
                ErrorType.Conflict,
                "LEGAL_CHANGED",
                "Reload the latest revision."
            );
        }
        if (command.Prepared is Guid token)
            command = command with { Copy = imports.Read(command.UserId, command.Kind, token) };
        LegalSource? Resolve(Guid? id, string language)
        {
            if (id == null || rows.Any(x => (language == "vi" ? x.SourceViId : x.SourceEnId) == id))
                return null;
            return imports.Resolve(command.UserId, command.Kind, language, id.Value)
                ?? throw LegalSource.Invalid();
        }
        var vi = command.Copy == null ? null : Resolve(command.SourceViId, "vi");
        var en = command.Copy == null ? null : Resolve(command.SourceEnId, "en");
        LegalRevision? target = null;
        if (command.Destination is string destination)
        {
            LegalRevision.ValidateKind(destination);
            if (
                !LegalRevision.IsStandalone(command.Kind)
                || LegalRevision.IsStandalone(destination)
                || command.EffectiveAt == null
            )
            {
                throw new AppException(
                    ErrorType.Validation,
                    "LEGAL_INVALID",
                    "Invalid publication target."
                );
            }
            target = (await store.ReadAsync(destination, true, now, ct)).FirstOrDefault();
            if (target?.Id != command.DestinationHead || target is { PublishedAt: null })
            {
                throw new AppException(
                    ErrorType.Conflict,
                    "LEGAL_CHANGED",
                    "The destination has changed or has a pending draft."
                );
            }
        }
        var next =
            command.EffectiveAt is DateTimeOffset date && head != null && command.Copy == null
                ? head.Publish(
                    command.UserId,
                    now,
                    date,
                    command.FeeChange,
                    target?.EffectiveAt
                        ?? rows.FirstOrDefault(x => x.PublishedAt != null)?.EffectiveAt,
                    command.RequireAcceptance,
                    command.Reason.Trim(),
                    command.Destination,
                    target?.Version ?? 0,
                    target?.RevisionNumber
                )
            : command.Copy != null && command.EffectiveAt == null
                ? LegalRevision.Draft(
                    command.Kind,
                    1,
                    command.UserId,
                    command.Copy,
                    now,
                    head,
                    command.Reason.Trim(),
                    command.Appendix,
                    rows.FirstOrDefault(v => v.Id == head?.AppendixTo),
                    command.SourceViId,
                    command.SourceEnId
                )
            : throw new AppException(
                ErrorType.Validation,
                "LEGAL_INVALID",
                "Missing draft or date."
            );
        await store.AppendAsync(next, vi, en, ct);
    }
}
