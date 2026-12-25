using System.Reflection;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Templates;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class TemplateFileFlowTests
{
    [Theory]
    [InlineData("upload")]
    [InlineData("publish")]
    [InlineData("activate")]
    [InlineData("public")]
    [InlineData("admin")]
    public async Task Rejection_does_not_write_publish_or_deliver(string flow)
    {
        var store = new TemplateFlowStore();
        if (flow == "public")
            store.Latest.Publish(null);
        store.Template.SetActive(false);
        var key = store.Latest.FileKey;
        var status = store.Latest.Status;
        var inspector = new RecordingTemplateInspector { Reject = true };
        var error = await Assert.ThrowsAsync<AppException>(() => Run(flow, store, inspector));
        Assert.Equal("WORKFLOW_TEMPLATE_UNSAFE", error.Code);
        Assert.Equal(key, store.Latest.FileKey);
        // A refused approval leaves the submission waiting, never released
        Assert.Equal(
            flow switch
            {
                "publish" => TemplateVersionStatus.PendingApproval,
                "activate" => TemplateVersionStatus.Published,
                _ => status,
            },
            store.Latest.Status
        );
        Assert.False(store.Template.IsActive);
        Assert.Equal(0, store.Saves);
        Assert.Equal(0, store.Puts);
        Assert.Empty(store.Deleted);
        Assert.Equal(1, inspector.Calls);
    }

    [Theory]
    [InlineData("upload")]
    [InlineData("publish")]
    [InlineData("activate")]
    [InlineData("public")]
    [InlineData("admin")]
    public async Task Unavailable_inspection_never_opens_a_bypass(string flow)
    {
        var store = new TemplateFlowStore();
        if (flow == "public")
            store.Latest.Publish(null);
        var inspector = new RecordingTemplateInspector { Unavailable = true };
        var error = await Assert.ThrowsAsync<AppException>(() => Run(flow, store, inspector));
        Assert.Equal("WORKFLOW_EXPORT_UNAVAILABLE", error.Code);
        Assert.Equal(0, store.Puts);
        Assert.Equal(0, store.Saves);
    }

    [Fact]
    public async Task Upload_stores_exact_inspected_snapshot_not_later_mutated_input()
    {
        var store = new TemplateFlowStore();
        var original = DocumentExportTests.CreateSampleTemplateDocx();
        var expected = original.ToArray();
        var previous = store.Latest.FileKey!;
        var inspector = new RecordingTemplateInspector
        {
            AfterRead = () => original.AsSpan().Clear(),
        };
        Configured(store);
        await new UploadTemplateFileHandler(store, store, store, inspector).HandleAsync(
            new(store.Template.Id, original, Guid.Empty, store.Latest.Revision),
            default
        );
        Assert.NotEqual(previous, store.Latest.FileKey);
        Assert.Equal(expected, store.Files[store.Latest.FileKey!]);
        Assert.Equal(expected, inspector.LastContent);
        Assert.Equal(1, store.Puts);
        Assert.Equal(1, store.Saves);
        Assert.Equal(new[] { previous }, store.Deleted);
    }

    [Theory]
    [InlineData("public", false)]
    [InlineData("public", true)]
    [InlineData("admin", false)]
    public async Task Download_returns_same_bytes_inspected_with_only_one_storage_read(
        string flow,
        bool deprecated
    )
    {
        var store = new TemplateFlowStore();
        var version = store.Latest;
        if (flow == "public")
            version.Publish(null);
        if (deprecated)
            store.AddVersion().Publish(version);
        var key = version.FileKey!;
        var expected = store.Files[key].ToArray();
        var inspector = new RecordingTemplateInspector
        {
            AfterRead = () => store.Files[key] = "DUMMY_REPLACED_BYTES"u8.ToArray(),
        };
        var file =
            flow == "public"
                ? await new OpenTemplateFileHandler(store, store, inspector).HandleAsync(
                    new(version.Id),
                    default
                )
                : await new OpenAdminTemplateFileHandler(store, store, inspector).HandleAsync(
                    new(store.Template.Id, version.Id),
                    default
                );
        await using var content = file.Content;
        await using var copy = new MemoryStream();
        await content.CopyToAsync(copy);
        Assert.Equal(expected, copy.ToArray());
        Assert.Equal(expected, inspector.LastContent);
        Assert.Equal(1, store.Opens);
        Assert.Equal($"template-v{version.VersionNo}.docx", file.FileName);
        Assert.Equal(0, store.Puts);
        Assert.Equal(0, store.Saves);
    }

    [Theory]
    [InlineData("publish")]
    [InlineData("activate")]
    [InlineData("reactivate")]
    public async Task Earlier_schema_with_private_ai_source_cannot_be_released(string flow)
    {
        var store = new TemplateFlowStore();
        var original = store.Latest;
        if (flow != "activate")
            original.Publish(null);
        if (flow == "publish")
            store.AddVersion();
        store.Template.SetActive(false);

        // Materialize an older schema that was accepted before field-level source validation.
        typeof(TemplateVersion)
            .GetProperty(nameof(TemplateVersion.FieldSchema))!
            .SetValue(
                store.Latest,
                """[{"id":"payer","type":"text"},{"id":"note","fillMode":"ai_narrative","sourceFields":["payer"]}]"""
            );
        var error = await Assert.ThrowsAsync<AppException>(() =>
            Run(flow == "reactivate" ? "activate" : flow, store, new RecordingTemplateInspector())
        );
        Assert.Contains("FIELD_SCHEMA_INVALID", error.Code);
        Assert.False(store.Template.IsActive);
        Assert.Equal(0, store.Saves);
        if (flow != "activate")
            Assert.Equal(TemplateVersionStatus.Published, original.Status);
        if (flow != "reactivate")
            Assert.NotEqual(TemplateVersionStatus.Published, store.Latest.Status);
    }

    [Fact]
    public async Task Reviewed_word_schema_preserves_only_the_approved_amount_reference()
    {
        var store = new TemplateFlowStore(withFile: false);
        var inspector = new RecordingTemplateInspector();
        const string schema = """
            [{"id":"payer","type":"text"},{"id":"cost","type":"money"},
             {"id":"note","fillMode":"ai_narrative","sourceFields":["cost"]}]
            """;
        await new SaveTemplateDraftHandler(store, store, TimeProvider.System).HandleAsync(
            new(
                Guid.NewGuid(),
                store.Template.Code,
                store.Template.Name,
                null,
                schema,
                2026,
                ExpectedRevision: store.Latest.Revision,
                ExpertFields: ["CORPORATE_INCOME_TAX"],
                RequiresChecklist: false
            ),
            default
        );
        await Run("upload", store, inspector);
        var query = new GetTemplateSchemaHandler(store);
        await Assert.ThrowsAsync<AppException>(() =>
            query.HandleAsync(new(store.Template.Id), default)
        );
        await Run("publish", store, inspector);
        var visible = await query.HandleAsync(new(store.Template.Id), default);
        Assert.True(visible.HasFile);
        Assert.Equal(store.Latest.Id.ToString(), visible.TemplateVersionId);
        var note = visible.FieldSchema[2];
        Assert.Equal(
            "cost",
            Assert.Single(note.GetProperty("sourceFields").EnumerateArray()).GetString()
        );
        await Run("public", store, inspector);
        Assert.Equal(3, inspector.Calls);
    }

    [Fact]
    public async Task Publish_checks_before_retiring_previous_version()
    {
        var store = new TemplateFlowStore();
        var old = store.Latest;
        old.Publish(null);
        var draft = store.AddVersion();
        var inspector = new RecordingTemplateInspector { Reject = true };
        await Assert.ThrowsAsync<AppException>(() => Run("publish", store, inspector));
        Assert.Equal(TemplateVersionStatus.Published, old.Status);
        Assert.Equal(TemplateVersionStatus.PendingApproval, draft.Status);
        inspector.Reject = false;
        await Run("publish", store, inspector);
        Assert.Equal(TemplateVersionStatus.Deprecated, old.Status);
        Assert.Equal(TemplateVersionStatus.Published, draft.Status);
        Assert.Equal(1, store.Saves);
    }

    [Fact]
    public async Task Activate_checks_the_published_file_not_the_newer_draft()
    {
        var store = new TemplateFlowStore();
        var published = store.Latest;
        published.Publish(null);
        var expectedKey = published.FileKey!;
        var draft = store.AddVersion();
        store.Files[draft.FileKey!] = "DUMMY_UNCHECKED_DRAFT"u8.ToArray();
        store.Template.SetActive(false);
        var inspector = new RecordingTemplateInspector();
        await new SetTemplateActiveHandler(
            store,
            store,
            store,
            inspector,
            store,
            TimeProvider.System
        ).HandleAsync(new(store.Template.Id, true), default);
        Assert.Equal(new[] { expectedKey }, store.OpenedKeys);
        Assert.Equal(store.Files[expectedKey], inspector.LastContent);
        Assert.Equal(TemplateVersionStatus.Draft, draft.Status);
        Assert.True(store.Template.IsActive);
        Assert.Equal([true], store.ActiveChanges);
    }

    [Fact]
    public async Task Deactivation_still_works_when_inspection_is_unavailable()
    {
        var store = new TemplateFlowStore();
        var inspector = new RecordingTemplateInspector { Unavailable = true };
        store.Latest.Publish(null);
        await new SetTemplateActiveHandler(
            store,
            store,
            store,
            inspector,
            store,
            TimeProvider.System
        ).HandleAsync(new(store.Template.Id, false), default);
        Assert.False(store.Template.IsActive);
        Assert.Equal(0, inspector.Calls);
        Assert.Equal(0, store.Opens);
        Assert.Equal(1, store.Saves);
        Assert.Equal([false], store.ActiveChanges);
    }

    [Fact]
    public async Task A_template_without_a_word_layout_is_not_released_or_bookable()
    {
        var store = new TemplateFlowStore(withFile: false);
        var error = await Assert.ThrowsAsync<AppException>(() =>
            Run("publish", store, new RecordingTemplateInspector())
        );
        Assert.Equal("TEMPLATE_FILE_NOT_FOUND", error.Code);
        Assert.Equal(TemplateVersionStatus.Draft, store.Latest.Status);

        // A version approved before the layout became required keeps its row but opens no year
        store.Latest.Publish(null);
        Assert.Equal([2026], store.Template.OpenTaxYears([]));
        typeof(TemplateVersion).GetProperty("FileKey")!.SetValue(store.Latest, null);
        Assert.Empty(store.Template.OpenTaxYears([]));
    }

    [Theory]
    [InlineData("public")]
    [InlineData("admin")]
    [InlineData("publish")]
    [InlineData("activate")]
    public async Task Missing_stored_file_fails_closed(string flow)
    {
        var store = new TemplateFlowStore();
        if (flow == "public")
            store.Latest.Publish(null);
        store.Files.Clear();
        var error = await Assert.ThrowsAsync<AppException>(() =>
            Run(flow, store, new RecordingTemplateInspector())
        );
        Assert.Equal("WORKFLOW_EXPORT_UNAVAILABLE", error.Code);
        Assert.Equal(0, store.Saves);
    }

    [Fact]
    public async Task Public_draft_and_wrong_admin_template_are_rejected_before_inspection()
    {
        var store = new TemplateFlowStore();
        var inspector = new RecordingTemplateInspector();
        await Assert.ThrowsAsync<AppException>(() =>
            new OpenTemplateFileHandler(store, store, inspector).HandleAsync(
                new(store.Latest.Id),
                default
            )
        );
        await Assert.ThrowsAsync<AppException>(() =>
            new OpenAdminTemplateFileHandler(store, store, inspector).HandleAsync(
                new(Guid.NewGuid(), store.Latest.Id),
                default
            )
        );
        Assert.Equal(0, inspector.Calls);
        Assert.Equal(0, store.Opens);
    }

    /// <summary>A draft needs its fields and checklist choice before a file or a submission.</summary>
    internal static void Configured(TemplateFlowStore store)
    {
        if (store.Latest is { Proposal: null, Status: TemplateVersionStatus.Draft } draft)
        {
            draft.Configure(
                store.Template.Name,
                null,
                ["CORPORATE_INCOME_TAX"],
                false,
                null,
                Guid.Empty,
                DateTimeOffset.UnixEpoch
            );
        }
    }

    internal static async Task Run(
        string flow,
        TemplateFlowStore store,
        ITemplateFileInspector inspector,
        CancellationToken ct = default
    )
    {
        switch (flow)
        {
            case "upload":
                Configured(store);
                await new UploadTemplateFileHandler(store, store, store, inspector).HandleAsync(
                    new(
                        store.Template.Id,
                        DocumentExportTests.CreateSampleTemplateDocx(),
                        Guid.Empty,
                        store.Latest.Revision
                    ),
                    ct
                );
                break;
            case "publish":
                // Releasing is now a knowledge admin's submission approved by a system admin
                if (store.Latest.Status == TemplateVersionStatus.Draft)
                {
                    Configured(store);
                    store.Latest.Submit(
                        Guid.Empty,
                        store.Latest.Revision,
                        DateTimeOffset.UnixEpoch
                    );
                }
                await new DecideTemplateHandler(
                    store,
                    new RequestReviewTests.FakeChecklists(null),
                    store,
                    store,
                    TimeProvider.System,
                    store,
                    inspector
                ).HandleAsync(
                    new(Guid.NewGuid(), store.Template.Id, store.Latest.Revision, "APPROVE", null),
                    ct
                );
                break;
            case "activate":
                // Only an approved version can be shown again; activation never releases a draft
                if (store.Latest.Status == TemplateVersionStatus.Draft)
                    store.Latest.Publish(null);
                await new SetTemplateActiveHandler(
                    store,
                    store,
                    store,
                    inspector,
                    store,
                    TimeProvider.System
                ).HandleAsync(new(store.Template.Id, true), ct);
                break;
            case "public":
                var file = await new OpenTemplateFileHandler(store, store, inspector).HandleAsync(
                    new(store.Latest.Id),
                    ct
                );
                await file.Content.DisposeAsync();
                break;
            case "admin":
                var adminFile = await new OpenAdminTemplateFileHandler(
                    store,
                    store,
                    inspector
                ).HandleAsync(new(store.Template.Id, store.Latest.Id), ct);
                await adminFile.Content.DisposeAsync();
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(flow));
        }
    }
}

