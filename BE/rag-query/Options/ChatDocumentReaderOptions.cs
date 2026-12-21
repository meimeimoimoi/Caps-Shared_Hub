namespace Caps.RagQuery.Options;

public sealed class ChatDocumentReaderOptions
{
    public const string SectionName = "ChatDocumentReader";
    public string BaseUrl { get; set; } = "http://127.0.0.1:8010";
    public string InternalKey { get; set; } = string.Empty;
}
