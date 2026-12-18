# Loaded by run-d03-synthetic-api.ps1 after it provisions the generated D03 database.
function Start-D03Sources {
    foreach ($origin in $sourceProfile.Billing, $sourceProfile.Notification, $sourceProfile.ArchiveFiler) {
        $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, ([Uri]$origin).Port)
        try { $listener.Start() } finally { $listener.Stop() }
    }
    $broker = "$fixture-broker"
    $brokerKey = [Guid]::NewGuid().ToString('N')
    $null = Docker-Checked run -d --pull=never --name $broker -p '127.0.0.1::5672' -e 'RABBITMQ_DEFAULT_USER=fixture' -e "RABBITMQ_DEFAULT_PASS=$brokerKey" 'rabbitmq:3-management-alpine'
    $ownedContainers.Add($broker)
    $brokerPort = (Docker-Checked port $broker '5672/tcp').Split(':')[-1]
    $env:ConnectionStrings__RabbitMq = "amqp://fixture:${brokerKey}@127.0.0.1:$brokerPort"
    $script:archiveStarted = $true
    $null = Docker-Checked compose -p "$fixture-archive" -f $sourceProfile.ArchiveCompose up -d --pull never
    foreach ($service in 'Billing', 'Notification') {
        $serviceDll = (Resolve-Path -LiteralPath (Get-Variable -Name "${service}Dll" -ValueOnly)).Path
        & $sourceLoader -Service $service
        $origin = $sourceProfile.$service
        $child = Start-Process -FilePath dotnet -ArgumentList @('"' + $serviceDll + '"') -WorkingDirectory (Split-Path -Parent $serviceDll) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logs.FullName "$service.log") -RedirectStandardError (Join-Path $logs.FullName "$service.err")
        $sourceProcesses.Add($child)
        Wait-For {
            if ($child.HasExited) { throw "$service stopped. Logs: $($logs.FullName)" }
            try { $null = Invoke-WebRequest "$origin/readyz" -TimeoutSec 2; $true } catch { $false }
        } "$service readiness"
    }
    $env:InternalApi__Key = $previous['InternalApi__Key']
    & $sourceLoader -Service Workflow
}

function Invoke-D03SourcePreview {
    $case = [Guid]$seed.CaseId
    $dispute = [Guid]$seed.DisputeId
    $owner = [Guid]$env:D03_FIXTURE_OWNER
    $conversation = [Guid]::NewGuid()
    $message = [Guid]::NewGuid()
    $event = [Guid]::NewGuid()
    $route = "/api/v1/admin/review-cases/d03/documents/$($seed.Id)/source-preview"
    $sql = @"
UPDATE review.review_dispute SET status='RESOLVED' WHERE id='$dispute';
INSERT INTO billing.settlement (id,review_case_id,reason,settled_at) VALUES ('$([Guid]::NewGuid())','$case','REFUNDED','2020-02-01T00:00:00Z');
INSERT INTO workspace.conversation (id,user_id,created_at,updated_at) VALUES ('$conversation','$owner','2020-01-01T00:00:00Z',now());
INSERT INTO workspace.chat_message (id,conversation_id,sender,content,created_at) VALUES
 ('$message','$conversation','USER','Synthetic D03 question','2020-01-03T00:00:00Z'),
 ('$([Guid]::NewGuid())','$conversation','AI','Synthetic D03 answer','2020-01-04T00:00:00Z');
INSERT INTO review.dispute_file_event ("Id","DisputeId","ActorId","Action","At")
 VALUES ('$event','$dispute','$owner','OPEN_IMAGE_PREVIEW','2020-01-01T00:00:00Z');
INSERT INTO notification.audit_log (id,service,entity_type,entity_id,action,created_at)
 VALUES ('$event','workflow','REVIEW_CASE','$case','SENSITIVE_REVIEW_ACCESS','2020-01-01T00:00:00Z');
"@
    $null = Docker-Checked exec $dbName psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c $sql
    $inputData = @{ caseId = $case; conversationId = $conversation; auditEventId = $event; auditKinds = @('DisputeAudit'); restrictionsCleared = $true }
    $null = Call-Api 'POST' $route 'Owner' $inputData 403
    $missing = Call-Api 'POST' $route 'Reviewer' $inputData
    Check ($missing.billing.sourceAvailable -and [DateTimeOffset]$missing.billing.settledAt -eq [DateTimeOffset]'2020-02-01T00:00:00Z') 'Billing returns the official settlement for the selected case'
    Check ($missing.chat.messageCount -eq 2 -and $missing.chat.reportCopies -eq 0 -and [DateTimeOffset]$missing.chat.lastUserMessageAt -eq [DateTimeOffset]'2020-01-03T00:00:00Z' -and [DateTimeOffset]$missing.chat.retention.retainUntil -eq [DateTimeOffset]'2020-04-02T00:00:00Z') 'Chatbox uses the last user turn, not the newer answer or conversation update'
    Check (!$missing.audit.inventoriesMatch -and $missing.audit.retention.status -eq 'NeedsEvidence') 'FIX-07 excludes the event when the archive copy is missing'

    $archiveItem = "$($sourceProfile.ArchiveFiler)/fix-07/dispute-audit/$case/$event.json"
    @{ caseId = $case; eventId = $event; at = '2020-01-01T00:00:00Z' } | ConvertTo-Json -Compress |
        ForEach-Object { $null = Invoke-WebRequest -Method Put -Uri $archiveItem -ContentType 'application/json' -Body $_ -TimeoutSec 10 }
    $match = Call-Api 'POST' $route 'Reviewer' $inputData
    Check ($match.audit.inventoriesMatch -and $match.audit.workflowRecords -eq 1 -and $match.audit.notificationRecords -eq 1 -and $match.audit.archiveRecords -eq 1 -and $match.audit.retention.status -eq 'DueForReview' -and [DateTimeOffset]$match.audit.retention.retainUntil -eq [DateTimeOffset]'2025-02-01T00:00:00Z') 'FIX-07 matches all three copies and calculates five years from Billing'

    $sql = "INSERT INTO workspace.chat_answer_report (id,message_id,conversation_id,reporter_user_id,reason,snapshot,created_at,status) VALUES ('$([Guid]::NewGuid())','$message','$conversation','$owner','NO_BASIS','[]',now(),'OPEN');"
    $null = Docker-Checked exec $dbName psql -X -qAt -U postgres -d $fixture -v 'ON_ERROR_STOP=1' -c $sql
    $report = Call-Api 'POST' $route 'Reviewer' @{ conversationId = $conversation; restrictionsCleared = $true }
    Check ($report.chat.reportCopies -eq 1 -and $report.chat.retention.status -eq 'NeedsEvidence') 'Chatbox report snapshot is counted and blocks retention clearance'
}