internal sealed class RecordingTemplateInspector : ITemplateFileInspector
{
    public bool Reject { get; set; }
    public bool Unavailable { get; set; }
    public int Calls { get; private set; }
    public byte[]? LastContent { get; private set; }
    public Action? AfterRead { get; set; }

    public async Task<byte[]> InspectAsync(
        Func<CancellationToken, Task<byte[]>> readContent,
        CancellationToken ct
    )
    {
        Calls++;
        ct.ThrowIfCancellationRequested();
        if (Unavailable)
            throw Caps.Workflow.Domain.Exceptions.WorkflowErrors.DocumentExportUnavailable();
        var content = (await readContent(ct)).ToArray();
        if (Reject)
            throw Caps.Workflow.Domain.Exceptions.WorkflowErrors.TemplatePackageUnsafe();
        LastContent = content.ToArray();
        AfterRead?.Invoke();
        return content;
    }
}

internal sealed class TemplateFlowStore
    : ITemplateRepository,
        IObjectStorage,
        IUnitOfWork,
        ITransaction,
        ITemplateApprovalEvents
{
    private static readonly DateTimeOffset Now = DateTimeOffset.UnixEpoch;
    public Template Template { get; } = Template.Create("DUMMY", "Dummy template", null, Now);
    public TemplateVersion Latest => Template.Versions.MaxBy(v => v.VersionNo)!;
    public Dictionary<string, byte[]> Files { get; } = [];
    public List<string> Deleted { get; } = [];
    public List<string> OpenedKeys { get; } = [];
    public int Opens => OpenedKeys.Count;
    public int Puts { get; private set; }
    public int Saves { get; private set; }

    public TemplateFlowStore(bool withFile = true)
    {
        AddVersion(withFile);
    }

    public TemplateVersion AddVersion(bool withFile = true)
    {
        var previous = Template.Versions.MaxBy(v => v.VersionNo);
        var version = TemplateVersion.SaveDraft(
            Template,
            previous,
            """[{"id":"dummy","type":"text"}]""",
            Guid.Empty,
            Now,
            2026
        );
        // Reproduce the navigation that EF materialization supplies, without a real database.
        typeof(TemplateVersion)
            .GetField("<Template>k__BackingField", BindingFlags.Instance | BindingFlags.NonPublic)!
            .SetValue(version, Template);
        Template.Versions.Add(version);
        if (withFile)
        {
            var bytes = DocumentExportTests.CreateSampleTemplateDocx();
            version.AttachFile(bytes);
            Files[version.FileKey!] = bytes;
        }
        return version;
    }

    public Task SaveChangesAsync(CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        Saves++;
        return Task.CompletedTask;
    }

    public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
        Task.FromResult<ITransaction>(this);

    public Task CommitAsync(CancellationToken ct) => Task.CompletedTask;

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    public Task LockAsync(Guid id, CancellationToken ct) => Task.CompletedTask;

    public void Record(TemplateVersion version, Guid actor, DateTimeOffset now) { }

    public List<bool> ActiveChanges { get; } = [];

    public void ActiveChanged(TemplateVersion published, DateTimeOffset now) =>
        ActiveChanges.Add(published.Template.IsActive);

    public Task PutAsync(string key, byte[] content, string contentType, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        Puts++;
        Files[key] = content.ToArray();
        return Task.CompletedTask;
    }

    public Task DeleteQuietlyAsync(string key)
    {
        Deleted.Add(key);
        Files.Remove(key);
        return Task.CompletedTask;
    }

    public Task<Stream> OpenAsync(string key, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        OpenedKeys.Add(key);
        return Task.FromResult<Stream>(new MemoryStream(Files[key], writable: false));
    }

    public Task<TemplateVersion?> FindLatestVersionAsync(Guid templateId, CancellationToken ct) =>
        Task.FromResult(templateId == Template.Id ? Latest : null);

    public Task<TemplateVersion?> FindPublishedVersionAsync(
        Guid templateId,
        CancellationToken ct
    ) =>
        Task.FromResult(
            templateId == Template.Id
                ? Template.Versions.SingleOrDefault(v =>
                    v.Status == TemplateVersionStatus.Published
                )
                : null
        );

    public Task<TemplateVersion?> FindReleasedVersionAsync(Guid versionId, CancellationToken ct) =>
        Task.FromResult(
            Template.Versions.SingleOrDefault(v =>
                v.Id == versionId
                && v.Status is TemplateVersionStatus.Published or TemplateVersionStatus.Deprecated
            )
        );

    public Task<Template?> FindWithVersionsAsync(Guid templateId, CancellationToken ct) =>
        Task.FromResult(templateId == Template.Id ? Template : null);

    public Task<TemplateVersion?> FindPublishedAsync(Guid templateId, CancellationToken ct) =>
        FindPublishedVersionAsync(templateId, ct);

    public Task<Template?> FindByCodeAsync(string code, CancellationToken ct) =>
        Task.FromResult(code == Template.Code ? Template : null);

    public Task<IReadOnlyList<Template>> ListWithVersionsAsync(CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<Template>>([Template]);

    public Task<IReadOnlyList<TemplateVersion>> ListPublishedAsync(CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<TemplateVersion>>(
            Template.Versions.Where(v => v.Status == TemplateVersionStatus.Published).ToArray()
        );

    public void Add(Template newTemplate) => throw new NotSupportedException();

    public void Add(TemplateVersion version) => throw new NotSupportedException();
}
