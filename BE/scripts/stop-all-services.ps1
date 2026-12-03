<#
.SYNOPSIS
    Stops only backend service processes belonging to this repository.
#>
$ErrorActionPreference = "Stop"
$beRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..")).TrimEnd('\') + '\'
$crawlerRoot = [IO.Path]::GetFullPath((Join-Path $beRoot "..\crawler")).TrimEnd('\') + '\'
$hostNames =@("Caps.Auth.Api.exe", "Caps.Expert.Api.exe", "Caps.Billing.Api.exe", "Caps.Workflow.Api.exe", "ingestion.exe", "gateway.exe", "notification.exe", "cronjob.exe", "rag-query.exe", "read.exe")
# Match executable locations and dotnet run project paths; never stop every dotnet process on the machine.
$allProcesses = Get-CimInstance Win32_Process
$processes = $allProcesses | Where-Object {
    ($_.Name -in $hostNames -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($beRoot, [StringComparison]::OrdinalIgnoreCase)) -or
    ($_.Name -eq "dotnet.exe" -and $_.CommandLine -and $_.CommandLine.Contains("--project") -and $_.CommandLine.Replace('/', '\').IndexOf($beRoot, [StringComparison]::OrdinalIgnoreCase) -ge 0) -or
    ($_.Name -eq "python.exe" -and $_.CommandLine -and $_.CommandLine.Contains("worker.py") -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($crawlerRoot, [StringComparison]::OrdinalIgnoreCase))
}
# The venv python.exe is a launcher that runs the real interpreter as a child process.
$workerLauncherIds = @($processes | Where-Object { $_.Name -eq "python.exe" } | ForEach-Object { $_.ProcessId })
$processes = @($processes) + @($allProcesses | Where-Object { $_.ParentProcessId -in $workerLauncherIds -and $_.Name -eq "python.exe" })
foreach ($process in $processes) {
    Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
}
Write-Host "Stopped $(@($processes).Count) repository backend processes." -ForegroundColor Green
