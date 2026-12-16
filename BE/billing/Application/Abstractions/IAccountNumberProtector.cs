using System.Security.Cryptography;
using Caps.Billing.Domain;

namespace Caps.Billing.Application.Abstractions;

/// <summary>Encrypts an account number and derives the keyed hash used to detect duplicates.</summary>
public interface IAccountNumberProtector
{
    /// <summary>Expects a number normalized by <see cref="BankAccountRules.NormalizeAccountNumber"/>.</summary>
    ProtectedAccountNumber Protect(string normalizedNumber);

    /// <summary>The clear number of <see cref="ProtectedAccountNumber.Encrypted"/>, only to send a transfer.</summary>
    string Reveal(string encrypted);

    /// <summary>
    /// Decrypts <paramref name="encrypted"/>, or returns null when decryption fails due to an unavailable key.
    /// </summary>
    string? TryReveal(string encrypted, Guid bankAccountId)
    {
        try
        {
            return Reveal(encrypted);
        }
        catch (CryptographicException)
        {
            return null;
        }
    }
}
