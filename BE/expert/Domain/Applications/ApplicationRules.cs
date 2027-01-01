using System.Net;
using System.Text.RegularExpressions;
using Caps.Common.Domain;

namespace Caps.Expert.Domain.Applications;

/// <summary>Data rules for expert applications (BR-E02, POL-EXP-01).</summary>
public static class ApplicationRules
{
    /// <summary>Documents attached when supplementing (NEED_MORE_INFORMATION); not part of a fixed group.</summary>
    public const string SupplementCode = "SUPPLEMENT";

    public const string CvCode = "CV";

    /// <summary>Files added to a Gate 2 qualification while the reviewer asks for more evidence.</summary>
    public const string CompetencyCode = "COMPETENCY";

    /// <summary>Required CV + 5 eligibility evidence groups EV-01…EV-05 (EV-06 is years of experience).</summary>
    public static readonly string[] EvidenceCodes =
    [
        CvCode,
        EligibilityCriteria.LegalEligibility,
        EligibilityCriteria.ProfessionalQualification,
        EligibilityCriteria.ContinuingEducation,
        EligibilityCriteria.ProfessionalEthics,
        EligibilityCriteria.Confidentiality,
    ];

    /// <summary>Field every applicant must declare: the MVP service covers corporate income tax only.</summary>
    public const string RequiredFieldCode = "CORPORATE_INCOME_TAX";

    public static readonly string[] FieldCodes =
    [
        RequiredFieldCode,
        "TAX_FINALIZATION",
        "CORPORATE_ACCOUNTING",
        "FINANCIAL_REPORTING",
        "AUDIT",
        "TAX_ADVISORY",
    ];

    public const long MaxFileBytes = 10 * 1024 * 1024;

    /// <summary>Accepts absolute HTTP(S) links to public hosts, without embedded credentials.</summary>
    public static string ValidateUrl(string? sourceUrl)
    {
        var value = sourceUrl?.Trim();
        if (
            string.IsNullOrEmpty(value)
            || value.Length > 2048
            || value.Any(char.IsControl)
            || !Uri.TryCreate(value, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp)
            || uri.UserInfo.Length != 0
            || !IsPublicHost(uri)
        )
        {
            throw ExpertErrors.EvidenceInvalidUrl();
        }
        return uri.AbsoluteUri;
    }

