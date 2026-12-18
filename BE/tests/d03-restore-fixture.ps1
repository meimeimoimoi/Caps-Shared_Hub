# This fixture runs only inside run-d03-synthetic-api.ps1 with isolated, generated data.
function Read-D03FixtureHashes {
    $result = & dotnet $fixturePath '--business-erasure-probe' $seed.SourceId $seed.ExtraId
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the fixture objects.' }
    return $result | Select-Object -Last 1 | ConvertFrom-Json
}

function Write-D03RecoveryReceipt($id, [bool]$erasure, [bool]$holds, [bool]$revocation) {
    $path = $env:D03Restore__ReceiptPath
    $temporary = "$path.next"
    @{
        RecoveryId = $id
        DecisionManifestSha256 = $env:D03Restore__DecisionManifestSha256
        ErasureVerified = $erasure
        HoldsVerified = $holds
        RevocationsVerified = $revocation
    } | ConvertTo-Json -Compress | Set-Content -LiteralPath $temporary -Encoding utf8NoBOM
    [IO.File]::Move($temporary, $path, $true)
}

function Assert-D03GatewayClosed($path, $role = 'Owner') {
    $reply = Call-Api 'GET' $path $role $null 503
    if ($reply.code -ne 'D03_RESTORE_QUARANTINED') { throw 'The restore gate did not deny the request.' }
}

function Read-D03JwtClaims($token) {
    $payload = $token.Split('.')[1].Replace('-', '+').Replace('_', '/')
    $payload = $payload.PadRight([int]([Math]::Ceiling($payload.Length / 4.0) * 4), '=')
    [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($payload)) | ConvertFrom-Json
}

function New-D03RefreshProbe($cookie, $uri) {
    $session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
    $session.Cookies.Add($uri, [Net.Cookie]::new($cookie.Name, $cookie.Value, $cookie.Path))
    return $session
}

function New-D03FixtureBackup {
    $hashes = Read-D03FixtureHashes
    Check ($hashes.SourceHash -and $hashes.ExtraHash) 'both fixture objects exist before the backup' | Write-Host
    $session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
    $secondSession = Call-Api 'POST' '/api/v1/auth/login' 'Missing' $accounts['Owner'] -WebSession $session
    $env:D03__RevokedToken = $secondSession.data.accessToken
    $claims = Read-D03JwtClaims $env:D03__RevokedToken
    $uri = [Uri]"http://127.0.0.1:$gatewayPort/api/v1/auth/refresh-token"
    $cookie = $session.Cookies.GetCookies($uri)['caps_refresh']
    if (!$cookie) { throw 'The Auth fixture did not issue a refresh cookie.' }
    $refreshProbe = New-D03RefreshProbe $cookie $uri
    $sharePath = "/api/v1/documents/$($seed.Id)/versions/$($seed.SourceId)/file"
    $null = Call-Api 'GET' $sharePath 'Missing' $null 401
    Check $true 'a copied authenticated file URL does not act as a public sharing link' | Write-Host
    $directory = (New-Item -ItemType Directory -Path (Join-Path $logs.FullName 'backup')).FullName
    $pgBackup = Join-Path $directory 'postgres.dump'
    $null = Docker-Checked exec $dbName pg_dump -U postgres -Fc -f /tmp/d03.fixture.dump $fixture
    $null = Docker-Checked cp "${dbName}:/tmp/d03.fixture.dump" $pgBackup
    $null = Docker-Checked stop -t 2 $seaweedName
    try {
        $null = Docker-Checked run --rm --pull=never --network none --volumes-from "${seaweedName}:ro" --mount "type=bind,source=$directory,target=/backup" --entrypoint sh 'redis:7-alpine' -c 'tar -cf /backup/seaweed.tar -C /data .'
    } finally { $null = Docker-Checked start $seaweedName }
    Wait-For $waitForSeaweed 'source SeaweedFS after backup'
    Check ((Get-Item -LiteralPath $pgBackup).Length -gt 0 -and (Get-Item -LiteralPath (Join-Path $directory 'seaweed.tar')).Length -gt 0) 'captured PostgreSQL dump and stopped SeaweedFS volume' | Write-Host
    return @{ Directory = $directory; PgDump = $pgBackup; Hashes = $hashes; RevocationKey = "caps:session:revoked:$($claims.jti)"; RefreshSession = $session; RefreshProbe = $refreshProbe; RefreshId = [Guid]$claims.sid; SharePath = $sharePath }
}

