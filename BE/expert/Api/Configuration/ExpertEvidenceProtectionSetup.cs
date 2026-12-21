using System.Security.AccessControl;
using System.Security.Principal;

namespace Caps.Expert.Api.Configuration;

/// <summary>Configures per-user evidence key storage for Development.</summary>
public static class ExpertEvidenceProtectionSetup
{
    /// <summary>Uses local application data when no evidence key location was configured.</summary>
    public static void ConfigureDevelopmentEvidenceProtection(this WebApplicationBuilder builder)
    {
        const string setting = "EvidenceProtection:KeyRingPath";
        if (!builder.Environment.IsDevelopment() || builder.Configuration[setting] is not null)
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

        var directory = Path.Combine(
            appData,
            "SharedHub",
            "application-keys",
            "expert",
            "evidence"
        );
        if (OperatingSystem.IsWindows())
        {
            using var identity = WindowsIdentity.GetCurrent();
            var user =
                identity.User ?? throw new InvalidOperationException("No current Windows user.");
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
            new DirectoryInfo(directory).Create(security);
        }
        else
        {
            Directory.CreateDirectory(
                directory,
                UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute
            );
        }
        builder.Configuration[setting] = directory;
    }
}
