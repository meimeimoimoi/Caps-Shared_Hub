using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.UnitTests;

// Agreed on 2026-12-18: at most 3 fields, the last one stays, adding or replacing needs C1 and C4 to pass
public sealed class FieldChangeTests
{
    private const string Cit = ApplicationRules.RequiredFieldCode;
    private static readonly DateTimeOffset Now = new(2026, 12, 18, 8, 0, 0, TimeSpan.Zero);
    private static readonly TimeSpan Wait = TimeSpan.FromDays(90);
    private static readonly string[] Approved = ["HUMAN_VERIFICATION"];

    private readonly ExpertProfile _profile = ExpertProfile.Create(Guid.NewGuid(), "expert", Now);
    private readonly List<FieldChangeRequest> _requests = [];

    public FieldChangeTests() => _profile.ApplyFieldChange(Cit, null, Now);

    private static ExcuseFile File(string hash) =>
        ExcuseFile.Create(Guid.NewGuid(), "cert.pdf", "application/pdf", 10, "field-changes", hash);

    private FieldChangeRequest Open(
        string field,
        string? replaces = null,
        string hash = "A",
        DateTimeOffset? at = null
    )
    {
        var request = FieldChangeRequest.Open(
            _profile,
            field,
            replaces,
            "Ten years in this field",
            [File(hash)],
            Approved,
            _requests,
            at ?? Now
        );
        _requests.Add(request);
        return request;
    }

    private static void Decide(
        FieldChangeRequest request,
        string c1,
        string c4,
        DateTimeOffset? at = null
    ) =>
        request.Decide(
            Guid.NewGuid(),
            [new("C1", c1, "note", []), new("C4", c4, "note", [])],
            request.SubmittedAt,
            true,
            2,
            Wait,
            at ?? Now
        );

    private void Remove(string field) => _profile.RemoveField(field, Approved, _requests, Now);

    [Fact]
    public void A_field_shows_only_after_both_competencies_pass()
    {
        var request = Open("AUDIT");
        Assert.Equal([Cit], _profile.Fields);

        Decide(request, "PASS", "PASS");

        Assert.Equal(FieldChangeStatus.Approved, request.Status);
        Assert.Equal([Cit, "AUDIT"], _profile.Fields);
        Assert.Equal("FIELD_CHANGE_LOCKED", Errors.CodeOf(() => Decide(request, "FAIL", "PASS")));
    }

    [Fact]
    public void Pending_additions_count_toward_the_limit_but_a_replacement_does_not()
    {
        Decide(Open("AUDIT"), "PASS", "PASS");
        Open("TAX_FINALIZATION");
        Assert.Equal("FIELD_LIMIT", Errors.CodeOf(() => Open("CORPORATE_ACCOUNTING")));

        var swap = Open("CORPORATE_ACCOUNTING", "AUDIT");
        Assert.Equal("FIELD_CHANGE_PENDING", Errors.CodeOf(() => Remove("AUDIT")));
        Assert.Equal("FIELD_CHANGE_PENDING", Errors.CodeOf(() => Open("TAX_ADVISORY", "AUDIT")));
        Decide(swap, "PASS", "PASS");
        Assert.Equal([Cit, "CORPORATE_ACCOUNTING"], _profile.Fields);
    }

    [Fact]
    public void A_request_is_refused_for_a_held_pending_or_locked_field_or_without_evidence()
    {
        Open("AUDIT");
        Assert.Equal("FIELD_ALREADY_HELD", Errors.CodeOf(() => Open(Cit)));
        Assert.Equal("FIELD_CHANGE_PENDING", Errors.CodeOf(() => Open("AUDIT")));
        Assert.Equal("FIELD_IN_USE", Errors.CodeOf(() => Open("TAX_FINALIZATION", Cit)));
        Assert.Equal("INVALID_FIELD", Errors.CodeOf(() => Open("COOKING")));
        Assert.Equal(
            "EVIDENCE_REQUIRED",
            Errors.CodeOf(() =>
                FieldChangeRequest.Open(
                    _profile,
                    "TAX_FINALIZATION",
                    null,
                    "x",
                    [],
                    Approved,
                    _requests,
                    Now
                )
            )
        );
        Assert.Equal(
            "FIELD_CHANGE_NOT_ALLOWED",
            Errors.CodeOf(() =>
                FieldChangeRequest.Open(
                    _profile,
                    "TAX_FINALIZATION",
                    null,
                    "x",
                    [File("A")],
                    [],
                    [],
                    Now
                )
            )
        );
    }

