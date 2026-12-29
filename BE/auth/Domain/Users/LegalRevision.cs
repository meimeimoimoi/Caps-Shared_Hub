using Caps.Common.Domain;

namespace Caps.Auth.Domain.Users;

/// <summary>One titled section in a localized legal document.</summary>
public sealed record LegalSection(string Title, string Body);

/// <summary>A complete document in a single language.</summary>
public sealed record LegalText(
    string Title,
    string Intro,
    LegalSection[] Sections,
    string? Markup = null
)
{
    public bool Complete() =>
        !string.IsNullOrWhiteSpace(Title)
        && Title.Length <= 250
        && Sections is { Length: <= 300 }
        && Sections.All(s => s != null && !string.IsNullOrWhiteSpace(s.Title) && s.Body != null)
        && (
            !string.IsNullOrWhiteSpace(Intro)
            || Sections.Any(s => !string.IsNullOrWhiteSpace(s.Body))
        );
}

/// <summary>The Vietnamese and English text saved together.</summary>
public sealed record LegalCopy(LegalText Vi, LegalText En);

/// <summary>An immutable draft or published snapshot with a notice period.</summary>
public sealed class LegalRevision
{
    public Guid Id { get; private set; }
    public string Kind { get; private set; } = null!;
    public int Version { get; private set; }
    public Guid AuthorId { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset? PublishedAt { get; private set; }
    public DateTimeOffset? EffectiveAt { get; private set; }
    public bool FeeChange { get; private set; }
    public string? Reason { get; private set; }
    public Guid? PreviousId { get; private set; }
    public Guid? AppendixTo { get; private set; }
    public bool RequireAcceptance { get; private set; }
    public Guid? SourceViId { get; private set; }
    public Guid? SourceEnId { get; private set; }
    public string Content { get; private set; } = null!;

    private LegalRevision() { }

    public static bool IsStandalone(string kind) =>
        kind.StartsWith("draft-", StringComparison.Ordinal)
        && Guid.TryParseExact(kind[6..], "D", out _);

    public static void ValidateKind(string kind)
    {
        if (IsStandalone(kind))
            return;
        if (
            kind
            is not (
                "terms"
                or "privacy"
                or "contract"
                or "expert-agreement"
                or "guide"
                or "payments"
                or "nda"
                or "ai-terms"
                or "complaints"
            )
        )
        {
            throw Invalid();
        }
    }

    public static LegalRevision Draft(
        string kind,
        int version,
        Guid author,
        LegalCopy copy,
        DateTimeOffset now,
        LegalRevision? previous = null,
        string? reason = null,
        bool appendix = false,
        LegalRevision? original = null,
        Guid? viSource = null,
        Guid? enSource = null
    )
    {
        ValidateKind(kind);
        if (
            copy?.Vi == null
            || copy.En == null
            || copy.Vi.Sections == null
            || copy.En.Sections == null
            || (!copy.Vi.Complete() && !copy.En.Complete())
            || (appendix && (!copy.Vi.Complete() || !copy.En.Complete()))
        )
        {
            throw Invalid();
        }
        if (previous is { PublishedAt: null, AppendixTo: not null })
        {
            if (original == null || original.Id != previous.AppendixTo)
                throw Invalid();
            var baseline = System.Text.Json.JsonSerializer.Deserialize<LegalCopy>(
                original.Content
            )!;
            static bool Keeps(LegalText after, LegalText before) =>
                after.Title == before.Title
                && after.Intro == before.Intro
                && after.Sections.Length > before.Sections.Length
                && after.Sections.Take(before.Sections.Length).SequenceEqual(before.Sections);
            if (!Keeps(copy.Vi, baseline.Vi) || !Keeps(copy.En, baseline.En))
                throw Invalid();
        }
        if (appendix)
        {
            if (
                previous?.PublishedAt == null
                || kind is not ("contract" or "expert-agreement" or "nda")
            )
            {
                throw Invalid();
            }
            var source = System.Text.Json.JsonSerializer.Deserialize<LegalCopy>(previous.Content)!;
            static LegalText Extend(LegalText text, LegalText add) =>
                text with
                {
                    Markup = null,
                    Sections =
                    [
                        .. text.Sections,
                        new LegalSection(add.Title, add.Intro),
                        .. add.Sections,
                    ],
                };
            copy = new(Extend(source.Vi, copy.Vi), Extend(source.En, copy.En));
        }
        return new()
        {
            Id = Guid.NewGuid(),
            Kind = kind,
            SourceViId = viSource,
            SourceEnId = enSource,
            PreviousId = previous?.Id,
            Reason = reason,
            AppendixTo =
                appendix ? previous?.Id
                : previous?.PublishedAt == null ? previous?.AppendixTo
                : null,
            Version = version,
            AuthorId = author,
            CreatedAt = now,
            Content = System.Text.Json.JsonSerializer.Serialize(copy),
        };
    }

    public LegalRevision Publish(
        Guid author,
        DateTimeOffset now,
        DateTimeOffset effective,
        bool feeChange,
        DateTimeOffset? lastEffective,
        bool requireAcceptance = false,
        string? reason = null,
        string? destination = null,
        int destinationVersion = 0
    )
    {
        if (IsStandalone(Kind) != (destination != null))
            throw Invalid();
        if (destination != null)
        {
            ValidateKind(destination);
            if (IsStandalone(destination))
                throw Invalid();
        }
        if (
            !Bilingual()
            || PublishedAt != null
            || effective < now.AddDays(feeChange ? 20 : 7)
            || effective <= lastEffective
        )
        {
            throw Invalid();
        }
        return new()
        {
            Id = Guid.NewGuid(),
            Kind = destination ?? Kind,
            SourceViId = SourceViId,
            SourceEnId = SourceEnId,
            PreviousId = Id,
            Reason = reason,
            AppendixTo = AppendixTo,
            RequireAcceptance = requireAcceptance,
            Version = (destination == null ? Version : destinationVersion) + 1,
            AuthorId = author,
            CreatedAt = now,
            PublishedAt = now,
            EffectiveAt = effective.ToUniversalTime(),
            FeeChange = feeChange,
            Content = Content,
        };
    }

    private bool Bilingual()
    {
        var copy = System.Text.Json.JsonSerializer.Deserialize<LegalCopy>(Content)!;
        return copy.Vi.Complete() && copy.En.Complete();
    }

    private static AppException Invalid() =>
        new(
            ErrorType.Validation,
            "LEGAL_INVALID",
            "Invalid legal document or publication schedule."
        );
}

/// <summary>First explicit confirmation of a specific revision by a user.</summary>
public sealed class LegalAcceptance
{
    public Guid RevisionId { get; private set; }
    public Guid UserId { get; private set; }
    public DateTimeOffset AcceptedAt { get; private set; }
    public string Language { get; private set; } = null!;

    private LegalAcceptance() { }

    public static LegalAcceptance Create(
        Guid revisionId,
        Guid userId,
        DateTimeOffset now,
        string language
    )
    {
        if (language is not ("vi" or "en"))
            throw new AppException(ErrorType.Validation, "LEGAL_LANGUAGE", "Unknown language.");
        return new()
        {
            RevisionId = revisionId,
            UserId = userId,
            AcceptedAt = now,
            Language = language,
        };
    }
}
