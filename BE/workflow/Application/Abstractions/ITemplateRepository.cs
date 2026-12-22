using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Document templates and their versions.</summary>
public interface ITemplateRepository
{
    /// <summary>Serialize version changes and booking checks on the template row.</summary>
    Task LockAsync(Guid id, CancellationToken ct);

    /// <summary>The published version of every active template, with its template, untracked.</summary>
    Task<IReadOnlyList<TemplateVersion>> ListPublishedAsync(CancellationToken ct);

    /// <summary>The published version of an active template, with its template, untracked.</summary>
    Task<TemplateVersion?> FindPublishedAsync(Guid templateId, CancellationToken ct);

    /// <summary>The template with this code, tracked.</summary>
    Task<Template?> FindByCodeAsync(string code, CancellationToken ct);

    /// <summary>The template's highest version with its template, tracked.</summary>
    Task<TemplateVersion?> FindLatestVersionAsync(Guid templateId, CancellationToken ct);

    /// <summary>The template's published version, tracked; unlike <see cref="FindPublishedAsync"/> it ignores <c>IsActive</c>.</summary>
    Task<TemplateVersion?> FindPublishedVersionAsync(Guid templateId, CancellationToken ct);

    Task<TemplateVersion?> FindReleasedVersionAsync(Guid versionId, CancellationToken ct);

    /// <summary>Every template with all its versions (drafts included), untracked, by name.</summary>
    Task<IReadOnlyList<Template>> ListWithVersionsAsync(CancellationToken ct);

    /// <summary>The template with all its versions (drafts included), untracked.</summary>
    Task<Template?> FindWithVersionsAsync(Guid templateId, CancellationToken ct);

    void Add(Template newTemplate);

    void Add(TemplateVersion version);
}
