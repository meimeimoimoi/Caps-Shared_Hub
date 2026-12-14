using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Application.Features.AiChat;

/// <summary>Use case for retrieving the current user's default business tax profile.</summary>
public static class GetUserTaxProfile
{
    /// <summary>Query to retrieve a user's default business tax profile.</summary>
    public sealed record GetUserTaxProfileQuery(Guid UserId);

    /// <summary>Handles reading the user's tax profile or returning an empty default payload.</summary>
    public sealed class GetUserTaxProfileHandler(IUserTaxProfileRepository userTaxProfileRepository)
        : IQueryHandler<GetUserTaxProfileQuery, UserTaxProfileDto>
    {
        public async Task<UserTaxProfileDto> HandleAsync(
            GetUserTaxProfileQuery query,
            CancellationToken ct
        )
        {
            var profile = await userTaxProfileRepository.GetByUserIdAsync(query.UserId, ct);
            if (profile is null)
            {
                return new UserTaxProfileDto(null, null, null, null, null);
            }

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
