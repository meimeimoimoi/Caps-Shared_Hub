# Run in a separate PowerShell 7 process after building Caps.sln and Workflow.IntegrationTests.
param(
    [string]$WorkflowDll = "$PSScriptRoot/../workflow/Api/bin/Debug/net9.0/Caps.Workflow.Api.dll",
    [string]$AuthDll = "$PSScriptRoot/../auth/Api/bin/Debug/net9.0/Caps.Auth.Api.dll",
    [string]$GatewayDll = "$PSScriptRoot/../gateway/bin/Debug/net9.0/gateway.dll",
    [string]$BillingDll = "$PSScriptRoot/../billing/Api/bin/Debug/net9.0/Caps.Billing.Api.dll",
    [string]$ExpertDll = "$PSScriptRoot/../expert/Api/bin/Debug/net9.0/Caps.Expert.Api.dll",
    [string]$FixtureDll = "$PSScriptRoot/Workflow.IntegrationTests/bin/Debug/net9.0/Workflow.IntegrationTests.dll"
)
$ErrorActionPreference = 'Stop'
$fixture = 'fix04-' + [Guid]::NewGuid().ToString('N').Substring(0, 12)
$dll = (Resolve-Path -LiteralPath $WorkflowDll).Path
$business = $true
$settings = @()
$previous = @{}
$dbName = "$fixture-pg"
$seaweedName = "$fixture-seaweed"
$ownedContainers = [System.Collections.Generic.List[string]]::new()
$sourceProcesses = [System.Collections.Generic.List[System.Diagnostics.Process]]::new()
$archiveStarted = $false
$process = $null
$gateway = $null
$auth = $null
$rsa = $null
$logName = "$fixture-logs"
$logs = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) $logName)
$secret = [Guid]::NewGuid().ToString('N')
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$apiPort = $listener.LocalEndpoint.Port
$storageListener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$storageListener.Start()
$seaweedPort = $storageListener.LocalEndpoint.Port
$storageListener.Stop()
$listener.Stop()

function Docker-Checked {
    $output = & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker failed: $($args[0])" }
    return $output
}

