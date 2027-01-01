using Caps.Common.Domain;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Infrastructure.Persistence;
using static Caps.Workflow.Application.Features.Documents.D03Retention;
using static Caps.Workflow.Application.Features.Documents.PrivacyPolicy;

namespace Caps.Workflow.UnitTests;

public sealed class PrivacyPolicyTests
{
    private static readonly DateTimeOffset Now = new(2027, 12, 31, 12, 0, 0, TimeSpan.FromHours(7));
    private static readonly Guid Editor = Guid.NewGuid();
    private static readonly Guid Reviewer = Guid.NewGuid();
    private static readonly Proposal Input = new("draft", 60, 0, false, Now.AddDays(9), "Test");

    [Fact]
    public async Task Scheduled_retry_only_processes_due_failed_copies()
    {
        var due = new DocumentErasure.Copy(Guid.NewGuid(), Guid.NewGuid(), DocumentErasure.CopyStatus.NeedsRetry)
        {
            NextAttempt = Now,
        };
        var request = new DocumentErasure.Request(Guid.NewGuid(), Editor, Now,
            [due, due with { Id = Guid.NewGuid(), NextAttempt = Now.AddMinutes(1) },
             new(Guid.NewGuid(), Guid.NewGuid()), due with { Id = Guid.NewGuid(), NextAttempt = null }], []);
        var attempts = new List<Guid>();
        var result = await DocumentErasure.ProcessAsync(request, (id, _) =>
        {
            attempts.Add(id);
            return Task.FromResult(true);
        }, (_, _) => Task.CompletedTask, CancellationToken.None, Now, scheduledOnly: true);
        Assert.Equal(due.Id, Assert.Single(attempts));
        Assert.Equal(DocumentErasure.CopyStatus.Confirmed, result.Copies[0].Status);
        Assert.False(result.IsComplete);
    }

    [Fact]
    public void Admin_confirmation_requires_preview_and_respects_effective_date()
    {
        byte[]? stored = null;
        var journal = new LocalPrivacyJournal(
            new PolicyHistory(() => stored, bytes => stored = bytes),
            [Editor, Reviewer],
            [Reviewer],
            new FixtureClock()
        );
        Assert.Throws<InvalidOperationException>(() =>
            journal.Propose(Editor, Input, false, confirm: true)
        );
        journal.Propose(Editor, Input, true, confirm: true);
        journal.Propose(Editor, Input, false, confirm: true);
        Assert.Equal(90, journal.ReadSetting("draft", null));
        Assert.Equal(Input.EffectiveAt, Assert.Single(journal.Announcements()).EffectiveAt);
        Assert.Throws<InvalidOperationException>(() =>
            journal.Propose(Editor, Input, false, confirm: true)
        );
    }

    [Fact]
    public void Archive_access_is_not_extended_by_internal_retention_or_inferred_from_closure()
    {
        var closed = new DateTimeOffset(2026, 1, 5, 0, 0, 0, TimeSpan.Zero);
        var settled = closed.AddDays(9);
        var ended = settled.AddDays(40);
        var dates = ArchiveWindow.Evaluate(closed, settled, ended, 180, 5, 7);
        Assert.Equal(closed.AddDays(180), dates.Working);
        Assert.Equal(settled.AddYears(5), dates.Download);
        // A stored lower value never cuts below the 10-year minimum
        Assert.Equal(settled.AddYears(10), dates.Official);
        Assert.Equal(ended.AddYears(10), dates.Evidence);
        Assert.Null(ArchiveWindow.Evaluate(closed, settled, null, 180, 10, 10).Evidence);
        Assert.Null(ArchiveWindow.LastClosure([ended, null]));
        Assert.Equal(ended, ArchiveWindow.LastClosure([settled, ended]));
        Assert.Null(
            ArchiveWindow
                .Evaluate(closed, settled, ArchiveWindow.LastClosure([ended, null]), 180, 10, 10)
                .Evidence
        );
        var later = ended.AddYears(9);
        Assert.Equal(
            later.AddYears(10),
            ArchiveWindow
                .Evaluate(closed, settled, ArchiveWindow.LastClosure([later, ended]), 180, 10, 10)
                .Evidence
        );
        Assert.False(ArchiveWindow.CanDownload(null, closed));
        Assert.True(ArchiveWindow.CanDownload(settled, settled.AddYears(5).AddTicks(-1)));
        Assert.False(ArchiveWindow.CanDownload(settled, settled.AddYears(5)));
    }

