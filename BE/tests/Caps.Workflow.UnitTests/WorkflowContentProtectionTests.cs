using System.Text;
using System.Text.Json;
using Caps.Common.Domain;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.AspNetCore.DataProtection;

namespace Caps.Workflow.UnitTests;

public sealed class WorkflowContentProtectionTests
{
    [Fact]
    public void Json_field_round_trips_and_cannot_be_used_as_another_column()
    {
        var protection = new WorkflowContentProtection(new EphemeralDataProtectionProvider());
        const string value = """{"expenses":80123456}""";
        var protectedValue = protection.ProtectColumn(value, "snapshot", json: true);

        Assert.DoesNotContain("80123456", protectedValue);
        Assert.NotNull(JsonSerializer.Deserialize<string>(protectedValue));
        Assert.Equal(value, protection.ReadColumn(protectedValue, "snapshot", json: true));
        Assert.Throws<AppException>(() =>
            protection.ReadColumn(protectedValue, "draft", json: true)
        );
        Assert.Throws<AppException>(() => protection.ReadColumn(value, "snapshot", json: true));
    }

    [Fact]
    public async Task File_is_bound_to_its_object_and_invalid_bytes_are_refused_in_legacy_mode()
    {
        var protection = new WorkflowContentProtection(
            new EphemeralDataProtectionProvider(),
            allowLegacyFiles: true
        );
        var input = "%PDF-1.4 synthetic tax file"u8.ToArray();
        var encoded = protection.ProtectFile(input, "bucket", "document-1");
        Assert.DoesNotContain("synthetic tax file", Encoding.UTF8.GetString(encoded));

        await using var ciphertext = new MemoryStream(encoded, false);
        await using var plaintext = await protection.ReadFileAsync(
            ciphertext,
            encoded.Length,
            WorkflowContentProtection.FileFormatVersion,
            "bucket",
            "document-1",
            100,
            default
        );
        var actual = new byte[input.Length];
        await plaintext.ReadExactlyAsync(actual);
        Assert.Equal(input, actual);

        await Assert.ThrowsAsync<AppException>(() =>
            protection.ReadFileAsync(
                new MemoryStream(encoded, false),
                encoded.Length,
                null,
                "bucket",
                "document-2",
                100,
                default
            )
        );
        encoded[^1] ^= 1;
        await Assert.ThrowsAsync<AppException>(() =>
            protection.ReadFileAsync(
                new MemoryStream(encoded, false),
                encoded.Length,
                null,
                "bucket",
                "document-1",
                100,
                default
            )
        );
        await Assert.ThrowsAsync<AppException>(() =>
            protection.ReadFileAsync(
                new MemoryStream(input, false),
                input.Length,
                WorkflowContentProtection.FileFormatVersion,
                "bucket",
                "document-1",
                100,
                default
            )
        );
    }
}
