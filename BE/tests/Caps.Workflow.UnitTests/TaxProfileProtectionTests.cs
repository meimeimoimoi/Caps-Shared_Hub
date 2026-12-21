using System.Security.Cryptography;
using System.Text;
using Caps.Common.Domain;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.Extensions.Configuration;

namespace Caps.Workflow.UnitTests;

public sealed class TaxProfileProtectionTests : IDisposable
{
    private readonly DirectoryInfo keys = Directory.CreateTempSubdirectory(
        "caps-tax-profile-test-"
    );

    [Fact]
    public void A_new_key_can_write_while_an_old_key_can_still_read()
    {
        WriteKey(1);
        WriteKey(2);
        var profile = SampleProfile();
        var older = Protector(1);
        var current = Protector(2);
        var initial = older.Protect(profile);
        var rewritten = current.Protect(profile);

        Assert.DoesNotContain(profile.BusinessSector!, Encoding.UTF8.GetString(initial));
        Assert.False(initial.AsSpan().SequenceEqual(older.Protect(profile)));
        foreach (var envelope in new[] { initial, rewritten })
        {
            var restored = current.Unprotect(profile.UserId, profile.UpdatedAt, envelope);
            Assert.Equal(profile.DefaultPeriodStart, restored.DefaultPeriodStart);
            Assert.Equal(profile.DefaultPeriodEnd, restored.DefaultPeriodEnd);
            Assert.Equal(profile.RevenueTier, restored.RevenueTier);
            Assert.Equal(profile.BusinessSector, restored.BusinessSector);
        }
    }

    [Fact]
    public void A_modified_envelope_or_wrong_owner_is_refused()
    {
        WriteKey(1);
        var profile = SampleProfile();
        var protector = Protector(1);
        var envelope = protector.Protect(profile);

        AssertUnavailable(() => protector.Unprotect(Guid.NewGuid(), profile.UpdatedAt, envelope));
        envelope[^1] ^= 1;
        AssertUnavailable(() => protector.Unprotect(profile.UserId, profile.UpdatedAt, envelope));
        AssertUnavailable(() => Protector(2).Protect(profile));
    }

    private static void AssertUnavailable(Action action)
    {
        var error = Assert.Throws<AppException>(action);
        Assert.Equal(ErrorType.Unavailable, error.Type);
        Assert.Equal("WORKFLOW_TAX_PROFILE_PROTECTION_UNAVAILABLE", error.Code);
    }

    private TaxProfileProtection Protector(int version) =>
        new(
            new ConfigurationBuilder()
                .AddInMemoryCollection(
                    new Dictionary<string, string?>
                    {
                        ["TaxProfileEncryption:KeyDirectory"] = keys.FullName,
                        ["TaxProfileEncryption:ActiveKeyVersion"] = version.ToString(),
                    }
                )
                .Build()
        );

    private void WriteKey(int version) =>
        File.WriteAllBytes(
            Path.Combine(keys.FullName, $"{version}.key"),
            RandomNumberGenerator.GetBytes(32)
        );

    private static UserTaxProfile SampleProfile() =>
        UserTaxProfile.Create(
            Guid.NewGuid(),
            new DateOnly(2026, 1, 1),
            new DateOnly(2026, 12, 31),
            UserTaxProfileRevenueTiers.Under3B,
            "Synthetic sector for cryptographic regression coverage",
            new DateTimeOffset(2026, 12, 16, 0, 0, 0, TimeSpan.Zero)
        );

    public void Dispose() => keys.Delete(recursive: true);
}
