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

            var stdout = DrainAsync(process.StandardOutput.BaseStream, process);
            var stderr = DrainAsync(process.StandardError.BaseStream, process);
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

                throw new TimeoutException("Document conversion exceeded its deadline.");
            }
            Task.WhenAll(stdout, stderr).GetAwaiter().GetResult();

            var outputPath = Path.Combine(workDir, "document.pdf");
            if (process.ExitCode != 0 || !File.Exists(outputPath))
            {
                return null;
            }
            if (new FileInfo(outputPath).Length > 50 * 1024 * 1024)
            {
                throw new InvalidDataException("Document conversion exceeded its output limit.");
            }
            return File.ReadAllBytes(outputPath);
        }
        catch (TimeoutException)
        {
            throw;
        }
        catch (InvalidDataException)
        {
            throw;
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

    private static async Task DrainAsync(Stream stream, Process process)
    {
        var chunk = new byte[4096];
        var total = 0;
        int count;
        while ((count = await stream.ReadAsync(chunk)) > 0)
        {
            total += count;
            if (total > 64 * 1024)
            {
                process.Kill(entireProcessTree: true);
                throw new InvalidDataException("Document conversion exceeded its log limit.");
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
