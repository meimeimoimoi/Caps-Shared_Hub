namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>Bounds decompressed reads before bytes reach XML or image-header parsers.</summary>
internal sealed class TemplatePartStream(Stream inner, long limit, Action<int> consume) : Stream
{
    public long BytesRead { get; private set; }
    public override bool CanRead => true;
    public override bool CanSeek => false;
    public override bool CanWrite => false;
    public override long Length => throw new NotSupportedException();
    public override long Position
    {
        get => BytesRead;
        set => throw new NotSupportedException();
    }

    public override int Read(byte[] buffer, int offset, int count) =>
        Read(buffer.AsSpan(offset, count));

    public override int Read(Span<byte> buffer)
    {
        if (buffer.IsEmpty)
        {
            return 0;
        }
        var count = inner.Read(
            buffer[..(int)Math.Min(buffer.Length, Math.Max(1, limit - BytesRead + 1))]
        );
        BytesRead += count;
        if (BytesRead > limit)
        {
            throw new TemplatePackageException();
        }
        consume(count);
        return count;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            inner.Dispose();
        }
        base.Dispose(disposing);
    }

    public override void Flush() => throw new NotSupportedException();

    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

    public override void SetLength(long value) => throw new NotSupportedException();

    public override void Write(byte[] buffer, int offset, int count) =>
        throw new NotSupportedException();
}
