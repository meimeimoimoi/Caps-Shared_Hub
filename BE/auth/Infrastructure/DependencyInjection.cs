using Caps.Auth.Application.Abstractions.Email;
using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Domain.Users;
using Caps.Auth.Infrastructure.Email;
using Caps.Auth.Infrastructure.Messaging;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Auth.Infrastructure.Persistence.Repositories;
using Caps.Auth.Infrastructure.Security;
using Caps.Common.Persistence;
using Microsoft.Extensions.DependencyInjection;
using Permission = Caps.Common.Application.Permission;

namespace Caps.Auth.Infrastructure;

/// <summary>Registers the auth adapters: database, repositories, password hashing, tokens and email outbox.</summary>
public static class DependencyInjection
{
    /// <summary>
    /// The auth database (schema identity, shared unit of work, readiness check), repositories and
    /// security adapters behind the application ports.
    /// Expects JwtOptions, AuthOptions, TimeProvider and data protection to be registered by the host.
    /// </summary>
    public static IServiceCollection AddAuthInfrastructure(
        this IServiceCollection services,
        string connectionString
    )
    {
        services.AddServiceDatabase<AuthDbContext>(connectionString, "Auth", AuthDbContext.Schema);
        services.AddRealtimeChanges<AuthDbContext>(
            (entity, send) =>
            {
                if (entity is User or UserRole)
                    send("accounts.directory", Permission.UserManage);
            }
        );
        services.AddScoped<UserRepository>();
        services.AddSingleton<ILegalImports, LegalImports>();
        services.AddScoped<ILegalStore, LegalStore>();
        services.AddScoped<IUserRepository>(sp => sp.GetRequiredService<UserRepository>());
        services.AddScoped<IUserAccessReader>(sp => sp.GetRequiredService<UserRepository>());
        services.AddScoped<IUserStatsReader, UserStatsReader>();
        services.AddScoped<IUserDirectoryReader, UserDirectoryReader>();
        services.AddScoped<IRefreshTokenRepository, RefreshTokenRepository>();
        services.AddScoped<ISessionRevocationOutbox, SessionRevocationOutboxWriter>();
        services.AddScoped<SessionRevocationDispatcher>();
        services.AddHostedService<SessionRevocationPublisher>();
        services.AddHostedService<Jobs.SuspensionScheduleJob>();
        services.AddScoped<IVerificationTokenRepository, VerificationTokenRepository>();
        services.AddScoped<IUserAvatarRepository, UserAvatarRepository>();
        services.AddScoped<IBusinessProfileRepository, BusinessProfileRepository>();
        services.AddScoped<IAuthEmailOutbox, AuthEmailOutboxWriter>();
        services.AddScoped<IAccountEventOutbox, AccountEventOutboxWriter>();
        services.AddScoped<IAuditTrail, AuditTrailWriter>();
        services.AddScoped<IAuthenticationLog, AuthenticationLogWriter>();
        services.AddScoped<IAuthenticationLogRepository, AuthenticationLogRepository>();
        services.AddHostedService<AuthenticationLogRetentionJob>();
        services.AddSingleton<IPasswordHasher, AspNetPasswordHasher>();
        services.AddSingleton<IAccessTokenIssuer, JwtAccessTokenIssuer>();
        services.AddSingleton<IGoogleIdTokenValidator, GoogleIdTokenValidator>();
        services.AddScoped<IStaffPasskeys, StaffPasskeys>();
        services.AddScoped<StaffPolicyStore>();
        services.AddScoped<Caps.Common.Security.IStaffPolicy>(sp =>
            sp.GetRequiredService<StaffPolicyStore>()
        );
        services.AddScoped<IStaffPolicyWriter>(sp => sp.GetRequiredService<StaffPolicyStore>());
        return services;
    }
}
