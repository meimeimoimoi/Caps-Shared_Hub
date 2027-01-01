using System.IO.Compression;
using Caps.Common.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

public sealed class AttachmentTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 30, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid ExpertProfile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly byte[] Pdf = [.. "%PDF-1.7 test"u8];

    [Fact]
    public void A_party_adds_a_file_while_the_review_runs()
    {
        var reviewCase = AwaitingInfo();

        var attachment = reviewCase.AddAttachment(Client, "C:/Users/me/tax.pdf", Pdf, [], Now);

        Assert.Equal(FileSignature.Pdf, attachment.ContentType);
        Assert.Equal("tax.pdf", attachment.FileName);
        Assert.Equal(Pdf.Length, attachment.SizeBytes);
        Assert.Equal(Client, attachment.UploadedBy);
        Assert.Equal($"review-cases/{reviewCase.Id}/{attachment.Id}", attachment.FileUrl);
    }

    [Fact]
    public void A_word_document_is_accepted()
    {
        var attachment = AwaitingInfo()
            .AddAttachment(Client, "to-khai.docx", Zip("word/document.xml"), [], Now);

        Assert.Equal(ReviewAttachment.Docx, attachment.ContentType);
    }

    [Fact]
    public void The_client_answers_the_expert_with_an_excel_file()
    {
        var attachment = AwaitingInfo()
            .AddAttachment(Client, "so-cai.xlsx", Zip("xl/workbook.xml"), [], Now);

        Assert.Equal(ReviewAttachment.Xlsx, attachment.ContentType);
    }

    [Fact]
    public void Another_zip_is_rejected() =>
        Assert.Equal(
            "ATTACHMENT_TYPE_INVALID",
            Errors.CodeOf(() =>
                AwaitingInfo().AddAttachment(Client, "a.docx", Zip("readme.txt"), [], Now)
            )
        );

    [Fact]
    public void A_renamed_file_is_judged_by_its_bytes() =>
        Assert.Equal(
            "ATTACHMENT_TYPE_INVALID",
            Errors.CodeOf(() =>
                AwaitingInfo().AddAttachment(Client, "invoice.pdf", [.. "MZ executable"u8], [], Now)
            )
        );

    [Fact]
    public void An_empty_or_oversized_file_is_rejected()
    {
        var reviewCase = AwaitingInfo();
        var big = new byte[ReviewAttachment.MaxBytes + 1];
        Pdf.CopyTo(big, 0);

        Assert.Equal(
            "ATTACHMENT_REQUIRED",
            Errors.CodeOf(() => reviewCase.AddAttachment(Client, "a.pdf", [], [], Now))
        );
        Assert.Equal(
            "ATTACHMENT_TOO_LARGE",
            Errors.CodeOf(() => reviewCase.AddAttachment(Client, "a.pdf", big, [], Now))
        );
    }

    [Fact]
    public void A_missing_file_is_reported_before_its_missing_name() =>
        Assert.Equal(
            "ATTACHMENT_REQUIRED",
            Errors.CodeOf(() => AwaitingInfo().AddAttachment(Client, null, [], [], Now))
        );

    [Fact]
    public void A_file_needs_a_name() =>
        Assert.Equal(
            "TEXT_REQUIRED",
            Errors.CodeOf(() => AwaitingInfo().AddAttachment(Client, "  ", Pdf, [], Now))
        );

    [Fact]
    public void A_stranger_cannot_add_files() =>
        Assert.Equal(
            "REVIEW_CASE_NOT_FOUND",
            Errors.CodeOf(() => InReview().AddAttachment(Guid.NewGuid(), "a.pdf", Pdf, [], Now))
        );

    [Fact]
    public void Files_wait_for_the_expert_to_accept()
    {
        var unpaid = Booked();

        Assert.Equal(
            "ATTACHMENTS_CLOSED",
            Errors.CodeOf(() => unpaid.AddAttachment(Client, "a.pdf", Pdf, [], Now))
        );
    }

    [Fact]
    public void The_client_adds_files_only_when_the_expert_asks_for_information()
    {
        var reviewCase = InReview();

        Assert.Equal(
            "ATTACHMENTS_CLOSED",
            Errors.CodeOf(() => reviewCase.AddAttachment(Client, "a.pdf", Pdf, [], Now))
        );
    }

    [Fact]
    public void The_expert_adds_no_files_the_result_goes_in_the_form()
    {
        var reviewCase = AwaitingInfo();

        Assert.Equal(
            "ATTACHMENTS_CLOSED",
            Errors.CodeOf(() => reviewCase.AddAttachment(Expert, "a.pdf", Pdf, [], Now))
        );
    }

    [Fact]
    public void A_dispute_takes_files_as_evidence()
    {
        var reviewCase = InReview();
        reviewCase.Deliver(
            ExpertProfile,
            Expert,
            ReviewCase.Verified,
            "Done",
            null,
            ["Article 9, CIT Law"],
            true,
            Now
        );
        reviewCase.OpenDispute(Client, ReviewDispute.SeriousBreach, "VAT missing", Now);

        var attachment = reviewCase.AddAttachment(Client, "vat.pdf", Pdf, [], Now);

        Assert.Equal(reviewCase.Id, attachment.ReviewCaseId);
    }

    [Fact]
    public void The_client_adds_at_most_10_files()
    {
        var reviewCase = AwaitingInfo();
        var clientFiles = Enumerable
            .Range(0, ReviewAttachment.MaxPerParty)
            .Select(i => reviewCase.AddAttachment(Client, $"f{i}.pdf", [.. Pdf, (byte)i], [], Now))
            .ToList();

        Assert.Equal(
            "ATTACHMENT_LIMIT",
            Errors.CodeOf(() => reviewCase.AddAttachment(Client, "a.pdf", Pdf, clientFiles, Now))
        );
    }

    [Fact]
    public void The_client_removes_a_draft_until_the_answer_is_sent()
    {
        var reviewCase = AwaitingInfo();
        var question = reviewCase.InfoRequests.Single();
        var attachment = reviewCase.AddAttachment(
            Client,
            "wrong.pdf",
            Pdf,
            [],
            Now,
            null,
            question
        );

        // A draft: hidden from the expert, removable by the client at any time before sending
        Assert.True(attachment.IsDraft);
        Assert.True(reviewCase.HidesFrom(Expert, attachment));
        reviewCase.EnsureAttachmentRemovable(Client, attachment);

        reviewCase.ProvideInformation(question, Client, "Here it is", Now.AddHours(1));

        Assert.False(reviewCase.HidesFrom(Expert, attachment));
        Assert.Equal(
            "ATTACHMENT_NOT_REMOVABLE",
            Errors.CodeOf(() => reviewCase.EnsureAttachmentRemovable(Client, attachment))
        );
    }

    [Fact]
    public void A_file_not_tied_to_the_question_is_not_a_draft()
    {
        var reviewCase = AwaitingInfo();
        var attachment = reviewCase.AddAttachment(Client, "ledger.pdf", Pdf, [], Now);

        Assert.False(reviewCase.HidesFrom(Expert, attachment));
        Assert.Equal(
            "ATTACHMENT_NOT_REMOVABLE",
            Errors.CodeOf(() => reviewCase.EnsureAttachmentRemovable(Client, attachment))
        );
    }

    [Fact]
    public void The_expert_cannot_take_back_the_clients_file()
    {
        var reviewCase = AwaitingInfo();
        var question = reviewCase.InfoRequests.Single();
        var attachment = reviewCase.AddAttachment(
            Client,
            "ledger.pdf",
            Pdf,
            [],
            Now,
            null,
            question
        );

        Assert.Equal(
            "ATTACHMENT_NOT_REMOVABLE",
            Errors.CodeOf(() => reviewCase.EnsureAttachmentRemovable(Expert, attachment))
        );
    }

    [Fact]
    public void A_file_stays_once_a_dispute_is_open()
    {
        var reviewCase = InReview();
        reviewCase.Deliver(
            ExpertProfile,
            Expert,
            ReviewCase.Verified,
            "Done",
            null,
            ["Article 9, CIT Law"],
            true,
            Now
        );
        reviewCase.OpenDispute(Client, ReviewDispute.SeriousBreach, "VAT missing", Now);
        var attachment = reviewCase.AddAttachment(Client, "vat.pdf", Pdf, [], Now);

        Assert.Equal(
            "ATTACHMENT_NOT_REMOVABLE",
            Errors.CodeOf(() => reviewCase.EnsureAttachmentRemovable(Client, attachment))
        );
    }

    private static byte[] Zip(string entry)
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            using var writer = new StreamWriter(zip.CreateEntry(entry).Open());
            writer.Write("<xml/>");
        }
        return buffer.ToArray();
    }

    private static ReviewCase Booked() =>
        ReviewCase
            .Request(
                Client,
                "client@caps.test",
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(ExpertProfile, Expert),
                "Check my CIT return",
                null,
                ReviewCase.ContractVersion,
                Now.AddHours(-2)
            )
            .Case;

    private static ReviewCase InReview()
    {
        var reviewCase = Booked();
        reviewCase.ConfirmPayment(Now.AddHours(-2));
        reviewCase.Accept(ExpertProfile, Expert, Now.AddHours(-1));
        return reviewCase;
    }

    private static ReviewCase AwaitingInfo()
    {
        var reviewCase = InReview();
        reviewCase.RequestInformation(ExpertProfile, Expert, "Send the ledger", Now);
        return reviewCase;
    }
}
