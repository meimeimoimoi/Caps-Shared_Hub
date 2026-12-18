[CmdletBinding()]
param(
    [ValidateSet('Configure', 'Workflow', 'Billing', 'Notification')]
    [string]$Service = 'Configure'
)

$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$directory = Join-Path $repo '.tmp/d03-sources-local'
$profilePath = Join-Path $directory 'sources.json'
$archivePath = Join-Path $directory 'archive.compose.yml'
$billingOrigin = 'http://127.0.0.1:15220'
$notificationOrigin = 'http://127.0.0.1:15100'
$archiveOrigin = 'http://127.0.0.1:18888'

if ($Service -eq 'Configure') {
    git -C $repo check-ignore -q -- '.tmp/d03-sources-local/sources.json'
    if ($LASTEXITCODE -ne 0) {
        throw 'The local secret profile must be excluded by Git before creating it.'
    }

    $null = New-Item -ItemType Directory -Path $directory -Force
    if (!(Test-Path -LiteralPath $profilePath)) {
        $profile = [ordered]@{
            Database = 'd03-' + [Guid]::NewGuid().ToString('N').Substring(0, 12)
            BillingKey = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
            NotificationKey = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        }
        $json = ConvertTo-Json -InputObject $profile
        $stream = [IO.File]::Open($profilePath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try {
            $bytes = [Text.Encoding]::UTF8.GetBytes($json)
            $stream.Write($bytes, 0, $bytes.Length)
        } finally {
            $stream.Dispose()
        }
    }

    if (!(Test-Path -LiteralPath $archivePath)) {
        @'
name: d03-local-source-archive
services:
  audit-filer:
    image: chrislusf/seaweedfs:3.97
    pull_policy: never
    command: server -dir=/data -ip=127.0.0.1 -ip.bind=0.0.0.0 -filer
    ports:
      - "127.0.0.1:18888:8888"
    volumes:
      - archive-data:/data
volumes:
  archive-data:
'@ | Set-Content -LiteralPath $archivePath -Encoding utf8NoBOM
    }
}

$profile = Get-Content -LiteralPath $profilePath -Raw | ConvertFrom-Json
if ($profile.Database -cnotmatch '^d03-[a-f0-9]{12}$' -or
    $profile.BillingKey -cnotmatch '^[0-9A-F]{64}$' -or
    $profile.NotificationKey -cnotmatch '^[0-9A-F]{64}$' -or
    $profile.BillingKey -ceq $profile.NotificationKey) {
    throw 'Invalid isolated D03 source profile.'
}

if ($Service -eq 'Configure') {
    [pscustomobject]@{
        FixtureDatabase = $profile.Database
        Billing = $billingOrigin
        Notification = $notificationOrigin
        ArchiveFiler = $archiveOrigin
        ProfilePath = $profilePath
        ArchiveCompose = $archivePath
    }
    return
}

if ([string]::IsNullOrWhiteSpace($env:ConnectionStrings__Postgres)) {
    throw 'Set the PostgreSQL connection for the isolated D03 database in this shell first.'
}
$connection = [System.Data.Common.DbConnectionStringBuilder]::new()
$connection.set_ConnectionString($env:ConnectionStrings__Postgres)
$dbHost = $null
$database = $null
if (!$connection.TryGetValue('Host', [ref]$dbHost) -or
    !$connection.TryGetValue('Database', [ref]$database) -or
    $database -cne $profile.Database -or $dbHost -notin @('127.0.0.1', '::1')) {
    throw "Use the isolated loopback database $($profile.Database) for this profile."
}

$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:DOTNET_ENVIRONMENT = 'Development'
$env:SensitiveAudit__RetentionEnabled = 'false'
switch ($Service) {
    'Workflow' {
        $env:D03__Sources__BillingUrl = $billingOrigin
        $env:D03__Sources__BillingKey = $profile.BillingKey
        $env:D03__Sources__NotificationUrl = $notificationOrigin
        $env:D03__Sources__NotificationKey = $profile.NotificationKey
        $env:D03__Sources__ArchiveFilerUrl = $archiveOrigin
    }
    'Billing' {
        $env:ASPNETCORE_URLS = $billingOrigin
        $env:InternalApi__Key = $profile.BillingKey
    }
    'Notification' {
        $env:ASPNETCORE_URLS = $notificationOrigin
        $env:InternalApi__Key = $profile.NotificationKey
    }
}

Write-Output "Loaded the $Service source settings for $($profile.Database) in this shell."
