using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Features.AiChat;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class UserTaxProfileTests
{
    private static readonly Guid UserId = Guid.NewGuid();
    private static readonly DateOnly PeriodStart = new(2025, 1, 1);
    private static readonly DateOnly PeriodEnd = new(2025, 12, 31);
    private static readonly DateTimeOffset Now = new(2026, 12, 9, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Create_normalizes_fields_and_sets_updated_at()
    {
        var profile = UserTaxProfile.Create(
            UserId,
            PeriodStart,
            PeriodEnd,
            "  under_3b  ",
            "  Software services  ",
            Now
        );

        Assert.Equal(UserId, profile.UserId);
        Assert.Equal(PeriodStart, profile.DefaultPeriodStart);
        Assert.Equal(PeriodEnd, profile.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.Under3B, profile.RevenueTier);
        Assert.Equal("Software services", profile.BusinessSector);
        Assert.Equal(Now, profile.UpdatedAt);
    }

    [Fact]
    public void Create_accepts_null_period_and_normalizes_whitespace_fields_to_null()
    {
        var profile = UserTaxProfile.Create(
            UserId,
            defaultPeriodStart: null,
            defaultPeriodEnd: null,
            revenueTier: "   ",
            businessSector: "\t  ",
            Now
        );

        Assert.Null(profile.DefaultPeriodStart);
        Assert.Null(profile.DefaultPeriodEnd);
        Assert.Null(profile.RevenueTier);
        Assert.Null(profile.BusinessSector);
        Assert.Equal(Now, profile.UpdatedAt);
    }

    [Fact]
    public void Create_accepts_single_day_period_and_200_character_sector()
    {
        var maxSector = new string('s', UserTaxProfileRevenueTiers.MaxBusinessSectorLength);
        var profile = UserTaxProfile.Create(
            UserId,
            PeriodStart,
            PeriodStart,
            "from_3b_to_50b",
            maxSector,
            Now
        );

        Assert.Equal(PeriodStart, profile.DefaultPeriodStart);
        Assert.Equal(PeriodStart, profile.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.From3BTo50B, profile.RevenueTier);
        Assert.Equal(maxSector, profile.BusinessSector);
    }

    [Fact]
    public void Create_rejects_empty_user_id()
    {
        var ex = Assert.Throws<AppException>(() =>
            UserTaxProfile.Create(Guid.Empty, PeriodStart, PeriodEnd, "OVER_50B", "Retail", Now)
        );

        Assert.Equal(ErrorType.Validation, ex.Type);
        Assert.Equal("WORKFLOW_TAX_PROFILE_INVALID_USER_ID", ex.Code);
    }

    [Theory]
    [InlineData("2025-01-01", null)]
    [InlineData(null, "2025-12-31")]
    [InlineData("2025-12-31", "2025-01-01")]
    public void Create_rejects_invalid_period(string? startRaw, string? endRaw)
    {
        DateOnly? start = startRaw is null ? null : DateOnly.Parse(startRaw);
        DateOnly? end = endRaw is null ? null : DateOnly.Parse(endRaw);

        var ex = Assert.Throws<AppException>(() =>
            UserTaxProfile.Create(UserId, start, end, "UNDER_3B", null, Now)
        );

        Assert.Equal(ErrorType.Validation, ex.Type);
        Assert.Equal("WORKFLOW_TAX_PROFILE_INVALID_PERIOD", ex.Code);
    }

    [Theory]
    [InlineData("MICRO")]
    [InlineData("UNDER_5B")]
    [InlineData("50B")]
    public void Create_rejects_invalid_revenue_tier(string invalidTier)
    {
        var ex = Assert.Throws<AppException>(() =>
            UserTaxProfile.Create(UserId, PeriodStart, PeriodEnd, invalidTier, null, Now)
        );

        Assert.Equal(ErrorType.Validation, ex.Type);
        Assert.Equal("WORKFLOW_TAX_PROFILE_INVALID_REVENUE_TIER", ex.Code);
    }

    [Fact]
    public void Create_rejects_business_sector_exceeding_200_characters()
    {
        var tooLong = new string('x', UserTaxProfileRevenueTiers.MaxBusinessSectorLength + 1);

        var ex = Assert.Throws<AppException>(() =>
            UserTaxProfile.Create(UserId, PeriodStart, PeriodEnd, "OVER_50B", tooLong, Now)
        );

        Assert.Equal(ErrorType.Validation, ex.Type);
        Assert.Equal("WORKFLOW_TAX_PROFILE_SECTOR_TOO_LONG", ex.Code);
    }

    [Fact]
    public void Update_modifies_values_normalizes_blanks_and_preserves_state_on_invalid_input()
    {
        var profile = UserTaxProfile.Create(
            UserId,
            PeriodStart,
            PeriodEnd,
            "UNDER_3B",
            "Software",
            Now
        );

        var updatedAt = Now.AddHours(2);
        profile.Update(null, null, "  over_50b ", "  ", updatedAt);

        Assert.Null(profile.DefaultPeriodStart);
        Assert.Null(profile.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.Over50B, profile.RevenueTier);
        Assert.Null(profile.BusinessSector);
        Assert.Equal(updatedAt, profile.UpdatedAt);

        var ex = Assert.Throws<AppException>(() =>
            profile.Update(PeriodEnd, PeriodStart, "UNDER_3B", "Manufacturing", Now.AddHours(3))
        );
        Assert.Equal("WORKFLOW_TAX_PROFILE_INVALID_PERIOD", ex.Code);
        Assert.Equal(UserTaxProfileRevenueTiers.Over50B, profile.RevenueTier);
        Assert.Equal(updatedAt, profile.UpdatedAt);
    }

    [Fact]
    public async Task GetUserTaxProfileHandler_returns_empty_dto_when_absent_and_mapped_dto_when_present()
    {
        var store = new ProfileStore();
        var handler = new GetUserTaxProfile.GetUserTaxProfileHandler(store);

        var empty = await handler.HandleAsync(new(UserId), default);
        Assert.Null(empty.DefaultPeriodStart);
        Assert.Null(empty.DefaultPeriodEnd);
        Assert.Null(empty.RevenueTier);
        Assert.Null(empty.BusinessSector);
        Assert.Null(empty.UpdatedAt);

        store.Profiles[UserId] = UserTaxProfile.Create(
            UserId,
            PeriodStart,
            PeriodEnd,
            UserTaxProfileRevenueTiers.From3BTo50B,
            "Manufacturing",
            Now
        );

        var mapped = await handler.HandleAsync(new(UserId), default);
        Assert.Equal(PeriodStart, mapped.DefaultPeriodStart);
        Assert.Equal(PeriodEnd, mapped.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.From3BTo50B, mapped.RevenueTier);
        Assert.Equal("Manufacturing", mapped.BusinessSector);
        Assert.Equal(Now, mapped.UpdatedAt);
    }

    [Fact]
    public async Task UpsertUserTaxProfileHandler_inserts_then_updates_and_persists_with_clock()
    {
        var store = new ProfileStore();
        var clock = new MutableClock(Now);
        var handler = new UpsertUserTaxProfile.UpsertUserTaxProfileHandler(store, store, clock);

        var inserted = await handler.HandleAsync(
            new(UserId, PeriodStart, PeriodEnd, "under_3b", "  Retail  "),
            default
        );

        Assert.Equal(1, store.AddCount);
        Assert.Equal(1, store.SaveCount);
        Assert.Equal(PeriodStart, inserted.DefaultPeriodStart);
        Assert.Equal(PeriodEnd, inserted.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.Under3B, inserted.RevenueTier);
        Assert.Equal("Retail", inserted.BusinessSector);
        Assert.Equal(Now, inserted.UpdatedAt);

        var later = Now.AddMinutes(30);
        clock.Current = later;
        var nextStart = new DateOnly(2026, 1, 1);
        var nextEnd = new DateOnly(2026, 12, 31);

        var updated = await handler.HandleAsync(
            new(UserId, nextStart, nextEnd, "OVER_50B", null),
            default
        );

        Assert.Equal(1, store.AddCount);
        Assert.Equal(2, store.SaveCount);
        Assert.Equal(nextStart, updated.DefaultPeriodStart);
        Assert.Equal(nextEnd, updated.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.Over50B, updated.RevenueTier);
        Assert.Null(updated.BusinessSector);
        Assert.Equal(later, updated.UpdatedAt);
        Assert.Same(store.Profiles[UserId], store.Profiles.Values.Single());
    }

    private sealed class MutableClock(DateTimeOffset current) : TimeProvider
    {
        public DateTimeOffset Current { get; set; } = current;

        public override DateTimeOffset GetUtcNow() => Current;
    }

    private sealed class ProfileStore : IUserTaxProfileRepository, IUnitOfWork
    {
        public Dictionary<Guid, UserTaxProfile> Profiles { get; } = [];
        public int AddCount { get; private set; }
        public int SaveCount { get; private set; }

        public Task<UserTaxProfile?> GetByUserIdAsync(
            Guid userId,
            CancellationToken ct = default
        ) => Task.FromResult(Profiles.GetValueOrDefault(userId));

        public Task AddAsync(UserTaxProfile profile, CancellationToken ct = default)
        {
            Profiles[profile.UserId] = profile;
            AddCount++;
            return Task.CompletedTask;
        }

        public Task UpdateAsync(UserTaxProfile profile, CancellationToken ct = default)
        {
            Profiles[profile.UserId] = profile;
            return Task.CompletedTask;
        }

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task SaveChangesAsync(CancellationToken ct = default)
        {
            SaveCount++;
            return Task.CompletedTask;
        }
    }
}
