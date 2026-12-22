namespace Caps.Expert.Domain.Profiles;

/// <summary>The reviewer's latest result for one competency of a field request.</summary>
public sealed class FieldChangeResult
{
    private FieldChangeResult() { }

    public string Code { get; private set; } = default!;
    public string Result { get; private set; } = default!;
    public string Note { get; private set; } = default!;

    public static FieldChangeResult Create(string code, string result, string note) =>
        new()
        {
            Code = code,
            Result = result,
            Note = note,
        };
}
