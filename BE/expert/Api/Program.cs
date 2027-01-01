using Caps.Common.Api;
using Caps.Common.Persistence;
using Caps.Expert.Api;
using Caps.Expert.Api.Configuration;
using Caps.Expert.Infrastructure;
using Caps.Expert.Infrastructure.Persistence;
using Caps.Expert.Infrastructure.Storage;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var env = builder.Environment;
var postgres = config.GetRequiredConnectionString("Postgres");
builder.ConfigureDevelopmentEvidenceProtection();
builder.ConfigureLocalIdentity();

builder.Services.AddCommonApi(config, "expert");
builder.Services.AddExpertStorage(config, env);
builder.Services.AddSingleton(ExpertEvidenceProtection.FromConfiguration(config, env));
builder.Services.AddExpertPolicy(config);
builder.Services.AddExpertNotifications(config, env);
builder.Services.AddExpertScreening(config);
builder.Services.AddExpertDocumentTypes(config);
builder.Services.AddExpertClientCases(config);
builder.Services.AddExpertApplication();
builder.Services.AddExpertInfrastructure(postgres);

builder.AddFixtureClosure<ExpertDbContext, ExpertClosureStep>();
if (builder.Environment.IsDevelopment())
    builder.Services.AddLocalPublications();
var app = builder.Build();
app.MigrateInDevelopment<ExpertDbContext>();
app.UseCommonApi();
app.Run();

/// <summary>Entry point type, public so integration tests can host the API.</summary>
public partial class Program;
