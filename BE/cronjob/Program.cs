using Caps.Common.Api;
using Caps.Cronjob.Jobs.WeeklyCrawl;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCommonApi(builder.Configuration, "cronjob");
builder.Services.AddWeeklyCrawl();
var app = builder.Build();
app.UseCommonApi();
app.Run();
