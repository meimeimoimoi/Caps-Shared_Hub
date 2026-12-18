using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.Application.DTOs.Responses;

/// <summary>The signed-in expert's fields and the requests to change them.</summary>
/// <param name="RequiredFields">Needed by an approved service: they can be neither removed nor replaced.</param>
/// <param name="MaxFields">Most fields on a profile, counting the ones being added.</param>
/// <param name="CanChange">False until a service is approved.</param>
/// <param name="Requests">Newest first.</param>
public sealed record MyFieldsResponse(
    string[] Fields,
    string[] RequiredFields,
    int MaxFields,
    bool CanChange,
    FieldChangeResponse[] Requests
);

/// <summary>One request to add or replace a field.</summary>
/// <param name="Results">The reviewer's latest results, empty before the first decision.</param>
public sealed record FieldChangeResponse(
    string Id,
    string Field,
    string? ReplacesField,
    string Status,
    string Explanation,
    FieldChangeResultResponse[] Results,
    ExcuseFileResponse[] Files,
    DateTimeOffset SubmittedAt,
    DateTimeOffset? DecidedAt,
    DateTimeOffset? EarliestReapplyAt
)
{
    public static FieldChangeResponse From(FieldChangeRequest x) =>
        new(
            x.Id.ToString(),
            x.Field,
            x.ReplacesField,
            x.Status,
            x.Explanation,
            x.Results.Select(r => new FieldChangeResultResponse(r.Code, r.Result, r.Note))
                .ToArray(),
            x.Files.Select(f => new ExcuseFileResponse(
                    f.Id.ToString(),
                    f.FileName,
                    f.ContentType,
                    f.SizeBytes
                ))
                .ToArray(),
            x.SubmittedAt,
            x.DecidedAt,
            x.EarliestReapplyAt
        );
}

/// <summary>The reviewer's result for one competency.</summary>
public sealed record FieldChangeResultResponse(string Code, string Result, string Note);

/// <summary>A request waiting for a reviewer, with who asked.</summary>
/// <param name="CanAskForInformation">False once the information rounds are used up.</param>
/// <param name="PreviousRejection">The last time this expert was turned down for the same field.</param>
public sealed record PendingFieldChangeResponse(
    FieldChangeResponse Request,
    string? ExpertName,
    string? ExpertEmail,
    int? YearsExperience,
    string[] CurrentFields,
    bool CanAskForInformation,
    FieldChangeResponse? PreviousRejection
);
