using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using Caps.Workflow.Infrastructure.Persistence;

namespace Caps.Workflow.Api.Configuration;

/// <summary>Configures local protection and runs explicitly requested data conversion.</summary>
public static class WorkflowTaxProfileSetup
{
    /// <summary>Uses per-user key storage in Development when no key location was configured.</summary>
    public static void ConfigureDevelopmentProtection(this WebApplicationBuilder builder)
    {
        if (!builder.Environment.IsDevelopment())
        {
            return;
        }

        var config = builder.Configuration;
        var useLocalTaxKey =
            config["TaxProfileEncryption:KeyDirectory"] is null
            && config["TaxProfileEncryption:ActiveKeyVersion"] is null;
        var useLocalContentKeys = config["ContentProtection:KeyRingPath"] is null;
        if (!useLocalTaxKey && !useLocalContentKeys)
        {
            return;
        }

        var appData = Environment.GetFolderPath(
            Environment.SpecialFolder.LocalApplicationData,
            Environment.SpecialFolderOption.DoNotVerify
        );
        if (!Path.IsPathFullyQualified(appData))
        {
            throw new InvalidOperationException(
                "Development protection requires a local application-data directory."
            );
        }

        var root = Path.Combine(appData, "SharedHub", "application-keys", "workflow");
        if (useLocalTaxKey)
        {
            var directory = Path.Combine(root, "tax-profile");
            CreatePrivateDirectory(directory);
            EnsureInitialTaxKey(directory);
            config["TaxProfileEncryption:KeyDirectory"] = directory;
            config["TaxProfileEncryption:ActiveKeyVersion"] = "1";
        }

        if (useLocalContentKeys)
        {
            var directory = Path.Combine(root, "content");
            CreatePrivateDirectory(directory);
            config["ContentProtection:KeyRingPath"] = directory;
        }
    }

    private static void CreatePrivateDirectory(string path)
    {
        if (OperatingSystem.IsWindows())
        {
            using var identity = WindowsIdentity.GetCurrent();
            var user = identity.User ?? throw new InvalidOperationException("No current Windows user.");
            var security = new DirectorySecurity();
            security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
            security.AddAccessRule(
                new FileSystemAccessRule(
                    user,
                    FileSystemRights.FullControl,
                    InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit,
                    PropagationFlags.None,
                    AccessControlType.Allow
                )
            );
            new DirectoryInfo(path).Create(security);
            return;
        }

        Directory.CreateDirectory(
            path,
            UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute
        );
    }

    private static void EnsureInitialTaxKey(string directory)
    {
        var keyPath = Path.Combine(directory, "1.key");
        if (File.Exists(keyPath))
        {
            return;
        }
        if (Directory.EnumerateFiles(directory, "*.key").Any() && !File.Exists(keyPath))
        {
            throw new InvalidOperationException(
                "The initial Development tax-profile key is missing. Configure the existing key version."
            );
        }

        // Publish a complete key without replacing one created by another process.
        var temporaryPath = Path.Combine(directory, $".{Guid.NewGuid():N}.tmp");
        var key = RandomNumberGenerator.GetBytes(32);
        try
        {
            File.WriteAllBytes(temporaryPath, key);
            File.Move(temporaryPath, keyPath);
        }
        catch (IOException) when (File.Exists(keyPath))
        {
        }
        finally
        {
            CryptographicOperations.ZeroMemory(key);
            File.Delete(temporaryPath);
        }
    }

    /// <summary>Returns true when the process was run as a backfill job.</summary>
    public static async Task<bool> RunTaxProfileBackfillIfRequestedAsync(this WebApplication app)
    {
        if (app.Configuration.GetValue("ContentProtection:BackfillOnly", false))
        {
            var converted = await WorkflowContentBackfill.RunAsync(
                app.Services,
                app.Lifetime.ApplicationStopping
            );
            app.Logger.LogInformation(
                "Workflow content backfill completed. Converted values: {Count}",
                converted
            );
            return true;
        }
        if (!app.Configuration.GetValue("TaxProfileEncryption:BackfillOnly", false))
        {
            return false;
        }

        var count = await TaxProfileBackfill.RunAsync(
            app.Services,
            app.Lifetime.ApplicationStopping
        );
        app.Logger.LogInformation("Tax profile backfill completed. Converted rows: {Count}", count);
        return true;
    }
}
