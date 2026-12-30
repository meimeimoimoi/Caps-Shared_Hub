using Caps.Common.Api;
using Caps.Gateway.RateLimiting;
using Caps.Gateway.Security;
using Yarp.ReverseProxy.Transforms;

var builder = WebApplication.CreateBuilder(args);

builder.HideServerHeader();
builder.Services.AddGatewayForwardedHeaders(builder.Configuration);
builder.Services.AddCommonApi(builder.Configuration, "gateway");
builder.Services.AddGatewayRateLimits(builder.Configuration);
builder
    .Services.AddReverseProxy()
    .LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"))
    .AddTransforms(builderContext =>
    {
        if (builderContext.Route.ClusterId != "auth-cluster")
        {
            builderContext.AddRequestTransform(context =>
            {
                context.ProxyRequest.Headers.Remove(ClientPortMiddleware.Header);
                return ValueTask.CompletedTask;
            });
        }
    });

var app = builder.Build();

app.UseGatewayForwardedHeaders();
app.UseSecurityHeaders();
app.UseD03RestoreGate();
app.UseRouting();

// Limit rejected requests too, after CORS and authentication but before authorization.
app.UseCommonApi(pipeline => pipeline.UseRateLimiter());
app.MapReverseProxy();

app.Run();