    [Fact]
    public void Draft_renewal_restarts_the_window_only_before_expiry()
    {
        DraftRetention At(int day, DateTimeOffset? renewed = null) =>
            DraftRetention.Evaluate(Now.AddDays(day), Now, Now, renewed, 90, 14, 3, true);
        Assert.False(At(75).FirstNotice);
        Assert.True(At(76).FirstNotice);
        Assert.False(At(86).LastNotice);
        Assert.True(At(87).LastNotice);
        Assert.False(At(90).CanRenew);
        Assert.Equal(Now.AddDays(179), At(90, Now.AddDays(89)).ExpiresAt);
    }

    [Fact]
    public void Old_drafts_and_chats_get_the_full_window_from_the_policy_start()
    {
        var start = Now.AddDays(10);
        DraftRetention Draft(DateTimeOffset now, DateTimeOffset saved) =>
            DraftRetention.Evaluate(now, start.AddDays(-150), saved, null, 90, 14, 3, true, start);
        // A draft 150 days old on the start date is not erased that day: it gets 90 days from the start
        Assert.Equal(start.AddDays(90), Draft(start, start.AddDays(-150)).ExpiresAt);
        Assert.True(Draft(start, start.AddDays(-150)).CanRenew);
        // A save on day 40 restarts only that draft and never shortens the transition
        Assert.Equal(start.AddDays(130), Draft(start.AddDays(40), start.AddDays(40)).ExpiresAt);
        Assert.Equal(start.AddDays(90), Draft(start, start.AddDays(-1)).ExpiresAt);
        // Chats are counted per conversation from the last user message, with the same floor
        Assert.Equal(
            start.AddDays(90),
            RetentionTransition.Due(start.AddDays(-120), start.AddDays(-120), start, 90)
        );
        Assert.Equal(
            start.AddDays(95),
            RetentionTransition.Due(start.AddDays(5), start.AddDays(5), start, 90)
        );
        Assert.Equal(Now.AddDays(90), RetentionTransition.Due(Now, Now, null, 90));
        // A later cut to 30 days, even retroactive, never shortens the transition of old content
        Assert.Equal(
            start.AddDays(90),
            DraftRetention
                .Evaluate(
                    start,
                    start.AddDays(-150),
                    start.AddDays(-150),
                    null,
                    30,
                    14,
                    3,
                    true,
                    start
                )
                .ExpiresAt
        );
        Assert.Equal(
            start.AddDays(90),
            RetentionTransition.Due(start.AddDays(-120), start.AddDays(-120), start, 30)
        );
        // Content created after the start follows the shorter policy
        Assert.Equal(
            start.AddDays(35),
            RetentionTransition.Due(start.AddDays(5), start.AddDays(5), start, 30)
        );
        // A longer policy still applies in full
        Assert.Equal(
            start.AddDays(120),
            RetentionTransition.Due(start.AddDays(-120), start.AddDays(-120), start, 120)
        );
    }

