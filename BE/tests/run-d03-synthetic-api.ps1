param(
    [Parameter(Mandatory)]
    [string]$WorkflowDll,
    [string]$GatewayDll,
    [string]$FixtureDll,
    [string]$AuthDll,
    [switch]$PrivacyPolicy,
    [switch]$ChatBrowser,
    [switch]$BackupDrill,
    [switch]$RestoreBackup,
    [switch]$ClientUi,
    [switch]$ClientUiHold,
    [switch]$LegacyInventory,
    [string]$BillingDll,
    [string]$NotificationDll
)

$ErrorActionPreference = 'Stop'
$dll = (Resolve-Path -LiteralPath $WorkflowDll).Path
$business = -not [string]::IsNullOrWhiteSpace($GatewayDll)
$authMode = -not [string]::IsNullOrWhiteSpace($AuthDll)
if ($ChatBrowser -and (!$PrivacyPolicy -or !$business -or $authMode -or $env:Services__RagQuery -notmatch '^http://127\.0\.0\.1:\d+$')) {
    throw 'Chat browser checks require a synthetic policy fixture and loopback RAG.'
}
if ($authMode -and !$business) { throw 'Auth mode requires Gateway and the business fixture.' }
if ($RestoreBackup -and !$authMode) { throw 'Restore mode requires the isolated Auth and Gateway fixture.' }
if (($ClientUi -or $ClientUiHold) -and (!$authMode -or $RestoreBackup -or ($ClientUi -and $ClientUiHold))) {
    throw 'Select one client UI case with Auth and Gateway, without restore mode.'
}
if ($LegacyInventory -and (!$authMode -or $RestoreBackup -or $ClientUi -or $ClientUiHold)) {
    throw 'Legacy inventory mode requires isolated Auth and Gateway and must run on its own.'
}
$fixture = 'd03-' + [Guid]::NewGuid().ToString('N').Substring(0, 12)
$sourcePreview = [bool]$BillingDll -or [bool]$NotificationDll
if ($sourcePreview) {
    if (!$business -or !$BillingDll -or !$NotificationDll -or $RestoreBackup -or $ClientUi -or $ClientUiHold -or $LegacyInventory) {
        throw 'Source preview requires Gateway, Billing and Notification and must run on its own.'
    }
    $sourceLoader = Join-Path $PSScriptRoot '../scripts/set-d03-local-sources.ps1'
    $sourceProfile = & $sourceLoader
    $fixture = $sourceProfile.FixtureDatabase
}
$dbName = "$fixture-pg"
$seaweedName = "$fixture-seaweed"
$ownedContainers = [System.Collections.Generic.List[string]]::new()
$sourceProcesses = [System.Collections.Generic.List[System.Diagnostics.Process]]::new()
$archiveStarted = $false
$process = $null
$gateway = $null
$auth = $null
$rsa = $null
$logName = if ($sourcePreview) { "$fixture-$([Guid]::NewGuid().ToString('N').Substring(0, 8))-logs" } else { "$fixture-logs" }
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
    $token = [Environment]::GetEnvironmentVariable("D03__${role}Token")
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
    if (!$business) { $arguments += '--synthetic-erasure-api' }
    elseif (!$authMode) { $arguments += '--Jwt:JwksUrl=' }
    # Restore fixtures create known bytes directly in the disposable bucket without involving a shared scanner.
    if ($RestoreBackup) { $arguments += '--Storage:FileScanManifest=' }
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

