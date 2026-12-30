using Caps.Common.Domain;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.UnitTests;

public sealed class ExpertAgreementTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 29, 1, 0, 0, TimeSpan.Zero);

    private static ExpertAgreement Issued()
    {
        var a = ExpertAgreement.Create(Guid.NewGuid(), Guid.NewGuid(), DemoTerms.Version);
        a.Issue("Demo", "demo@example.test", "contract", "nda", "digest", "123456", Now);
        return a;
    }

    [Fact]
    public void Confirmation_binds_documents_and_account_and_cannot_be_replayed()
    {
        var a = Issued();
        Assert.False(a.Confirm("other@example.test", "digest", "123456", Now));
        Assert.False(a.Confirm(a.Email, "different", "123456", Now));
        Assert.True(a.Confirm(a.Email, "digest", "123456", Now));
        Assert.Equal(Now, a.SignedAt);
        Assert.Null(a.Challenge);
        Assert.False(a.Confirm(a.Email, "digest", "123456", Now));
        Assert.Throws<AppException>(() =>
            a.Issue("Other", a.Email, "new", "nda", "new", "654321", Now.AddDays(1))
        );
        Assert.Equal("contract", a.Contract);
        Assert.Equal("nda", a.Nda);
    }

    [Fact]
    public void Expiry_cooldown_attempt_limit_and_resend_are_enforced()
    {
        var a = Issued();
        Assert.Throws<AppException>(() =>
            a.Issue("Demo", a.Email, "contract", "nda", "digest", "654321", Now.AddSeconds(59))
        );
        for (int i = 0; i < 5; i++)
            Assert.False(a.Confirm(a.Email, "digest", "000000", Now));
        Assert.False(a.Confirm(a.Email, "digest", "123456", Now));
        a.Issue("Demo", a.Email, "contract", "nda", "digest", "654321", Now.AddMinutes(1));
        Assert.False(a.Confirm(a.Email, "digest", "123456", Now.AddMinutes(2)));
        Assert.False(a.Confirm(a.Email, "digest", "654321", Now.AddMinutes(6)));
    }

    [Fact]
    public void Both_drafts_identify_the_demo_and_the_expert()
    {
        var (contract, nda) = DemoTerms.Render("Test signer", "SH-TEST", "01/01/2027");
        foreach (var doc in new[] { contract, nda })
        {
            Assert.Contains("BẢN DEMO", doc);
            Assert.Contains("Test signer", doc);
            Assert.Contains("SH-TEST", doc);
        }
    }
}
