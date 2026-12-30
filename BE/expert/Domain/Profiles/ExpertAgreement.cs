using System.Security.Cryptography;
using System.Text;

namespace Caps.Expert.Domain.Profiles;

/// <summary>Stores a local signing challenge and the immutable pair of documents after confirmation.</summary>
public sealed class ExpertAgreement
{
    private ExpertAgreement() { }

    public Guid ProfileId { get; private set; }
    public Guid UserId { get; private set; }
    public string Version { get; private set; } = "";
    public string Email { get; private set; } = "";
    public string Signer { get; private set; } = "";
    public string Contract { get; private set; } = "";
    public string Nda { get; private set; } = "";
    public string Digest { get; private set; } = "";
    public DateTimeOffset SentAt { get; private set; }
    public DateTimeOffset? SignedAt { get; private set; }
    public string? Method { get; private set; }
    public int Attempts { get; private set; }
    public string? Challenge { get; private set; }
    public Guid Nonce { get; private set; }

    public static ExpertAgreement Create(Guid profileId, Guid userId, string version) =>
        new()
        {
            ProfileId = profileId,
            UserId = userId,
            Version = version,
        };

    public void Issue(
        string name,
        string email,
        string contract,
        string nda,
        string digest,
        string code,
        DateTimeOffset now
    )
    {
        if (SignedAt != null || now < SentAt.AddMinutes(1))
            throw ExpertErrors.AgreementWait();
        Signer = name;
        Email = email;
        Contract = contract;
        Nda = nda;
        Digest = digest;
        SentAt = now;
        Attempts = 0;
        Nonce = Guid.NewGuid();
        Challenge = Protect(code);
    }

    // A process restart invalidates outstanding demo OTPs. Never persist the key or the code.
    private static readonly byte[] Key = RandomNumberGenerator.GetBytes(32);

    private string Protect(string code) =>
        Convert.ToHexString(
            HMACSHA256.HashData(
                Key,
                Encoding.UTF8.GetBytes($"{Nonce:N}|{UserId:N}|{Digest}|{code}")
            )
        );

    public bool Confirm(string email, string digest, string code, DateTimeOffset now)
    {
        if (
            SignedAt != null
            || email != Email
            || digest != Digest
            || Challenge == null
            || now >= SentAt.AddMinutes(5)
            || Attempts >= 5
        )
        {
            return false;
        }
        Attempts++;
        if (
            !CryptographicOperations.FixedTimeEquals(
                Convert.FromHexString(Challenge),
                Convert.FromHexString(Protect(code))
            )
        )
        {
            if (Attempts >= 5)
                Challenge = null;
            return false;
        }
        Challenge = null;
        SignedAt = now;
        Method = "EMAIL_OTP_DEMO";
        return true;
    }
}
