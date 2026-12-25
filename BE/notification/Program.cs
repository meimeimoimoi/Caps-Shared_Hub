using Caps.Common.Api;
using Caps.Common.Messaging;
using Caps.Common.Persistence;
using Caps.Notification;
using Caps.Notification.Data;
using Caps.Notification.Features.Accounts;
using Caps.Notification.Features.AuditLogs;
using Caps.Notification.Features.AuthEmails;
using Caps.Notification.Features.ExpertDecisions;
using Caps.Notification.Features.Notifications;
using Caps.Notification.Features.Payouts;
using Caps.Notification.Features.Realtime;
using Caps.Notification.Features.ReviewCases;
using MassTransit;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCommonApi(builder.Configuration, "notification");
builder.Services.AddNotificationEmail(builder.Configuration);
builder.Services.AddNotificationInbox(builder.Configuration);
builder.Services.AddNotificationRealtime();
builder.Services.AddScoped<SensitiveAuditPolicy>();
builder
    .Services.AddHttpClient<AuditAccountNameClient>(
        (_, client) =>
        {
            if (
                Uri.TryCreate(
                    builder.Configuration["SensitiveAudit:AuthUrl"],
                    UriKind.Absolute,
                    out var address
                ) && address.Scheme is "http" or "https"
            )
            {
                client.BaseAddress = address;
            }
            client.Timeout = TimeSpan.FromSeconds(2);
        }
    )
    .ConfigurePrimaryHttpMessageHandler(() =>
        new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }
    );
builder
    .Services.AddHttpClient<DisputeAuditArchive>(client =>
        client.Timeout = TimeSpan.FromSeconds(10)
    )
    .ConfigurePrimaryHttpMessageHandler(() =>
        new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }
    );
builder
    .Services.AddHttpClient<DisputeAuditScope>(
        (_, client) =>
        {
            if (
                Uri.TryCreate(
                    builder.Configuration["SensitiveAudit:WorkflowUrl"],
                    UriKind.Absolute,
                    out var address
                ) && address.Scheme is "http" or "https"
            )
            {
                client.BaseAddress = address;
            }
            client.Timeout = TimeSpan.FromSeconds(5);
        }
    )
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder
    .Services.AddHttpClient<DisputeAuditHoldClient>(
        (_, client) =>
        {
            if (
                Uri.TryCreate(
                    builder.Configuration["SensitiveAudit:WorkflowUrl"],
                    UriKind.Absolute,
                    out var address
                ) && address.Scheme is "http" or "https"
            )
            {
                client.BaseAddress = address;
            }
            client.Timeout = TimeSpan.FromSeconds(5);
        }
    )
    .ConfigurePrimaryHttpMessageHandler(() =>
        new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }
    );
builder.Services.AddHostedService<SensitiveAuditRetentionWorker>();
builder.Services.AddCapsMessaging(
    builder.Configuration,
    x =>
    {
        x.AddConsumer<AuthEmailConsumer>();
        x.AddConsumer<ExpertEligibilityDecidedConsumer>();
        x.AddConsumer<ExpertCompetencyDecidedConsumer>();
        x.AddConsumer<ExpertFieldChangeDecidedConsumer>();
        x.AddConsumer<ExpertServiceAccessChangedConsumer>();
        x.AddConsumer<PlatformFeeChangeAnnouncedConsumer>();
        x.AddConsumer<ExpertPriceOutOfRangeConsumer>();
        x.AddConsumer<ExpertDocumentTypeActiveChangedConsumer>();
        x.AddConsumer<ExpertPayoutNoticeConsumer>();
        x.AddConsumer<PayoutDigestConsumer>();
        x.AddConsumer<ExpertBankAccountRejectedConsumer>();
        x.AddConsumer<ClientRefundAccountRejectedConsumer>();
        x.AddConsumer<RealtimeChangedConsumer>();
        x.AddConsumer<ReviewCaseRequestedConsumer>();
        x.AddConsumer<ReviewCaseInfoRequestedConsumer>();
        x.AddConsumer<ReviewCaseAcceptanceDueConsumer>();
        x.AddConsumer<ReviewCaseWorkDueConsumer>();
        x.AddConsumer<ReviewCaseStatusChangedConsumer>();
        x.AddConsumer<ReviewCaseResponseDueConsumer>();
        x.AddConsumer<ReviewCaseStatementDueConsumer>();
        x.AddConsumer<ReviewCaseDisputeOverdueConsumer>();
        x.AddConsumer<ExpertReportedConsumer>();
        x.AddConsumer<AccountAppealedConsumer>();
        x.AddConsumer<ReviewCaseDisputeExtendedConsumer>();
        x.AddConsumer<ReviewCaseExtensionRequestedConsumer>();
        x.AddConsumer<ReviewCaseExtensionDecidedConsumer>();
        x.AddConsumer<ExpertExcuseRequestedConsumer>();
        x.AddConsumer<ExpertViolationRecordedConsumer>();
        x.AddConsumer<ExpertApplicationSupplementedConsumer>();
        x.AddConsumer<FinalApprovalAlertConsumer>();
        x.AddConsumer<SuspensionAlertConsumer>();
        x.AddConsumer<AuditRecordedConsumer, AuditRecordedConsumerDefinition>();
        x.AddConsumer<StaffPasskeyRecoveryNoticeConsumer, StaffPasskeyRecoveryNoticeDefinition>();
        x.AddConsumer<TemplateDecidedConsumer>();
        x.AddConsumer<TemplateSubmittedConsumer>();
    }
);
builder.AddFixtureClosure<NotificationDbContext, NotificationClosureStep>();
var app = builder.Build();
app.MigrateInDevelopment<NotificationDbContext>();
app.UseCommonApi();
app.MapHub<NotificationHub>(
    NotificationHub.Path,
    options => options.CloseOnAuthenticationExpiration = true
);
app.Run();
