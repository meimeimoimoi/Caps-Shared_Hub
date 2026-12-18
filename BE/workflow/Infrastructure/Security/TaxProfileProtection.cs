using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Caps.Common.Domain;
using Caps.Workflow.Domain.Workspace;
using Microsoft.Extensions.Configuration;

namespace Caps.Workflow.Infrastructure.Security;

/// <summary>Encrypts one tax profile under a fresh data key and wraps that key for Workflow.</summary>
internal sealed class TaxProfileProtection(IConfiguration configuration)
{
    private const byte FormatVersion = 1;
    private const int KeySize = 32;
    private const int NonceSize = 12;
    private const int TagSize = 16;
    private const int VersionSize = sizeof(int);
    private const int HeaderSize = 1 + VersionSize;
    private const int WrappedKeySize = NonceSize + TagSize + KeySize;
    private const int PayloadOffset = HeaderSize + WrappedKeySize;
    private const int EnvelopeOverhead = PayloadOffset + NonceSize + TagSize;
    private const int MaxEnvelopeSize = 4096;

    public byte[] Protect(UserTaxProfile profile)
    {
        if (
            !int.TryParse(configuration["TaxProfileEncryption:ActiveKeyVersion"], out var version)
            || version <= 0
        )
        {
            throw Unavailable();
        }

        var wrappingKey = ReadKey(version);
        var dataKey = RandomNumberGenerator.GetBytes(KeySize);
        var plaintext = JsonSerializer.SerializeToUtf8Bytes(
            new Payload(
                profile.DefaultPeriodStart,
                profile.DefaultPeriodEnd,
                profile.RevenueTier,
                profile.BusinessSector
            )
        );
        try
        {
            var envelope = new byte[EnvelopeOverhead + plaintext.Length];
            envelope[0] = FormatVersion;
            BinaryPrimitives.WriteInt32BigEndian(envelope.AsSpan(1, VersionSize), version);
            Seal(
                wrappingKey,
                dataKey,
                envelope.AsSpan(HeaderSize, WrappedKeySize),
                Context(profile.UserId, version, "key")
            );
            Seal(
                dataKey,
                plaintext,
                envelope.AsSpan(PayloadOffset),
                Context(profile.UserId, version, "data")
            );
            return envelope;
        }
        catch (CryptographicException)
        {
            throw Unavailable();
        }
        finally
        {
            CryptographicOperations.ZeroMemory(wrappingKey);
            CryptographicOperations.ZeroMemory(dataKey);
            CryptographicOperations.ZeroMemory(plaintext);
        }
    }

    public UserTaxProfile Unprotect(
        Guid userId,
        DateTimeOffset updatedAt,
        ReadOnlySpan<byte> envelope
    )
    {
        if (
            envelope.Length <= EnvelopeOverhead
            || envelope.Length > MaxEnvelopeSize
            || envelope[0] != FormatVersion
        )
        {
            throw Unavailable();
        }

        var version = BinaryPrimitives.ReadInt32BigEndian(envelope.Slice(1, VersionSize));
        var wrappingKey = ReadKey(version);
        Span<byte> dataKey = stackalloc byte[KeySize];
        var plaintext = new byte[envelope.Length - EnvelopeOverhead];
        try
        {
            Open(
                wrappingKey,
                envelope.Slice(HeaderSize, WrappedKeySize),
                dataKey,
                Context(userId, version, "key")
            );
            Open(dataKey, envelope[PayloadOffset..], plaintext, Context(userId, version, "data"));
            var payload =
                JsonSerializer.Deserialize<Payload>(plaintext) ?? throw new JsonException();
            return UserTaxProfile.Create(
                userId,
                payload.PeriodStart,
                payload.PeriodEnd,
                payload.RevenueTier,
                payload.BusinessSector,
                updatedAt
            );
        }
        catch (Exception error)
            when (error is CryptographicException or JsonException or AppException)
        {
            throw Unavailable();
        }
        finally
        {
            CryptographicOperations.ZeroMemory(wrappingKey);
            CryptographicOperations.ZeroMemory(dataKey);
            CryptographicOperations.ZeroMemory(plaintext);
        }
    }

    private byte[] ReadKey(int version)
    {
        var keyDirectory = configuration["TaxProfileEncryption:KeyDirectory"];
        if (
            version <= 0
            || string.IsNullOrWhiteSpace(keyDirectory)
            || !Path.IsPathFullyQualified(keyDirectory)
        )
        {
            throw Unavailable();
        }

        try
        {
            using var file = File.OpenRead(
                Path.Combine(keyDirectory, FormattableString.Invariant($"{version}.key"))
            );
            if (file.Length != KeySize)
            {
                throw Unavailable();
            }

            var key = new byte[KeySize];
            try
            {
                file.ReadExactly(key);
                return key;
            }
            catch
            {
                CryptographicOperations.ZeroMemory(key);
                throw;
            }
        }
        catch (Exception error)
            when (error is IOException or UnauthorizedAccessException or ArgumentException)
        {
            throw Unavailable();
        }
    }

    private static void Seal(
        ReadOnlySpan<byte> key,
        ReadOnlySpan<byte> plaintext,
        Span<byte> output,
        byte[] context
    )
    {
        var nonce = output[..NonceSize];
        RandomNumberGenerator.Fill(nonce);
        using var aes = new AesGcm(key, TagSize);
        aes.Encrypt(
            nonce,
            plaintext,
            output[(NonceSize + TagSize)..],
            output.Slice(NonceSize, TagSize),
            context
        );
    }

    private static void Open(
        ReadOnlySpan<byte> key,
        ReadOnlySpan<byte> input,
        Span<byte> plaintext,
        byte[] context
    )
    {
        using var aes = new AesGcm(key, TagSize);
        aes.Decrypt(
            input[..NonceSize],
            input[(NonceSize + TagSize)..],
            input.Slice(NonceSize, TagSize),
            plaintext,
            context
        );
    }

    private static byte[] Context(Guid userId, int version, string purpose) =>
        Encoding.UTF8.GetBytes(
            FormattableString.Invariant(
                $"caps-workflow:user-tax-profile:{FormatVersion}:{version}:{userId:D}:{purpose}"
            )
        );

    private static AppException Unavailable() =>
        new(
            ErrorType.Unavailable,
            "WORKFLOW_TAX_PROFILE_PROTECTION_UNAVAILABLE",
            "Tax profile protection is unavailable."
        );

    private sealed record Payload(
        DateOnly? PeriodStart,
        DateOnly? PeriodEnd,
        string? RevenueTier,
        string? BusinessSector
    );
}