    [Fact]
    public void Only_a_spare_field_can_be_removed()
    {
        Assert.Equal("FIELD_LAST", Errors.CodeOf(() => Remove(Cit)));
        Decide(Open("AUDIT"), "PASS", "PASS");
        Assert.Equal("FIELD_IN_USE", Errors.CodeOf(() => Remove(Cit)));
        Remove("AUDIT");
        Assert.Equal([Cit], _profile.Fields);
    }

    [Fact]
    public void After_a_rejection_the_expert_waits_and_brings_new_evidence()
    {
        var rejected = Open("AUDIT");
        Decide(rejected, "PASS", "FAIL");
        Assert.Equal(
            (FieldChangeStatus.Rejected, Now + Wait),
            (rejected.Status, rejected.EarliestReapplyAt)
        );
        Assert.Equal([Cit], _profile.Fields);

        Assert.Equal(
            "REAPPLY_TOO_EARLY",
            Errors.CodeOf(() => Open("AUDIT", hash: "B", at: Now.AddDays(89)))
        );
        Assert.Equal("NEW_EVIDENCE_REQUIRED", Errors.CodeOf(() => Open("AUDIT", at: Now + Wait)));
        Open("AUDIT", hash: "B", at: Now + Wait);
    }

    [Fact]
    public void More_information_can_be_asked_for_twice()
    {
        var request = Open("AUDIT");
        for (var round = 0; round < 2; round++)
        {
            Decide(request, "NEED_MORE_INFORMATION", "PASS");
            Assert.Equal("SUPPLEMENT_EMPTY", Errors.CodeOf(() => request.Supplement(" ", [], Now)));
            request.Supplement("More detail", [File("B")], Now);
        }
        Assert.Equal(
            "INFORMATION_REQUEST_LIMIT",
            Errors.CodeOf(() => Decide(request, "NEED_MORE_INFORMATION", "PASS"))
        );
        Decide(request, "PASS", "PASS");
        Assert.Contains("AUDIT", _profile.Fields);
    }

    [Fact]
    public void A_cancelled_request_can_be_sent_again_at_once()
    {
        var request = Open("AUDIT");
        request.Cancel(Now);
        Assert.Equal("FIELD_CHANGE_LOCKED", Errors.CodeOf(() => request.Cancel(Now)));
        Open("AUDIT");
    }

    // Cancelling right before a FAIL and sending again must not buy two more rounds or hide what was asked
    [Fact]
    public void Cancelling_and_sending_again_keeps_the_rounds_already_used()
    {
        var first = Open("AUDIT");
        for (var round = 0; round < 2; round++)
        {
            Decide(first, "PASS", "NEED_MORE_INFORMATION");
            first.Supplement("More detail", [], Now);
        }
        first.Cancel(Now);

        var second = Open("AUDIT", at: Now.AddMinutes(1));
        Assert.Equal(["PASS", "NEED_MORE_INFORMATION"], second.Results.Select(x => x.Result));
        Assert.Equal(
            "INFORMATION_REQUEST_LIMIT",
            Errors.CodeOf(() => Decide(second, "PASS", "NEED_MORE_INFORMATION"))
        );
        Decide(second, "PASS", "PASS");

        // Approved, then given up: asking for it again is a fresh start
        Remove("AUDIT");
        Assert.Equal(0, Open("AUDIT", at: Now.AddMinutes(2)).InformationRounds);
    }

