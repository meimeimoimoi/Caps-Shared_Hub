using System.Buffers.Binary;

namespace Caps.Workflow.Infrastructure.Documents;

internal static class TemplateImageHeader
{
    public static long Pixels(Stream stream, string type)
    {
        Span<byte> bytes = stackalloc byte[24];
        if (type == "image/png")
        {
            stream.ReadExactly(bytes);
            if (
                !bytes[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 })
                || BinaryPrimitives.ReadUInt32BigEndian(bytes[8..12]) != 13
                || !bytes[12..16].SequenceEqual("IHDR"u8)
            )
            {
                throw new TemplatePackageException();
            }
            return Count(
                BinaryPrimitives.ReadUInt32BigEndian(bytes[16..20]),
                BinaryPrimitives.ReadUInt32BigEndian(bytes[20..24])
            );
        }
        if (stream.ReadByte() != 255 || stream.ReadByte() != 216)
        {
            throw new TemplatePackageException();
        }
        long pixels = 0;
        while (true)
        {
            if (stream.ReadByte() != 255)
            {
                throw new TemplatePackageException();
            }
            int marker;
            do
            {
                marker = stream.ReadByte();
            } while (marker == 255);
            if (marker is 218 or 217)
            {
                if (pixels == 0)
                {
                    throw new TemplatePackageException();
                }
                return pixels;
            }
            if (marker is < 0 or 0 or >= 208 and <= 216)
            {
                throw new TemplatePackageException();
            }
            stream.ReadExactly(bytes[..2]);
            var size = BinaryPrimitives.ReadUInt16BigEndian(bytes[..2]);
            if (size < 2)
            {
                throw new TemplatePackageException();
            }
            var remaining = size - 2;
            if (marker is 192 or 193 or 194)
            {
                if (pixels != 0 || size < 8)
                {
                    throw new TemplatePackageException();
                }
                stream.ReadExactly(bytes[..5]);
                pixels = Count(
                    BinaryPrimitives.ReadUInt16BigEndian(bytes[3..5]),
                    BinaryPrimitives.ReadUInt16BigEndian(bytes[1..3])
                );
                remaining -= 5;
            }
            while (remaining > 0)
            {
                var count = Math.Min(remaining, bytes.Length);
                stream.ReadExactly(bytes[..count]);
                remaining -= count;
            }
        }
    }

    private static long Count(uint width, uint height)
    {
        if (width == 0 || height == 0 || width > 12_000_000 || height > 12_000_000)
        {
            throw new TemplatePackageException();
        }
        return (long)width * height;
    }
}
