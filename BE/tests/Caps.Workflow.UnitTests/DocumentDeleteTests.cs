using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.Features.Documents.DeleteDocument;

namespace Caps.Workflow.UnitTests;

public sealed class DocumentDeleteTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 4, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.NewGuid();

    private static Document Uploaded() =>
        Document.Upload(
            Owner,
            "OJT",
            new(2026, 1, 1),
            new(2026, 3, 31),
            "OJT.pdf",
            [.. "%PDF-1.7 test"u8],
            Now
        );

    [Fact]
    public void Only_the_owner_may_delete()
    {
        Assert.Equal(
            "WORKFLOW_DOCUMENT_ACCESS_DENIED",
            Errors.CodeOf(() => Uploaded().EnsureDeletableBy(Guid.NewGuid(), false))
        );
    }

    [Theory]
    [InlineData(Document.InReview, false)]
    [InlineData(Document.Verified, false)]
    [InlineData(Document.Draft, true)]
    public void A_document_in_use_cannot_be_deleted(string status, bool hasReviewCase)
    {
        var document = Uploaded();
        document.Status = status;

        Assert.Equal(
            "WORKFLOW_DOCUMENT_IN_USE",
            Errors.CodeOf(() => document.EnsureDeletableBy(Owner, hasReviewCase))
        );
    }

    [Fact]
    public async Task Deleting_removes_the_document_then_its_stored_files()
    {
        var document = Uploaded();
        var (handler, deletion, storage, unitOfWork) = Handler(document, hasReviewCase: false);

        await handler.HandleAsync(new(document.Id, Owner), CancellationToken.None);

        Assert.Same(document, deletion.Removed);
        Assert.True(unitOfWork.Saved);
        Assert.Equal([document.Versions.Single().FileUrl!], storage.Deleted);
    }

    [Fact]
    public async Task A_refused_delete_touches_nothing()
    {
        var document = Uploaded();
        var (handler, deletion, storage, unitOfWork) = Handler(document, hasReviewCase: true);

        await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(document.Id, Owner), CancellationToken.None)
        );

        Assert.Null(deletion.Removed);
        Assert.False(unitOfWork.Saved);
        Assert.Empty(storage.Deleted);
    }

    [Fact]
    public async Task A_missing_document_is_not_found()
    {
        var (handler, _, _, _) = Handler(Uploaded(), hasReviewCase: false);

        var error = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(Guid.NewGuid(), Owner), CancellationToken.None)
        );

        Assert.Equal("WORKFLOW_DOCUMENT_NOT_FOUND", error.Code);
    }

    private static (DeleteDocumentHandler, FakeDeletion, FakeStorage, FakeUnitOfWork) Handler(
        Document document,
        bool hasReviewCase
    )
    {
        var deletion = new FakeDeletion(hasReviewCase);
        var storage = new FakeStorage();
        var unitOfWork = new FakeUnitOfWork();
        var handler = new DeleteDocumentHandler(
            new FakeDocuments(document),
            new FakeVersions(document),
            deletion,
            storage,
            unitOfWork
        );
        return (handler, deletion, storage, unitOfWork);
    }

    private sealed class FakeDeletion(bool hasReviewCase) : IDocumentDeletion
    {
        public Document? Removed { get; private set; }

        public Task<bool> HasReviewCaseAsync(Guid documentId, CancellationToken ct) =>
            Task.FromResult(hasReviewCase);

        public void Remove(Document document) => Removed = document;
    }

    private sealed class FakeStorage : IObjectStorage
    {
        public List<string> Deleted { get; } = [];

        public Task PutAsync(
            string key,
            byte[] content,
            string contentType,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<Stream> OpenAsync(string key, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task DeleteQuietlyAsync(string key)
        {
            Deleted.Add(key);
            return Task.CompletedTask;
        }
    }

    private sealed class FakeDocuments(Document document) : IDocumentRepository
    {
        public Task<Document?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
            Task.FromResult(id == document.Id ? document : null);

        public Task AddAsync(Document document, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<(IReadOnlyList<Document> Items, int TotalCount)> GetPageByUserIdAsync(
            Guid userId,
            string? status,
            int page,
            int pageSize,
            CancellationToken ct = default
        ) => throw new NotSupportedException();

        public Task<string?> GetTemplateFieldSchemaAsync(
            Guid templateVersionId,
            CancellationToken ct = default
        ) => throw new NotSupportedException();

        public Task<bool> OwnsVersionAsync(
            Guid userId,
            Guid documentId,
            Guid versionId,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    private sealed class FakeVersions(Document document) : IDocumentVersionRepository
    {
        public Task<IReadOnlyList<DocumentVersion>> GetByDocumentIdAsync(
            Guid documentId,
            CancellationToken ct = default
        ) => Task.FromResult<IReadOnlyList<DocumentVersion>>([.. document.Versions]);

        public Task<DocumentVersion?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<int> GetNextVersionNoAsync(Guid documentId, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task AddAsync(DocumentVersion version, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    private sealed class FakeUnitOfWork : IUnitOfWork, ITransaction
    {
        public bool Saved { get; private set; }

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct)
        {
            Saved = true;
            return Task.CompletedTask;
        }

        public Task CommitAsync(CancellationToken ct) => Task.CompletedTask;

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
