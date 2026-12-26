using System.Reflection;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Contracts;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Disputes;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Infrastructure.Messaging;
using MassTransit;

namespace Caps.Workflow.UnitTests;

/// <summary>Situations from real use between booking and settlement (2026-12-19).</summary>
public sealed class BookingRealCaseTests
{
    private static readonly Guid Profile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();

    // December 2026, Vietnam time: the 17th is a Thursday, the 18th a Friday, the 21st a Monday
    private static DateTimeOffset At(int day, int hour) =>
        new(2026, 12, day, hour, 0, 0, TimeSpan.FromHours(7));

    private static ReviewCase Booked(DateTimeOffset now) =>
        ReviewCase
            .Request(
                Client,
                null,
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(Profile, Expert),
                "Check my CIT return",
                null,
                ReviewCase.ContractVersion,
                now
            )
            .Case;

    private static ReviewCase Accepted(DateTimeOffset now)
    {
        var reviewCase = Booked(now);
        reviewCase.ConfirmPayment(now);
        reviewCase.SignAsExpert(Expert, ReviewCase.ContractVersion);
        reviewCase.Accept(Profile, Expert, now);
        return reviewCase;
    }

    private static void Deliver(ReviewCase reviewCase, DateTimeOffset now) =>
        reviewCase.Deliver(
            Profile,
            Expert,
            ReviewCase.Verified,
            "Result",
            null,
            ["Article 9, CIT Law"],
            true,
            now
        );

    // The expert accepts Thursday or Friday 10:00 and asks; the client's answer crosses or ends at the weekend
    [Theory]
    [InlineData(17, 17, 11, 18, 11, 21, 10)] // 24 hours waited: Friday 10:00 moves to Monday, not Saturday
    [InlineData(18, 18, 16, 21, 9, 22, 3)] // 17 working hours waited: the weekend is not added twice
    [InlineData(17, 17, 11, 17, 16, 18, 15)] // Inside one day nothing changes
    public void Waiting_for_the_client_moves_the_deadline_by_working_time_only(
        int acceptedDay,
        int askedDay,
        int askedHour,
        int answeredDay,
        int answeredHour,
        int dueDay,
        int dueHour
    )
    {
        var reviewCase = Accepted(At(acceptedDay, 10));
        var (request, _) = reviewCase.RequestInformation(
            Profile,
            Expert,
            "Which year?",
            At(askedDay, askedHour)
        );

        reviewCase.ProvideInformation(request, Client, "2025", At(answeredDay, answeredHour));

        Assert.Equal(At(dueDay, dueHour), reviewCase.DeliveryDeadline);
    }

    [Fact]
    public void An_upheld_dispute_never_marks_the_document_verified()
    {
        var now = At(17, 10);
        var reviewCase = Accepted(now);
        Deliver(reviewCase, now);
        var (dispute, _) = reviewCase.OpenDispute(
            Client,
            ReviewDispute.SeriousBreach,
            "The expert shared my ledger",
            now
        );
        reviewCase.AddExpertStatement(dispute, Profile, "I did not", now);

        reviewCase.ResolveDispute(dispute, Guid.NewGuid(), 50, "Breach proven", now);

        Assert.False(reviewCase.VerifiedOutcome);
    }

    [Fact]
    public void An_expert_cannot_be_reported_for_a_booking_that_was_never_paid()
    {
        var e = Assert.Throws<AppException>(() =>
            Booked(At(17, 10)).ReportExpert(Client, "This expert is a fraud, trust me.", At(17, 10))
        );

        Assert.Equal("CASE_STATUS_INVALID", e.Code);
    }

    [Fact]
    public async Task No_payment_code_is_shown_for_an_expert_who_filled_up_since_booking()
    {
        var world = new World(Booked(DateTimeOffset.UtcNow)) { Bookable = false };

        var e = await Assert.ThrowsAsync<AppException>(() =>
            new CreateCasePaymentHandler(
                world,
                world,
                world,
                TimeProvider.System,
                new AdminTemplateQueryTests.FakeTemplates()
            ).HandleAsync(new(Client, world.Case.Id), default)
        );

        Assert.Equal("EXPERT_SERVICE_UNAVAILABLE", e.Code);
        Assert.Empty(world.Calls);
    }

