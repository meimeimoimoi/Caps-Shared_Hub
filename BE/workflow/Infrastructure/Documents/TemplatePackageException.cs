namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>A fixed rejection without untrusted package names, XML or URLs.</summary>
internal sealed class TemplatePackageException : Exception
{
    public TemplatePackageException()
        : base("Template package rejected by policy.") { }
}