    [Theory]
    [InlineData("Draft", -150, -150, null, 30, 90)]
    [InlineData("Chat", -150, -150, null, 30, 90)]
    [InlineData("Draft", -150, 10, null, 30, 90)]
    [InlineData("Chat", -150, 10, null, 30, 90)]
    [InlineData("Draft", -150, -150, 10, 30, 90)]
    [InlineData("Draft", -150, 0, null, 30, 90)]
    [InlineData("Chat", -150, 0, null, 30, 90)]
    [InlineData("Draft", 0, 0, null, 30, 30)]
    [InlineData("Chat", 0, 0, null, 30, 30)]
    [InlineData("Draft", 10, 10, null, 30, 40)]
    [InlineData("Chat", 10, 10, null, 30, 40)]
    [InlineData("Draft", -150, 78, null, 30, 108)]
    [InlineData("Chat", -150, 78, null, 30, 108)]
    [InlineData("Draft", -150, 10, null, 90, 100)]
    [InlineData("Chat", -150, 10, null, 90, 100)]
    [InlineData("Draft", -150, 10, null, 120, 130)]
    [InlineData("Chat", -150, 10, null, 120, 130)]
    public void Transition_depends_on_creation_not_last_activity(
        string kind,
        int created,
        int activity,
        int? renewal,
        int policy,
        int expectedDay
    )
    {
        var start = new DateTimeOffset(2027, 1, 1, 0, 0, 0, TimeSpan.FromHours(7));
        var original = start.AddDays(created);
        var last = start.AddDays(activity);
        var renewed = renewal.HasValue ? start.AddDays(renewal.Value) : (DateTimeOffset?)null;
        var now = start.AddDays(Math.Max(0, Math.Max(activity, renewal ?? activity)));
        var expected = start.AddDays(expectedDay);
        var actual =
            kind == "Draft"
                ? DraftRetention
                    .Evaluate(now, original, last, renewed, policy, 14, 3, true, start)
                    .ExpiresAt
                : RetentionTransition.Due(original, last, start, policy);
        Assert.Equal(expected, actual);
        var basis = new Basis(
            kind == "Draft" ? Kind.Draft : Kind.ChatHistory,
            renewed ?? last,
            null
        )
        {
            CreatedAt = original,
        };
        Assert.Equal(
            expected,
            D03Retention.Evaluate([basis], now, true, false, (_, _) => policy, start).RetainUntil
        );
    }

    [Fact]
    public void Temporary_chats_and_impact_counts_respect_separate_windows()
    {
        var start = Now.AddDays(-10);
        var last = start.AddDays(-40);
        var temp = D03Retention.Evaluate(
            [new(Kind.ChatTemporary, last, null)],
            Now,
            true,
            false,
            startsAt: start
        );
        Assert.Equal(last.AddHours(1), temp.RetainUntil);
        var change = Validate([], Input with { Value = 30, Retroactive = true }, Editor, Now);
        var info = Preview(change, [new("draft", 50, 0, 1, false, last, last, start)]);
        Assert.Equal(new Impact(1, 1, 1, 0, 0, 0), info);
    }

    [Fact]
    public void Independent_approval_and_notice_are_mandatory()
    {
        var proposal = Validate([], Input, Editor, Now);
        Assert.Throws<InvalidOperationException>(() => Decide(proposal, Editor, true, Now));
        Assert.Throws<InvalidOperationException>(() =>
            Decide(proposal, Reviewer, true, Now.AddDays(3))
        );
        var approved = Decide(proposal, Reviewer, true, Now);
        Assert.Equal(90, Value([approved], "draft", Now));
        Assert.Equal(90, Value([approved], "draft", Now.AddDays(10), Now));
        Assert.Equal(60, Value([approved], "draft", Now.AddDays(10), Now.AddDays(9)));
        Assert.Throws<InvalidOperationException>(() => Validate([approved], Input, Editor, Now));
        Assert.Throws<InvalidOperationException>(() => Decide(approved, Reviewer, false, Now));
        Assert.Equal(90, Value([Decide(proposal, Reviewer, false, Now)], "draft", Now.AddDays(10)));
    }

    [Fact]
    public void Pending_changes_are_flagged_but_never_approved_automatically()
    {
        var input = Input with { EffectiveAt = Now.AddDays(20) };
        var proposal = Validate([], input, Editor, Now);
        var reviewBy = input.EffectiveAt.AddDays(-NoticeDays);
        // An independent approver with time left: no warning
        Assert.Empty(Warnings([proposal], [Editor, Reviewer], Now));
        // Only the author is listed as approver
        var alone = Assert.Single(Warnings([proposal], [Editor], Now));
        Assert.True(alone.NoApprover);
        Assert.Equal(reviewBy, alone.ReviewBy);
        // Two days before the last approval day
        var due = Assert.Single(Warnings([proposal], [Reviewer], reviewBy.AddDays(-WarningDays)));
        Assert.False(due.NoApprover || due.Late);
        // Past the last day the change stays pending and can no longer be approved
        Assert.True(Assert.Single(Warnings([proposal], [Reviewer], reviewBy.AddTicks(1))).Late);
        Assert.Throws<InvalidOperationException>(() =>
            Decide(proposal, Reviewer, true, reviewBy.AddTicks(1))
        );
        Assert.Empty(Warnings([Decide(proposal, Reviewer, false, Now)], [Reviewer], reviewBy));
    }