    [Fact]
    public void A_file_turned_down_in_any_earlier_rejection_is_not_new_evidence()
    {
        Decide(Open("AUDIT", hash: "A"), "FAIL", "PASS");
        Decide(Open("AUDIT", hash: "B", at: Now + Wait), "FAIL", "PASS", Now + Wait);
        Assert.Equal(
            "NEW_EVIDENCE_REQUIRED",
            Errors.CodeOf(() => Open("AUDIT", hash: "A", at: Now + Wait + Wait))
        );
    }

    [Fact]
    public void A_supplement_of_files_already_sent_is_not_a_supplement()
    {
        var request = Open("AUDIT", hash: "A");
        Decide(request, "PASS", "NEED_MORE_INFORMATION");
        Assert.Equal(
            "NEW_EVIDENCE_REQUIRED",
            Errors.CodeOf(() => request.Supplement(null, [File("A")], Now))
        );
        request.Supplement("The stamp is on page 2", [File("A")], Now);
    }

    [Fact]
    public void A_decision_needs_another_person_both_criteria_and_notes()
    {
        var request = Open("AUDIT");
        string Try(Guid reviewer, params CompetencyResult[] results) =>
            Errors.CodeOf(() =>
                request.Decide(reviewer, results, request.SubmittedAt, true, 2, Wait, Now)
            );
        CompetencyResult c1 = new("C1", "PASS", "ok", []);
        CompetencyResult c4 = new("C4", "PASS", "ok", []);

        Assert.Equal("SELF_REVIEW_NOT_ALLOWED", Try(_profile.UserId, c1, c4));
        Assert.Equal("FIELD_CHANGE_CRITERIA_INVALID", Try(Guid.NewGuid(), c1));
        Assert.Equal("FIELD_CHANGE_CRITERIA_INVALID", Try(Guid.NewGuid(), c1, c1));
        Assert.Equal("COMPETENCY_NOTE_REQUIRED", Try(Guid.NewGuid(), c1, c4 with { Note = " " }));
        Assert.Equal(
            "INVALID_COMPETENCY_RESULT",
            Try(Guid.NewGuid(), c1, c4 with { Result = "X" })
        );
    }

    [Fact]
    public void A_decision_needs_an_active_expert_and_the_latest_supplement()
    {
        var request = Open("AUDIT");
        string Try(DateTimeOffset seen, bool active) =>
            Errors.CodeOf(() => request.Decide(Guid.NewGuid(), [], seen, active, 2, Wait, Now));
        Assert.Equal("FIELD_CHANGE_ON_HOLD", Try(Now, false));
        Decide(request, "PASS", "NEED_MORE_INFORMATION");
        request.Supplement("More detail", [], Now.AddHours(1));
        Assert.Equal("FIELD_CHANGE_UPDATED", Try(Now, true));
    }

    // Applications sent before the rule could carry any field; approval must not publish them unreviewed
    [Fact]
    public void Final_approval_publishes_only_reviewed_fields()
    {
        Decide(Open("AUDIT"), "PASS", "PASS");
        _profile.ApplyFieldChange("TAX_ADVISORY", null, Now);
        _profile.KeepReviewedFields(Approved, _requests);
        Assert.Equal([Cit, "AUDIT"], _profile.Fields);
    }

    [Fact]
    public void Registration_takes_only_the_field_the_service_needs()
    {
        Assert.Equal([Cit], ApplicationRules.NormalizeRegistrationFields([Cit]));
        Assert.Empty(ApplicationRules.NormalizeRegistrationFields(null));
        Assert.Equal(
            "FIELD_NOT_IN_REGISTRATION",
            Errors.CodeOf(() => ApplicationRules.NormalizeRegistrationFields([Cit, "AUDIT"]))
        );
    }
}
