using System.Diagnostics;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>
/// Converts a filled DOCX document into PDF using headless LibreOffice when available in the runtime
/// environment so the exported PDF keeps 100% of the sample Word template layout.
/// </summary>
internal static class DocxToPdfConverter
{
    private const int ConvertTimeoutMs = 30_000;

    public static byte[]? TryConvert(byte[] docxBytes)
    {
        var sofficePath = ResolveExecutable();
        if (sofficePath is null)
        {
            return null;
        }

        var workDir = Path.Combine(Path.GetTempPath(), $"caps-docx-pdf-{Guid.NewGuid():N}");
        var profileDir = Path.Combine(workDir, "profile");
        Directory.CreateDirectory(profileDir);

        try
        {
            var inputPath = Path.Combine(workDir, "document.docx");
            File.WriteAllBytes(inputPath, docxBytes);

            var profileUri = new Uri(profileDir).AbsoluteUri;
            var startInfo = new ProcessStartInfo
            {
                FileName = sofficePath,
                Arguments =
                    $"--headless --nologo --nodefault --norestore --nofirststartwizard \"-env:UserInstallation={profileUri}\" --convert-to pdf --outdir \"{workDir}\" \"{inputPath}\"",
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };

            using var process = Process.Start(startInfo);
            if (process is null)
            {
                return null;
            }

            if (!process.WaitForExit(ConvertTimeoutMs))
            {
                try
                {
                    process.Kill(entireProcessTree: true);
                }
                catch
                {
                    // Best-effort cleanup on timed-out conversion process
                }

                return null;
            }

            var outputPath = Path.Combine(workDir, "document.pdf");
            return process.ExitCode == 0 && File.Exists(outputPath)
                ? File.ReadAllBytes(outputPath)
                : null;
        }
        catch
        {
            return null;
        }
        finally
        {
            try
            {
                if (Directory.Exists(workDir))
                {
                    Directory.Delete(workDir, recursive: true);
                }
            }
            catch
            {
                // Best-effort temp directory cleanup
            }
        }
    }

    private static string? ResolveExecutable()
    {
        var configured = Environment.GetEnvironmentVariable("LIBREOFFICE_PATH");
        if (!string.IsNullOrWhiteSpace(configured) && File.Exists(configured))
        {
            return configured;
        }

        string[] candidates =
        [
            @"C:\Program Files\LibreOffice\program\soffice.exe",
            @"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
            "/usr/bin/soffice",
            "/usr/bin/libreoffice",
            "/usr/local/bin/soffice",
        ];

        foreach (var candidate in candidates)
        {
            if (File.Exists(candidate))
            {
                return candidate;
            }
        }

        return null;
    }
}
