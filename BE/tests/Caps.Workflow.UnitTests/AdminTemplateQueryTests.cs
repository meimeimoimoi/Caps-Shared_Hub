using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Features.Templates;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class AdminTemplateQueryTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 6, 1, 0, 0, TimeSpan.Zero);
    private static readonly Guid Admin = Guid.NewGuid();
    private const string Fields = """[{"id":"taxYear","label":"Tax year","type":"year"}]""";

    // v1 published, then a v2 draft started a day later
    private static Template PublishedWithDraft()
    {
        var template = Template.Create("03/TNDN", "Tax return", null, Now);
        var v1 = TemplateVersion.SaveDraft(template, null, Fields, Admin, Now, 2026);
        v1.Publish(null);
        var v2 = TemplateVersion.SaveDraft(template, v1, Fields, Admin, Now.AddDays(1));
        template.Versions.Add(v1);
        template.Versions.Add(v2);
        return template;
    }

    [Fact]
    public async Task The_list_shows_the_open_draft_and_the_version_users_see()
    {
        var handler = new ListAdminTemplatesHandler(new FakeTemplates(PublishedWithDraft()));

        var item = Assert.Single(await handler.HandleAsync(new(), CancellationToken.None));

        Assert.Equal(2, item.LatestVersionNo);
        Assert.Equal(TemplateVersionStatus.Draft, item.LatestStatus);
        Assert.Equal(1, item.PublishedVersionNo);
        Assert.Equal(Now.AddDays(1), item.UpdatedAt);
    }

    [Fact]
    public async Task Approved_versions_list_newest_decision_first_without_drafts()
    {
        var template = PublishedWithDraft();
        var handler = new ListApprovedTemplatesHandler(new FakeTemplates(template));

        var draftOpen = await handler.HandleAsync(new(), default);
        template.Versions.Last().Publish(template.Versions.First());
        var bothApproved = await handler.HandleAsync(new(), default);

        Assert.Equal(1, Assert.Single(draftOpen).VersionNo);
        Assert.Equal(
            [(2, TemplateVersionStatus.Published), (1, TemplateVersionStatus.Deprecated)],
            bothApproved.Select(x => (x.VersionNo, x.Status))
        );
    }

    [Fact]
    public async Task A_paused_template_is_still_a_document_type_with_no_open_year_but_an_unpublished_one_is_not()
    {
        var suspended = PublishedWithDraft();
        suspended.SetActive(false);
        var unpublished = Template.Create("NEW", "New", null, Now);
        unpublished.Versions.Add(
            TemplateVersion.SaveDraft(unpublished, null, Fields, Admin, Now, 2026)
        );
        var handler = new ListTemplatesHandler(
            new FakeTemplates(suspended, unpublished),
            new RequestReviewTests.FakeChecklists(null)
        );

        var item = Assert.Single(await handler.HandleAsync(new(IncludeSuspended: true), default));

        Assert.Equal(("03/TNDN", 1), (item.Code, item.VersionNo));
        Assert.Empty(item.OpenTaxYears!);
    }

    [Fact]
    public async Task The_detail_lists_versions_newest_first_with_their_fields()
    {
        var template = PublishedWithDraft();
        var handler = new GetAdminTemplateHandler(new FakeTemplates(template));

        var detail = await handler.HandleAsync(new(template.Id), CancellationToken.None);

        Assert.Equal(new[] { 2, 1 }, detail.Versions.Select(v => v.VersionNo).ToArray());
        Assert.Equal(TemplateVersionStatus.Published, detail.Versions[1].Status);
        Assert.Equal("taxYear", detail.Versions[0].FieldSchema[0].GetProperty("id").GetString());
    }

    [Fact]
    public async Task An_unknown_template_is_not_found()
    {
        var handler = new GetAdminTemplateHandler(new FakeTemplates(PublishedWithDraft()));

        var e = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(Guid.NewGuid()), CancellationToken.None)
        );

        Assert.Equal("TEMPLATE_NOT_FOUND", e.Code);
    }

    internal sealed class FakeTemplates(params Template[] all) : ITemplateRepository
    {
        public Task<IReadOnlyList<Template>> ListWithVersionsAsync(CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<Template>>(all);

        public Task LockAsync(Guid id, CancellationToken ct) => Task.CompletedTask;

        public Task<Template?> FindWithVersionsAsync(Guid templateId, CancellationToken ct) =>
            Task.FromResult(all.FirstOrDefault(x => x.Id == templateId));

        public Task<IReadOnlyList<TemplateVersion>> ListPublishedAsync(CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<TemplateVersion?> FindPublishedAsync(Guid templateId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<Template?> FindByCodeAsync(string code, CancellationToken ct) =>
            Task.FromResult(all.FirstOrDefault(x => x.Code == code));

        public Task<TemplateVersion?> FindLatestVersionAsync(
            Guid templateId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<TemplateVersion?> FindPublishedVersionAsync(
            Guid templateId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<TemplateVersion?> FindReleasedVersionAsync(
            Guid versionId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public void Add(Template newTemplate) => throw new NotSupportedException();

        public void Add(TemplateVersion version) => throw new NotSupportedException();
    }
}
