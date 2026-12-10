using System.Diagnostics.CodeAnalysis;
using System.Text.RegularExpressions;

namespace Caps.Common.Domain;

/// <summary>
/// Hides emails and Vietnamese mobile numbers in free text, so a client and an expert cannot move a case
/// off the platform (case chat, public expert profile).
/// </summary>
public static class ContactText
{
    public const string Hidden = "[đã ẩn liên hệ]";

    // ponytail: a 10-digit tax code starting 03/05/07/08/09 is hidden too; spelled-out numbers and social
    // links pass. Add checks if abuse shows up.
    private static readonly Regex Contact = new(
        @"[\w.+-]+@[\w-]+(\.[\w-]+)+|(?<!\d)(\+?84|0)[\s.-]?[35789]([\s.-]?\d){8}(?!\d)",
        RegexOptions.CultureInvariant,
        TimeSpan.FromMilliseconds(100)
    );

    [return: NotNullIfNotNull(nameof(text))]
    public static string? Hide(string? text) => text is null ? null : Contact.Replace(text, Hidden);
}
