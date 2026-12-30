using Caps.Auth.Application.Abstractions;
using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Users;
using Caps.Auth.Domain.Verification;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Requests an invitation for a reviewer or knowledge administrator.</summary>
public sealed record InviteStaffCommand(Guid AdminId, string Email, string FullName, string Role);

/// <summary>Checks administrator access, creates the staff account and queues its invitation.</summary>
public sealed class InviteStaffHandler(
    IEmailDomainPolicy policy,
    IUserRepository users,
    IPasswordHasher hasher,
    IAccountEmailQueue emails,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<InviteStaffCommand>
{
    public async Task HandleAsync(InviteStaffCommand command, CancellationToken ct)
    {
        if (
            command.Role is not (RoleCodes.AuthorReviewer or RoleCodes.KnowledgeAdmin)
            || !await users.HasRoleAsync(command.AdminId, RoleCodes.SystemAdmin, ct)
        )
        {
            throw CommonErrors.Forbidden();
        }
        var email = User.NormalizeEmail(command.Email);
        await policy.EnsureDeliverableAsync(email, ct);
        if (await users.EmailExistsAsync(email, ct))
            throw AuthErrors.EmailExists();
        var user = User.Register(
            email,
            command.FullName,
            hasher.Hash(OpaqueTokens.NewSecret()),
            clock.GetUtcNow()
        );
        await users.AddAsync(user, command.Role, ct);
        await emails.QueueAsync(user, VerificationPurpose.StaffInvitation, ct);
        audit.Record(
            AuditActions.User,
            user.Id,
            "STAFF_INVITED",
            command.AdminId,
            new { command.Role }
        );
        try
        {
            await unitOfWork.SaveChangesAsync(ct);
        }
        catch (UniqueConstraintException)
        {
            throw AuthErrors.EmailExists();
        }
    }
}