    [Fact]
    public async Task No_payment_code_is_shown_once_the_document_type_is_paused()
    {
        var booked = ReviewCase
            .Request(
                Client,
                null,
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(Profile, Expert) with
                {
                    DocumentType = "03/TNDN",
                },
                "Check my CIT return",
                null,
                ReviewCase.ContractVersion,
                DateTimeOffset.UtcNow
            )
            .Case;
        var paused = Caps.Workflow.Domain.Workspace.Template.Create(
            "03/TNDN",
            "CIT return",
            null,
            DateTimeOffset.UtcNow
        );
        paused.SetActive(false);
        var world = new World(booked);

        var e = await Assert.ThrowsAsync<AppException>(() =>
            new CreateCasePaymentHandler(
                world,
                world,
                world,
                TimeProvider.System,
                new AdminTemplateQueryTests.FakeTemplates(paused)
            ).HandleAsync(new(Client, world.Case.Id), default)
        );

        Assert.Equal("DOCUMENT_TYPE_NOT_OPEN", e.Code);
        Assert.Empty(world.Calls);
    }

    [Theory]
    [InlineData(true)] // the expert service is down for a moment: the paid case must not be dropped
    [InlineData(false)] // a refusal is final: the expiry job refunds it
    public async Task A_paid_case_waits_for_a_service_that_is_down(bool down)
    {
        var world = new World(Booked(DateTimeOffset.UtcNow));
        var consumer = new ConfirmPaymentOnCaseFeePaidConsumer(
            new Refusing(
                down
                    ? WorkflowErrors.ServiceLinkUnavailable("expert")
                    : WorkflowErrors.ExpertServiceUnavailable()
            )
        );

        var e = await Record.ExceptionAsync(() =>
            consumer.Consume(
                Message(new CaseFeePaidEvent(Guid.NewGuid(), world.Case.Id, Client, At(17, 10)))
            )
        );

        Assert.Equal(down ? "SERVICE_LINK_UNAVAILABLE" : null, (e as AppException)?.Code);
    }

    [Theory]
    [InlineData("confirm")]
    [InlineData("expert withdraws")]
    [InlineData("expert returns")]
    [InlineData("auto-confirm")]
    public async Task No_money_moves_while_the_expert_service_cannot_free_the_slot(string ending)
    {
        var now = DateTimeOffset.UtcNow;
        var world = new World(Accepted(now)) { SlotsDown = true };
        if (ending.EndsWith("confirm", StringComparison.Ordinal))
        {
            Deliver(world.Case, now);
        }

        var e = await Assert.ThrowsAsync<AppException>(() =>
            ending switch
            {
                "confirm" => new ConfirmReviewHandler(
                    world,
                    world,
                    world,
                    null!,
                    new RecordedEvents(),
                    world,
                    TimeProvider.System
                ).HandleAsync(new(Client, world.Case.Id), default),
                "expert withdraws" => new ExpertWithdrawReviewHandler(
                    world,
                    world,
                    world,
                    new RecordedEvents(),
                    world,
                    TimeProvider.System
                ).HandleAsync(new(Expert, world.Case.Id, "I am ill"), default),
                "expert returns" => new ReturnReviewHandler(
                    world,
                    null!,
                    world,
                    world,
                    new RecordedEvents(),
                    world,
                    TimeProvider.System,
                    null!
                ).HandleAsync(
                    new(
                        Expert,
                        world.Case.Id,
                        ReviewCase.ReturnReasons.Keys.First(),
                        "Another form"
                    ),
                    default
                ),
                _ => new ExpireReviewCaseHandler(
                    world,
                    null!,
                    null!,
                    world,
                    world,
                    null!,
                    new RecordedEvents(),
                    world,
                    new Clock(now.AddDays(10))
                ).HandleAsync(new(world.Case.Id), default),
            }
        );

        // The case stays as it was and can end another way, so the fee must still be held
        Assert.Equal("SERVICE_LINK_UNAVAILABLE", e.Code);
        Assert.Empty(world.Calls);
    }