    [Fact]
    public void Concurrent_revision_and_invalid_thresholds_fail_closed()
    {
        Assert.All(Rules, r => Assert.InRange(r.DefaultValue, r.Minimum, r.Maximum));
        Assert.Equal(Rules.Count, Rules.Select(r => r.Key).Distinct().Count());
        foreach (var rule in Rules)
        {
            Assert.Throws<InvalidOperationException>(() =>
                Validate([], Input with { Key = rule.Key, Value = rule.Minimum - 1 }, Editor, Now)
            );
            Assert.Throws<InvalidOperationException>(() =>
                Validate([], Input with { Key = rule.Key, Value = rule.Maximum + 1 }, Editor, Now)
            );
        }
        // FIX-06.17 option C: every other key is BE configuration, even with an in-range value
        foreach (var rule in Rules.Where(r => !Editable.Contains(r.Key)))
        {
            var value = rule.DefaultValue == rule.Maximum ? rule.Minimum : rule.Maximum;
            Assert.Throws<InvalidOperationException>(() =>
                Validate([], Input with { Key = rule.Key, Value = value }, Editor, Now)
            );
        }
        var first = Validate([], Input with { Key = "history" }, Editor, Now);
        Assert.Throws<InvalidOperationException>(() => Validate([first], Input, Editor, Now));
        Assert.Throws<InvalidOperationException>(() =>
            Validate([first], Input with { Key = "history", Value = 70, Version = 1 }, Editor, Now)
        );
        Assert.Equal(60, Validate([first], Input with { Version = 1 }, Editor, Now).Input.Value);
    }

    private sealed class FixtureClock : TimeProvider
    {
        internal DateTimeOffset Current { get; set; } = Now;

        public override DateTimeOffset GetUtcNow() => Current;
    }

    [Fact]
    public void All_settings_reach_the_paired_reader_only_after_approval_and_effective_time()
    {
        var clock = new FixtureClock();
        var id = Guid.NewGuid();
        var source = new Caps.Common.Application.LocalFixturePolicy(id, clock);
        var consumer = new Caps.Common.Application.LocalFixturePolicy(id, clock);
        var journal = new LocalPrivacyJournal(
            PolicyHistory.File(Path.Combine(source.Folder, "policy-test.json")),
            [Editor],
            [Reviewer],
            clock,
            distribution: source
        );
        journal.RefreshDistribution();
        System.Text.Json.JsonElement Display(string key) =>
            System
                .Text.Json.JsonSerializer.SerializeToElement(journal.Snapshot(Editor))
                .GetProperty("Rules")
                .EnumerateArray()
                .Single(row => row.GetProperty("Rule").GetProperty("Key").GetString() == key);

        var version = 0;
        // official and evidence are fixed at the 10-year minimum: no proposal can change them
        foreach (var locked in Rules.Where(r => r.Minimum == r.Maximum))
        {
            Assert.Throws<InvalidOperationException>(() =>
                journal.Propose(
                    Editor,
                    new(
                        locked.Key,
                        locked.Minimum - 1,
                        version,
                        false,
                        clock.Current.AddDays(10),
                        "x"
                    ),
                    false
                )
            );
            Assert.Equal(
                ArchiveWindow.MinimumYears,
                consumer.Require(
                    locked.Key,
                    locked.DefaultValue,
                    locked.Minimum,
                    locked.Maximum,
                    clock.Current
                )
            );
        }
        foreach (var rule in Rules.Where(r => Editable.Contains(r.Key)))
        {
            var prior = clock.Current;
            var effective = prior.AddDays(10);
            var changed =
                rule.DefaultValue < rule.Maximum ? rule.DefaultValue + 1 : rule.DefaultValue - 1;
            var input = new Proposal(
                rule.Key,
                changed,
                version,
                false,
                effective,
                "Synthetic revision"
            );
            int Read(DateTimeOffset created) =>
                consumer.Require(rule.Key, rule.DefaultValue, rule.Minimum, rule.Maximum, created);
            journal.Propose(Editor, input, false);
            Assert.Equal(rule.DefaultValue, Read(effective));
            journal.Review(Reviewer, version, version + 1, true);
            clock.Current = effective.AddTicks(-1);
            Assert.Equal(rule.DefaultValue, Read(effective));
            Assert.Equal(0, Display(rule.Key).GetProperty("PublishedVersion").GetInt32());
            clock.Current = effective;
            Assert.Equal(rule.DefaultValue, Read(prior));
            Assert.Equal(changed, Read(effective));
            Assert.Equal(changed, journal.ReadSetting(rule.Key, effective));
            var display = Display(rule.Key);
            Assert.Equal(1, display.GetProperty("PublishedVersion").GetInt32());
            Assert.Equal(changed, display.GetProperty("Current").GetInt32());
            Assert.Equal(effective, display.GetProperty("EffectiveAt").GetDateTimeOffset());
            Assert.Equal(Editor, display.GetProperty("UpdatedBy").GetGuid());
            Assert.Equal(Reviewer, display.GetProperty("ApprovedBy").GetGuid());
            version += 2;
        }
        Assert.Equal(Editable.Length, consumer.RequireSnapshot().Length);
        Assert.Equal(
            Shown.Length,
            System
                .Text.Json.JsonSerializer.SerializeToElement(journal.Snapshot(Reviewer))
                .GetProperty("Rules")
                .GetArrayLength()
        );
        Assert.ThrowsAny<Exception>(() => journal.Snapshot(Guid.NewGuid()));
    }

