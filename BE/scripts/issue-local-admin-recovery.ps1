# Local fixture only. No HTTP endpoint, no plaintext file, no credential revocation.
[CmdletBinding()]
param([switch]$Show, [switch]$Check)
$ErrorActionPreference = 'Stop'
$file = Join-Path $env:LOCALAPPDATA 'SharedHub-demo-recovery.xml'
if ($Show) {
    $saved = Import-Clixml -LiteralPath $file
    if ($saved.Expires -le [DateTime]::UtcNow) { throw 'Local recovery code expired.' }
    $saved.Secret.GetNetworkCredential().Password
    return
}
$settings = Get-Content "$env:APPDATA/Microsoft/UserSecrets/caps-shared-hub-auth/secrets.json" -Raw | ConvertFrom-Json
$connection = $settings.'ConnectionStrings:Postgres'
if ($settings.'StaffVerification:RpId' -ne 'localhost' -or
    $connection -notmatch 'Database=shared_hub_db(;|$)' -or
    $connection -notmatch 'Host=(localhost|127.0.0.1)(;|$)' -or
    $connection -notmatch 'Password=([^;]+)') { throw 'Local fixture configuration required.' }
$previous = $env:PGPASSWORD
try {
    $env:PGPASSWORD = $Matches[1]
    $bytes = New-Object byte[] 24
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $code = [BitConverter]::ToString($bytes).Replace('-', '')
    $hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($code))).Replace('-', '')
    $expires = [DateTime]::UtcNow.AddMinutes(30)
    $finish = if ($Check) { 'ROLLBACK' } else { 'COMMIT' }
    $sql = @"
BEGIN;
DO `$`$
DECLARE account uuid;
BEGIN
    SELECT u.id INTO STRICT account FROM identity.users u
      JOIN identity.user_roles ur ON ur.user_id=u.id JOIN identity.roles r ON r.id=ur.role_id
      WHERE r.code='SYSTEM_ADMIN' AND u.email='admin@sharedhub-demo.test'
        AND u.status='ACTIVE' AND u.email_verified_at IS NOT NULL
        AND current_database()='shared_hub_db' AND inet_server_addr() IN ('127.0.0.1','::1')
        AND EXISTS (SELECT FROM identity.staff_credential WHERE "UserId"=u.id AND "RevokedAt" IS NULL)
      FOR UPDATE OF u;
    IF EXISTS (SELECT FROM identity.staff_recovery WHERE "UserId"=account
        AND ("Method"='BACKUP' OR ("Method"='LOCAL' AND ("UsedAt" IS NOT NULL OR "ExpiresAt">now()))))
    THEN RAISE EXCEPTION 'Initial recovery unavailable. Use the existing code.'; END IF;
    INSERT INTO identity.staff_recovery ("Id","UserId","FirstAdmin","Method","ExpiresAt","CodeHash")
      VALUES (gen_random_uuid(),account,account,'LOCAL',now()+interval '30 minutes','$hash');
END
`$`$;
$finish;
"@
    $sql | & "$env:ProgramFiles\PostgreSQL\17\bin\psql.exe" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U caps_auth -d shared_hub_db
    if ($LASTEXITCODE) { throw 'Local recovery was not issued.' }
    if (!$Check) {
        $secret = [PSCredential]::new('SharedHub-demo', (ConvertTo-SecureString $code -AsPlainText -Force))
        [PSCustomObject]@{ Secret=$secret; Expires=$expires } | Export-Clixml -LiteralPath $file
        Write-Host 'Demo recovery issued for 30 minutes. Use -Show in your private Windows session.'
    }
} finally {
    $env:PGPASSWORD = $previous
}