function To-Base64Url($bytes) { [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_') }

function New-FixtureJwt($actor, $permissions, $session = [Guid]::NewGuid()) {
    $header = To-Base64Url ([Text.Encoding]::UTF8.GetBytes('{"alg":"RS256","typ":"JWT"}'))
    $claims = @{ iss = 'caps-d03-fixture'; aud = 'caps-d03-api'; sub = [string]$actor; exp = [DateTimeOffset]::UtcNow.AddMinutes(20).ToUnixTimeSeconds();
        sid = [string]$session; jti = [Guid]::NewGuid().ToString(); token_version = 0; account_status = 'ACTIVE'; permission = @($permissions) }
    $payload = To-Base64Url ([Text.Encoding]::UTF8.GetBytes(($claims | ConvertTo-Json -Compress)))
    $unsigned = "$header.$payload"
    $signature = $rsa.SignData([Text.Encoding]::UTF8.GetBytes($unsigned), [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    return "$unsigned.$(To-Base64Url $signature)"
}

function New-FixtureHoldProof($path, $scope, $method = 'POST', $body = $null) {
    $payload = if ($null -ne $body) { ConvertTo-Json -InputObject $body -Compress } else { '' }
    $bodyHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($payload)))
    $fingerprint = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes("$method`n$path`n$bodyHash")))
    $proof = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    $null = Docker-Checked exec $redis redis-cli SET "$($env:Sessions__Prefix):staff:action:${scope}:$proof" $fingerprint EX 60
    return $proof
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

$settings = @('DOTNET_ENVIRONMENT','ASPNETCORE_ENVIRONMENT','D03__Postgres','D03__Seaweed','D03__Bucket','D03__Port','D03__OwnerToken','D03__AssigneeToken','D03__ReviewerToken','D03__AccessKey','D03__SecretKey',
    'D03__OutsiderToken','D03__UnassignedToken','D03__BusinessEnabled','D03__Reviewers__0','D03__Reviewers__1','D03_FIXTURE_OWNER','D03_FIXTURE_ASSIGNEE',
    'D03__HoldReviewAssignments__0__CaseId','D03__HoldReviewAssignments__0__ReviewerId',
    'D03__HoldReviewAssignments__1__CaseId','D03__HoldReviewAssignments__1__ReviewerId',
    'Sessions__Prefix',
    'ConnectionStrings__Postgres','ConnectionStrings__Redis','Storage__ServiceUrl','Storage__Bucket','Storage__AccessKey','Storage__SecretKey',
    'Storage__CreateBucket','Jwt__Issuer','Jwt__Audience','Jwt__PublicKeys__0','ASPNETCORE_URLS','Workflow__NotificationPublisherEnabled',
    'StaffVerification__Enabled','Database__ApplyMigrations','SensitiveAudit__RetentionEnabled','ContentProtection__KeyRingPath','TaxProfileEncryption__KeyDirectory',
    'ReverseProxy__Clusters__workflow-cluster__Destinations__workflow__Address','ReverseProxy__Clusters__auth-cluster__Destinations__auth__Address',
    'Jwt__DevKeyPath','Jwt__JwksUrl','StaffVerification__RpId','StaffVerification__Origins__0','Auth__DataProtectionKeysPath',
    'Auth__EmailPublisherEnabled','EmailPolicy__CheckMx','Cors__AllowedOrigins__0','Cors__AllowedOrigins__1','RateLimits__AuthPerMinute',
    'D03_UI_EMAIL','D03_UI_PASSWORD','D03_UI_HOLD_ARGS',
    'D03_BROWSER_URL','D03_BROWSER_HOLD','D03_BROWSER_OTHER_HOLD','D03_BROWSER_REQUEST','D03_BOOTSTRAP_Assignee','D03_BOOTSTRAP_Reviewer','D03_BOOTSTRAP_Unassigned','D03__RevokedToken',
    'Fix06__UseDemoSchedule','Fix06__PublishedAt','Fix06__IncludesFeeChange','Fix06__RunMaintenance',
    'Fix06__ChatFixtureClock','Fix06__Enabled','Fix06__RetentionStartsAt','Fix06__Operators__0','Fix06__Editors__0','Fix06__Approvers__0','Fix06__Approvers__1','Fix06__FixtureId',
    'D03__EditorToken','D03__ApproverToken','D03__SelfToken',
    'D03Restore__Enabled','D03Restore__RecoveryId','D03Restore__ReceiptPath',
    'D03Restore__DecisionManifestPath','D03Restore__DecisionManifestSha256',
    'D03__Sources__BillingUrl','D03__Sources__BillingKey','D03__Sources__NotificationUrl','D03__Sources__NotificationKey',
    'D03__Sources__ArchiveFilerUrl','InternalApi__Key','ConnectionStrings__RabbitMq',
    'D03_ORIGINAL_GRANT','ContentProtection__AllowLegacyFiles','Auth__SecureCookie',
    'D03_BROWSER_ORIGINAL')
$previous = @{}
foreach ($name in $settings) { $previous[$name] = [Environment]::GetEnvironmentVariable($name) }

try {
    # Automated scenarios own their clock and invoke maintenance explicitly.
    $env:Fix06__UseDemoSchedule = 'false'
    $env:Fix06__PublishedAt = $null
    $env:Fix06__IncludesFeeChange = 'false'
    $env:Fix06__RunMaintenance = 'false'
    $env:D03Restore__Enabled = 'false'
    $env:D03_ORIGINAL_GRANT = if ($RestoreBackup) { 'true' } else { 'false' }
    $env:D03_UI_HOLD_ARGS = $null
    if ($ClientUi -or $ClientUiHold) {
        $uiListener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
        $uiListener.Start()
        $uiPort = $uiListener.LocalEndpoint.Port
        $uiListener.Stop()
        $env:Cors__AllowedOrigins__1 = "http://127.0.0.1:$uiPort"
        $env:Auth__SecureCookie = 'false'
    }
    if ($RestoreBackup) {
        $env:Auth__SecureCookie = 'false'
        $env:ContentProtection__AllowLegacyFiles = 'true'
    }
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
    $env:D03__Postgres = "Host=127.0.0.1;Port=$pgPort;Database=$fixture;Username=postgres;Password=$secret"
    $env:D03__Seaweed = $seaweed
    $env:D03__Bucket = $fixture
    $env:D03__AccessKey = $accessKey
    $env:D03__SecretKey = $secretKey
    $env:D03__Port = "$apiPort"
    foreach ($role in 'Owner','Assignee','Reviewer') {
        [Environment]::SetEnvironmentVariable("D03__${role}Token", [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)))
    }

    if ($business) {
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
        if (!$authMode) {
            $rsa = [Security.Cryptography.RSA]::Create(2048)
            $ownerId = [Guid]::NewGuid()
            $assigneeId = [Guid]::NewGuid()
            $reviewerId = [Guid]::NewGuid()
            if ($PrivacyPolicy) {
                $env:Fix06__Enabled = 'true'
                $env:Fix06__ChatFixtureClock = [string]$ChatBrowser.IsPresent
                $env:Fix06__FixtureId = [Guid]::NewGuid().ToString()
                $env:Fix06__Operators__0 = "$assigneeId"
                $env:Fix06__Editors__0 = "$assigneeId"
                $env:Fix06__Approvers__0 = "$reviewerId"
                $env:Fix06__Approvers__1 = "$assigneeId"
                # Nothing expires before the announced start; a start before every seeded record keeps their own dates.
                $env:Fix06__RetentionStartsAt = [DateTimeOffset]::UtcNow.AddYears(-2).ToString('O')
            }
            $env:D03_FIXTURE_OWNER = "$ownerId"
            $env:D03_FIXTURE_ASSIGNEE = "$assigneeId"
            $env:D03__Reviewers__0 = "$reviewerId"
            $env:D03__Reviewers__1 = "$assigneeId"
            $env:D03__OwnerToken = New-FixtureJwt $ownerId @('BusinessRead','BusinessWrite')
            $env:D03__OutsiderToken = New-FixtureJwt ([Guid]::NewGuid()) @('BusinessRead','BusinessWrite')
            $assigneeSession = [Guid]::NewGuid()
            $reviewerSession = [Guid]::NewGuid()
            $assigneeScope = "$($assigneeId.ToString('N')):$($assigneeSession.ToString('N')):0"
            $reviewerScope = "$($reviewerId.ToString('N')):$($reviewerSession.ToString('N')):0"
            $env:D03__AssigneeToken = New-FixtureJwt $assigneeId @('DisputeResolve') $assigneeSession
            $env:D03__UnassignedToken = New-FixtureJwt ([Guid]::NewGuid()) @('DisputeResolve')
            $reviewerPermissions = if ($sourcePreview -or ($PrivacyPolicy -and !$authMode)) { @('ExpertReview', 'DisputeResolve') } else { @('ExpertReview') }
            $env:D03__ReviewerToken = New-FixtureJwt $reviewerId $reviewerPermissions $reviewerSession
            if ($PrivacyPolicy) {
                # FIX-06.17: a System Admin proposes; an assigned Author/Reviewer approves with a passkey.
                $env:D03__EditorToken = New-FixtureJwt $assigneeId @('ExpertApprove') $assigneeSession
                $env:D03__ApproverToken = New-FixtureJwt $reviewerId @('PrivacyPolicyApprove') $reviewerSession
                $env:D03__SelfToken = New-FixtureJwt $assigneeId @('PrivacyPolicyApprove') $assigneeSession
            }
            $env:Jwt__PublicKeys__0 = $rsa.ExportSubjectPublicKeyInfoPem()
        }
        $env:D03__BusinessEnabled = 'true'
        $env:ConnectionStrings__Postgres = $env:D03__Postgres
        $env:ConnectionStrings__Redis = "127.0.0.1:$redisPort"
        $env:Storage__ServiceUrl = $seaweed
        $env:Storage__Bucket = $fixture
        $env:Storage__AccessKey = $accessKey
        $env:Storage__SecretKey = $secretKey
        $env:Storage__CreateBucket = 'false'
        $env:Jwt__Issuer = 'caps-d03-fixture'
        $env:Jwt__Audience = 'caps-d03-api'
        $env:Workflow__NotificationPublisherEnabled = 'false'
        $env:StaffVerification__Enabled = 'false'
        $env:Database__ApplyMigrations = 'true'
        $env:SensitiveAudit__RetentionEnabled = 'false'
        $env:ContentProtection__KeyRingPath = Join-Path $logs.FullName 'workflow-keys'
        $env:TaxProfileEncryption__KeyDirectory = Join-Path $logs.FullName 'tax-keys-unused'
        $gatewayArguments = @("`"$gatewayPath`"")
        if ($authMode) {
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
        } else {
            $gatewayArguments += '--Jwt:JwksUrl='
        }
        $env:ASPNETCORE_URLS = "http://127.0.0.1:$gatewayPort"
        [Environment]::SetEnvironmentVariable('ReverseProxy__Clusters__workflow-cluster__Destinations__workflow__Address', "http://127.0.0.1:$apiPort")
        $gateway = Start-Process -FilePath 'dotnet' -ArgumentList $gatewayArguments `
            -WorkingDirectory (Split-Path -Parent $gatewayPath) -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $logs.FullName 'gateway.log') -RedirectStandardError (Join-Path $logs.FullName 'gateway.err')
        Wait-For { try { $null = Invoke-WebRequest "http://127.0.0.1:$gatewayPort/healthz" -TimeoutSec 3; $true } catch { $false } } 'Gateway'

        if ($authMode) {
            $accounts = @{}
            $users = @{}
            foreach ($role in 'Owner','Outsider','Assignee','Reviewer','Unassigned') {
                $email = "$($role.ToLowerInvariant())-$fixture@caps.test"
                $password = 'D03-Synthetic!' + [Guid]::NewGuid().ToString('N')
                $accounts[$role] = @{ email = $email; password = $password }
                $registered = Call-Api 'POST' '/api/v1/auth/register' 'Missing' @{ email = $email; password = $password; displayName = "Fixture $role" }
                $id = [Guid]$registered.data.user.userId
                $users[$role] = $id
                $null = Docker-Checked exec $dbName psql -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "UPDATE identity.users SET status='ACTIVE', email_verified_at=now() WHERE id='$id';"
                if ($role -in 'Assignee','Reviewer','Unassigned') {
                    $roleCodes = switch ($role) {
                        'Assignee' { "'SYSTEM_ADMIN','AUTHOR_REVIEWER'" }
                        'Reviewer' { if ($RestoreBackup -or $sourcePreview) { "'SYSTEM_ADMIN','AUTHOR_REVIEWER'" } else { "'AUTHOR_REVIEWER'" } }
                        'Unassigned' { "'AUTHOR_REVIEWER'" }
                    }
                    $null = Docker-Checked exec $dbName psql -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "INSERT INTO identity.user_roles (user_id, role_id) SELECT '$id', id FROM identity.roles WHERE code IN ($roleCodes) ON CONFLICT DO NOTHING;"
                    $bootstrap = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
                    [Environment]::SetEnvironmentVariable("D03_BOOTSTRAP_$role", $bootstrap)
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
            foreach ($role in 'Owner','Outsider','Assignee','Reviewer','Unassigned') {
                $login = Call-Api 'POST' '/api/v1/auth/login' 'Missing' $accounts[$role]
                if (!$login.data.accessToken -or $login.data.user.userId -ne $users[$role]) { throw "Auth login failed for $role" }
                [Environment]::SetEnvironmentVariable("D03__${role}Token", $login.data.accessToken)
            }
            $env:D03_FIXTURE_OWNER = "$($users.Owner)"
            $env:D03_FIXTURE_ASSIGNEE = "$($users.Assignee)"
            $assigneeId = $users.Assignee
            $reviewerId = $users.Reviewer
            $env:D03__Reviewers__0 = "$($users.Reviewer)"
            $env:D03__Reviewers__1 = "$($users.Assignee)"
            Check $true 'Auth issued each JWT through the Gateway login endpoint'
        }

        if ($sourcePreview) {
            . (Join-Path $PSScriptRoot 'd03-source-preview-fixture.ps1')
            Start-D03Sources
        }
        $env:ASPNETCORE_URLS = "http://127.0.0.1:$apiPort"
        $process = Start-Api 1
        Wait-Api $process
        $seedMode = if ($LegacyInventory) { '--business-erasure-legacy-seed' } else { '--business-erasure-seed' }
        $seedResult = & dotnet $fixturePath $seedMode
        if ($LASTEXITCODE -ne 0) { throw 'Business fixture seed failed' }
        $seed = $seedResult | Select-Object -Last 1 | ConvertFrom-Json
        $env:D03_BROWSER_OTHER_HOLD = $null
        if ($authMode -and !$RestoreBackup -and !$ClientUi -and !$ClientUiHold -and !$LegacyInventory -and !$sourcePreview) {
            $otherSeedResult = & dotnet $fixturePath '--business-erasure-seed'
            if ($LASTEXITCODE -ne 0) { throw 'Second business fixture seed failed' }
            $otherSeed = $otherSeedResult | Select-Object -Last 1 | ConvertFrom-Json
            $env:D03_BROWSER_OTHER_HOLD = "/api/v1/admin/review-cases/$($otherSeed.CaseId)/erasure-holds/$([Guid]::NewGuid())"
        }

        if ($ChatBrowser) {
            Push-Location (Join-Path $PSScriptRoot '../../FE')
            try {
                & node ./e2e/support/fix06-chat-local.mjs $gatewayPort
                if ($LASTEXITCODE -ne 0) { throw 'Chat browser fixture failed.' }
            } finally { Pop-Location }
            return
        }
        $requestPath = "/api/v1/documents/$($seed.Id)/erasure"
        if ($PrivacyPolicy) {
            $policyPath = '/api/v1/admin/review-cases/local-privacy'
            $snapshot = (Call-Api 'GET' $policyPath 'Editor').data
            Check ($snapshot.rules.Count -eq 5 -and $snapshot.version -eq 0) 'only the three editable and two locked settings are shown'
            $null = Call-Api 'GET' $policyPath 'Owner' $null 404
            $null = Call-Api 'POST' "$policyPath/propose" 'Editor' @{key='backup';value=20;version=0;reason='Configuration';retroactive=$false;effectiveAt=[DateTimeOffset]::UtcNow.AddDays(10).ToString('O')} 409
            $proposal = @{key='draft';value=60;version=0;reason='Synthetic cutoff';retroactive=$true;effectiveAt=[DateTimeOffset]::UtcNow.AddDays(10).ToString('O')}
            $null = Call-Api 'POST' "$policyPath/propose" 'Editor' $proposal 409
            $preview = (Call-Api 'POST' "$policyPath/preview" 'Editor' $proposal).data
            Check ($preview.due -eq 1 -and $preview.protected -eq 0 -and $preview.records -eq 2 -and $preview.users -eq 1) 'preview counts the actual unsubmitted drafts'
            $null = Call-Api 'POST' "$policyPath/propose" 'Editor' $proposal
            $null = Call-Api 'POST' "$policyPath/propose" 'Editor' $proposal 409
            $announcements = (Call-Api 'GET' '/api/v1/chat/policy-notices' 'Owner').data
            Check (@($announcements).Count -eq 0) 'pending policy is not announced'
            $decision = @{id=0;version=1;approve=$true}
            $null = Call-Api 'POST' "$policyPath/review" 'Editor' $decision 403
            # Approval fails closed while passkey verification is off.
            $null = Call-Api 'POST' "$policyPath/review" 'Approver' $decision 503
            $env:StaffVerification__Enabled = 'true'
            foreach ($scope in $assigneeScope, $reviewerScope) {
                $null = Docker-Checked exec $redis redis-cli SET "$($env:Sessions__Prefix):staff:session:$scope" 1 EX 1200
            }
            Stop-Process -InputObject $process
            $process.WaitForExit()
            $process = Start-Api 'policy-review'
            Wait-Api $process
            Check ((Call-Api 'GET' $policyPath 'Approver').data.version -eq 1) 'the pending proposal survives a restart'
            $null = Call-Api 'POST' "$policyPath/review" 'Approver' $decision 403
            $null = Call-Api 'POST' "$policyPath/review" 'Self' $decision 409 -StaffProof (New-FixtureHoldProof "$policyPath/review" $assigneeScope 'POST' $decision)
            $null = Call-Api 'POST' "$policyPath/review" 'Approver' $decision -StaffProof (New-FixtureHoldProof "$policyPath/review" $reviewerScope 'POST' $decision)
            $snapshot = (Call-Api 'GET' $policyPath 'Editor').data
            Check ($snapshot.version -eq 2 -and ($snapshot.rules | Where-Object { $_.rule.key -eq 'draft' }).current -eq 90) 'independent approval preserves the notice period'
            $announcements = (Call-Api 'GET' '/api/v1/chat/policy-notices' 'Owner').data
            Check (@($announcements).Count -eq 1 -and $announcements[0].retroactive -and $announcements[0].value -eq 60 -and ($announcements | ConvertTo-Json) -notmatch 'Synthetic cutoff|author|reviewer|reason|inventory') 'approved policy notice excludes staff and internal review details'
            Check ($snapshot.changes[0].inventory.records -eq $preview.records) 'independent review preserves preview totals'
            $temporaryChat = Call-Api 'POST' '/api/v1/chat/temporary' 'Owner'
            $contextPath = "/api/v1/chat/context/$($temporaryChat.data.id)?temporary=true"
            $null = Call-Api 'GET' $contextPath 'Owner'
            $null = Call-Api 'GET' $contextPath 'Outsider' $null 404
            $null = Call-Api 'POST' $contextPath 'Outsider' @{ content = 'synthetic' } 404
            $null = Call-Api 'DELETE' $contextPath 'Outsider' $null 204
            $null = Call-Api 'GET' $contextPath 'Owner'
            $null = Call-Api 'DELETE' $contextPath 'Owner' $null 204
            $null = Call-Api 'GET' $contextPath 'Owner' $null 404
            $null = Call-Api 'GET' "$policyPath/telemetry" 'Approver' $null 403
            $metrics = (Call-Api 'GET' "$policyPath/telemetry" 'Editor').data
            Check (@($metrics.rows).Count -gt 0 -and ($metrics | ConvertTo-Json -Depth 6) -notmatch "$($temporaryChat.data.id)|Synthetic cutoff") 'operator receives route templates without request contents or identifiers'
            if ($BackupDrill) {
                & python -B (Join-Path $PSScriptRoot '../docker/scripts/fix06-backup-local.py') --fixture-id $env:Fix06__FixtureId
                if ($LASTEXITCODE -ne 0) { throw 'Local backup rehearsal failed' }
                $report = (Call-Api 'GET' "$policyPath/telemetry" 'Editor').data.backup
                Check ($report.verified -and $report.bytes -gt 0 -and $report.next -and $report.nextDrill -and $report.expires) 'verified age and rclone rehearsal is visible through the operator gateway'
            }
            $draftPath = "/api/v1/documents/$($seed.DraftId)/erasure/draft"
            $null = Call-Api 'POST' "$policyPath/sweep" 'Approver' $null 403
            $null = Call-Api 'POST' "$policyPath/sweep" 'Editor' $null 204 -StaffProof (New-FixtureHoldProof "$policyPath/sweep" $assigneeScope)
            $notices = (Call-Api 'GET' '/api/v1/chat/retention-notices' 'Owner').data
            Check (@($notices).Count -eq 2) 'draft and chat expiry reminders use actual activity'
            $null = Call-Api 'POST' "$policyPath/sweep" 'Editor' $null 204 -StaffProof (New-FixtureHoldProof "$policyPath/sweep" $assigneeScope)
            $dashboard = (Call-Api 'GET' "$policyPath/operations" 'Editor').data
            Check (@($dashboard.events | Where-Object kind -eq 'draft-erased').Count -eq 1) 'expired draft removed after durable inventory'
            Check (@($dashboard.events | Where-Object kind -eq 'chat-erased').Count -eq 1) 'chat expires despite a later metadata update'
            $draft = Call-Api 'GET' $draftPath 'Owner'
            Check ($draft.firstNotice -and !$draft.lastNotice -and $draft.canRenew) 'first notice appears ten days before expiration'
            $null = Call-Api 'POST' "$draftPath/renew" 'Outsider' $null 404
            $null = Call-Api 'POST' "$requestPath/draft/renew" 'Owner' $null 404
            $renewed = Call-Api 'POST' "$draftPath/renew" 'Owner'
            $again = Call-Api 'GET' $draftPath 'Owner'
            $currentNotices = (Call-Api 'GET' '/api/v1/chat/retention-notices' 'Owner').data
            Check (@($currentNotices).Count -eq 1 -and $currentNotices[0].kind -eq 'chat-warning') 'renewal immediately clears only the draft warning'
            $otherNotices = (Call-Api 'GET' '/api/v1/chat/retention-notices' 'Outsider').data
            Check (@($otherNotices | Where-Object id -eq $currentNotices[0].id).Count -eq 0) 'another account cannot read an owner reminder'
            $previewAfter = (Call-Api 'POST' "$policyPath/preview" 'Editor' @{key='draft';value=60;version=2;reason='Synthetic recheck';retroactive=$true;effectiveAt=[DateTimeOffset]::UtcNow.AddDays(10).ToString('O')} 409)
            Check (!$renewed.firstNotice -and $renewed.expiresAt -eq $again.expiresAt) 'owner renewal persists without modifying a reviewed document'
        }
        if ($sourcePreview) {
            Invoke-D03SourcePreview
            Write-Output "D03 source preview passed. Logs: $($logs.FullName)"
            return
        }
        if ($LegacyInventory) {
            $caseId = [Guid]$seed.CaseId
            $null = Docker-Checked exec $dbName psql -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "UPDATE review.review_dispute SET status = 'RESOLVED' WHERE review_case_id = '$caseId';"
            $before = & dotnet $fixturePath '--business-erasure-legacy-probe' $seed.Id $seed.CaseId
            if ($LASTEXITCODE -ne 0) { throw 'Initial legacy inventory failed.' }
            $objects = $before | ConvertFrom-Json -AsHashtable
            $versions = @($objects.Keys | Where-Object { $_ -like 'documents/*' })
            $attachments = @($objects.Keys | Where-Object { $_ -like 'review-cases/*' })
            Check ($versions.Count -eq 2 -and $attachments.Count -eq 1) 'legacy inventory contains two stored document versions and one case attachment'

            $expectedIds = @($seed.SourceId, $seed.ExtraId, $seed.AttachmentId)
            $submitted = Call-Api 'POST' $requestPath 'Owner' $null 202
            $documentId = [Guid]$seed.Id
            $inventoryQuery = "SELECT copy->>'Id' FROM workspace.document_erasure_local CROSS JOIN LATERAL jsonb_array_elements(state->'Request'->'Copies') AS inventory(copy) WHERE id = '$documentId'"
            $submittedIds = @(Docker-Checked exec $dbName psql -U postgres -d $fixture -At -c $inventoryQuery)
            Check ($submittedIds.Count -eq 3 -and @(Compare-Object $expectedIds $submittedIds).Count -eq 0 -and !$submitted.isComplete) 'legacy request records exactly the three expected copy IDs before processing'
            Check (@($submitted.copies | Where-Object versionId -eq $seed.SourceId).Count -eq 2 -and @($submitted.copies | Where-Object versionId -eq $seed.ExtraId).Count -eq 1) 'case attachment is linked to the source version for hold checks'

            $null = Call-Api 'POST' "$requestPath/retry" 'Owner'
            $state = Call-Api 'GET' $requestPath 'Owner'
            $confirmedQuery = "$inventoryQuery AND (copy->>'Status')::int = 3"
            $confirmedIds = @(Docker-Checked exec $dbName psql -U postgres -d $fixture -At -c $confirmedQuery)
            Check ($state.workflowComplete -and !$state.isComplete -and @($state.copies | Where-Object status -eq 'Confirmed').Count -eq 3 -and $confirmedIds.Count -eq 3 -and @(Compare-Object $expectedIds $confirmedIds).Count -eq 0) 'the journal confirms all legacy Workflow copies while external scope awaits review'

            $after = & dotnet $fixturePath '--business-erasure-legacy-probe' $seed.Id $seed.CaseId
            if ($LASTEXITCODE -ne 0) { throw 'Final legacy inventory failed.' }
            Check (($after | ConvertFrom-Json -AsHashtable).Count -eq 0) 'both legacy storage prefixes are empty after erasure'
            Write-Output 'D03 legacy inventory and per-copy erasure verification passed.'
            return
        }
        if (!$ClientUi) {
            $env:D03__HoldReviewAssignments__0__CaseId = "$($seed.CaseId)"
            $env:D03__HoldReviewAssignments__0__ReviewerId = "$reviewerId"
            $env:D03__HoldReviewAssignments__1__CaseId = "$($seed.CaseId)"
            $env:D03__HoldReviewAssignments__1__ReviewerId = "$assigneeId"
            if (!$authMode) {
                # The isolated JWT-only fixture exercises the proof filter with synthetic Redis grants.
                $env:StaffVerification__Enabled = 'true'
                foreach ($scope in $assigneeScope, $reviewerScope) {
                    $null = Docker-Checked exec $redis redis-cli SET "$($env:Sessions__Prefix):staff:session:$scope" 1 EX 1200
                }
            }
            Stop-Process -InputObject $process
            $process.WaitForExit()
            $env:ASPNETCORE_URLS = "http://127.0.0.1:$apiPort"
            $process = Start-Api 'case-assignment'
            Wait-Api $process
        }
        if ($ClientUi -or $ClientUiHold) {
            $caseId = [Guid]$seed.CaseId
            $env:D03_UI_EMAIL = $accounts.Owner.email
            $env:D03_UI_PASSWORD = $accounts.Owner.password
            $browserTest = Join-Path $PSScriptRoot '../../FE/e2e/support/d03-erasure-local.mjs'
            $browserArgs = @("$uiPort", "$gatewayPort", "$seaweedPort", $seaweedName, $seed.Id)
            $phase = 'outage'
            if ($ClientUiHold) {
                $phase = 'released'
                $before = & dotnet $fixturePath '--business-erasure-probe' $seed.SourceId $seed.ExtraId
                if ($LASTEXITCODE -ne 0) { throw 'Initial fixture storage verification failed.' }
                $hashes = $before | Select-Object -Last 1 | ConvertFrom-Json
                Check ($hashes.SourceHash -and $hashes.ExtraHash) 'both synthetic objects exist before the hold'
                $null = Call-Api 'POST' $requestPath 'Owner' $null 202
                $env:D03_BROWSER_URL = "http://localhost:$gatewayPort"
                $env:D03_BROWSER_HOLD = "/api/v1/admin/review-cases/$caseId/erasure-holds/$([Guid]::NewGuid())"
                $env:D03_BROWSER_REQUEST = $requestPath
                $env:D03_UI_HOLD_ARGS = ConvertTo-Json -Compress -InputObject $browserArgs
                & node (Join-Path $PSScriptRoot 'd03-passkeys.mjs')
                if ($LASTEXITCODE -ne 0) { throw "D03 hold and browser case failed. Logs: $($logs.FullName)" }
                $null = Call-Api 'POST' "$requestPath/retry" 'Owner' $null 409
                Check $true 'erasure remains blocked while the fixture dispute is still open after release'
                $probe = & dotnet $fixturePath '--business-erasure-probe' $seed.SourceId $seed.ExtraId
                if ($LASTEXITCODE -ne 0) { throw 'Held fixture storage verification failed.' }
                $objects = $probe | Select-Object -Last 1 | ConvertFrom-Json
                Check ($objects.SourceHash -eq $hashes.SourceHash -and !$objects.ExtraHash) 'the held object bytes are unchanged and the unheld copy is absent before the client retry'
            }
            $null = Docker-Checked exec $dbName psql -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "UPDATE review.review_dispute SET status = 'RESOLVED' WHERE review_case_id = '$caseId';"
            & node $browserTest @browserArgs $phase
            if ($LASTEXITCODE -ne 0) { throw "D03 Browser E2E failed. Logs: $($logs.FullName)" }
            $state = Call-Api 'GET' $requestPath 'Owner'
            Check ($state.workflowComplete -and !$state.isComplete -and @($state.copies | Where-Object status -eq 'Confirmed').Count -eq 2) 'the owner journal confirms both Workflow copies after browser retry'
            $probe = & dotnet $fixturePath '--business-erasure-probe' $seed.SourceId $seed.ExtraId
            if ($LASTEXITCODE -ne 0) { throw 'Fixture storage verification failed.' }
            $objects = $probe | Select-Object -Last 1 | ConvertFrom-Json
            Check (!$objects.SourceHash -and !$objects.ExtraHash) 'both synthetic objects are absent from SeaweedFS'
            Write-Output "D03 client UI E2E passed. Logs: $($logs.FullName)"
            return
        }
        $holdPath = "/api/v1/admin/review-cases/$($seed.CaseId)/erasure-holds/$([Guid]::NewGuid())"
        $null = Call-Api 'POST' $requestPath 'Missing' $null 401
        $null = Call-Api 'POST' $requestPath 'Outsider' $null 404
        $null = Call-Api 'POST' "$requestPath/retry" 'Owner' $null 404
        $initial = Call-Api 'POST' $requestPath 'Owner' $null 202
        $same = Call-Api 'POST' $requestPath 'Owner' $null 202
        Check ($initial.requestedAt -eq $same.requestedAt) 'only the owner submits; repeat submission preserves the request'
        if ($PrivacyPolicy -and !$authMode) {
            $scopePath = "/api/v1/admin/review-cases/d03/documents/$($seed.Id)/external-scope"
            $copies = @('Chatbox', 'Backup', 'Recipient', 'Download') | ForEach-Object {
                @{location=$_;referenceId=[Guid]::NewGuid();state='NotPresent'}
            }
            $null = Call-Api 'PUT' $scopePath 'Reviewer' $copies 403
            $null = Call-Api 'PUT' $scopePath 'Reviewer' $copies 409 -StaffProof (New-FixtureHoldProof $scopePath $reviewerScope 'PUT' $copies)
            Check $true 'premature external closeout is refused'
        }
        if ($RestoreBackup) {
            . (Join-Path $PSScriptRoot 'd03-restore-fixture.ps1')
            $backup = New-D03FixtureBackup
        }
        if ($authMode) {
            $env:D03_BROWSER_URL = "http://localhost:$gatewayPort"
            $env:D03_BROWSER_HOLD = $holdPath
            $env:D03_BROWSER_REQUEST = $requestPath
            if ($RestoreBackup) {
                $env:D03_BROWSER_ORIGINAL = "/api/v1/admin/review-cases/$($seed.CaseId)/source-file"
            }
            & node (Join-Path $PSScriptRoot 'd03-passkeys.mjs')
            if ($LASTEXITCODE -ne 0) { throw 'Browser passkey scenario failed.' }
        } else {
            $null = Call-Api 'POST' $holdPath 'Owner' @{ emergency = $true } 403
            $null = Call-Api 'POST' $holdPath 'Unassigned' @{ emergency = $true } 403
            $null = Call-Api 'POST' $holdPath 'Assignee' @{ emergency = $true } 204
            $null = Call-Api 'POST' "$holdPath/approve" 'Assignee' $null 403
            $null = Call-Api 'POST' "$holdPath/approve" 'Reviewer' $null 204 -StaffProof (New-FixtureHoldProof "$holdPath/approve" $reviewerScope)
            $state = Call-Api 'POST' "$requestPath/retry" 'Owner'
            Check (@($state.copies | Where-Object status -eq 'Held').Count -eq 1 -and @($state.copies | Where-Object status -eq 'Confirmed').Count -eq 1) 'the assigned hold preserves only the reviewed version'
            $null = Call-Api 'POST' "$holdPath/release" 'Unassigned' $null 403
            $null = Call-Api 'POST' "$holdPath/release" 'Reviewer' $null 204 -StaffProof (New-FixtureHoldProof "$holdPath/release" $reviewerScope)
        }
        if ($RestoreBackup) {
            Invoke-D03FixtureRestore $backup
            return
        }
        $null = Call-Api 'POST' "$requestPath/retry" 'Owner' $null 409
        Check $true 'an open dispute still prevents erasure after hold release'
        $caseId = [Guid]$seed.CaseId
        $null = Docker-Checked exec $dbName psql -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c "UPDATE review.review_dispute SET status = 'RESOLVED' WHERE review_case_id = '$caseId';"

        $null = Docker-Checked stop -t 2 $seaweedName
        try {
            $state = Call-Api 'POST' "$requestPath/retry" 'Owner'
            Check (@($state.copies | Where-Object status -eq 'NeedsRetry').Count -eq 1 -and !$state.isComplete) 'storage outage leaves the released version retryable'
        } finally { $null = Docker-Checked start $seaweedName }
        Wait-For $waitForSeaweed 'recovered SeaweedFS'
        Stop-Process -InputObject $process
        $process.WaitForExit()
        $env:ASPNETCORE_URLS = "http://127.0.0.1:$apiPort"
        $process = Start-Api 2
        Wait-Api $process
        $state = Call-Api 'GET' $requestPath 'Owner'
        Check (@($state.copies | Where-Object status -eq 'NeedsRetry').Count -eq 1) 'retry state survives Workflow restart'
        $null = Call-Api 'POST' "$requestPath/retry" 'Outsider' $null 404
        $next = @($state.copies | Where-Object status -eq 'NeedsRetry')[0].nextAttempt
        Check ($null -ne $next) 'retry has a durable deadline'
        $remaining = ([DateTimeOffset]$next - [DateTimeOffset]::UtcNow).TotalSeconds
        if ($remaining -gt 2) {
            $early = Call-Api 'POST' "$requestPath/retry" 'Owner'
            Check (!$early.workflowComplete -and @($early.copies | Where-Object status -eq 'NeedsRetry').Count -eq 1) 'an early retry respects backoff'
        }
        if ($remaining -gt 62) { throw 'Unexpected first retry delay' }
        if ($remaining -gt 0) { Start-Sleep -Seconds ([Math]::Ceiling($remaining) + 1) }
        $state = Call-Api 'POST' "$requestPath/retry" 'Owner'
        Check ($state.workflowComplete -and !$state.isComplete -and @($state.copies | Where-Object status -eq 'Confirmed').Count -eq 2) 'manual retry confirms both Workflow objects absent in SeaweedFS'
        $state = Call-Api 'POST' "$requestPath/retry" 'Owner'
        Check $state.workflowComplete 'retry after Workflow completion is idempotent'
        if ($PrivacyPolicy -and !$authMode) {
            $copies[1].state = 'Pending'
            $copies[3].state = 'OutsideControl'
            $null = Call-Api 'PUT' $scopePath 'Reviewer' $copies 204 -StaffProof (New-FixtureHoldProof $scopePath $reviewerScope 'PUT' $copies)
            $state = Call-Api 'GET' $requestPath 'Owner'
            Check ($state.workflowComplete -and !$state.isComplete -and !$state.externalScopeComplete) 'outside downloads and pending backups do not count as erased'
            $copies[1].state = 'Confirmed'
            $copies[3].state = 'NotPresent'
            $null = Call-Api 'PUT' $scopePath 'Reviewer' $copies 409 -StaffProof (New-FixtureHoldProof $scopePath $reviewerScope 'PUT' $copies)
            $copies[3].state = 'Confirmed'
            $null = Call-Api 'PUT' $scopePath 'Reviewer' $copies 204 -StaffProof (New-FixtureHoldProof $scopePath $reviewerScope 'PUT' $copies)
            $state = Call-Api 'GET' $requestPath 'Owner'
            Check ($state.isComplete -and $state.externalScopeComplete) 'same external references verified after workflow confirmation'
        }
        Write-Output "D03 Gateway/JWT scenario passed. Logs: $($logs.FullName)"
        return
    }

    $process = Start-Api 1
    Wait-Api $process
    $created = Call-Api 'POST' '/fixtures' 'Owner' $null 201
    $path = "/fixtures/$($created.id)"
    $heldCopies = @($created.copies | Where-Object versionId -eq $created.version)
    $null = Call-Api 'POST' "$path/request" 'Assignee' $null 401
    $request = Call-Api 'POST' "$path/request" 'Owner'
    $repeated = Call-Api 'POST' "$path/request" 'Owner'
    Check ($request.id -eq $repeated.id -and $request.requestedAt -eq $repeated.requestedAt) 'replayed request keeps its PostgreSQL record'

    $hold = [Guid]::NewGuid()
    $null = Call-Api 'POST' "$path/holds/$hold" 'Assignee' @{ versionId = $created.version; emergency = $true }
    $null = Call-Api 'POST' "$path/holds/$hold/approve" 'Assignee' $null 401
    $null = Call-Api 'POST' "$path/holds/$hold/approve" 'Reviewer'
    $request = Call-Api 'POST' "$path/retry" 'Owner'
    Check (@($request.copies | Where-Object status -eq 'Held').Count -eq 2 -and !$request.isComplete) 'active hold protects only the two copies in scope'
    $present = Call-Api 'GET' "$path/objects" 'Owner'
    Check (@($heldCopies | Where-Object { $present.($_.id) }).Count -eq 2) 'both held objects are present in SeaweedFS'
    Check (@($request.copies | Where-Object { $_.status -eq 'Confirmed' -and !$present.($_.id) }).Count -eq 1) 'the unheld object was deleted and its absence confirmed'

    $null = Docker-Checked stop -t 2 $seaweedName
    try {
        $null = Call-Api 'POST' "$path/holds/$hold/release" 'Assignee' $null 401
        $null = Call-Api 'POST' "$path/holds/$hold/release" 'Reviewer'
        $request = Call-Api 'POST' "$path/retry" 'Owner'
        Check (@($request.copies | Where-Object status -eq 'NeedsRetry').Count -eq 2 -and !$request.isComplete) 'SeaweedFS outage leaves the released copies pending retry'
    } finally {
        $null = Docker-Checked start $seaweedName
    }

    Stop-Process -InputObject $process
    $process.WaitForExit()
    Wait-For $waitForSeaweed 'recovered SeaweedFS'
    $process = Start-Api 2
    Wait-Api $process
    $request = Call-Api 'GET' "$path/request" 'Owner'
    Check ($null -ne $request.holds[0].releasedAt -and @($request.copies | Where-Object status -eq 'NeedsRetry').Count -eq 2) 'the released hold and retry state survive API restart in PostgreSQL'
    $present = Call-Api 'GET' "$path/objects" 'Owner'
    Check (@($heldCopies | Where-Object { $present.($_.id) }).Count -eq 2) 'the recovered bucket still contains both objects until a manual retry'
    $request = Call-Api 'POST' "$path/retry" 'Owner'
    Check ($request.isComplete -and @($request.copies | Where-Object status -eq 'Confirmed').Count -eq 3) 'retry confirms all copies after SeaweedFS recovery'
    $present = Call-Api 'GET' "$path/objects" 'Owner'
    Check (@($created.copies | Where-Object { $present.($_.id) }).Count -eq 0) 'no fixture copy remains in SeaweedFS'
    $repeated = Call-Api 'POST' "$path/retry" 'Owner'
    Check ($repeated.isComplete) 'retrying a completed request is idempotent'
    Write-Output "D03 local API scenario passed. Logs: $($logs.FullName)"
} catch {
    foreach ($name in $ownedContainers) { docker logs --tail 60 $name *> (Join-Path $logs.FullName "$name.log") }
    Write-Output "Fixture logs: $($logs.FullName)"
    throw
} finally {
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
