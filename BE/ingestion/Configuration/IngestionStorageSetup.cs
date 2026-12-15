using Caps.Common.Persistence;
using Caps.Ingestion.Storage;

namespace Caps.Ingestion.Configuration;

/// <summary>Object storage for uploaded legal document files.</summary>
public static class IngestionStorageSetup
{
    /// <summary>Private object storage, validated at startup.</summary>
    public static IServiceCollection AddIngestionStorage(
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
            .ValidateOnStart();
        services.AddSingleton(sp => new ManagedFileScan(
            sp.GetRequiredService<IConfiguration>(),
            "knowledge",
            """
            SELECT file_url AS object_key FROM knowledge.knowledge_document WHERE source = 'MANUAL_UPLOAD' AND status <> 'DELETED'
            """
        ));
        services.AddSingleton<S3ObjectStorage>();
        services.AddSingleton<IObjectStorage>(sp => sp.GetRequiredService<S3ObjectStorage>());
        ManagedFileScan.AddBackfill<S3ObjectStorage>(
            services,
            (storage, key, ct) => storage.OpenForBackfillAsync(key, ct)
        );
        return services;
    }
}
