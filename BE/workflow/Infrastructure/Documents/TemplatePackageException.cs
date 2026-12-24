namespace Caps.Workflow.Infrastructure.Documents;

internal enum TemplateRejection
{
    Unsupported,
    InvalidFormat,
    SizeLimit,
    EmbeddedFont,
    LegacyDrawing,
}

/// <summary>A fixed rejection without untrusted package names, XML or URLs.</summary>
internal sealed class TemplatePackageException(
    TemplateRejection reason = TemplateRejection.Unsupported
) : Exception("Template package rejected by policy.")
{
    public TemplateRejection Reason { get; } = reason;
}
