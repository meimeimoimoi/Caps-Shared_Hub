using System.Text.RegularExpressions;
using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

/// <summary>The two parties who can talk in a review case.</summary>
public static class CaseParticipant
{
    public const string Client = "CLIENT";
    public const string Expert = "EXPERT";
}

/// <summary>A text message between the requester and the expert of a review case.</summary>
public sealed class CaseMessage
{
    public const int MaxLength = 4000;
    public const string HiddenContact = "[đã ẩn liên hệ]";

    // Parties must not learn each other's contact details, so emails and Vietnamese mobile numbers are hidden.
    // ponytail: a 10-digit tax code starting 03/05/07/08/09 is hidden too; add a keyword check if users complain.
    private static readonly Regex Contact = new(
        @"[\w.+-]+@[\w-]+(\.[\w-]+)+|(?<!\d)(\+?84|0)[\s.-]?[35789]([\s.-]?\d){8}(?!\d)",
        RegexOptions.CultureInvariant,
        TimeSpan.FromMilliseconds(100)
    );

    private CaseMessage() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ReviewCaseId { get; private set; }
    public Guid SenderUserId { get; private set; }
    public string SenderRole { get; private set; } = default!;
    public string Content { get; private set; } = default!;
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Posts a message from a party of an open case.</summary>
    public static CaseMessage Post(
        ReviewCase reviewCase,
        Guid senderUserId,
        string? content,
        DateTimeOffset now
    )
    {
        var role = reviewCase.ParticipantRoleOf(senderUserId);
        reviewCase.EnsureChatOpen();
        var text = content?.Trim() ?? "";
        if (text.Length == 0)
            throw WorkflowErrors.MessageEmpty();
        if (text.Length > MaxLength)
            throw WorkflowErrors.MessageTooLong(MaxLength);
        return new CaseMessage
        {
            ReviewCaseId = reviewCase.Id,
            SenderUserId = senderUserId,
            SenderRole = role,
            Content = Contact.Replace(text, HiddenContact),
            CreatedAt = now,
        };
    }
}
