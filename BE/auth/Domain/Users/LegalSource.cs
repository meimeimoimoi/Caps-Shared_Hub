using Caps.Common.Domain;

namespace Caps.Auth.Domain.Users;

/// <summary>The scanned original Word file, stored once and referenced by immutable versions.</summary>
public sealed class LegalSource
{
    public Guid Id { get; private set; }
    public string Name { get; private set; } = null!;
    public byte[] Bytes { get; private set; } = null!;
    public string Digest { get; private set; } = null!;

    private LegalSource() { }

    public static LegalSource Create(string name, byte[] bytes, string digest)
    {
        if (
            name.Length > 180
            || !name.EndsWith(".docx", StringComparison.OrdinalIgnoreCase)
            || name.Any(char.IsControl)
            || bytes.Length is 0 or > 10485760
        )
        {
            throw Invalid();
        }
        return new()
        {
            Id = Guid.NewGuid(),
            Name = name,
            Bytes = bytes,
            Digest = digest,
        };
    }

    public static AppException Invalid() =>
        new(ErrorType.Validation, "LEGAL_WORD_INVALID", "Invalid Word document.");
}
