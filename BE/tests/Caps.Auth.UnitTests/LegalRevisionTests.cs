using Caps.Auth.Domain.Users;
using Caps.Common.Domain;

namespace Caps.Auth.UnitTests;

public sealed class LegalRevisionTests
{
    [Fact]
    public void OnlyStartingANewDraftAfterPublicationAdvancesTheVersion()
    {
        var now = DateTimeOffset.UnixEpoch;
        var user = Guid.NewGuid();
        var text = new LegalText("Title", "Body", []);
        var copy = new LegalCopy(text, text);
        var draft = LegalRevision.Draft("terms", 1, user, copy, now);
        var first = draft.Publish(user, now, now.AddDays(8), false, null);
        var next = LegalRevision.Draft("terms", 1, user, copy, now, first);
        var edit = LegalRevision.Draft("terms", 1, user, copy, now, next);
        var second = edit.Publish(user, now, now.AddDays(9), false, first.EffectiveAt);
        Assert.Equal(1, first.Version);
        Assert.Equal(2, next.Version);
        Assert.Equal(2, edit.Version);
        Assert.Equal(2, second.Version);
        Assert.Equal(5, second.RevisionNumber);
        Assert.Equal(edit.Id, second.PreviousId);
        Assert.Equal(3, LegalRevision.Draft("terms", 1, user, copy, now, second).Version);
    }

    [Fact]
    public void RestrictionsRejectStaleActionsAndPermanentRevocationCannotBeUndone()
    {
        var now = DateTimeOffset.UnixEpoch;
        var user = Guid.NewGuid();
        var text = new LegalText("Title", "Body", []);
        var draft = LegalRevision.Draft("terms", 1, user, new LegalCopy(text, text), now);
        var due = now.AddDays(8);
        var row = draft.Publish(user, now, due, false, null);
        Assert.Throws<AppException>(() =>
            row.ChangeStatus(user, "pause", "test", now, false, null)
        );
        var pause = row.ChangeStatus(user, "pause", "test", due, false, null);
        Assert.Equal("paused", row.Status(due, false));
        Assert.Throws<AppException>(() =>
            row.ChangeStatus(user, "resume", "test", due, false, null)
        );
        var resume = row.ChangeStatus(user, "resume", "test", due, false, pause.Id);
        Assert.Equal("active", row.Status(due, false));
        var revoke = row.ChangeStatus(user, "revoke", "test", due, false, resume.Id);
        Assert.Throws<AppException>(() =>
            row.ChangeStatus(user, "resume", "test", due, false, revoke.Id)
        );
        Assert.Equal("revoked", row.Status(due, false));
    }

    [Fact]
    public void IndependentDraftMustPublishToAnApplicationSlot()
    {
        var now = DateTimeOffset.UnixEpoch;
        var author = Guid.NewGuid();
        var text = new LegalText("Title", "Body", []);
        var key = "draft-" + Guid.NewGuid();
        var draft = LegalRevision.Draft(key, 1, author, new LegalCopy(text, text), now);
        Assert.Throws<AppException>(() => draft.Publish(author, now, now.AddDays(8), false, null));
        Assert.Throws<AppException>(() =>
            draft.Publish(author, now, now.AddDays(8), false, null, destination: key)
        );
        var published = draft.Publish(
            author,
            now,
            now.AddDays(8),
            false,
            null,
            destination: "terms",
            destinationVersion: 3
        );
        Assert.Equal("terms", published.Kind);
        Assert.Equal(4, published.Version);
        Assert.Equal(draft.Id, published.PreviousId);
        Assert.Equal(key, draft.Kind);
    }

    [Fact]
    public void WordSourceSurvivesPublishAndSingleLanguageStaysDraft()
    {
        var now = DateTimeOffset.UnixEpoch;
        var user = Guid.NewGuid();
        var file = Guid.NewGuid();
        var text = new LegalText("Title", "Intro", []);
        var partialDraft = LegalRevision.Draft(
            "contract",
            1,
            user,
            new LegalCopy(text, new LegalText("", "", [])),
            now,
            viSource: file
        );
        Assert.Throws<AppException>(() =>
            partialDraft.Publish(user, now, now.AddDays(7), false, null)
        );
        var draft = LegalRevision.Draft(
            "contract",
            2,
            user,
            new LegalCopy(text, text),
            now,
            viSource: file
        );
        var published = draft.Publish(user, now, now.AddDays(7), false, null);
        Assert.Equal(file, published.SourceViId);
        Assert.Null(published.SourceEnId);
    }

    [Fact]
    public void AppendixPreservesOriginalAndLinksPublishedSource()
    {
        var now = DateTimeOffset.UnixEpoch;
        var user = Guid.NewGuid();
        var text = new LegalText("Title", "Intro", [new("Section", "Body")]);
        var copy = new LegalCopy(text, text);
        var draft = LegalRevision.Draft("contract", 1, user, copy, now);
        Assert.Throws<AppException>(() =>
            LegalRevision.Draft("contract", 2, user, copy, now, draft, "Reason", true)
        );
        var source = draft.Publish(user, now, now.AddDays(7), false, null);
        var appendix = LegalRevision.Draft("contract", 3, user, copy, now, source, "Reason", true);
        var published = appendix.Publish(
            user,
            now,
            now.AddDays(8),
            false,
            source.EffectiveAt,
            true,
            "Change"
        );
        Assert.Equal(source.Id, published.AppendixTo);
        Assert.Equal(appendix.Id, published.PreviousId);
        Assert.True(published.RequireAcceptance);
        Assert.Equal(source.Content, draft.Content);
        Assert.NotEqual(source.Content, published.Content);
    }

    [Theory]
    [InlineData(false, 7)]
    [InlineData(true, 20)]
    public void PublicationPreservesDraftAndEnforcesNotice(bool fee, int days)
    {
        var now = DateTimeOffset.UnixEpoch;
        var text = new LegalText("Title", "Intro", [new("Section", "Body")]);
        var draft = LegalRevision.Draft("terms", 1, Guid.NewGuid(), new(text, text), now);
        var date = now.AddDays(days);
        Assert.Throws<AppException>(() =>
            draft.Publish(Guid.NewGuid(), now, date.AddSeconds(-1), fee, null)
        );
        Assert.Throws<AppException>(() => draft.Publish(Guid.NewGuid(), now, date, fee, date));
        var published = draft.Publish(Guid.NewGuid(), now, date, fee, null);
        Assert.Equal(draft.Content, published.Content);
        Assert.Null(draft.PublishedAt);
        Assert.Equal(date, published.EffectiveAt);
        Assert.Throws<AppException>(() => published.Publish(Guid.NewGuid(), now, date, fee, null));
    }
}