    [Fact]
    public async Task An_accept_that_fails_to_save_gives_the_slot_back()
    {
        var now = DateTimeOffset.UtcNow;
        var reviewCase = Booked(now);
        reviewCase.ConfirmPayment(now);
        var world = new World(reviewCase) { SaveFails = true };

        await Assert.ThrowsAsync<TimeoutException>(() =>
            new AcceptReviewHandler(
                world,
                world,
                world,
                new WaitingRequestRefunds(
                    world,
                    world,
                    new RecordedEvents(),
                    world,
                    TimeProvider.System
                ),
                new RecordedEvents(),
                world,
                TimeProvider.System
            ).HandleAsync(new(Expert, reviewCase.Id, ReviewCase.ContractVersion), default)
        );

        Assert.Equal(["take", "free"], world.Calls);
    }

    // Billing paid the expert or refunded the client, but its answer was lost: the case still reads open. Without
    // the check the expert works unpaid, or an admin grants a 50% refund that billing never pays
    [Theory]
    [InlineData("CASE_PAYMENT_PENDING", "CASE_FEE_SETTLED")]
    [InlineData("down", null)]
    public async Task A_case_whose_fee_left_escrow_moves_no_further(string answer, string? refused)
    {
        var now = DateTimeOffset.UtcNow;
        World At(Action<ReviewCase> steps)
        {
            var reviewCase = Booked(now);
            reviewCase.ConfirmPayment(now);
            steps(reviewCase);
            return new(reviewCase) { HoldAnswer = answer };
        }
        void Accept(ReviewCase c) => c.Accept(Profile, Expert, now);
        void Deliver(ReviewCase c)
        {
            Accept(c);
            c.Deliver(Profile, Expert, ReviewCase.Verified, "Ok", null, ["Art. 9"], true, now);
        }
        var waiting = At(_ => { });
        var running = At(Accept);
        var delivered = At(Deliver);
        var complained = At(Deliver);
        var events = new RecordedEvents();
        var clock = TimeProvider.System;

        Func<Task>[] steps =
        [
            () =>
                new AcceptReviewHandler(
                    waiting,
                    waiting,
                    waiting,
                    new(waiting, waiting, events, waiting, clock),
                    events,
                    waiting,
                    clock
                ).HandleAsync(new(Expert, waiting.Case.Id, ReviewCase.ContractVersion), default),
            () =>
                new DeliverReviewHandler(running, running, events, running, clock).HandleAsync(
                    new(
                        Expert,
                        running.Case.Id,
                        ReviewCase.Verified,
                        "Ok",
                        null,
                        ["Art. 9"],
                        true,
                        null
                    ),
                    default
                ),
            () =>
                new RequestFixHandler(delivered, delivered, events, delivered, clock).HandleAsync(
                    new(delivered.Case.RequesterUserId, delivered.Case.Id, ["Wrong rate"]),
                    default
                ),
            () =>
                new OpenDisputeHandler(
                    complained,
                    complained,
                    new Disputes(),
                    events,
                    complained,
                    clock
                ).HandleAsync(
                    new(
                        complained.Case.RequesterUserId,
                        complained.Case.Id,
                        ReviewDispute.SeriousBreach,
                        "Leaked"
                    ),
                    default
                ),
        ];
        foreach (var step in steps)
        {
            var e = await Record.ExceptionAsync(step);
            Assert.Equal(refused, (e as AppException)?.Code);
            Assert.True(e is null or AppException, e?.ToString());
        }
        Assert.Equal(refused is null ? ["take"] : [], waiting.Calls);
    }

    private sealed class Disputes : IReviewDisputeRepository
    {
        public void Add(ReviewDispute dispute) { }

        public Task<ReviewDispute?> FindByCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<(ReviewDispute Dispute, ReviewCase Case)>> ListAsync(
            bool open,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    // A client and an expert swapping numbers before the case is accepted take the deal off the platform
    [Fact]
    public void Contact_details_never_cross_in_any_text_of_the_case()
    {
        var reviewCase = ReviewCase
            .Request(
                Guid.NewGuid(),
                "client@caps.test",
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(Guid.NewGuid(), Expert),
                "Gọi tôi 0912345678, MST 0300588569",
                "Gửi về a@b.vn",
                ReviewCase.ContractVersion,
                DateTimeOffset.UnixEpoch
            )
            .Case;

        Assert.Equal("Gọi tôi [đã ẩn liên hệ], MST 0300588569", reviewCase.ProblemDescription);
        Assert.Equal("Gửi về [đã ẩn liên hệ]", reviewCase.ExpectedOutcome);
    }

    private static ConsumeContext<CaseFeePaidEvent> Message(CaseFeePaidEvent message)
    {
        var context = DispatchProxy.Create<ConsumeContext<CaseFeePaidEvent>, Context>();
        ((Context)(object)context).Message = message;
        return context;
    }

    /// <summary>Only the message and the token of a consume context are read.</summary>
    public class Context : DispatchProxy
    {
        public CaseFeePaidEvent? Message { get; set; }

        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) =>
            targetMethod!.Name switch
            {
                "get_Message" => Message,
                "get_CancellationToken" => CancellationToken.None,
                _ => throw new NotSupportedException(targetMethod.Name),
            };
    }

