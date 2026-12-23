using System.Diagnostics.CodeAnalysis;
using System.Text.RegularExpressions;

namespace Caps.Common.Domain;

/// <summary>
/// Hides emails and Vietnamese mobile numbers in free text, so a client and an expert cannot move a case
/// off the platform (case chat, every text a party writes on a case, public expert profile).
/// </summary>
public static class ContactText
{
    public const string Hidden = "[đã ẩn liên hệ]";

    // ponytail: spelled-out numbers and social links pass. Add checks if abuse shows up.
    // A number followed by a currency word is an amount ("84.912.345.678 đồng"), not a phone (2026-12-23)
    private static readonly Regex Contact = new(
        @"[\w.+-]+@[\w-]+(\.[\w-]+)+|(?<!\d)(\+?84|0)[\s.-]?[35789]([\s.-]?\d){8}(?!\d)(?!\s?(đồng|đ\b|vn[dđ]\b))",
        RegexOptions.CultureInvariant | RegexOptions.IgnoreCase,
        TimeSpan.FromMilliseconds(100)
    );

    // Tax codes starting 03/05/07/08/09 look like mobile numbers; the words in front tell them apart
    private static readonly Regex TaxCodeLabel = new(
        @"(MST|mã số thuế|mã số doanh nghiệp|tax code)[^\d\r\n]{0,30}$",
        RegexOptions.CultureInvariant | RegexOptions.IgnoreCase,
        TimeSpan.FromMilliseconds(100)
    );

    [return: NotNullIfNotNull(nameof(text))]
    public static string? Hide(string? text) =>
        text is null
            ? null
            : Contact.Replace(
                text,
                m => IsTaxCode(m.Value) && TaxCodeLabel.IsMatch(text[..m.Index]) ? m.Value : Hidden
            );

    // The 10th digit checks the first nine, so writing "MST" before a phone number rarely works
    private static bool IsTaxCode(string value)
    {
        int[] weights = [31, 29, 23, 19, 17, 13, 7, 5, 3];
        return value.Length == 10
            && value.All(char.IsAsciiDigit)
            && 10 - (weights.Select((w, i) => w * (value[i] - '0')).Sum() % 11) == value[9] - '0';
    }
}
