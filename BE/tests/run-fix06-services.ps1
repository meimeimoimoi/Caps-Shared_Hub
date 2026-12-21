$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'Fix06.IntegrationTests'
$db = 'd03-' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$secret = [Guid]::NewGuid().ToString('N')
$previous = $env:FIX06_DISPOSABLE_DB
$previousContainer = $env:FIX06_POSTGRES_CONTAINER
$previousMail = $env:FIX06_MAILPIT
$mail = $null
$storage = $null
$oldStore = $env:FIX06_S3
$storeFolder = Join-Path ([IO.Path]::GetTempPath()) "$db-files"
$null = New-Item -Path $storeFolder -ItemType Directory
$id = docker run --pull=never -d --rm --name $db -e "POSTGRES_DB=$db" -e "POSTGRES_PASSWORD=$secret" -p '127.0.0.1::5432' --tmpfs '/var/lib/postgresql/data' postgres:17
if ($LASTEXITCODE -ne 0 -or $id -notmatch '^[a-f0-9]{64}$') { throw 'Could not start disposable database' }
try {
    @{ identities = @(@{ name = $db; credentials = @(@{ accessKey = $db; secretKey = $secret }); actions = @('Admin') }) } |
        ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $storeFolder 's3.json') -Encoding utf8NoBOM
    $storage = docker run --rm -d --pull=never --name "$db-storage" -p '127.0.0.1::8333' --tmpfs '/data' --mount "type=bind,source=$storeFolder,target=/config,readonly" chrislusf/seaweedfs:3.97 server -dir=/data -s3 -s3.config=/config/s3.json -ip=127.0.0.1 -ip.bind=127.0.0.1 -s3.ip.bind=0.0.0.0 -volume.max=30 -master.volumeSizeLimitMB=8 -volume.fileSizeLimitMB=8
    if ($LASTEXITCODE -ne 0 -or $storage -notmatch '^[a-f0-9]{64}$') { throw 'Failed to start fixture storage' }
    $env:FIX06_S3 = (docker port $storage 8333/tcp).Split(':')[-1]
    $mail = docker run --pull=never -d --rm --name "$db-mail" -p '127.0.0.1::1025' -p '127.0.0.1::8025' axllent/mailpit:v1.21
    if ($LASTEXITCODE -ne 0 -or $mail -notmatch '^[a-f0-9]{64}$') { throw 'Failed to start disposable mailbox' }
    $env:FIX06_MAILPIT = (docker port $mail 1025/tcp).Split(':')[-1]
    $ui = (docker port $mail 8025/tcp).Split(':')[-1]
    $port = (docker port $id 5432/tcp).Split(':')[-1]
    for ($i = 0; $i -lt 50; $i++) {
        docker exec $id pg_isready -h 127.0.0.1 -U postgres -d $db *> $null
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Milliseconds 400
    }
    if ($LASTEXITCODE -ne 0) { throw 'Timed out starting fixture' }
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        try {
            $res = Invoke-WebRequest -Uri "http://127.0.0.1:$($env:FIX06_S3)/" -SkipHttpErrorCheck -TimeoutSec 2
            if ($res.StatusCode -lt 500) { $ready=$true; break }
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    if (!$ready) { throw 'Fixture storage did not start' }
    $env:FIX06_DISPOSABLE_DB = "Host=127.0.0.1;Port=$port;Database=$db;Username=postgres;Password=$secret"
    $env:FIX06_POSTGRES_CONTAINER = $id
    dotnet run --no-build --project $project
    if ($LASTEXITCODE -ne 0) { throw 'FIX06 service fixture failed' }
    # Exercise PostgreSQL's native dump/restore entirely inside the disposable container.
    $archiveFile = '/var/lib/postgresql/data/official-local.dump'
    docker exec $id pg_dump -U postgres -d $db -Fc -n official_local -f $archiveFile
    if ($LASTEXITCODE -ne 0) { throw 'Snapshot dump failed' }
    docker exec $id createdb -U postgres archive_probe
    if ($LASTEXITCODE -ne 0) { throw 'Isolated archive target failed' }
    docker exec $id pg_restore --exit-on-error -U postgres -d archive_probe $archiveFile
    if ($LASTEXITCODE -ne 0) { throw 'Snapshot restore failed' }
    $fingerprint = @"
SELECT count(*) || ':' || encode(sha256(convert_to(
    string_agg(row_to_json(s)::text, '|' ORDER BY case_id, version_id), 'UTF8')), 'hex')
FROM official_local.snapshot s;
"@
    $original = docker exec $id psql -AtX -U postgres -d $db -v ON_ERROR_STOP=1 -c $fingerprint
    if ($LASTEXITCODE -ne 0 -or $original -notmatch '^2:[0-9a-f]{64}$') { throw 'Unexpected archive inventory' }
    $restored = docker exec $id psql -AtX -U postgres -d archive_probe -v ON_ERROR_STOP=1 -c $fingerprint
    if ($LASTEXITCODE -ne 0 -or $restored -cne $original) { throw 'Restored archive differs from the original' }
    $guard = docker exec $id psql -AtX -U postgres -d archive_probe -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_trigger WHERE tgrelid='official_local.snapshot'::regclass AND tgname='snapshot_readonly' AND tgenabled='O'"
    if ($LASTEXITCODE -ne 0 -or $guard -ne '1') { throw 'Archived snapshot guard not restored' }
    Write-Output 'PASS isolated PostgreSQL restore preserves both sealed rows and the read-only trigger'
    $inbox = Invoke-RestMethod -Uri "http://127.0.0.1:$ui/api/v1/messages"
    if ($inbox.total -ne 7) { throw 'Expected seven messages' }
    $codes = 0
    foreach ($row in $inbox.messages) {
        $message = Invoke-RestMethod -Uri "http://127.0.0.1:$ui/api/v1/message/$($row.ID)"
        if ($message.To.Count -ne 1 -or $message.To[0].Address -ne 'fixture@example.invalid' -or !$message.HTML -or !$message.Text -or
            ($message | ConvertTo-Json -Depth 5) -match 'PRIVATE_MARKER_06' -or $message.Attachments.Count -gt 0) { throw 'Unexpected mailbox contents' }
        if (($message.Text -match '123456') -ne ($message.HTML -match '123456') -or $message.Subject -match '123456') { throw 'Unexpected code placement' }
        if ($message.Text -match '123456') {
            if (($message.Text + $message.HTML) -match 'https://example\.invalid/(verify|account|me)') { throw 'Unexpected action link alongside code' }
            $codes++
        }
    }
    if ($codes -ne 1) { throw 'Unexpected distribution of verification code' }
    Write-Output 'PASS isolated Mailpit delivery, recipient and private marker check, plain text and HTML'
} finally {
    $env:FIX06_POSTGRES_CONTAINER = $previousContainer
    $env:FIX06_S3 = $oldStore
    if ($storage -match '^[a-f0-9]{64}$') { docker stop $storage | Out-Null }
    $env:FIX06_MAILPIT = $previousMail
    if ($mail -match '^[a-f0-9]{64}$') { docker stop $mail | Out-Null }
    $env:FIX06_DISPOSABLE_DB = $previous
    docker stop $id | Out-Null
}