    private static bool IsPublicHost(Uri uri)
    {
        var host = uri.IdnHost.TrimEnd('.');
        if (IPAddress.TryParse(host, out var address))
        {
            if (address.IsIPv4MappedToIPv6)
                address = address.MapToIPv4();
            var bytes = address.GetAddressBytes();
            if (bytes.Length == 16)
                return (bytes[0] & 0xe0) == 0x20;
            return bytes[0] != 0
                && bytes[0] != 10
                && bytes[0] != 127
                && !(bytes[0] == 100 && bytes[1] is >= 64 and <= 127)
                && !(bytes[0] == 169 && bytes[1] == 254)
                && !(bytes[0] == 172 && bytes[1] is >= 16 and <= 31)
                && !(bytes[0] == 192 && bytes[1] == 168)
                && bytes[0] < 224;
        }
        return uri.HostNameType == UriHostNameType.Dns
            && host.Contains('.')
            && !host.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase)
            && !host.EndsWith(".local", StringComparison.OrdinalIgnoreCase)
            && !host.EndsWith(".internal", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Max files per application, so one application cannot fill the storage.</summary>
    public const int MaxFilesPerApplication = 20;

    public static ExpertEvidence? ResolveCvReplacement(
        ExpertApplication application,
        IEnumerable<ExpertEvidence> files,
        string code,
        Guid? replaceCvId
    )
    {
        if (code != CvCode)
            return replaceCvId.HasValue ? throw ExpertErrors.CvChanged() : null;
        var cvs = files.Where(x => x.EvidenceType == CvCode).Take(2).ToArray();
        if (cvs.Length > 1 || (cvs.Length == 1 && !replaceCvId.HasValue))
            throw ExpertErrors.CvLimit();
        var current = cvs.SingleOrDefault();
        if (current?.Id != replaceCvId)
            throw ExpertErrors.CvChanged();
        if (current != null && !application.CanRemove(current))
            throw ExpertErrors.EvidenceLocked();
        return current;
    }

    /// <summary>Checks that one more file fits, given how many the application already holds.</summary>
    public static void EnsureRoomForFile(int currentCount)
    {
        if (currentCount >= MaxFilesPerApplication)
            throw ExpertErrors.EvidenceLimit(MaxFilesPerApplication);
    }

    /// <summary>While supplementing, an EV group takes new evidence only when Gate 1 raised it (FAIL or
    /// NEED_MORE_INFORMATION); CV and SUPPLEMENT stay open.</summary>
    public static void EnsureGroupRequested(string code, IEnumerable<EligibilityCheck> latest)
    {
        if (
            EligibilityCriteria.Codes.Contains(code)
            && !latest.Any(c => c.Criterion == code && EligibilityCriteria.IsIssue(c.Result))
        )
        {
            throw ExpertErrors.EvidenceGroupNotRequested();
        }
    }

    /// <summary>Validates an uploaded file; returns the content type detected from its bytes.</summary>
    public static string ValidateFile(string code, byte[] content)
    {
        if (code != SupplementCode && !EvidenceCodes.Contains(code))
            throw ExpertErrors.InvalidEvidenceCode();
        EnsureNotIdentity(code);
        return ValidateContent(content);
    }

    /// <summary>EV-01 papers go only to the identity store (IdentityDocument), never to ordinary evidence.</summary>
    public static void EnsureNotIdentity(string code)
    {
        if (code == EligibilityCriteria.LegalEligibility)
            throw ExpertErrors.IdentityStoreOnly();
    }

    /// <summary>Validates the bytes of an upload; returns the content type detected from them.</summary>
    public static string ValidateContent(byte[] content)
    {
        if (content.Length == 0)
            throw ExpertErrors.EvidenceRequired();
        if (content.Length > MaxFileBytes)
            throw ExpertErrors.EvidenceTooLarge();
        var type = FileSignature.Detect(content);
        return type is FileSignature.Pdf or FileSignature.Jpeg or FileSignature.Png
            ? type
            : throw ExpertErrors.EvidenceInvalidType();
    }

    /// <summary>Unique, trimmed field codes; unknown codes are rejected.</summary>
    public static string[] NormalizeFields(IEnumerable<string>? fields)
    {
        var normalized = (fields ?? []).Select(x => x.Trim()).Distinct().ToArray();
        var unknown = normalized.Except(FieldCodes).FirstOrDefault();
        return unknown == null ? normalized : throw ExpertErrors.InvalidField(unknown);
    }

    /// <summary>
    /// The application only declares the field its service needs; others are added after approval, each with
    /// its own review.
    /// </summary>
    public static string[] NormalizeRegistrationFields(IEnumerable<string>? fields)
    {
        var normalized = NormalizeFields(fields);
        return normalized.All(x => x == RequiredFieldCode)
            ? normalized
            : throw ExpertErrors.FieldNotInRegistration(RequiredFieldCode);
    }

    private static readonly Regex VietnamNationalNumber = new(@"^(?:[35789]\d{8}|2\d{9})$");

    /// <summary>
    /// A Vietnamese mobile or fixed-line number stored as +84..., the same rule as the FE form
    /// (lib/validation/vietnamPhone.ts); blank stays null. Checks the shape only, not who owns it.
    /// </summary>
    public static string? NormalizePhone(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;
        var compact = Regex.Replace(value.Trim(), @"[\s().-]", "");
        var national =
            compact.StartsWith("+84", StringComparison.Ordinal) ? compact[3..]
            : compact.StartsWith("0084", StringComparison.Ordinal) ? compact[4..]
            : compact.StartsWith("84", StringComparison.Ordinal) ? compact[2..]
            : compact.StartsWith('0') ? compact[1..]
            : compact;
        return VietnamNationalNumber.IsMatch(national)
            ? "+84" + national
            : throw ExpertErrors.InvalidPhone();
    }

    public static void ValidateBirthDate(DateOnly? birthDate, DateTimeOffset now)
    {
        if (
            birthDate is { } birth
            && (birth > DateOnly.FromDateTime(now.UtcDateTime) || birth.Year < 1900)
        )
        {
            throw ExpertErrors.InvalidBirthDate();
        }
    }
}
