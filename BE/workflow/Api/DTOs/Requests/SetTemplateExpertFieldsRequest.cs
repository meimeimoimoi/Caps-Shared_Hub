namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>Every expert field a reviewer must hold; an empty list lets any approved expert review.</summary>
/// <param name="Fields">Codes such as CORPORATE_INCOME_TAX or TAX_FINALIZATION.</param>
public sealed record SetTemplateExpertFieldsRequest(string[]? Fields);