    private sealed class Refusing(AppException error)
        : ICommandHandler<PayReviewCommand, ReviewCaseResponse>
    {
        public Task<ReviewCaseResponse> HandleAsync(
            PayReviewCommand command,
            CancellationToken ct
        ) => throw error;
    }

    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    /// <summary>One case with the billing and expert services around it; Calls lists what reached them.</summary>
    private sealed class World(ReviewCase reviewCase)
        : IReviewCaseRepository,
            IExpertOfferings,
            ICaseFeePayments,
            IEscrows,
            IExpertSlots,
            IUnitOfWork,
            ITransaction
    {
        public ReviewCase Case => reviewCase;
        public bool Bookable { get; init; } = true;
        public bool SlotsDown { get; init; }
        public bool SaveFails { get; init; }
        public List<string> Calls { get; } = [];

        public Task<ReviewOffer?> FindAsync(
            Guid expertProfileId,
            string serviceCode,
            CancellationToken ct,
            Guid? requesterUserId = null
        ) => Task.FromResult(Bookable ? Offers.Sample(Profile, Expert) : null);

        public Task<CasePaymentResponse> CreateAsync(
            Guid userId,
            Guid reviewCaseId,
            long amount,
            DateTimeOffset? payBy,
            string? payerEmail,
            CancellationToken ct
        )
        {
            Calls.Add("payment code");
            return Task.FromResult<CasePaymentResponse>(null!);
        }

        public string? HoldAnswer { get; init; }

        public Task HoldAsync(Guid userId, Guid reviewCaseId, long amount, CancellationToken ct) =>
            HoldAnswer is null ? Task.CompletedTask
            : HoldAnswer == "down" ? throw WorkflowErrors.ServiceLinkUnavailable("billing")
            : throw new AppException(ErrorType.Conflict, HoldAnswer, "Not held");

        public Task RefundAsync(Guid reviewCaseId, CancellationToken ct)
        {
            Calls.Add("refund");
            return Task.CompletedTask;
        }

        public Task ReleaseAsync(
            Guid reviewCaseId,
            Guid expertUserId,
            string? expertEmail,
            ReviewSettlement settlement,
            CancellationToken ct
        )
        {
            Calls.Add("settle");
            return Task.CompletedTask;
        }

        public Task<int> TakeAsync(Guid expertProfileId, Guid reviewCaseId, CancellationToken ct)
        {
            Calls.Add("take");
            return Task.FromResult(1);
        }

        public Task ReleaseAsync(Guid expertProfileId, Guid reviewCaseId, CancellationToken ct)
        {
            if (SlotsDown)
            {
                throw WorkflowErrors.ServiceLinkUnavailable("expert");
            }
            Calls.Add("free");
            return Task.CompletedTask;
        }

        public Task<ReviewCase?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult<ReviewCase?>(reviewCase);

        public Task<ReviewCase?> FindForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult<ReviewCase?>(reviewCase);

        public void AddHistory(ReviewStatusHistory history) { }

        public void Add(ReviewCase added) => throw new NotSupportedException();

        public Task<IReadOnlyList<ReviewCase>> ListForUserAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> ListPendingIdsAsync(
            Guid expertUserId,
            string? serviceCode,
            CancellationToken ct
        ) => Task.FromResult<IReadOnlyList<Guid>>([]);

        public Task<DateTimeOffset?> FindLastStatusAtAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) => Task.FromResult<DateTimeOffset?>(null);

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct) =>
            SaveFails ? throw new TimeoutException() : Task.CompletedTask;

        public Task CommitAsync(CancellationToken ct) => Task.CompletedTask;

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
