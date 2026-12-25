using System.Text.Json;
using Caps.Workflow.Infrastructure.Documents;

var preparingUpload = false;
try
{
    using var input = Console.OpenStandardInput();
    using var buffer = new MemoryStream();
    var chunk = new byte[65536];
    int count;
    while ((count = input.Read(chunk)) > 0)
    {
        if (buffer.Length + count > 80 * 1024 * 1024)
        {
            return 1;
        }
        buffer.Write(chunk, 0, count);
    }
    var request = JsonSerializer.Deserialize<DocumentExportRequest>(buffer.ToArray());
    if (request is null)
        return 1;
    preparingUpload = request.Operation == "prepare-upload";
    byte[] result;
    if (request.Operation == "inspect")
    {
        if (request.TemplateDocxBytes is null)
            throw new TemplatePackageException();
        DocxTemplateValidator.Validate(request.TemplateDocxBytes);
        result = DocumentExportRequest.InspectionAcknowledgement.ToArray();
    }
    else if (request.Operation == "prepare-upload")
    {
        if (request.TemplateDocxBytes is null)
            throw new TemplatePackageException();
        result = DocxUploadNormalizer.Prepare(request.TemplateDocxBytes);
    }
    else if (request.Operation == "export" && request.Format is "docx" or "pdf")
    {
        result = request.Render();
    }
    else
    {
        return 1;
    }
    if (result.Length > 50 * 1024 * 1024)
    {
        return 1;
    }
    using var output = Console.OpenStandardOutput();
    output.Write(DocumentExportRequest.ResponseHeader);
    output.Write(result);
    return 0;
}
catch (TemplatePackageException error)
{
    if (preparingUpload)
        Console.Error.WriteLine(error.Reason);
    return 2;
}
catch (Exception error)
{
    // Only exception types are diagnostic; never emit messages, paths or document contents.
    Console.Error.WriteLine(error.GetType().Name);
    Console.Error.WriteLine(error.InnerException?.GetType().Name);
    return 1;
}