function Wait-For($test, $description) {
    $deadline = [DateTime]::UtcNow.AddSeconds(35)
    do {
        if (& $test) { return }
        Start-Sleep -Milliseconds 400
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timed out waiting for $description. Logs: $($logs.FullName)"
}

function Call-Api($method, $path, $role, $body = $null, $expected = 200, [switch]$Direct, $WebSession, [string]$StaffProof) {
    $token = [Environment]::GetEnvironmentVariable("FIX04__${role}Token")
    $request = @{
        Method = $method
        Uri = if ($Direct) { "http://127.0.0.1:$apiPort$path" } elseif ($business) { "http://127.0.0.1:$gatewayPort$path" } else { "http://127.0.0.1:$apiPort/local/d03$path" }
        Headers = @{ Authorization = "Bearer $token"; 'X-Caps-Client' = 'spa' }
        SkipHttpErrorCheck = $true
        StatusCodeVariable = 'httpStatus'
        TimeoutSec = 20
    }
    if ($null -ne $body) {
        $request.ContentType = 'application/json'
        $request.Body = ConvertTo-Json -InputObject $body -Compress
    }
    if ($null -ne $WebSession) { $request.WebSession = $WebSession }
    if ($StaffProof) { $request.Headers['X-Caps-Staff-Proof'] = $StaffProof }
    $reply = Invoke-RestMethod @request
    if ($httpStatus -ne $expected) { throw "$method $path returned $httpStatus, expected $expected" }
    return $reply
}

function Start-Api($attempt) {
    $arguments = @("`"$dll`"")
    # These fixtures create known bytes directly in the disposable bucket without involving a shared scanner.
    $arguments += '--Storage:FileScanManifest='
    $app = Start-Process -FilePath 'dotnet' -ArgumentList $arguments `
        -WorkingDirectory (Split-Path -Parent $dll) -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logs.FullName "api-$attempt.log") `
        -RedirectStandardError (Join-Path $logs.FullName "api-$attempt.err")
    return $app
}

function Wait-Api($app) {
    Wait-For {
        if ($app.HasExited) { throw "Workflow stopped. Logs: $($logs.FullName)" }
        try {
            if ($business) {
                $null = Invoke-WebRequest "http://127.0.0.1:$apiPort/readyz" -TimeoutSec 3
            } else {
                $null = Call-Api 'GET' '/fixtures/00000000-0000-0000-0000-000000000000/request' 'Owner' $null 404
            }
            return $true
        } catch { return $false }
    } 'Workflow API'
}

function Start-FixtureAuth($attempt) {
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$authPort"
    Start-Process -FilePath 'dotnet' -ArgumentList @("`"$authPath`"", '--Jwt:JwksUrl=') `
        -WorkingDirectory (Split-Path -Parent $authPath) -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logs.FullName "auth-$attempt.log") `
        -RedirectStandardError (Join-Path $logs.FullName "auth-$attempt.err")
}

function Wait-FixtureAuth($app) {
    Wait-For {
        if ($app.HasExited) { throw "Auth stopped. Logs: $($logs.FullName)" }
        try { $null = Invoke-WebRequest "http://127.0.0.1:$authPort/readyz" -TimeoutSec 3; $true } catch { $false }
    } 'Auth'
}

function Check($condition, $description) {
    if (-not $condition) { throw "FAIL: $description" }
    Write-Output "PASS: $description"
}

function Start-Fix04SettlementServices {
    $internalKey = [Guid]::NewGuid().ToString('N')
    $env:InternalApi__Key = $internalKey
    $env:Billing__InternalKey = $internalKey
    $env:Expert__InternalKey = $internalKey
    $env:Billing__AccountHashKey = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    $env:Billing__DataProtectionKeysPath = Join-Path $logs.FullName 'billing-keys'
    $env:EvidenceProtection__KeyRingPath = Join-Path $logs.FullName 'expert-evidence-keys'
    $env:Billing__NotificationPublisherEnabled = 'false'
    $env:Expert__NotificationPublisherEnabled = 'false'
    $env:PayOS__ClientId = ''
    $env:PayOS__ApiKey = ''
    $env:PayOS__ChecksumKey = ''

    foreach ($service in 'Billing', 'Expert') {
        $path = (Resolve-Path -LiteralPath (Get-Variable -Name "$($service)Dll" -ValueOnly)).Path
        if ($service -eq 'Expert') {
            $origin = "http://127.0.0.1:$expertPort"
            $expertListener.Stop()
        } else {
            $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
            $listener.Start()
            $origin = "http://127.0.0.1:$($listener.LocalEndpoint.Port)"
            $listener.Stop()
        }
        [Environment]::SetEnvironmentVariable("$($service)__Url", $origin)
        $env:ASPNETCORE_URLS = $origin
        $child = Start-Process -FilePath dotnet -ArgumentList ('"' + $path + '"') -WorkingDirectory (Split-Path -Parent $path) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logs.FullName "$service.log") -RedirectStandardError (Join-Path $logs.FullName "$service.err")
        $sourceProcesses.Add($child)
        Wait-For {
            if ($child.HasExited) { throw "$service stopped. Logs: $($logs.FullName)" }
            try { $null = Invoke-WebRequest "$origin/readyz" -TimeoutSec 2; $true } catch { $false }
        } "$service readiness"
    }
}

function Initialize-Fix04SettlementCases {
    $caseA = [Guid]$seed.CaseId
    $caseB = [Guid]$otherSeed.CaseId
    $owner = [Guid]$env:FIX04_FIXTURE_OWNER
    $sql = @"
BEGIN;
UPDATE review.review_dispute SET expert_statement = 'Synthetic response', expert_statement_at = now()
WHERE review_case_id IN ('$caseA', '$caseB');
INSERT INTO billing.credit_wallet (user_id, balance, held)
SELECT '$owner', 0, sum(fee) FROM review.review_case WHERE id IN ('$caseA', '$caseB');
INSERT INTO billing.escrow (id, review_case_id, user_id, amount)
SELECT gen_random_uuid(), id, requester_user_id, fee FROM review.review_case WHERE id IN ('$caseA', '$caseB');
COMMIT;
"@
    $null = Docker-Checked exec $dbName psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c $sql
}

function Assert-Fix04LockedExpertSlot {
    # An expert whose lock is announced takes no new case, even before workflow hears of the lock
    $expertProfile = [Guid]::NewGuid()
    $psql = @('exec', $dbName, 'psql', '-X', '-qAt', '-U', 'postgres', '-d', $fixture, '-v', 'ON_ERROR_STOP=1', '-c')
    $null = Docker-Checked @psql @"
INSERT INTO expert.expert_profile (id, user_id, status, capacity, active_cases, account_status, created_at, updated_at)
VALUES ('$expertProfile', gen_random_uuid(), 'APPROVED', 3, 0, 'LOCK_SCHEDULED', now(), now());
"@
    $take = @{
        Method = 'Put'
        Uri = "http://127.0.0.1:$expertPort/internal/experts/$expertProfile/slots/$([Guid]::NewGuid())"
        Headers = @{ 'X-Internal-Key' = $env:Expert__InternalKey }
        SkipHttpErrorCheck = $true
        TimeoutSec = 20
    }
    $reply = Invoke-WebRequest @take
    $held = Docker-Checked @psql "SELECT active_cases || '/' || (SELECT count(*) FROM expert.expert_case_slot WHERE expert_profile_id = '$expertProfile') FROM expert.expert_profile WHERE id = '$expertProfile';"
    Check ($reply.StatusCode -eq 409 -and ($reply.Content | ConvertFrom-Json).code -eq 'EXPERT_ACCOUNT_NOT_ACTIVE' -and $held -eq '0/0') 'an expert whose lock is announced cannot take a new case and holds no slot'
    $null = Docker-Checked @psql "UPDATE expert.expert_profile SET account_status = 'ACTIVE' WHERE id = '$expertProfile';"
    $reply = Invoke-WebRequest @take
    Check (($reply.Content | ConvertFrom-Json).code -ne 'EXPERT_ACCOUNT_NOT_ACTIVE') 'the same expert, active again, passes the lock check'
}

function Assert-Fix04SettledCases {
    $owner = [Guid]$env:FIX04_FIXTURE_OWNER
    $cases = @(
        @{ Id = [Guid]$seed.CaseId; RefundPct = 50; Refund = 500000; Expert = 400000; Platform = 100000 }
        @{ Id = [Guid]$otherSeed.CaseId; RefundPct = 0; Refund = 0; Expert = 800000; Platform = 200000 }
    )
    foreach ($case in $cases) {
        $id = $case.Id
        $sql = @"
SELECT json_build_object(
    'caseStatus', c.status, 'disputeStatus', d.status, 'refundPct', d.refund_pct,
    'fee', e.amount, 'escrowStatus', e.status, 'walletHeld', w.held, 'walletBalance', w.balance,
    'refund', s.user_refund_amount, 'expert', s.expert_payout_amount, 'platform', s.platform_fee_amount,
    'payouts', (SELECT json_agg(json_build_object(
        'type', p.payout_type, 'status', p.status, 'amount', p.amount,
        'recipientMatches', p.recipient_user_id = CASE WHEN p.payout_type = 'USER_REFUND'
            THEN '$owner'::uuid ELSE c.expert_user_id END, 'submittedToBank', p.provider_ref IS NOT NULL))
        FROM billing.payout_transaction p WHERE p.settlement_id = s.id))
FROM review.review_case c
JOIN review.review_dispute d ON d.review_case_id = c.id
JOIN billing.escrow e ON e.review_case_id = c.id
JOIN billing.credit_wallet w ON w.user_id = e.user_id
JOIN billing.settlement s ON s.review_case_id = c.id
WHERE c.id = '$id';
"@
        $row = Docker-Checked exec $dbName psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c $sql | ConvertFrom-Json
        $pct = $case.RefundPct
        Check ($row.caseStatus -eq 'RESOLVED' -and $row.disputeStatus -eq 'RESOLVED' -and $row.refundPct -eq $pct) "Workflow and dispute are resolved at $pct% refund"
        Check ($row.escrowStatus -eq 'RELEASED' -and $row.walletHeld -eq 0 -and $row.walletBalance -eq 0) 'Billing released escrow without crediting the wallet'
        Check ($row.fee -eq 1000000 -and $row.refund -eq $case.Refund -and $row.expert -eq $case.Expert -and $row.platform -eq $case.Platform) "Expected split at $pct% refund: client $($row.refund), expert $($row.expert), platform $($row.platform)"
        # One pending payout per non-zero share (contract 1.4: an upheld dispute pays the client and the expert)
        $owed = @{ USER_REFUND = $case.Refund; EXPERT_PAYOUT = $case.Expert }.GetEnumerator() | Where-Object Value -gt 0
        $payouts = @($row.payouts)
        $matched = @($owed | Where-Object { $o = $_; $payouts | Where-Object { $_.type -eq $o.Key -and $_.amount -eq $o.Value -and $_.status -eq 'PENDING' -and $_.recipientMatches -and !$_.submittedToBank } })
        Check ($payouts.Count -eq @($owed).Count -and $matched.Count -eq @($owed).Count) "Billing recorded one pending payout per share for the correct recipient ($($payouts.Count))"
    }
}

try {
    $accessKey = [Guid]::NewGuid().ToString('N')
    $secretKey = [Guid]::NewGuid().ToString('N')
    $seaweedConfig = Join-Path $logs.FullName 's3.json'
    @{ identities = @(@{ name = $fixture; credentials = @(@{ accessKey = $accessKey; secretKey = $secretKey }); actions = @('Admin') }) } |
        ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $seaweedConfig -Encoding utf8NoBOM
    $null = Docker-Checked run -d --pull=never --name $dbName -e "POSTGRES_DB=$fixture" `
        -e "POSTGRES_PASSWORD=$secret" -p '127.0.0.1::5432' --tmpfs '/var/lib/postgresql/data' 'postgres:17'
    $ownedContainers.Add($dbName)
    $null = Docker-Checked run -d --pull=never --name $seaweedName -p "127.0.0.1:${seaweedPort}:8333" `
        --mount 'type=volume,destination=/data' --mount "type=bind,source=$($logs.FullName),target=/config,readonly" `
        'chrislusf/seaweedfs:3.97' server -dir=/data -s3 -s3.config=/config/s3.json `
        -ip=127.0.0.1 -ip.bind=127.0.0.1 -s3.ip.bind=0.0.0.0 `
        -volume.max=30 -master.volumeSizeLimitMB=8 -volume.fileSizeLimitMB=8
    $ownedContainers.Add($seaweedName)

    $pgPort = (Docker-Checked port $dbName '5432/tcp').Split(':')[-1]
    Wait-For { $null = docker exec $dbName pg_isready -h 127.0.0.1 -U postgres -d $fixture 2>$null; $LASTEXITCODE -eq 0 } 'PostgreSQL'
    $seaweed = "http://127.0.0.1:$seaweedPort"
    $waitForSeaweed = {
        try {
            $response = Invoke-WebRequest -Uri $seaweed -SkipHttpErrorCheck -TimeoutSec 2
            return $response.StatusCode -lt 500
        } catch { return $false }
    }
    Wait-For $waitForSeaweed 'SeaweedFS'

    $env:DOTNET_ENVIRONMENT = 'Development'
    $env:ASPNETCORE_ENVIRONMENT = 'Development'
    $env:FIX04__Postgres = "Host=127.0.0.1;Port=$pgPort;Database=$fixture;Username=postgres;Password=$secret"
    $env:FIX04__Seaweed = $seaweed
    $env:FIX04__Bucket = $fixture
    $env:FIX04__AccessKey = $accessKey
    $env:FIX04__SecretKey = $secretKey
    $env:FIX04__Port = "$apiPort"
    $gatewayPath = (Resolve-Path -LiteralPath $GatewayDll).Path
    $fixturePath = (Resolve-Path -LiteralPath $FixtureDll).Path
    $redis = "$fixture-redis"
    $null = Docker-Checked run -d --pull=never --name $redis -p '127.0.0.1::6379' 'redis:7-alpine'
    $ownedContainers.Add($redis)
    $redisPort = (Docker-Checked port $redis '6379/tcp').Split(':')[-1]
    $env:Sessions__Prefix = 'caps'
    $gatewayListener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $gatewayListener.Start()
    $gatewayPort = $gatewayListener.LocalEndpoint.Port
    $gatewayListener.Stop()
        $env:ConnectionStrings__Postgres = $env:FIX04__Postgres
    $env:ConnectionStrings__Redis = "127.0.0.1:$redisPort"
    $env:Storage__ServiceUrl = $seaweed
    $env:Storage__Bucket = $fixture
    $env:Storage__AccessKey = $accessKey
    $env:Storage__SecretKey = $secretKey
    $env:Storage__CreateBucket = 'false'
    $env:Jwt__Issuer = 'caps-fix04-fixture'
    $env:Jwt__Audience = 'caps-fix04-api'
    $env:Workflow__NotificationPublisherEnabled = 'false'
        $env:Database__ApplyMigrations = 'true'
    $env:SensitiveAudit__RetentionEnabled = 'false'
    $env:ContentProtection__KeyRingPath = Join-Path $logs.FullName 'workflow-keys'
    $env:TaxProfileEncryption__KeyDirectory = Join-Path $logs.FullName 'tax-keys-unused'
    $gatewayArguments = @("`"$gatewayPath`"")
    $authPath = (Resolve-Path -LiteralPath $AuthDll).Path
    $authListener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $authListener.Start()
    $authPort = $authListener.LocalEndpoint.Port
    $authListener.Stop()
    $env:Jwt__DevKeyPath = Join-Path $logs.FullName 'auth-test-rsa.pem'
    if (Test-Path Env:Jwt__PublicKeys__0) { Remove-Item Env:Jwt__PublicKeys__0 }
    $env:Jwt__JwksUrl = "http://127.0.0.1:$authPort/.well-known/jwks.json"
    $env:Auth__DataProtectionKeysPath = Join-Path $logs.FullName 'auth-keys'
    $env:Auth__EmailPublisherEnabled = 'false'
    $env:EmailPolicy__CheckMx = 'false'
    $env:StaffVerification__Enabled = 'true'
    $env:StaffVerification__RpId = 'localhost'
    $env:StaffVerification__Origins__0 = "http://localhost:$gatewayPort"
    $env:Cors__AllowedOrigins__0 = $env:StaffVerification__Origins__0
    $env:RateLimits__AuthPerMinute = '150'
    [Environment]::SetEnvironmentVariable('ReverseProxy__Clusters__auth-cluster__Destinations__auth__Address', "http://127.0.0.1:$authPort")
    $auth = Start-FixtureAuth 1
    Wait-FixtureAuth $auth
    $expertListener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $expertListener.Start()
    $expertPort = $expertListener.LocalEndpoint.Port
    [Environment]::SetEnvironmentVariable('ReverseProxy__Clusters__expert-cluster__Destinations__expert__Address', "http://127.0.0.1:$expertPort")
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$gatewayPort"
    [Environment]::SetEnvironmentVariable('ReverseProxy__Clusters__workflow-cluster__Destinations__workflow__Address', "http://127.0.0.1:$apiPort")
    $gateway = Start-Process -FilePath 'dotnet' -ArgumentList $gatewayArguments `
        -WorkingDirectory (Split-Path -Parent $gatewayPath) -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logs.FullName 'gateway.log') -RedirectStandardError (Join-Path $logs.FullName 'gateway.err')
    Wait-For { try { $null = Invoke-WebRequest "http://127.0.0.1:$gatewayPort/healthz" -TimeoutSec 3; $true } catch { $false } } 'Gateway'

    $accounts = @{}
    $users = @{}
    foreach ($role in 'Owner','Assignee','Reviewer') {
        $email = "$($role.ToLowerInvariant())-$fixture@caps.test"
        $password = 'D03-Synthetic!' + [Guid]::NewGuid().ToString('N')
        $accounts[$role] = @{ email = $email; password = $password }
        $registered = Call-Api 'POST' '/api/v1/auth/register' 'Missing' @{ email = $email; password = $password; displayName = "Fixture $role" }
        $id = [Guid]$registered.data.user.userId
        $users[$role] = $id
        $null = Docker-Checked exec $dbName psql -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "UPDATE identity.users SET status='ACTIVE', email_verified_at=now() WHERE id='$id';"
        if ($role -in 'Assignee','Reviewer') {
            # Only one system admin may exist (ux_single_system_admin); the reviewer is staff without dispute rights
            $roleCodes = if ($role -eq 'Assignee') { "'SYSTEM_ADMIN'" } else { "'AUTHOR_REVIEWER'" }
            $null = Docker-Checked exec $dbName psql -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "INSERT INTO identity.user_roles (user_id, role_id) SELECT '$id', id FROM identity.roles WHERE code IN ($roleCodes) ON CONFLICT DO NOTHING;"
            $bootstrap = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
            [Environment]::SetEnvironmentVariable("FIX04_BOOTSTRAP_$role", $bootstrap)
            $prefix = "StaffVerification__Bootstrap__$($id.ToString('N'))"
            foreach ($field in 'Hash','ExpiresAt') {
                $name = "${prefix}__$field"
                $previous[$name] = [Environment]::GetEnvironmentVariable($name)
                $settings += $name
            }
            [Environment]::SetEnvironmentVariable("${prefix}__Hash", [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($bootstrap))))
            [Environment]::SetEnvironmentVariable("${prefix}__ExpiresAt", [DateTimeOffset]::UtcNow.AddMinutes(15).ToString('o'))
        }
    }

    Stop-Process -InputObject $auth
    $auth.WaitForExit()
    $auth = Start-FixtureAuth 2
    Wait-FixtureAuth $auth
    foreach ($role in 'Owner','Assignee','Reviewer') {
        $login = Call-Api 'POST' '/api/v1/auth/login' 'Missing' $accounts[$role]
        if (!$login.data.accessToken -or $login.data.user.userId -ne $users[$role]) { throw "Auth login failed for $role" }
        [Environment]::SetEnvironmentVariable("FIX04__${role}Token", $login.data.accessToken)
    }
    $env:FIX04_FIXTURE_OWNER = "$($users.Owner)"
    $env:FIX04_OWNER = $env:FIX04_FIXTURE_OWNER
    $env:FIX04_FIXTURE_ASSIGNEE = "$($users.Assignee)"
    $env:FIX04_ADMIN = $env:FIX04_FIXTURE_ASSIGNEE

    Start-Fix04SettlementServices
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$apiPort"
    $process = Start-Api 1
    Wait-Api $process
    $result = & dotnet $fixturePath '--fix04-dispute-seed'
    if ($LASTEXITCODE -ne 0) { throw 'FIX-04 fixture seed failed.' }
    $seed, $otherSeed = $result | Select-Object -Last 1 | ConvertFrom-Json
    Initialize-Fix04SettlementCases
    Assert-Fix04LockedExpertSlot
    $env:FIX04_BROWSER_URL = "http://localhost:$gatewayPort"
    $env:FIX04_BROWSER_SETTLEMENT_CASES = @($seed.CaseId, $otherSeed.CaseId) | ConvertTo-Json -Compress
    & node (Join-Path $PSScriptRoot 'fix04-dispute-settlement.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'FIX-04 browser scenario failed.' }
    Assert-Fix04SettledCases
    $query = 'SELECT count(*) FROM review.dispute_file_event WHERE "DisputeId"=''{0}'' AND "FileId"=''{1}'' AND "Action"=''ALLOW_ORIGINAL'';' -f $seed.DisputeId, $seed.SourceId
    $auditCount = Docker-Checked exec $dbName psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c $query
    Check ($auditCount -eq '3') 'three original downloads were audited independently'
    Write-Output "Fixture logs: $($logs.FullName)"
} catch {
    foreach ($name in $ownedContainers) { docker logs --tail 60 $name *> (Join-Path $logs.FullName "$name.log") }
    Write-Output "Fixture logs: $($logs.FullName)"
    throw
} finally {
    if ($expertListener) { $expertListener.Stop() }
    foreach ($child in $sourceProcesses) {
        if (!$child.HasExited) { Stop-Process -InputObject $child; $child.WaitForExit() }
    }
    if ($archiveStarted) {
        $null = docker compose -p "$fixture-archive" -f $sourceProfile.ArchiveCompose down --volumes
    }
    if ($gateway -and !$gateway.HasExited) { Stop-Process -InputObject $gateway }
    if ($auth -and !$auth.HasExited) { Stop-Process -InputObject $auth }
    if ($process -and !$process.HasExited) { Stop-Process -InputObject $process }
    if ($rsa) { $rsa.Dispose() }
    foreach ($name in $ownedContainers) { $null = docker rm -fv $name }
    if ($seaweedConfig -and (Test-Path -LiteralPath $seaweedConfig)) { Remove-Item -LiteralPath $seaweedConfig }
    foreach ($name in $settings) { [Environment]::SetEnvironmentVariable($name, $previous[$name]) }
}
