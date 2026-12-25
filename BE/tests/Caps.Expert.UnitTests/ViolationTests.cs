using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Features.Violations;
using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.UnitTests;

// Force majeure (2026-11-20): a System Admin excuses a violation with a reason, at most twice in 90 days
public class ViolationTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 21, 1, 0, 0, TimeSpan.Zero);
    private static readonly Guid Admin = Guid.NewGuid();

    [Fact]
    public void An_expert_with_no_excuses_left_cannot_ask_for_another()
    {
        var violation = Late();

        Assert.Equal(
            "VIOLATION_EXCUSE_LIMIT",
            Errors.CodeOf(() =>
                violation.RequestExcuse("Flood", [], ViolationRules.MaxExcuses, Now)
            )
        );
        Assert.Null(violation.ExcuseRequestedAt);
    }

    [Theory]
    [InlineData("NO_RESPONSE", 1)]
    [InlineData("LATE", 1)]
    [InlineData("FIX_IGNORED", 1)]
    [InlineData("WITHDREW", 2)]
    [InlineData("DISPUTE_UPHELD", 2)]
    [InlineData("NO_DELIVERY", 3)]
    public void Each_kind_counts_its_points(string kind, short points) =>
        Assert.Equal(
            points,
            ExpertViolation.Record(Guid.NewGuid(), Guid.NewGuid(), kind, Now).Points
        );

    // 2026-12-20: a case adds its delivery fault and its complaint fault; the store keeps one row per pair
    [Theory]
    [InlineData("NO_RESPONSE", false)]
    [InlineData("LATE", false)]
    [InlineData("WITHDREW", false)]
    [InlineData("NO_DELIVERY", false)]
    [InlineData("FIX_IGNORED", true)]
    [InlineData("DISPUTE_UPHELD", true)]
    public void Delivery_and_complaint_faults_of_a_case_count_apart(string kind, bool complaint) =>
        Assert.Equal(complaint, At(kind, 0).IsComplaint);

    [Fact]
    public void An_upheld_complaint_is_never_excused()
    {
        var upheld = At("DISPUTE_UPHELD", 0);

        Assert.Equal(
            "VIOLATION_NOT_EXCUSABLE",
            Errors.CodeOf(() => upheld.RequestExcuse("In hospital", [], 0, Now))
        );
        Assert.Equal(
            "VIOLATION_NOT_EXCUSABLE",
            Errors.CodeOf(() => upheld.Excuse(Admin, "In hospital", 0, Now))
        );
        Assert.True(upheld.CountsAt(Now));
    }

    // Reaching a limit announces the restriction; it applies 5 days later (Law 122/2025, article 17.2g)
    [Fact]
    public void A_limit_applies_five_days_after_the_violation_that_reached_it()
    {
        var reached = Now.AddDays(-1);
        List<ExpertViolation> all = [At("NO_DELIVERY", -1), At("NO_DELIVERY", -20)];

        Assert.Equal(reached.AddDays(5), ViolationRules.RestrictedFrom(all, 6, Now));
        Assert.Null(ViolationRules.RestrictedFrom(all, 9, Now));
        // One more while waiting does not move the date
        all.Add(At("WITHDREW", 0));
        Assert.Equal(reached.AddDays(5), ViolationRules.RestrictedFrom(all, 6, Now));
    }

    [Fact]
    public void An_excuse_granted_in_the_five_days_cancels_the_restriction()
    {
        var last = At("NO_DELIVERY", -1);
        List<ExpertViolation> all = [last, At("NO_DELIVERY", -20)];

        last.Excuse(Admin, "Flood", 0, Now);

        Assert.Null(ViolationRules.RestrictedFrom(all, 6, Now));
    }

    [Fact]
    public void Points_older_than_the_window_do_not_restrict() =>
        Assert.Null(
            ViolationRules.RestrictedFrom(
                [At("NO_DELIVERY", -1), At("NO_DELIVERY", -ViolationRules.WindowDays)],
                6,
                Now
            )
        );

    // An admin reinstated the service knowing these points: only a new violation starts another notice
    [Fact]
    public void A_reinstated_service_is_restricted_again_only_by_a_later_violation()
    {
        List<ExpertViolation> all =
        [
            At("NO_DELIVERY", -30),
            At("NO_DELIVERY", -20),
            At("NO_DELIVERY", -10),
        ];
        var reinstated = Now.AddDays(-3);

        Assert.Null(ViolationRules.RestrictedFrom(all, 9, Now, reinstated));
        all.Add(At("LATE", -1));
        Assert.Equal(
            Now.AddDays(-1 + ViolationRules.NoticeDays),
            ViolationRules.RestrictedFrom(all, 9, Now, reinstated)
        );
    }

    private static ExpertViolation At(string kind, int days) =>
        ExpertViolation.Record(Guid.NewGuid(), Guid.NewGuid(), kind, Now.AddDays(days));

    private static ExpertViolation Late() =>
        ExpertViolation.Record(Guid.NewGuid(), Guid.NewGuid(), "LATE", Now.AddDays(-1));

    [Fact]
    public void An_excused_violation_keeps_who_why_and_when()
    {
        var violation = Late();

        violation.Excuse(Admin, "  Hospitalised, certificate checked  ", 0, Now);

        Assert.Equal(
            (Now, Admin, "Hospitalised, certificate checked"),
            (violation.ExcusedAt, violation.ExcusedBy, violation.ExcusedReason)
        );
    }

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    public void An_excuse_needs_a_reason(string? reason) =>
        Assert.Equal(
            "VIOLATION_EXCUSE_REASON_REQUIRED",
            Errors.CodeOf(() => Late().Excuse(Admin, reason, 0, Now))
        );

    [Fact]
    public void A_violation_is_excused_once()
    {
        var violation = Late();
        violation.Excuse(Admin, "Power cut", 0, Now);

        Assert.Equal(
            "VIOLATION_ALREADY_EXCUSED",
            Errors.CodeOf(() => violation.Excuse(Admin, "Again", 1, Now))
        );
    }

    [Fact]
    public void A_third_excuse_within_ninety_days_is_refused()
    {
        var violation = Late();

        Assert.Equal(
            "VIOLATION_EXCUSE_LIMIT",
            Errors.CodeOf(() => violation.Excuse(Admin, "Flood", ViolationRules.MaxExcuses, Now))
        );
        Assert.Null(violation.ExcusedAt);
    }

    // The expert asks in the system within 2 days of the violation, once; the admin excuses or declines
    [Fact]
    public void The_expert_asks_once_and_the_request_waits_for_the_admin()
    {
        var violation = Late();

        violation.RequestExcuse("  In hospital since Friday  ", [], 0, Now);

        Assert.Equal(
            ("In hospital since Friday", Now),
            (violation.ExcuseRequest, violation.ExcuseRequestedAt)
        );
        Assert.True(violation.ExcusePending);
        Assert.Equal(
            "VIOLATION_EXCUSE_ALREADY_REQUESTED",
            Errors.CodeOf(() => violation.RequestExcuse("Again", [], 0, Now))
        );
    }

    [Fact]
    public void An_excuse_is_asked_within_two_days_of_the_violation() =>
        Assert.Equal(
            "VIOLATION_EXCUSE_REQUEST_CLOSED",
            Errors.CodeOf(() =>
                Late().RequestExcuse("Too late", [], 0, Now.AddDays(1).AddMinutes(1))
            )
        );

    [Fact]
    public void An_excuse_request_needs_a_reason() =>
        Assert.Equal(
            "VIOLATION_EXCUSE_REASON_REQUIRED",
            Errors.CodeOf(() => Late().RequestExcuse("  ", [], 0, Now))
        );

    [Fact]
    public void A_declined_request_keeps_the_points_and_is_not_pending()
    {
        var violation = Late();
        violation.RequestExcuse("Power cut", [], 0, Now);

        violation.DeclineExcuse(Now.AddHours(1));

        Assert.Equal(Now.AddHours(1), violation.ExcuseDeclinedAt);
        Assert.Null(violation.ExcusedAt);
        Assert.False(violation.ExcusePending);
    }

    [Fact]
    public void Only_a_pending_request_can_be_declined()
    {
        Assert.Equal(
            "VIOLATION_EXCUSE_NOT_REQUESTED",
            Errors.CodeOf(() => Late().DeclineExcuse(Now))
        );
        var excused = Late();
        excused.RequestExcuse("Flood", [], 0, Now);
        excused.Excuse(Admin, "Flood checked", 0, Now);

        Assert.False(excused.ExcusePending);
        Assert.Equal(
            "VIOLATION_EXCUSE_NOT_REQUESTED",
            Errors.CodeOf(() => excused.DeclineExcuse(Now))
        );
    }

    // Evidence (hospital note, outage notice) is uploaded with the request, at most 5 files
    [Fact]
    public void An_excuse_request_keeps_its_evidence_files()
    {
        var violation = Late();
        var note = ExcuseFile.Create(
            violation.ReviewCaseId,
            "giay-nhap-vien.pdf",
            "application/pdf",
            12_345
        );

        violation.RequestExcuse("In hospital", [note], 0, Now);

        Assert.Equal([note], violation.ExcuseFiles);
        Assert.Equal($"violations/{violation.ReviewCaseId}/{note.Id}", note.StorageKey);
    }

    [Fact]
    public void An_excuse_request_has_at_most_five_files()
    {
        var files = Enumerable
            .Range(1, ViolationRules.MaxExcuseFiles + 1)
            .Select(i => ExcuseFile.Create(Guid.NewGuid(), $"f{i}.pdf", "application/pdf", 1))
            .ToList();

        Assert.Equal(
            "VIOLATION_EXCUSE_FILE_LIMIT",
            Errors.CodeOf(() => Late().RequestExcuse("Flood", files, 0, Now))
        );
    }

    [Fact]
    public async Task The_excuse_queue_shows_how_many_excuses_each_expert_has_left()
    {
        var usedUp = ExpertProfile.Create(Guid.NewGuid(), "A", Now);
        var fresh = ExpertProfile.Create(Guid.NewGuid(), "B", Now);
        var violations = new QueueViolations(
            [(Late(), usedUp), (Late(), usedUp), (Late(), fresh)],
            new() { [usedUp.Id] = 2 }
        );

        var queue = await new ListExcuseRequestsHandler(violations, new Clock()).HandleAsync(
            new ListExcuseRequestsQuery(),
            CancellationToken.None
        );

        Assert.Equal([0, 0, 2], queue.Select(r => r.ExcusesLeft));
        Assert.Equal(Now.AddDays(-ViolationRules.WindowDays), violations.CountedSince);
    }

    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class QueueViolations(
        IReadOnlyList<(ExpertViolation Violation, ExpertProfile Expert)> pending,
        Dictionary<Guid, int> excused
    ) : IExpertViolations
    {
        public DateTimeOffset? CountedSince { get; private set; }

        public Task<
            IReadOnlyList<(ExpertViolation Violation, ExpertProfile Expert)>
        > ListPendingRequestsAsync(CancellationToken ct) => Task.FromResult(pending);

        public Task<int> CountExcusedAsync(
            Guid profileId,
            DateTimeOffset since,
            CancellationToken ct
        )
        {
            CountedSince = since;
            return Task.FromResult(excused.GetValueOrDefault(profileId));
        }

        public Task<bool> AddAsync(ExpertViolation violation, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyDictionary<Guid, int>> PointsAsync(
            IReadOnlyCollection<Guid>? profileIds,
            DateTimeOffset since,
            CancellationToken ct,
            DateTimeOffset? until = null
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<ExpertViolation>> ListAsync(
            Guid profileId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<ExpertViolation?> FindAsync(
            Guid profileId,
            Guid reviewCaseId,
            string kind,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }
}
