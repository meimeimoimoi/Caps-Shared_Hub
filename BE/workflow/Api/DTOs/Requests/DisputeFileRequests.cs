using Caps.Workflow.Application.DTOs.Responses;

namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>Assignment operation for the active staff member.</summary>
public sealed record DisputeAssignmentRequest(bool Release);

/// <summary>Reason for requesting one original.</summary>
public sealed record DisputeOriginalRequest(string Reason);

/// <summary>Decision for one specific original-file request.</summary>
public sealed record DisputeOriginalDecision(Guid RequestId, bool Revoke);

/// <summary>Allowed preview facts supplied by the case requester.</summary>
public sealed record DisputeEvidencePreviewRequest(string Kind, long? Amount, int? Page);

/// <summary>A customer-selected page and region to publish.</summary>
public sealed record DisputeImageRequest(int Page, DisputeImageRegion Region);
