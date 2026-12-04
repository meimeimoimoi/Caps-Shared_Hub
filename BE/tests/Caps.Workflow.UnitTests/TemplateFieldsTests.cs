using System.Text.Json;
using Caps.Common.Domain;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class TemplateFieldsTests
{
    private const string Cit = """
        [
          {"id":"c4","label":"Thu nhập tính thuế","type":"money","fillMode":"computed","semanticRole":"taxable_income","formula":"c1 - c2 - c3"},
          {"id":"c1","label":"Thu nhập chịu thuế","type":"money","semanticRole":"assessable_income","min":0},
          {"id":"c2","label":"Thu nhập miễn thuế","type":"money","min":0},
          {"id":"c3","label":"Chuyển lỗ","type":"money","semanticRole":"loss_carryforward","min":0},
          {"id":"rate","label":"Thuế suất","type":"money","semanticRole":"tax_rate","min":0,"max":100},
          {"id":"tax","label":"Thuế phải nộp","type":"money","fillMode":"computed","formula":"c4 * rate / 100"},
          {"id":"loai_hinh","label":"Loại hình","type":"select","options":["Doanh nghiệp nhỏ","Khác"]},
          {"id":"giai_trinh","label":"Giải trình","type":"textarea","fillMode":"ai_narrative"}
        ]
        """;

    private static JsonElement Input(string json) => JsonDocument.Parse(json).RootElement;

    [Theory]
    [InlineData("c1 - c2 - c3", 50)]
    [InlineData("(c1 - c2) * 2", 180)]
    [InlineData("-c2 + 100", 90)]
    [InlineData("c1 / 4", 25)]
    [InlineData("c1 / c0", null)]
    [InlineData("c1 + missing", null)]
    public void A_formula_evaluates_over_field_values(string text, int? expected)
    {
        var values = new Dictionary<string, decimal>
        {
            ["c1"] = 100,
            ["c2"] = 10,
            ["c3"] = 40,
            ["c0"] = 0,
        };
        var formula = FieldFormula.TryParse(text)!;
        Assert.Equal(
            (decimal?)expected,
            formula.Evaluate(id => values.TryGetValue(id, out var v) ? v : null)
        );
    }

    [Theory]
    [InlineData("")]
    [InlineData("c1 +")]
    [InlineData("(c1")]
    [InlineData("c1 ^ 2")]
    [InlineData("c1; drop")]
    public void A_malformed_formula_does_not_parse(string text) =>
        Assert.Null(FieldFormula.TryParse(text));

    [Fact]
    public void Computed_fields_come_after_the_fields_they_read()
    {
        var ids = TemplateFields.Parse(Cit).Select(f => f.Id).ToList();
        Assert.True(ids.IndexOf("c4") > ids.IndexOf("c3"));
        Assert.True(ids.IndexOf("tax") > ids.IndexOf("c4"));
    }

    [Fact]
    public void Computing_chains_formulas_and_rounds_money_to_whole_dong()
    {
        var computed = TemplateFields.Compute(
            TemplateFields.Parse(Cit),
            Input("""{"c1":"1000001","c2":"0","c3":"1","rate":"20"}""")
        );
        Assert.Equal(1000000m, computed["c4"]);
        Assert.Equal(200000m, computed["tax"]);
    }

    [Fact]
    public void A_formula_with_a_missing_input_is_left_out()
    {
        var computed = TemplateFields.Compute(TemplateFields.Parse(Cit), Input("""{"c1":"5"}"""));
        Assert.Empty(computed);
    }

    private const string WithOptionalLoss = """
        [
          {"id":"a1","label":"Lợi nhuận","type":"money","required":true},
          {"id":"loss","label":"Lỗ chuyển sang","type":"money","required":false,"min":0},
          {"id":"taxable","label":"Thu nhập tính thuế","type":"money","fillMode":"computed","formula":"a1 - loss"}
        ]
        """;

    [Theory]
    [InlineData("""{"a1":"100"}""")]
    [InlineData("""{"a1":"100","loss":""}""")]
    [InlineData("""{"a1":"100","loss":null}""")]
    public void A_blank_optional_input_counts_as_zero(string json)
    {
        var computed = TemplateFields.Compute(TemplateFields.Parse(WithOptionalLoss), Input(json));
        Assert.Equal(100m, computed["taxable"]);
    }

    [Fact]
    public void A_blank_required_input_still_leaves_the_formula_out()
    {
        var computed = TemplateFields.Compute(
            TemplateFields.Parse(WithOptionalLoss),
            Input("""{"loss":"10"}""")
        );
        Assert.Empty(computed);
    }

    [Fact]
    public void An_optional_input_that_is_not_a_number_is_not_taken_as_zero()
    {
        var computed = TemplateFields.Compute(
            TemplateFields.Parse(WithOptionalLoss),
            Input("""{"a1":"100","loss":"abc"}""")
        );
        Assert.Empty(computed);
    }

    [Fact]
    public void Computed_values_replace_what_the_user_sent()
    {
        var merged = TemplateFields.WithComputed(
            """{"c1":"10","c4":"999"}""",
            new Dictionary<string, decimal> { ["c4"] = 7 }
        );
        Assert.Equal(7, Input(merged).GetProperty("c4").GetDecimal());
        Assert.Equal("10", Input(merged).GetProperty("c1").GetString());
    }

    [Theory]
    [InlineData("""{"rate":"101"}""", "Thuế suất")]
    [InlineData("""{"c1":"-5"}""", "Thu nhập chịu thuế")]
    [InlineData("""{"c1":"abc"}""", "Thu nhập chịu thuế")]
    [InlineData("""{"loai_hinh":"Tập đoàn"}""", "Loại hình")]
    public void Input_outside_options_or_range_is_reported(string json, string label) =>
        Assert.StartsWith(
            label,
            TemplateFields.FindInvalidInput(TemplateFields.Parse(Cit), Input(json))
        );

    [Fact]
    public void Input_within_rules_and_blank_values_pass()
    {
        var fields = TemplateFields.Parse(Cit);
        Assert.Null(
            TemplateFields.FindInvalidInput(
                fields,
                Input("""{"rate":"20","c1":"","loai_hinh":"Khác","c4":"-1"}""")
            )
        );
    }

    [Theory]
    [InlineData("""[{"id":"a","fillMode":"guess"}]""")]
    [InlineData("""[{"id":"a","semanticRole":"profit"}]""")]
    [InlineData("""[{"id":"a","fillMode":"computed"}]""")]
    [InlineData("""[{"id":"a","fillMode":"computed","formula":"b + 1"}]""")]
    [InlineData("""[{"id":"a","formula":"1 + 1"}]""")]
    [InlineData(
        """[{"id":"a","fillMode":"computed","formula":"b"},{"id":"b","fillMode":"computed","formula":"a"}]"""
    )]
    [InlineData("""[{"id":"a","semanticRole":"revenue"},{"id":"b","semanticRole":"revenue"}]""")]
    [InlineData("""[{"id":"a"},{"id":"a"}]""")]
    [InlineData("""[{"label":"no id"}]""")]
    [InlineData("""[{"id":"a","type":"select"}]""")]
    [InlineData("""[{"id":"a","type":"select","options":["x","x"]}]""")]
    [InlineData("""[{"id":"a","min":5,"max":1}]""")]
    [InlineData("""[{"id":"a","min":"0"}]""")]
    public void A_schema_breaking_a_field_rule_is_rejected(string schema)
    {
        var error = Assert.Throws<AppException>(() => TemplateFields.Parse(schema));
        Assert.Equal("FIELD_SCHEMA_INVALID", error.Code);
        Assert.Null(TemplateFields.TryParse(schema));
    }

    [Fact]
    public void Expense_lines_may_share_a_role_and_older_schemas_still_parse()
    {
        TemplateFields.Parse(
            """[{"id":"a","semanticRole":"expense_amount"},{"id":"b","semanticRole":"expense_amount"}]"""
        );
        TemplateFields.Parse("""[{"name":"revenue","type":"number","required":true}]""");
    }
}
