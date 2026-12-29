using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Validates a Word source before any content conversion.</summary>
public sealed record InspectWordCommand(
    Guid User,
    string Kind,
    string Language,
    string Name,
    byte[] Bytes
);

/// <summary>Metadata for the current administrator's pending import.</summary>
public sealed record WordToken(Guid Id, string Name);

/// <summary>Verifies and stages a Word upload.</summary>
public sealed class InspectWordHandler(ILegalImports imports)
    : ICommandHandler<InspectWordCommand, WordToken>
{
    public async Task<WordToken> HandleAsync(InspectWordCommand command, CancellationToken ct)
    {
        var file = await imports.InspectAsync(
            command.User,
            command.Kind,
            command.Language,
            command.Name,
            command.Bytes,
            ct
        );
        return new(file.Id, file.Name);
    }
}

/// <summary>Requests an original Word document through a specific revision.</summary>
public sealed record ReadWordQuery(string Kind, Guid Revision, string Language);

/// <summary>Rescans stored bytes before download.</summary>
public sealed class ReadWordHandler(ILegalStore store, ILegalImports imports)
    : IQueryHandler<ReadWordQuery, LegalSource>
{
    public async Task<LegalSource> HandleAsync(ReadWordQuery query, CancellationToken ct)
    {
        var file =
            await store.SourceAsync(query.Kind, query.Revision, query.Language, ct)
            ?? throw LegalSource.Invalid();
        await imports.VerifyAsync(file, ct);
        return file;
    }
}

/// <summary>Prepares a bounded copy for a subsequent passkey-confirmed save.</summary>
public sealed record PrepareLegalCommand(Guid User, string Kind, LegalCopy Copy);

/// <summary>Issues a single-content reference so the passkey request stays small.</summary>
public sealed class PrepareLegalHandler(ILegalImports imports)
    : ICommandHandler<PrepareLegalCommand, Guid>
{
    public Task<Guid> HandleAsync(PrepareLegalCommand command, CancellationToken ct) =>
        Task.FromResult(imports.Stage(command.User, command.Kind, command.Copy));
}