    [Fact]
    public void Local_preview_does_not_save_and_review_survives_restart()
    {
        var file = Path.Combine(Path.GetTempPath(), $"caps-fixture-{Guid.NewGuid():N}.json");
        LocalPrivacyJournal Open() =>
            new(PolicyHistory.File(file), [Editor], [Reviewer], new FixtureClock());
        var proposal = Input with { Retroactive = true };
        Sample[] samples =
        [
            new("draft", 78, 1, 2, false, Now.AddDays(-85), Now.AddDays(-78)),
            new("draft", 65, 1, 1, true, Now.AddDays(-65), Now.AddDays(-65)),
            new("draft", 52, 2, 0, false, Now.AddDays(-52), Now.AddDays(-52)),
        ];
        var journal = Open();
        Assert.Throws<InvalidOperationException>(() =>
            journal.Propose(Editor, proposal, false, samples)
        );
        Assert.Equal(
            new Impact(2, 3, 3, 1, 1, 2),
            journal.Propose(Editor, proposal, true, samples)
        );
        Assert.False(File.Exists(file));
        Assert.Throws<InvalidOperationException>(() =>
            journal.Propose(Editor, proposal with { Reason = "Edited" }, false, samples)
        );
        Assert.Throws<InvalidOperationException>(() =>
            journal.Propose(Editor, proposal, false, samples[..2])
        );
        journal.Propose(Editor, proposal, false, samples);
        Assert.Empty(Open().Announcements());
        Assert.Equal("draft", Open().InventoryForReview(Reviewer, 0, 1));
        Assert.Throws<InvalidOperationException>(() =>
            Open().Review(Reviewer, 0, 0, true, samples)
        );
        Assert.Throws<InvalidOperationException>(() => Open().Review(Reviewer, 0, 1, true));
        Assert.Throws<InvalidOperationException>(() =>
            Open().Review(Reviewer, 0, 1, true, samples[..2])
        );
        Assert.Throws<InvalidOperationException>(() =>
            Open()
                .Review(
                    Reviewer,
                    0,
                    1,
                    true,
                    [samples[0] with { Held = true }, samples[1], samples[2]]
                )
        );
        Open().Review(Reviewer, 0, 1, true, samples);
        Assert.Equal(90, Open().ReadSetting("draft", Now));
        Assert.Equal(60, Assert.Single(Open().Announcements()).Value);
        Assert.Throws<InvalidOperationException>(() =>
            Open().Review(Reviewer, 0, 2, true, samples)
        );
    }

