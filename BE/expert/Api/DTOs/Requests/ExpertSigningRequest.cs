using System.ComponentModel.DataAnnotations;

namespace Caps.Expert.Api.DTOs.Requests;

public sealed record ExpertSigningRequest(
    [Required, MaxLength(64)] string Digest,
    bool ContractAccepted,
    bool NdaAccepted,
    [MaxLength(6)] string? Code = null
);
