using System.Diagnostics;
using Caps.Workflow.Domain.Exceptions;

namespace Caps.Workflow.Infrastructure.Documents;

internal static class DocumentExportSandbox
{
    private static readonly SemaphoreSlim Slot = new(1, 1);
    private static readonly int MaxOutput =
        (50 * 1024 * 1024) + DocumentExportRequest.ResponseHeader.Length;

    public static byte[] Run(byte[] payload, CancellationToken ct, TimeSpan? timeout = null) =>
        Run(() => payload, ct, timeout);

    public static byte[] Run(
        Func<byte[]> serialize,
        CancellationToken ct,
        TimeSpan? timeout = null
    ) =>
        RunSerializedAsync(
                _ => Task.FromResult(serialize()),
                timeout ?? TimeSpan.FromSeconds(60),
                ct
            )
            .GetAwaiter()
            .GetResult();

    public static Task<byte[]> RunAsync(
        Func<CancellationToken, Task<byte[]>> serialize,
        CancellationToken ct
    ) => RunSerializedAsync(serialize, TimeSpan.FromSeconds(60), ct);

    private static async Task<byte[]> RunSerializedAsync(
        Func<CancellationToken, Task<byte[]>> serialize,
        TimeSpan timeout,
        CancellationToken ct
    )
    {
        if (!Slot.Wait(0, ct))
            throw WorkflowErrors.DocumentExportUnavailable();
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(
            timeout > TimeSpan.Zero && timeout <= TimeSpan.FromSeconds(60)
                ? timeout
                : TimeSpan.FromSeconds(60)
        );
        byte[] payload;
        try
        {
            payload = await serialize(deadline.Token);
            deadline.Token.ThrowIfCancellationRequested();
            if (payload.Length > 80 * 1024 * 1024)
                throw WorkflowErrors.DocumentExportUnavailable();
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            Slot.Release();
            throw WorkflowErrors.DocumentExportUnavailable();
        }
        catch
        {
            Slot.Release();
            throw;
        }
        try
        {
            return await RunProcessAsync(payload, timeout, deadline.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw WorkflowErrors.DocumentExportUnavailable();
        }
    }

    private static async Task<byte[]> RunProcessAsync(
        byte[] payload,
        TimeSpan timeout,
        CancellationToken ct
    )
    {
        var name = $"caps-export-{Guid.NewGuid():N}";
        var config = Path.Combine(Path.GetTempPath(), name);
        Directory.CreateDirectory(config);
        var started = false;
        var stopped = false;
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(
            timeout > TimeSpan.Zero && timeout <= TimeSpan.FromSeconds(60)
                ? timeout
                : TimeSpan.FromSeconds(60)
        );
        var image =
            Environment.GetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE")
            ?? "caps-file-export:fix03e2";
        string[] arguments =
        [
            "run",
            "--pull=never",
            "--name",
            name,
            "--interactive",
            "--init",
            "--network=none",
            "--ipc=none",
            "--read-only",
            "--user=65532:65532",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--pids-limit=64",
            "--cpus=1",
            "--memory=512m",
            "--memory-swap=512m",
            "--log-driver=none",
            "--ulimit=nofile=256:256",
            "--stop-timeout=0",
            "--tmpfs=/work:rw,noexec,nosuid,nodev,size=224m,mode=1777",
            "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777",
            "--workdir=/work",
            "--env=HOME=/work",
            "--env=TMPDIR=/work",
            "--env=TMP=/work",
            "--env=TEMP=/work",
            "--env=DOTNET_EnableDiagnostics=0",
            image,
        ];
        using var process = new Process { StartInfo = StartInfo(config, arguments) };
        var result = Array.Empty<byte>();
        var failed = false;
        var rejected = false;
        var rejection = TemplateRejection.Unsupported;
        Task<byte[]>[] drains = [];
        try
        {
            if (
                string.IsNullOrWhiteSpace(image)
                || image.StartsWith('-')
                || image.Any(char.IsWhiteSpace)
            )
            {
                throw WorkflowErrors.DocumentExportUnavailable();
            }
            started = process.Start();
            if (!started)
            {
                throw WorkflowErrors.DocumentExportUnavailable();
            }
            var output = DrainAsync(process.StandardOutput.BaseStream, MaxOutput, deadline);
            var errors = DrainAsync(process.StandardError.BaseStream, 64 * 1024, deadline);
            drains = [output, errors];
            await process.StandardInput.BaseStream.WriteAsync(payload, deadline.Token);
            process.StandardInput.Close();
            await process.WaitForExitAsync(deadline.Token);
            result = await output;
            var diagnostic = await errors;
            rejected = process.ExitCode == 2 && result.Length == 0;
            if (rejected)
            {
                rejection = System.Text.Encoding.ASCII.GetString(diagnostic).Trim() switch
                {
                    nameof(TemplateRejection.InvalidFormat) => TemplateRejection.InvalidFormat,
                    nameof(TemplateRejection.SizeLimit) => TemplateRejection.SizeLimit,
                    nameof(TemplateRejection.EmbeddedFont) => TemplateRejection.EmbeddedFont,
                    nameof(TemplateRejection.LegacyDrawing) => TemplateRejection.LegacyDrawing,
                    _ => TemplateRejection.Unsupported,
                };
            }
            if (
                !rejected
                && (
                    process.ExitCode != 0
                    || result.Length <= DocumentExportRequest.ResponseHeader.Length
                    || !result.AsSpan().StartsWith(DocumentExportRequest.ResponseHeader)
                )
            )
            {
                throw WorkflowErrors.DocumentExportUnavailable();
            }
        }
        catch (Exception)
        {
            failed = true;
        }
        finally
        {
            // Docker owns the PID namespace/cgroup, including LibreOffice descendants.
            stopped = !started || await RemoveAsync(config, name);
            if (started && !process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                using var stopDeadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                try
                {
                    await process.WaitForExitAsync(stopDeadline.Token);
                }
                catch (OperationCanceledException)
                {
                    stopped = false;
                }
            }
            await deadline.CancelAsync();
            try
            {
                _ = await Task.WhenAll(drains);
            }
            catch (Exception)
            {
                failed = true;
            }
            try
            {
                Directory.Delete(config, recursive: true);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            if (stopped)
            {
                Slot.Release();
            }
        }
        if (!stopped)
        {
            // Fail closed until this parent restarts if container cleanup cannot be verified.
            throw WorkflowErrors.DocumentExportUnavailable();
        }
        ct.ThrowIfCancellationRequested();
        if (failed)
        {
            throw WorkflowErrors.DocumentExportUnavailable();
        }
        if (rejected)
        {
            throw rejection switch
            {
                TemplateRejection.InvalidFormat => WorkflowErrors.TemplateFormatInvalid(),
                TemplateRejection.SizeLimit => WorkflowErrors.TemplateTooLarge(),
                TemplateRejection.EmbeddedFont => WorkflowErrors.TemplateEmbeddedFont(),
                TemplateRejection.LegacyDrawing => WorkflowErrors.TemplateLegacyDrawing(),
                _ => WorkflowErrors.TemplatePackageUnsafe(),
            };
        }
        return result.AsSpan(DocumentExportRequest.ResponseHeader.Length).ToArray();
    }

    private static async Task<byte[]> DrainAsync(
        Stream stream,
        int limit,
        CancellationTokenSource deadline
    )
    {
        await using var output = new MemoryStream();
        var chunk = new byte[65536];
        int count;
        while ((count = await stream.ReadAsync(chunk, deadline.Token)) > 0)
        {
            if (output.Length + count > limit)
            {
                await deadline.CancelAsync();
                throw WorkflowErrors.DocumentExportUnavailable();
            }
            output.Write(chunk, 0, count);
        }
        return output.ToArray();
    }

    private static ProcessStartInfo StartInfo(string config, IEnumerable<string> arguments)
    {
        var info = new ProcessStartInfo("docker")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        info.Environment.Clear();
        foreach (var key in new[] { "PATH", "SystemRoot", "WINDIR" })
        {
            if (Environment.GetEnvironmentVariable(key) is { } value)
            {
                info.Environment[key] = value;
            }
        }
        foreach (var key in new[] { "DOCKER_CONFIG", "HOME", "USERPROFILE", "TMP", "TEMP" })
        {
            info.Environment[key] = config;
        }
        foreach (var argument in arguments)
        {
            info.ArgumentList.Add(argument);
        }
        return info;
    }

    private static async Task<bool> RemoveAsync(string config, string name)
    {
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            using var process = Process.Start(StartInfo(config, ["rm", "--force", name]));
            if (process is null)
            {
                return false;
            }
            await process.WaitForExitAsync(timeout.Token);
            if (process.ExitCode == 0)
            {
                return true;
            }
            using var probe = Process.Start(
                StartInfo(
                    config,
                    ["ps", "--all", "--filter", $"name=^/{name}$", "--format", "{{.Names}}"]
                )
            );
            if (probe is null)
            {
                return false;
            }
            var names = await probe.StandardOutput.ReadToEndAsync(timeout.Token);
            await probe.WaitForExitAsync(timeout.Token);
            return probe.ExitCode == 0 && string.IsNullOrWhiteSpace(names);
        }
        catch (Exception ex)
            when (ex is OperationCanceledException or System.ComponentModel.Win32Exception)
        {
            return false;
        }
    }
}
