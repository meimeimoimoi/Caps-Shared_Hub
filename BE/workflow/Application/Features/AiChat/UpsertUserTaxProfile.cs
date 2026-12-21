using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Application.Features.AiChat;

/// <summary>Use case for creating or updating the current user's default business tax profile.</summary>
public static class UpsertUserTaxProfile
{
    /// <summary>Command to upsert a user's default business tax profile.</summary>
    public sealed record UpsertUserTaxProfileCommand(
        Guid UserId,
        DateOnly? DefaultPeriodStart,
        DateOnly? DefaultPeriodEnd,
        string? RevenueTier,
        string? BusinessSector
    );

    /// <summary>Handles creating or updating the user's tax profile and persisting changes.</summary>
    public sealed class UpsertUserTaxProfileHandler(
        IUserTaxProfileRepository userTaxProfileRepository,
        IUnitOfWork unitOfWork,
        TimeProvider timeProvider
    ) : ICommandHandler<UpsertUserTaxProfileCommand, UserTaxProfileDto>
    {
        public async Task<UserTaxProfileDto> HandleAsync(
            UpsertUserTaxProfileCommand command,
            CancellationToken ct
        )
        {
            var now = timeProvider.GetUtcNow();
            var profile = await userTaxProfileRepository.GetByUserIdAsync(command.UserId, ct);

            if (profile is null)
            {
                profile = UserTaxProfile.Create(
                    command.UserId,
                    command.DefaultPeriodStart,
                    command.DefaultPeriodEnd,
                    command.RevenueTier,
                    command.BusinessSector,
                    now
                );
                await userTaxProfileRepository.AddAsync(profile, ct);
            }
            else
            {
                profile.Update(
                    command.DefaultPeriodStart,
                    command.DefaultPeriodEnd,
                    command.RevenueTier,
                    command.BusinessSector,
                    now
                );
                await userTaxProfileRepository.UpdateAsync(profile, ct);
            }

            await unitOfWork.SaveChangesAsync(ct);

            return new UserTaxProfileDto(
                profile.DefaultPeriodStart,
                profile.DefaultPeriodEnd,
                profile.RevenueTier,
                profile.BusinessSector,
                profile.UpdatedAt
            );
        }
    }
}