function Invoke-D03FixtureRestore($backup) {
    $latestHold = [Guid]::NewGuid()
    $holdBase = "/api/v1/admin/review-cases/$($seed.CaseId)/erasure-holds"
    $null = Call-Api 'POST' "$holdBase/$latestHold" 'Assignee' @{ emergency = $true } 204
    $state = Call-Api 'POST' "$requestPath/retry" 'Owner'
    Check (@($state.copies | Where-Object status -eq 'Held').Count -eq 1 -and @($state.copies | Where-Object status -eq 'Confirmed').Count -eq 1) 'post-backup evidence has one active hold and one confirmed deletion'
    $null = Call-Api 'POST' '/api/v1/auth/logout' 'Revoked' -WebSession $backup.RefreshSession
    $null = Call-Api 'GET' $requestPath 'Revoked' $null 401
    $deniedRefresh = Call-Api 'POST' '/api/v1/auth/refresh-token' 'Missing' $null 401 -WebSession $backup.RefreshProbe
    Check ($deniedRefresh.code -eq 'INVALID_CREDENTIALS') 'the logout revokes the supplied cookie rather than leaving it missing'
    $revocationValue = Docker-Checked exec $redis redis-cli GET $backup.RevocationKey
    $revocationExpiry = [long](Docker-Checked exec $redis redis-cli PEXPIRETIME $backup.RevocationKey)
    Check ($revocationValue -eq '1' -and $revocationExpiry -gt [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) 'logout created an authoritative revocation with an expiration'
    $documentId = [Guid]$seed.Id
    $sourceId = [Guid]$seed.SourceId
    $disputeId = [Guid]$seed.DisputeId
    $refreshId = $backup.RefreshId
    $refreshRevoked = Docker-Checked exec $dbName psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "SELECT revoked_at::text FROM identity.auth_refresh_token WHERE session_id='$refreshId';"
    Check ($null -ne $refreshRevoked -and $refreshRevoked -ne '') 'Auth persisted refresh-token revocation after logout'
    $grantFilter = "WHERE `"DisputeId`"='$disputeId' AND `"FileId`"='$sourceId'"
    $grantRevoked = Docker-Checked exec $dbName psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "SELECT `"RequestId`" IS NULL AND `"ApproverId`" IS NULL AND `"ExpiresAt`" IS NULL FROM review.dispute_file_access $grantFilter;"
    Check ($grantRevoked -eq 't') 'Workflow persisted revocation of the original-download grant'
    $probe = Get-Content -LiteralPath $env:D03_BROWSER_RESTORE_PROOFS -Raw | ConvertFrom-Json
    $staffClaims = Read-D03JwtClaims $env:D03__AssigneeToken
    $staffScope = "$(([Guid]$staffClaims.sub).ToString('N')):$(([Guid]$staffClaims.sid).ToString('N')):$($staffClaims.token_version)"
    $staffSessionKey = "caps:staff:session:$staffScope"
    $staffKeys = @($staffSessionKey, "caps:staff:action:${staffScope}:$($probe.beforeOpen)", "caps:staff:action:${staffScope}:$($probe.afterOpen)")
    $staffState = foreach ($key in $staffKeys) {
        $value = Docker-Checked exec $redis redis-cli GET $key
        $expiry = [long](Docker-Checked exec $redis redis-cli PEXPIRETIME $key)
        if (!$value -or $expiry -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) { throw 'A fixture probe proof expired.' }
        @{ Key = $key; Value = $value; Expiry = $expiry }
    }
    $latestState = Docker-Checked exec $dbName psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "SELECT state::text FROM workspace.document_erasure_local WHERE id='$documentId';"
    $recoveryId = [Guid]::NewGuid()
    $decisionDirectory = (New-Item -ItemType Directory -Path (Join-Path $logs.FullName 'recovery-decisions')).FullName
    $receiptDirectory = (New-Item -ItemType Directory -Path (Join-Path $logs.FullName 'recovery-receipts')).FullName
    $journalPath = Join-Path $decisionDirectory 'post-backup-journal.json'
    $revocationPath = Join-Path $decisionDirectory 'post-backup-revocations.json'
    $manifestPath = Join-Path $decisionDirectory 'manifest.json'
    $latestState | Set-Content -LiteralPath $journalPath -Encoding utf8NoBOM
    @{
        JwtKey = $backup.RevocationKey
        JwtValue = $revocationValue
        JwtExpiry = $revocationExpiry
        RefreshId = $refreshId
        RefreshRevokedAt = $refreshRevoked
        DisputeId = $disputeId
        SourceId = $sourceId
    } | ConvertTo-Json -Compress | Set-Content -LiteralPath $revocationPath -Encoding utf8NoBOM
    $decisions = @{
        RecoveryId = $recoveryId
        JournalSha256 = (Get-FileHash -LiteralPath $journalPath -Algorithm SHA256).Hash
        RevocationsSha256 = (Get-FileHash -LiteralPath $revocationPath -Algorithm SHA256).Hash
    }
    $decisions | ConvertTo-Json -Compress | Set-Content -LiteralPath $manifestPath -Encoding utf8NoBOM
    $manifestSha256 = (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash

    foreach ($service in $process, $auth, $gateway) { Stop-Process -InputObject $service; $service.WaitForExit() }
    $restoreDb = "$fixture-restore-pg"
    $restoreSeaweed = "$fixture-restore-sw"
    $restoreRedis = "$fixture-restore-redis"
    $null = Docker-Checked run -d --pull=never --name $restoreDb -e "POSTGRES_DB=$fixture" -e "POSTGRES_PASSWORD=$secret" -p '127.0.0.1::5432' --tmpfs '/var/lib/postgresql/data' 'postgres:17'
    $ownedContainers.Add($restoreDb)
    $null = Docker-Checked run -d --pull=never --name $restoreRedis -p '127.0.0.1::6379' 'redis:7-alpine'
    $ownedContainers.Add($restoreRedis)
    $null = Docker-Checked create --pull=never --name $restoreSeaweed -p '127.0.0.1::8333' --mount 'type=volume,destination=/data' --mount "type=bind,source=$($logs.FullName),target=/config,readonly" 'chrislusf/seaweedfs:3.97' server -dir=/data -s3 -s3.config=/config/s3.json -ip=127.0.0.1 -ip.bind=127.0.0.1 -s3.ip.bind=0.0.0.0 -volume.max=30 -master.volumeSizeLimitMB=8 -volume.fileSizeLimitMB=8
    $ownedContainers.Add($restoreSeaweed)
    $null = Docker-Checked run --rm --pull=never --network none --volumes-from $restoreSeaweed --mount "type=bind,source=$($backup.Directory),target=/backup,readonly" --entrypoint sh 'redis:7-alpine' -c 'tar -xf /backup/seaweed.tar -C /data'
    $null = Docker-Checked start $restoreSeaweed
    Wait-For { $null = docker exec $restoreDb pg_isready -h 127.0.0.1 -U postgres -d $fixture 2>$null; $LASTEXITCODE -eq 0 } 'restored PostgreSQL'
    $null = Docker-Checked cp $backup.PgDump "${restoreDb}:/tmp/d03.fixture.dump"
    $null = Docker-Checked exec $restoreDb pg_restore --exit-on-error -U postgres -d $fixture /tmp/d03.fixture.dump
    $pgPort = (Docker-Checked port $restoreDb '5432/tcp').Split(':')[-1]
    $seaweedPort = (Docker-Checked port $restoreSeaweed '8333/tcp').Split(':')[-1]
    $redisPort = (Docker-Checked port $restoreRedis '6379/tcp').Split(':')[-1]
    $env:ConnectionStrings__Postgres = "Host=127.0.0.1;Port=$pgPort;Database=$fixture;Username=postgres;Password=$secret"
    $env:ConnectionStrings__Redis = "127.0.0.1:$redisPort"
    $seaweed = "http://127.0.0.1:$seaweedPort"
    $env:Storage__ServiceUrl = $seaweed
    Wait-For $waitForSeaweed 'restored SeaweedFS'
    $rawHashes = Read-D03FixtureHashes
    Check ($rawHashes.SourceHash -eq $backup.Hashes.SourceHash -and $rawHashes.ExtraHash -eq $backup.Hashes.ExtraHash) 'unreconciled SeaweedFS restores both old objects byte-for-byte'
    $rawState = Docker-Checked exec $restoreDb psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "SELECT state::text FROM workspace.document_erasure_local WHERE id='$documentId';" | ConvertFrom-Json
    Check (@($rawState.Request.Holds).Count -eq 0 -and @($rawState.Request.Copies | Where-Object Status -ne 0).Count -eq 0) 'unreconciled PostgreSQL has neither the later hold nor the deletion result'
    $oldGrant = Docker-Checked exec $restoreDb psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "SELECT `"RequestId`" IS NOT NULL AND `"ApproverId`" IS NOT NULL AND `"ExpiresAt`">now() FROM review.dispute_file_access $grantFilter;"
    $oldRefresh = Docker-Checked exec $restoreDb psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "SELECT revoked_at IS NULL FROM identity.auth_refresh_token WHERE session_id='$refreshId';"
    Check ($oldGrant -eq 't' -and $oldRefresh -eq 't') 'old PostgreSQL backup still contains the approved original grant and an unrevoked refresh token'

    $script:auth = Start-FixtureAuth 3
    Wait-FixtureAuth $script:auth
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$gatewayPort"
    $env:D03Restore__Enabled = 'true'
    $env:D03Restore__RecoveryId = "$recoveryId"
    $env:D03Restore__ReceiptPath = Join-Path $receiptDirectory 'receipt.json'
    $env:D03Restore__DecisionManifestPath = $manifestPath
    $env:D03Restore__DecisionManifestSha256 = $manifestSha256
    $script:gateway = Start-Process -FilePath 'dotnet' -ArgumentList $gatewayArguments -WorkingDirectory (Split-Path -Parent $gatewayPath) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logs.FullName 'gateway-restore.log') -RedirectStandardError (Join-Path $logs.FullName 'gateway-restore.err')
    Wait-For { try { $null = Invoke-WebRequest "http://127.0.0.1:$gatewayPort/healthz" -TimeoutSec 3; $true } catch { $false } } 'quarantined Gateway'
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$apiPort"
    $script:process = Start-Api 3
    Wait-Api $script:process
    $null = Call-Api 'GET' $requestPath 'Revoked' -Direct
    Assert-D03GatewayClosed $requestPath 'Revoked'
    Assert-D03GatewayClosed $requestPath
    Assert-D03GatewayClosed '/readyz'
    Assert-D03GatewayClosed $backup.SharePath 'Missing'
    Assert-D03GatewayClosed $env:D03_BROWSER_ORIGINAL 'Assignee'
    $blockedRefresh = Call-Api 'POST' '/api/v1/auth/refresh-token' 'Missing' $null 503 -WebSession $backup.RefreshProbe
    Check ($blockedRefresh.code -eq 'D03_RESTORE_QUARANTINED') 'Gateway blocks refresh, copied file URLs and original downloads before reconciliation'
    Check $true 'quarantined Gateway blocks owner, stale JWT and readiness even when the restored backend responds'

    Write-D03RecoveryReceipt ([Guid]::NewGuid()) $true $true $true
    Assert-D03GatewayClosed $requestPath
    Check $true 'a completed receipt for a different recovery cannot open access'

    Stop-Process -InputObject $script:process
    $script:process.WaitForExit()

    if ((Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash -ne $manifestSha256 -or
        (Get-FileHash -LiteralPath $journalPath -Algorithm SHA256).Hash -ne $decisions.JournalSha256 -or
        (Get-FileHash -LiteralPath $revocationPath -Algorithm SHA256).Hash -ne $decisions.RevocationsSha256) {
        throw 'Recovery decision evidence changed. The fixture stays quarantined.'
    }
    $latestState = (Get-Content -LiteralPath $journalPath -Raw).Trim()
    $revocations = Get-Content -LiteralPath $revocationPath -Raw | ConvertFrom-Json -DateKind String
    if ($revocations.JwtKey -ne $backup.RevocationKey -or [Guid]$revocations.RefreshId -ne $refreshId -or
        [Guid]$revocations.DisputeId -ne $disputeId -or [Guid]$revocations.SourceId -ne $sourceId) {
        throw 'The revocation evidence belongs to another fixture.'
    }
    $revocationValue = $revocations.JwtValue
    $revocationExpiry = [long]$revocations.JwtExpiry
    $refreshRevoked = $revocations.RefreshRevokedAt
    & dotnet $fixturePath '--business-erasure-replay' $journalPath
    if ($LASTEXITCODE -ne 0) { throw 'Erasure replay failed. The fixture stays quarantined.' }
    $ledgerPayload = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($latestState))
    $null = Docker-Checked exec $restoreDb psql -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "UPDATE workspace.document_erasure_local SET state=convert_from(decode('$ledgerPayload','base64'),'UTF8')::jsonb WHERE id='$documentId';"
    $restoredHashes = Read-D03FixtureHashes
    Check ($restoredHashes.SourceHash -eq $backup.Hashes.SourceHash -and $null -eq $restoredHashes.ExtraHash) 'manual replay preserves held bytes and confirms the erased object absent'
    $script:process = Start-Api 4
    Wait-Api $script:process
    $restoredJournal = Docker-Checked exec $restoreDb psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "SELECT state::text FROM workspace.document_erasure_local WHERE id='$documentId';"
    Check ($restoredJournal -eq $latestState) 'restored PostgreSQL contains the exact current hold and erasure journal'
    $state = Call-Api 'POST' "$requestPath/retry" 'Owner' -Direct
    Check (@($state.copies | Where-Object status -eq 'Held').Count -eq 1 -and @($state.copies | Where-Object status -eq 'Confirmed').Count -eq 1) 'the restored workflow retains the held version on retry'
    Write-D03RecoveryReceipt $recoveryId $true $true $false
    $null = Call-Api 'GET' $requestPath 'Revoked' -Direct
    Assert-D03GatewayClosed $requestPath
    Assert-D03GatewayClosed $requestPath 'Revoked'
    Check $true 'confirmed erasure and holds do not open access while revocation is missing'

    $null = Docker-Checked exec $restoreRedis redis-cli SET $backup.RevocationKey $revocationValue PXAT $revocationExpiry
    $expiry = [long](Docker-Checked exec $restoreRedis redis-cli PEXPIRETIME $backup.RevocationKey)
    Check ($expiry -eq $revocationExpiry) 'the replay preserves the original revocation expiration'
    $null = Call-Api 'GET' $requestPath 'Revoked' $null 401 -Direct
    $null = Call-Api 'GET' $requestPath 'Owner' -Direct
    Assert-D03GatewayClosed $requestPath
    $null = Docker-Checked exec $restoreDb psql -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "UPDATE identity.auth_refresh_token SET revoked_at='$refreshRevoked'::timestamptz WHERE session_id='$refreshId'; UPDATE review.dispute_file_access SET `"RequestId`"=NULL, `"ApproverId`"=NULL, `"ExpiresAt`"=NULL $grantFilter;"
    # Transfer only short-lived probe grants to exercise the actual original-file permission check.
    foreach ($item in $staffState) {
        $null = Docker-Checked exec $restoreRedis redis-cli SET $item.Key $item.Value PXAT $item.Expiry
    }
    $deniedRefresh = Invoke-RestMethod "http://127.0.0.1:$authPort/api/v1/auth/refresh-token" -Method Post -Headers @{'X-Caps-Client'='spa'} -WebSession $backup.RefreshProbe -SkipHttpErrorCheck -StatusCodeVariable refreshStatus
    Check ($refreshStatus -eq 401 -and $deniedRefresh.code -eq 'INVALID_CREDENTIALS') 'restored Auth rejects the supplied refresh cookie through the isolated probe'
    $originalDenied = Call-Api 'GET' $env:D03_BROWSER_ORIGINAL 'Assignee' $null 403 -Direct -StaffProof $probe.beforeOpen
    Check ($originalDenied.code -eq 'DISPUTE_FILE_ACCESS_DENIED') 'restored Workflow rejects the revoked original grant despite a valid per-action passkey proof'
    Assert-D03GatewayClosed $requestPath
    Write-D03RecoveryReceipt $recoveryId $true $true $true
    $null = Call-Api 'GET' $requestPath 'Revoked' $null 401
    $state = Call-Api 'GET' $requestPath 'Owner'
    $null = Call-Api 'GET' $backup.SharePath 'Missing' $null 401
    $null = Call-Api 'GET' $backup.SharePath 'Owner'
    $deniedRefresh = Call-Api 'POST' '/api/v1/auth/refresh-token' 'Missing' $null 401 -WebSession $backup.RefreshProbe
    Check ($deniedRefresh.code -eq 'INVALID_CREDENTIALS') 'opened Gateway rejects the supplied revoked refresh cookie'
    $originalDenied = Call-Api 'GET' $env:D03_BROWSER_ORIGINAL 'Assignee' $null 403 -StaffProof $probe.afterOpen
    Check ($originalDenied.code -eq 'DISPUTE_FILE_ACCESS_DENIED') 'opened Gateway denies the same revoked original download with a fresh proof'
    Check $true 'opened Gateway still requires authorization for the copied file URL'
    Check (@($state.copies | Where-Object status -eq 'Held').Count -eq 1 -and @($state.copies | Where-Object status -eq 'Confirmed').Count -eq 1) 'Gateway opens after all checks and still rejects the revoked JWT'
    $null = Call-Api 'GET' '/readyz' 'Owner'
    Write-Output "D03 gated backup restore scenario passed. Logs: $($logs.FullName)"
}
