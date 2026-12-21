using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using Caps.Common.Domain;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace Caps.Workflow.Infrastructure.Security;

/// <summary>Protects stored tax content using Workflow's independently managed key ring.</summary>
public sealed class WorkflowContentProtection(
    IDataProtectionProvider? provider,
    bool allowLegacyRows = false,
    bool allowLegacyFiles = false
)
{
    internal const string ColumnPrefix = "caps-protected-v1:";
    private static ReadOnlySpan<byte> FilePrefix => "CAPS-WORKFLOW-OBJECT-V1\0"u8;
    internal const string FileFormatMetadata = "x-amz-meta-caps-file-format";
    internal const string FileFormatVersion = "workflow-v1";

    /// <summary>Uses a dedicated directory and requires certificate-protected keys outside Development.</summary>
    public static WorkflowContentProtection FromConfiguration(
        IConfiguration config,
        IHostEnvironment environment
    )
    {
        var path = config["ContentProtection:KeyRingPath"];
        IDataProtectionProvider? provider = null;
        if (!string.IsNullOrWhiteSpace(path) && Path.IsPathFullyQualified(path))
        {
            var certificate = config["ContentProtection:CertificatePath"];
            if (environment.IsDevelopment() || !string.IsNullOrWhiteSpace(certificate))
            {
                provider = DataProtectionProvider.Create(
                    new DirectoryInfo(path),
                    builder =>
                    {
                        builder.SetApplicationName("caps-workflow-content");
                        if (!string.IsNullOrWhiteSpace(certificate))
                        {
                            builder.ProtectKeysWithCertificate(
                                X509CertificateLoader.LoadPkcs12FromFile(
                                    certificate,
                                    config["ContentProtection:CertificatePassword"]
                                )
                            );
                        }
                    }
                );
            }
        }

        return new WorkflowContentProtection(
            provider,
            config.GetValue("ContentProtection:AllowLegacyRows", false),
            config.GetValue("ContentProtection:AllowLegacyFiles", false)
        );
    }

    internal string ProtectColumn(string value, string purpose, bool json)
    {
        try
        {
            var protectedValue = ColumnPrefix + Protector("database", purpose).Protect(value);
            return json ? JsonSerializer.Serialize(protectedValue) : protectedValue;
        }
        catch (CryptographicException)
        {
            throw Unavailable();
        }
    }

    internal string ReadColumn(string value, string purpose, bool json)
    {
        try
        {
            var stored =
                json && value.StartsWith('"') ? JsonSerializer.Deserialize<string>(value) : value;
            if (stored?.StartsWith(ColumnPrefix, StringComparison.Ordinal) == true)
            {
                return Protector("database", purpose).Unprotect(stored[ColumnPrefix.Length..]);
            }
            return allowLegacyRows ? value : throw Unavailable();
        }
        catch (Exception error) when (error is CryptographicException or JsonException)
        {
            throw Unavailable();
        }
    }

    internal byte[] ProtectFile(byte[] content, string bucket, string key)
    {
        try
        {
            var sealedBytes = Protector("object", bucket, key).Protect(content);
            var output = new byte[FilePrefix.Length + sealedBytes.Length];
            FilePrefix.CopyTo(output);
            sealedBytes.CopyTo(output.AsSpan(FilePrefix.Length));
            return output;
        }
        catch (CryptographicException)
        {
            throw Unavailable();
        }
    }

    internal async Task<Stream> ReadFileAsync(
        Stream stream,
        long length,
        string? format,
        string bucket,
        string key,
        int maxBytes,
        CancellationToken ct
    )
    {
        if (length <= 0 || length > maxBytes + 1024L)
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
            var hasPrefix = stored.AsSpan().StartsWith(FilePrefix);
            if (
                string.IsNullOrEmpty(format)
                && !hasPrefix
                && allowLegacyFiles
                && stored.Length <= maxBytes
            )
            {
                return new MemoryStream(stored, writable: false);
            }
            if (!hasPrefix || (!string.IsNullOrEmpty(format) && format != FileFormatVersion))
            {
                throw Unavailable();
            }
            var plaintext = Protector("object", bucket, key).Unprotect(stored[FilePrefix.Length..]);
            if (plaintext.Length is 0 || plaintext.Length > maxBytes)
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

    private IDataProtector Protector(string scope, params string[] purpose) =>
        (provider ?? throw Unavailable()).CreateProtector(
            "caps-workflow-storage-v1",
            [scope, .. purpose]
        );

    private static AppException Unavailable() =>
        new(
            ErrorType.Unavailable,
            "WORKFLOW_CONTENT_PROTECTION_UNAVAILABLE",
            "Stored content is temporarily unavailable."
        );
}
