using Caps.Common.Api;
using Caps.Gateway.RateLimiting;
using Caps.Gateway.Security;

var builder = WebApplication.CreateBuilder(args);

builder.HideServerHeader();
builder.Services.AddGatewayForwardedHeaders(builder.Configuration);
builder.Services.AddCommonApi(builder.Configuration, "gateway");
builder.Services.AddGatewayRateLimits(builder.Configuration);
builder.Services.AddReverseProxy().LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"));

var app = builder.Build();

app.UseForwardedHeaders();
app.UseSecurityHeaders();
app.UseD03RestoreGate();
app.UseRouting();

// Limit rejected requests too, after CORS and authentication but before authorization.
app.UseCommonApi(pipeline => pipeline.UseRateLimiter());
app.MapReverseProxy();

app.Run();
