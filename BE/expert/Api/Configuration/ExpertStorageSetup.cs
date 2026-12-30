using Caps.Expert.Infrastructure.Storage;

namespace Caps.Expert.Api.Configuration;

/// <summary>Object storage for evidence files; the shared host parts come from AddCommonApi.</summary>
public static class ExpertStorageSetup
{
    /// <summary>Private object storage for evidence files, validated at startup.</summary>
    public static IServiceCollection AddExpertStorage(
        this IServiceCollection services,
        IConfiguration config,
        IHostEnvironment env
    )
    {
        services
            .AddOptions<StorageOptions>()
            .Bind(config.GetSection("Storage"))
            .Validate(
                x => !string.IsNullOrEmpty(x.AccessKey) && !string.IsNullOrEmpty(x.SecretKey),
                "Storage:AccessKey and Storage:SecretKey are required."
            )
            .Validate(
                x => env.IsDevelopment() || !x.CreateBucket,
                "Storage:CreateBucket may only be enabled in Development."
            )
            .Validate(
                x => env.IsDevelopment() || !x.AllowUnscannedIdentity,
                "Storage:AllowUnscannedIdentity may only be enabled in Development."
            )
            .Validate(
                x =>
                    !string.IsNullOrWhiteSpace(x.IdentityBucket)
                    && !string.Equals(x.IdentityBucket, x.Bucket, StringComparison.Ordinal),
                "Storage:IdentityBucket must be set and differ from Storage:Bucket."
            )
            .ValidateOnStart();
        return services;
    }
}
