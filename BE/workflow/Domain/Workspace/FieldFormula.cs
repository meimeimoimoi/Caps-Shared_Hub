using System.Globalization;

namespace Caps.Workflow.Domain.Workspace;

/// <summary>
/// An arithmetic formula over field ids, such as "c1 - c2 - c3": numbers, ids, + - * / and brackets.
/// Parsed once; evaluating it never throws.
/// </summary>
public sealed class FieldFormula
{
    private const int MaxLength = 500;

    private readonly Func<Func<string, decimal?>, decimal?> evaluate;

    /// <summary>The field ids the formula reads.</summary>
    public IReadOnlySet<string> Ids { get; }

    private FieldFormula(Func<Func<string, decimal?>, decimal?> evaluate, HashSet<string> ids)
    {
        this.evaluate = evaluate;
        Ids = ids;
    }

    /// <summary>The parsed formula, or null when the text is not a valid formula.</summary>
    public static FieldFormula? TryParse(string? text)
    {
        if (string.IsNullOrWhiteSpace(text) || text.Length > MaxLength)
            return null;
        var parser = new Parser(text);
        try
        {
            var expression = parser.Expression();
            parser.End();
            return new FieldFormula(expression, parser.Ids);
        }
        catch (FormatException)
        {
            return null;
        }
    }

    /// <summary>The value, or null when an input is missing, a division is by zero or the result overflows.</summary>
    public decimal? Evaluate(Func<string, decimal?> valueOf)
    {
        try
        {
            return evaluate(valueOf);
        }
        catch (OverflowException)
        {
            return null;
        }
    }

    // Recursive descent: expression = term (+|- term)*, term = factor (*|/ factor)*, factor = number | id | (expression) | -factor
    private sealed class Parser(string text)
    {
        private int pos;

        public HashSet<string> Ids { get; } = new(StringComparer.Ordinal);

        public Func<Func<string, decimal?>, decimal?> Expression()
        {
            var left = Term();
            while (true)
            {
                var l = left;
                if (Accept('+'))
                {
                    var r = Term();
                    left = v => l(v) + r(v);
                }
                else if (Accept('-'))
                {
                    var r = Term();
                    left = v => l(v) - r(v);
                }
                else
                {
                    return left;
                }
            }
        }

        private Func<Func<string, decimal?>, decimal?> Term()
        {
            var left = Factor();
            while (true)
            {
                var l = left;
                if (Accept('*'))
                {
                    var r = Factor();
                    left = v => l(v) * r(v);
                }
                else if (Accept('/'))
                {
                    var r = Factor();
                    left = v => r(v) is { } d && d != 0 ? l(v) / d : null;
                }
                else
                {
                    return left;
                }
            }
        }

        private Func<Func<string, decimal?>, decimal?> Factor()
        {
            if (Accept('('))
            {
                var inner = Expression();
                if (!Accept(')'))
                    throw new FormatException();
                return inner;
            }
            if (Accept('-'))
            {
                var operand = Factor();
                return v => -operand(v);
            }
            SkipSpaces();
            var start = pos;
            if (pos < text.Length && char.IsAsciiDigit(text[pos]))
            {
                while (pos < text.Length && (char.IsAsciiDigit(text[pos]) || text[pos] == '.'))
                    pos++;
                var number = decimal.Parse(
                    text[start..pos],
                    NumberStyles.AllowDecimalPoint,
                    CultureInfo.InvariantCulture
                );
                return _ => number;
            }
            if (pos < text.Length && (char.IsAsciiLetter(text[pos]) || text[pos] == '_'))
            {
                while (
                    pos < text.Length && (char.IsAsciiLetterOrDigit(text[pos]) || text[pos] == '_')
                )
                    pos++;
                var id = text[start..pos];
                Ids.Add(id);
                return v => v(id);
            }
            throw new FormatException();
        }

        public void End()
        {
            SkipSpaces();
            if (pos != text.Length)
                throw new FormatException();
        }

        private bool Accept(char c)
        {
            SkipSpaces();
            if (pos >= text.Length || text[pos] != c)
                return false;
            pos++;
            return true;
        }

        private void SkipSpaces()
        {
            while (pos < text.Length && char.IsWhiteSpace(text[pos]))
                pos++;
        }
    }
}
