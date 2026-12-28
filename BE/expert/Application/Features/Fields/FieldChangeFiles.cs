using System.Security.Cryptography;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>Evidence files shared by a new field request and its supplements.</summary>
internal static class FieldChangeFiles
{
    /// <summary>Checks each file by its bytes (PDF, JPEG or PNG up to 10MB) before anything is stored.</summary>
    public static List<(ExcuseFile File, byte[] Content)> Check(
        Guid profileId,
        IReadOnlyList<(string FileName, byte[] Content)> uploads
    ) =>
        uploads
            .Select(u =>
                (
                    ExcuseFile.Create(
                        profileId,
                        u.FileName,
                        ApplicationRules.ValidateContent(u.Content),
                        u.Content.Length,
                        "field-changes",
                        Convert.ToHexString(SHA256.HashData(u.Content))
                    ),
                    u.Content
                )
            )
            .ToList();

    /// <summary>Stores the files, then runs the save; files of a save that fails are deleted again.</summary>
    public static async Task StoreAsync(
        this IObjectStorage storage,
        IReadOnlyList<(ExcuseFile File, byte[] Content)> files,
        Func<Task> save,
        CancellationToken ct
    )
    {
        try
        {
            foreach (var (file, content) in files)
                await storage.PutAsync(file.StorageKey, content, file.ContentType, ct);
            await save();
        }
        catch
        {
            foreach (var (file, _) in files)
                await storage.DeleteQuietlyAsync(file.StorageKey);
            throw;
        }
    }
}
