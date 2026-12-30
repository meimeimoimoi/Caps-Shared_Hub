using System.Reflection;
using Caps.Auth.Api.Controllers;
using Caps.Auth.Api.DTOs.Requests;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Features.Passwords;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.Controllers;
using Microsoft.AspNetCore.Authorization.Infrastructure;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Architecture.Tests;

/// <summary>FIX-06 12/17: a System Admin proposes, an assigned Author/Reviewer decides with a passkey.</summary>
public sealed class ApprovalEndpointRules
{
    [Theory]
    [InlineData(typeof(LocalClosureController), "Decide", "UserManage", false)]
    [InlineData(typeof(LocalClosureController), "Review", "AccountClosureApprove", true)]
    [InlineData(typeof(LocalPrivacyController), "Propose", "ExpertApprove", false)]
    [InlineData(typeof(LocalPrivacyController), "Review", "PrivacyPolicyApprove", true)]
    public void Proposal_and_review_use_separate_permissions_and_a_passkey(
        Type controller,
        string action,
        string permission,
        bool review
    )
    {
        var method = controller.GetMethod(action)!;
        var permissions = method
            .GetCustomAttributes<RequirePermissionAttribute>()
            .SelectMany(a => a.GetRequirements())
            .OfType<ClaimsAuthorizationRequirement>()
            .SelectMany(r => r.AllowedValues!);
        Assert.Equal([permission], permissions);
        var staff = method.GetCustomAttribute<RequireStaffActionAttribute>();
        Assert.NotNull(staff);
        // A decision fails closed (503) while passkey verification is off
        Assert.Equal(review, staff.RequireEnabledPolicy);
        Assert.True(
            method.IsDefined(typeof(RequireSessionCheckAttribute))
                || controller.IsDefined(typeof(RequireSessionCheckAttribute))
        );
    }

    [Fact]
    public async Task Closure_proposals_never_carry_a_decision_and_reviews_need_one()
    {
        var actor = Guid.NewGuid();
        var handler = new Recorder();
        var controller = new LocalClosureController(new Account(actor));
        var input = new ClosureDecisionRequest(
            Guid.NewGuid(),
            Guid.NewGuid(),
            Guid.NewGuid(),
            "Billing",
            "ComplexReview",
            10,
            true
        );

        // Calling the proposal route directly with a decision cannot approve anything
        await controller.Decide(input, handler, default);
        Assert.Null(Assert.Single(handler.Commands).Approve);

        Assert.IsType<BadRequestResult>(
            await controller.Review(input with { Approve = null }, handler, default)
        );
        Assert.Single(handler.Commands);

        await controller.Review(input with { Approve = false }, handler, default);
        Assert.False(handler.Commands[^1].Approve);
        Assert.All(handler.Commands, c => Assert.Equal(actor, c.Actor));
    }

    private sealed class Recorder : ICommandHandler<ReviewLocalClosureCommand, ClosureWork?>
    {
        public List<ReviewLocalClosureCommand> Commands { get; } = [];

        public Task<ClosureWork?> HandleAsync(
            ReviewLocalClosureCommand command,
            CancellationToken ct
        )
        {
            Commands.Add(command);
            return Task.FromResult<ClosureWork?>(null);
        }
    }

    private sealed class Account(Guid id) : ICurrentUser
    {
        public string UserId => id.ToString();
        public string? Email => null;
        public string AccountStatus => "ACTIVE";
        public string? TokenId => null;
        public DateTimeOffset? TokenExpiresAt => null;
        public bool IsAuthenticated => true;
    }
}