    [Fact]
    public void Expired_preview_requires_refresh_and_declined_changes_are_never_announced()
    {
        var clock = new FixtureClock();
        var journal = new LocalPrivacyJournal(
            PolicyHistory.File(Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString())),
            [Editor],
            [Reviewer],
            clock
        );
        var input = Input with { Retroactive = true };
        journal.Propose(Editor, input, true, []);
        clock.Current = Now.AddMinutes(15);
        Assert.Throws<InvalidOperationException>(() => journal.Propose(Editor, input, false, []));
        journal.Propose(Editor, input, true, []);
        journal.Propose(Editor, input, false, []);
        journal.Review(Reviewer, 0, 1, false);
        Assert.Empty(journal.Announcements());
        journal.Propose(Editor, Input with { Version = 2 }, false);
        journal.Review(Reviewer, 2, 3, true);
        Assert.False(Assert.Single(journal.Announcements()).Retroactive);
        clock.Current = input.EffectiveAt;
        Assert.Empty(journal.Announcements());
        Assert.Equal(90, journal.ReadSetting("draft", Now));
        Assert.Throws<InvalidOperationException>(() =>
            journal.Propose(
                Editor,
                input with
                {
                    Version = 4,
                    Key = "backup",
                    Value = 10,
                    EffectiveAt = clock.Current.AddDays(10),
                },
                true,
                []
            )
        );
    }

    [Fact]
    public void Retroactive_preview_compares_the_original_policy_of_each_record()
    {
        var original = Decide(Validate([], Input, Editor, Now), Reviewer, true, Now);
        var day = Now.AddDays(80);
        var change = Validate(
            [original],
            Input with
            {
                Value = 70,
                Version = 2,
                EffectiveAt = day.AddDays(8),
                Retroactive = true,
            },
            Editor,
            day
        );
        var impact = Preview(
            change,
            [
                new("draft", 75, 0, 1, false, Now, Now.AddDays(5)),
                new("draft", 70, 1, 2, false, Now.AddDays(10), Now.AddDays(10)),
            ],
            [original]
        );
        Assert.Equal(new Impact(2, 2, 3, 1, 0, 1), impact);
    }

    [Fact]
    public void Previously_read_journal_cannot_silently_revert_to_defaults()
    {
        var file = Path.Combine(Path.GetTempPath(), $"caps-fixture-{Guid.NewGuid():N}.json");
        var journal = new LocalPrivacyJournal(
            PolicyHistory.File(file),
            [Editor],
            [Reviewer],
            new FixtureClock()
        );
        journal.Propose(Editor, Input, false);
        journal.Review(Reviewer, 0, 1, true);
        var valid = File.ReadAllText(file);
        File.WriteAllText(file, "[]");
        Assert.Throws<InvalidDataException>(() => journal.ReadSetting("draft", Now));
        File.WriteAllText(file, valid);
        Assert.Equal(90, journal.ReadSetting("draft", Now));
    }

    [Fact]
    public void Retention_respects_multiple_purposes_and_calendar_boundaries()
    {
        Basis claim = new(Kind.OfficialDispute, Now.AddDays(-3), Now);
        Basis draft = new(Kind.Draft, Now, null);
        Assert.Equal(Now.AddYears(10), Evaluate([claim, draft], Now, true, false).RetainUntil);
        Assert.Equal(
            Status.NeedsEvidence,
            Evaluate([new(Kind.OfficialDispute, Now, null)], Now, true, false).Status
        );
        Assert.Equal(
            Now.AddYears(10),
            Evaluate(
                [new(Kind.OfficialAssessment, Now, null)],
                Now,
                true,
                false,
                (_, _) => 5
            ).RetainUntil
        );
        Assert.Equal(Status.OnHold, Evaluate([draft], Now.AddYears(1), true, true).Status);
        Assert.Equal(Status.NeedsEvidence, Evaluate([claim], Now, false, false).Status);
        Assert.Equal(
            Status.NeedsEvidence,
            Evaluate([new(Kind.DisputeEvidence, Now, null)], Now, true, false).Status
        );
        var accounting = new Basis(Kind.BillingAccounting, Now, null);
        Assert.Equal(Status.Retained, Evaluate([accounting], Now.AddYears(10), true, false).Status);
        Assert.Equal(
            Status.DueForReview,
            Evaluate([accounting], Now.AddYears(10).AddHours(12), true, false).Status
        );
        Assert.Equal(
            Now.AddHours(24),
            Evaluate([new(Kind.UnsubmittedIdentity, Now, null)], Now, true, false).RetainUntil
        );
        Assert.Equal(
            Status.DueForReview,
            Evaluate([new(Kind.Identity, Now, null)], Now, true, false).Status
        );
        Assert.Equal(
            Status.DueForReview,
            Evaluate([new(Kind.Checkout, Now, null)], Now, true, false).Status
        );
        var file = new Basis(Kind.TemporaryFile, Now, Now.AddMinutes(239));
        Assert.Equal(Status.DueForReview, Evaluate([file], Now.AddHours(4), true, false).Status);
        Assert.Equal(Status.NeedsEvidence, Evaluate([file], Now, true, false).Status);
    }

    [Fact]
    public void Deadlines_do_not_stack_and_only_one_extension_is_allowed()
    {
        var standard = PrivacyDeadlines.Start(Now, false, WorkCalendar.WeekendsOnly);
        Assert.Equal(Now.AddDays(4), standard.AcknowledgeBy);
        Assert.Equal(Now.AddDays(20), standard.CompleteBy);
        var external = PrivacyDeadlines.Start(Now, true, WorkCalendar.WeekendsOnly);
        Assert.Equal(Now.AddDays(30), external.CompleteBy);
        Assert.Throws<InvalidOperationException>(() => external.Extend(21, "Test"));
        var extended = external.Extend(20, "Test");
        Assert.Equal(Now.AddDays(50), extended.CompleteBy);
        Assert.Throws<InvalidOperationException>(() => extended.Extend(1, "Again"));
    }

    [Fact]
    public void Only_an_independent_confirmation_of_the_current_inventory_can_finish_erasure()
    {
        var copies = Enum.GetValues<DocumentErasure.ExternalLocation>()
            .Select(location => new DocumentErasure.ExternalCopy(
                location,
                Guid.NewGuid(),
                DocumentErasure.ExternalState.Confirmed
            ))
            .ToArray();
        var receipt = new DocumentErasure.ExternalReview(Reviewer, Now, copies, 2);
        var request = new DocumentErasure.Request(
            Guid.NewGuid(),
            Editor,
            Now,
            [new(Guid.NewGuid(), Guid.NewGuid(), DocumentErasure.CopyStatus.Confirmed)],
            []
        )
        {
            InventoryRevision = 2,
            ExternalReviews = [receipt],
        };
        Assert.True(request.IsFullyComplete);
        Assert.False((request with { InventoryRevision = 3 }).IsFullyComplete);
        bool Complete(DocumentErasure.ExternalReview review) =>
            (request with { ExternalReviews = [review] }).IsFullyComplete;
        Assert.False(Complete(receipt with { VerifiedRevision = null }));
        Assert.False(Complete(receipt with { ReviewerId = Editor }));
        Assert.False(Complete(receipt with { At = Now.AddMinutes(-1) }));
        Assert.False(Complete(receipt with { Copies = copies[..3] }));
        Assert.False(Complete(receipt with { Copies = [.. copies, copies[0]] }));
        foreach (
            var state in new[]
            {
                DocumentErasure.ExternalState.Pending,
                DocumentErasure.ExternalState.Retained,
                DocumentErasure.ExternalState.OutsideControl,
            }
        )
        {
            Assert.False(
                Complete(
                    receipt with
                    {
                        Copies = [.. copies[..3], copies[3] with { State = state }],
                    }
                )
            );
        }
    }

    [Fact]
    public async Task Missing_copy_confirmation_schedules_backoff_then_manual_review()
    {
        var request = new DocumentErasure.Request(
            Guid.NewGuid(),
            Editor,
            Now,
            [new(Guid.NewGuid(), Guid.NewGuid())],
            []
        );
        var attempts = 0;
        Task<DocumentErasure.Request> Retry(DateTimeOffset at) =>
            DocumentErasure.ProcessAsync(
                request,
                (_, _) =>
                {
                    attempts++;
                    return Task.FromResult(false);
                },
                (_, _) => Task.CompletedTask,
                default,
                at,
                Now.AddDays(1)
            );
        var now = Now;
        foreach (var minute in new[] { 1, 5, 15, 60, 360 })
        {
            request = await Retry(now);
            now = now.AddMinutes(minute);
            Assert.Equal(now, request.Copies[0].NextAttempt);
            Assert.Same(request, await Retry(now.AddSeconds(-1)));
        }
        request = await Retry(now);
        Assert.Equal(DocumentErasure.CopyStatus.ManualReview, request.Copies[0].Status);
        Assert.Same(request, await Retry(now.AddDays(1)));
        Assert.False(request.IsComplete);
        Assert.Equal(6, attempts);
    }
}
