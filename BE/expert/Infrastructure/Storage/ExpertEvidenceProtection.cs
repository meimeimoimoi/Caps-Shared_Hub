using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Caps.Common.Domain;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace Caps.Expert.Infrastructure.Storage;

/// <summary>Protects private evidence before it is persisted by the Expert storage adapter.</summary>
public sealed class ExpertEvidenceProtection(
    IDataProtectionProvider? provider,
    bool allowLegacyFiles = false
)
{
    internal const string FormatMetadata = "x-amz-meta-caps-file-format";
    internal const string FormatVersion = "expert-v1";
    private static ReadOnlySpan<byte> Prefix => "CAPS-EXPERT-EVIDENCE-V1\0"u8;
    private const int MaxBytes = 50 * 1024 * 1024;

    /// <summary>Creates an Expert-only key ring, protected by a certificate outside Development.</summary>
    public static ExpertEvidenceProtection FromConfiguration(
        IConfiguration config,
        IHostEnvironment environment
    )
    {
        var path = config["EvidenceProtection:KeyRingPath"];
        var certificate = config["EvidenceProtection:CertificatePath"];
        IDataProtectionProvider? provider = null;
        if (
            !string.IsNullOrWhiteSpace(path)
            && Path.IsPathFullyQualified(path)
            && (environment.IsDevelopment() || !string.IsNullOrWhiteSpace(certificate))
        )
        {
            provider = DataProtectionProvider.Create(
                new DirectoryInfo(path),
                builder =>
                {
                    builder.SetApplicationName("caps-expert-evidence");
                    if (!string.IsNullOrWhiteSpace(certificate))
                    {
                        builder.ProtectKeysWithCertificate(
                            X509CertificateLoader.LoadPkcs12FromFile(
                                certificate,
                                config["EvidenceProtection:CertificatePassword"]
                            )
                        );
                    }
                }
            );
        }
        return new ExpertEvidenceProtection(
            provider,
            config.GetValue("EvidenceProtection:AllowLegacyFiles", false)
        );
    }

    internal byte[] Protect(string bucket, string key, byte[] content)
    {
        try
        {
            var sealedBytes = Protector(bucket, key).Protect(content);
            var stored = new byte[Prefix.Length + sealedBytes.Length];
            Prefix.CopyTo(stored);
            sealedBytes.CopyTo(stored.AsSpan(Prefix.Length));
            return stored;
        }
        catch (CryptographicException)
        {
            throw Unavailable();
        }
    }

    internal async Task<Stream> OpenAsync(
        string bucket,
        string key,
        string? format,
        long length,
        Stream stream,
        CancellationToken ct
    )
    {
        if (length <= 0 || length > MaxBytes + 1024L)
        {
            throw Unavailable();
        }
        var stored = new byte[(int)length];
        try
        {
            await stream.ReadExactlyAsync(stored, ct);
            if (await stream.ReadAsync(new byte[1], ct) != 0)
            {
                throw Unavailable();
            }
            var hasPrefix = stored.AsSpan().StartsWith(Prefix);
            if (
                string.IsNullOrEmpty(format)
                && !hasPrefix
                && allowLegacyFiles
                && stored.Length <= MaxBytes
            )
            {
                return new MemoryStream(stored, writable: false);
            }
            if (!hasPrefix || (!string.IsNullOrEmpty(format) && format != FormatVersion))
            {
                throw Unavailable();
            }
            var plaintext = Protector(bucket, key).Unprotect(stored[Prefix.Length..]);
            if (plaintext.Length is 0 or > MaxBytes)
            {
                throw Unavailable();
            }
            return new MemoryStream(plaintext, writable: false);
        }
        catch (Exception error) when (error is CryptographicException or EndOfStreamException)
        {
            throw Unavailable();
        }
    }

    private IDataProtector Protector(string bucket, string key) =>
        (provider ?? throw Unavailable()).CreateProtector("caps-expert-evidence-v1", bucket, key);

    private static AppException Unavailable() =>
        new(
            ErrorType.Unavailable,
            "EXPERT_EVIDENCE_PROTECTION_UNAVAILABLE",
            "Stored evidence is temporarily unavailable."
        );
}
