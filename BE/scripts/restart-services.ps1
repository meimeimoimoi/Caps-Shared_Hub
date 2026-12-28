
<#
.SYNOPSIS
    Restart selected backend services belonging to this repository.

.EXAMPLE
    .\restart-services.ps1 -Service workflow,rag-query

.EXAMPLE
    .\restart-services.ps1 -Service auth

.EXAMPLE
    .\restart-services.ps1 -All
#>

param(
    [string[]]$Service,
    [switch]$All
)

$ErrorActionPreference = "Stop"

# Resolve backend root directory.
$beRoot = [IO.Path]::GetFullPath(
    (Join-Path $PSScriptRoot "..")
).TrimEnd('\') + '\'

$logDir = [IO.Path]::GetFullPath(
    (Join-Path $beRoot "..\.tmp\services")
)

# Service configuration.
$serviceMap = @{
    "auth" = @{
        Port = 5194
        Path = "auth\Api\Api.csproj"
    }
    "expert" = @{
        Port = 5198
        Path = "expert\Api\Api.csproj"
    }
    "billing" = @{
        Port = 5220
        Path = "billing\Api\Api.csproj"
    }
    "workflow" = @{
        Port = 5030
        Path = "workflow\Api\Api.csproj"
    }
    "ingestion" = @{
        Port = 5004
        Path = "ingestion\ingestion.csproj"
    }
    "gateway" = @{
        Port = 5190
        Path = "gateway\gateway.csproj"
    }
    "notification" = @{
        Port = 5100
        Path = "notification\notification.csproj"
    }
    "cronjob" = @{
        Port = 5102
        Path = "cronjob\cronjob.csproj"
    }
    "rag-query" = @{
        Port = 5104
        Path = "rag-query\rag-query.csproj"
    }
    "read" = @{
        Port = 5106
        Path = "read\read.csproj"
    }
}

# Validate parameters.
if ($All -and $Service) {
    throw "Use either -All or -Service, not both."
}

if (-not $All -and -not $Service) {
    throw "Specify -Service <names> or -All."
}

$selectedServices = if ($All) {
    @("auth", "expert", "billing", "workflow", "ingestion",
      "gateway", "notification", "cronjob", "rag-query", "read")
} else {
    @($Service)
}

# Validate selected service names.
foreach ($name in $selectedServices) {
    if (-not $serviceMap.ContainsKey($name)) {
        throw "Unknown service: $name"
    }
}

# Create log directory.
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

Write-Host ""
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "          CAPS SERVICE RESTARTER                  " -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

# Return matching dotnet processes for an exact project path.
function Get-ServiceProcesses {
    param(
        [string]$ProjectPath
    )

    $normalizedPath = $ProjectPath.Replace('/', '\')

    return @(
        Get-CimInstance Win32_Process | Where-Object {
            $_.Name -eq "dotnet.exe" -and
            $_.CommandLine -and
            $_.CommandLine.Contains("--project") -and
            $_.CommandLine.Replace('/', '\').IndexOf(
                $normalizedPath,
                [StringComparison]::OrdinalIgnoreCase
            ) -ge 0
        }
    )
}

# Restart each selected service.
$failedServices = @()

foreach ($name in $selectedServices) {

    $svc = $serviceMap[$name]

    $projectPath = [IO.Path]::GetFullPath(
        (Join-Path $beRoot $svc.Path)
    )

    Write-Host ""
    Write-Host "[$name] Processing..." -ForegroundColor Yellow

    # Validate project.
    if (-not (Test-Path -LiteralPath $projectPath -PathType Leaf)) {
        Write-Host "Project not found: $projectPath" -ForegroundColor Red
        $failedServices += $name
        continue
    }

    # Find existing service process.
    $processes = @(Get-ServiceProcesses -ProjectPath $projectPath)

    # Stop matching processes and their child processes.
    foreach ($process in $processes) {

        Write-Host "Stopping PID $($process.ProcessId)..." -ForegroundColor DarkYellow

        & taskkill.exe /PID $process.ProcessId /T /F 2>$null | Out-Null

        if ($LASTEXITCODE -ne 0) {
            Write-Host "Warning: taskkill returned a non-zero exit code." -ForegroundColor Yellow
        }
    }

    # Wait for old processes to exit.
    $stopDeadline = (Get-Date).AddSeconds(10)

    do {
        Start-Sleep -Milliseconds 500
        $remaining = @(Get-ServiceProcesses -ProjectPath $projectPath)
    } while ($remaining.Count -gt 0 -and (Get-Date) -lt $stopDeadline)

    if ($remaining.Count -gt 0) {
        Write-Host "Could not stop old process for $name." -ForegroundColor Red
        $failedServices += $name
        continue
    }

    Write-Host "Old process stopped." -ForegroundColor Green

    # Ensure the target port is free before starting.
    $portOwner = @(
        Get-NetTCPConnection -LocalPort $svc.Port -State Listen -ErrorAction SilentlyContinue
    )

    if ($portOwner.Count -gt 0) {
        Write-Host "Port $($svc.Port) is still occupied. Skipping startup." -ForegroundColor Red
        $failedServices += $name
        continue
    }

    # Start service.
    Write-Host "Starting $name on port $($svc.Port)..." -ForegroundColor Cyan

    $stdout = Join-Path $logDir "$name.log"
    $stderr = Join-Path $logDir "$name.error.log"

    $previousEnvironment = $env:ASPNETCORE_ENVIRONMENT

    try {
        $env:ASPNETCORE_ENVIRONMENT = "Development"

        $arguments = @(
            "run",
            "--project",
            ('"' + $projectPath + '"'),
            "--no-build",
            "--no-launch-profile",
            "--",
            "--urls",
            "http://localhost:$($svc.Port)"
        )

        $newProcess = Start-Process `
            -FilePath "dotnet" `
            -ArgumentList $arguments `
            -WorkingDirectory $beRoot `
            -WindowStyle Hidden `
            -PassThru `
            -RedirectStandardOutput $stdout `
            -RedirectStandardError $stderr

        # Wait for process startup.
        Start-Sleep -Seconds 2
        $newProcess.Refresh()

        if ($newProcess.HasExited) {
            Write-Host "Startup failed. Check $stderr" -ForegroundColor Red
            $failedServices += $name
            continue
        }

        Write-Host "Process started. PID: $($newProcess.Id)" -ForegroundColor Green

    } catch {
        Write-Host "Startup error: $_" -ForegroundColor Red
        $failedServices += $name
    } finally {
        $env:ASPNETCORE_ENVIRONMENT = $previousEnvironment
    }
}

# Final summary.
Write-Host ""
Write-Host "==================================================" -ForegroundColor Cyan

if ($failedServices.Count -eq 0) {
    Write-Host "All selected services started successfully." -ForegroundColor Green
} else {
    Write-Host "Some services failed: $($failedServices -join ', ')" -ForegroundColor Red
    Write-Host "Check logs in: $logDir" -ForegroundColor Yellow
}

Write-Host "==================================================" -ForegroundColor Cyan
