using Caps.Billing.Api;
using Caps.Billing.Api.Configuration;
using Caps.Billing.Infrastructure;
using Caps.Billing.Infrastructure.Persistence;
using Caps.Common.Api;
using Caps.Common.Persistence;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var postgres = config.GetRequiredConnectionString("Postgres");

builder.Services.AddCommonApi(config, "billing");
builder.Services.AddBillingSecrets(config, builder.Environment);
builder.Services.AddBillingPayments(config);
builder.Services.AddBillingApplication();
builder.Services.AddBillingInfrastructure(postgres);
builder.Services.AddBillingNotifications(config, builder.Environment);

if (
    builder.Environment.IsDevelopment()
    && config.GetValue<bool>("Fix06:Enabled")
    && config.GetValue<bool>("Fix06:RunMaintenance")
    && config.GetValue<Guid>("Fix06:FixtureId") != Guid.Empty
)
{
    builder.Services.AddScoped<LocalFinancialReview>();
}
builder.AddFixtureClosure<BillingDbContext, BillingClosureStep>();
var app = builder.Build();
app.MigrateInDevelopment<BillingDbContext>();
app.UseCommonApi();
app.Run();
