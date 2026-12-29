using Caps.Common.Api;
using Caps.Common.Persistence;
using Caps.Workflow.Api;
using Caps.Workflow.Api.Configuration;
using Caps.Workflow.Api.Realtime;
using Caps.Workflow.Infrastructure;
using Caps.Workflow.Infrastructure.Persistence;

if (args is ["--synthetic-erasure-api"])
{
    await SyntheticErasureSetup.RunAsync();
    return;
}

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var postgres = config.GetRequiredConnectionString("Postgres");
builder.ConfigureDevelopmentProtection();

builder.Services.AddCommonApi(config, "workflow");
builder.Services.AddWorkflowAiBilling(config);
builder.Services.AddWorkflowApplication();
builder.Services.AddWorkflowInfrastructure(postgres, config);
builder.Services.AddHostedService<DisputeAccessRetentionWorker>();
builder.Services.AddWorkflowServiceLinks(config);
builder.Services.AddWorkflowRealtime();
builder.Services.AddWorkflowStorage(config, builder.Environment);
builder.Services.AddWorkflowNotifications(config, builder.Environment);
builder.ConfigureBusinessErasure(postgres);
builder.ConfigureLocalPrivacy(postgres);

builder.AddFixtureClosure<WorkflowDbContext, WorkflowClosureStep>();
if (builder.Environment.IsDevelopment())
    builder.Services.AddLocalPublications();
var app = builder.Build();
app.MigrateInDevelopment<WorkflowDbContext>();
await app.InitializeBusinessErasureAsync();
if (await app.RunTaxProfileBackfillIfRequestedAsync())
{
    return;
}
app.UseCommonApi();
app.MapHub<CaseChatHub>(WorkflowRealtimeSetup.CaseChatHubPath);
await app.RunAsync();
