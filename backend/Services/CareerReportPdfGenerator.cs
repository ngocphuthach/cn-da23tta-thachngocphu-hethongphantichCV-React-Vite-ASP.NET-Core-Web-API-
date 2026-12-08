using CvAdvisor.Api.Models.Entities;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace CvAdvisor.Api.Services;

public sealed record CareerRoadmapPdfItem(string SkillCode, string Stage, bool Completed);

public sealed class CareerReportPdfGenerator
{
    static CareerReportPdfGenerator()
    {
        QuestPDF.Settings.License = LicenseType.Community;
    }

    public byte[] Generate(CvAnalysis analysis, Cv cv, decimal? qualityScore,
        IReadOnlyList<CareerRoadmapPdfItem>? roadmapItems)
    {
        var result = CvAnalysisDtoMapper.ToDetailDto(analysis).Result;
        var resultObject = result.HasValue ? result.Value : default;
        var score = analysis.OverallScore;
        var ranking = ReadRankingList(resultObject);
        var detectedSkills = ReadDetectedSkills(resultObject);
        var missing = ReadMissingSkills(resultObject);
        var improvements = ReadObjectStrings(resultObject, "cvImprovements");
        var title = string.IsNullOrWhiteSpace(cv.Title) ? "CV" : cv.Title.Trim();
        var reportTitle = $"Báo cáo định hướng nghề nghiệp - {title}";

        return Document.Create(container =>
        {
            container.Page(page =>
            {
                page.Size(PageSizes.A4);
                page.Margin(36);
                page.DefaultTextStyle(style => style.FontSize(10).FontFamily("DejaVu Sans"));
                page.Header().Column(column =>
                {
                    column.Item().Text("CAREER COMPASS").SemiBold().FontColor("#163D33").FontSize(12);
                    column.Item().Text(reportTitle).SemiBold().FontSize(18).FontColor("#146B57");
                    column.Item().Text($"Ngày phân tích: {analysis.CreatedAt.ToLocalTime():dd/MM/yyyy HH:mm}");
                });

                page.Content().Column(column =>
                {
                    column.Spacing(10);
                    column.Item().Text("Tổng quan").SemiBold().FontSize(14).FontColor("#163D33");
                    column.Item().Text($"Career Fit Score: {FormatScore(score)}");
                    column.Item().Text($"CV Quality Score: {FormatScore(qualityScore)}");

                    column.Item().Text("Xếp hạng nghề").SemiBold().FontSize(14).FontColor("#163D33");
                    foreach (var item in ranking)
                    {
                        column.Item().Text($"• {item}");
                    }
                    if (ranking.Count == 0) column.Item().Text("Chưa có dữ liệu xếp hạng.");

                    column.Item().Text("Kỹ năng được nhận diện trong CV").SemiBold().FontSize(14).FontColor("#163D33");
                    AddList(column, detectedSkills.Count == 0 ? ["Chưa tìm thấy trong CV."] : detectedSkills);

                    column.Item().Text("Kỹ năng cần bổ sung").SemiBold().FontSize(14).FontColor("#163D33");
                    AddList(column, missing.Count == 0 ? ["Chưa có dữ liệu kỹ năng thiếu."] : missing);

                    column.Item().Text("Gợi ý cải thiện").SemiBold().FontSize(14).FontColor("#163D33");
                    AddList(column, improvements.Count == 0 ? ["Chưa có gợi ý cải thiện."] : improvements);

                    column.Item().Text("Lộ trình học").SemiBold().FontSize(14).FontColor("#163D33");
                    if (roadmapItems is { Count: > 0 })
                    {
                        foreach (var item in roadmapItems)
                        {
                            column.Item().Text($"• {item.SkillCode} — {item.Stage} — {(item.Completed ? "Hoàn thành" : "Chưa hoàn thành")}");
                        }
                    }
                    else
                    {
                        column.Item().Text("Chưa có lộ trình đã lưu.");
                    }

                    column.Item().Text(
                        "Báo cáo hỗ trợ định hướng nghề nghiệp dựa trên dữ liệu CV đã lưu; không thay thế đánh giá tuyển dụng chính thức.")
                        .FontSize(8).FontColor("#64748B");
                });

                page.Footer().AlignCenter().Text(text =>
                {
                    text.CurrentPageNumber();
                    text.Span(" / ");
                    text.TotalPages();
                });
            });
        }).GeneratePdf();
    }

    private static string FormatScore(decimal? score) =>
        score.HasValue ? $"{score.Value:0.##}/100" : "Chưa có";

    private static void AddList(ColumnDescriptor column, IReadOnlyList<string> values)
    {
        foreach (var value in values) column.Item().Text($"• {value}");
    }

    private static IReadOnlyList<string> ReadRankingList(System.Text.Json.JsonElement result)
    {
        var backendList = ReadRankingEntries(result, "backendRanking", "backendFitScore");
        return backendList.Count > 0
            ? backendList
            : ReadRankingEntries(result, "careerRecommendations", "fitScore");
    }

    private static IReadOnlyList<string> ReadRankingEntries(
        System.Text.Json.JsonElement result,
        string property,
        string scoreProperty)
    {
        if (result.ValueKind != System.Text.Json.JsonValueKind.Object ||
            !result.TryGetProperty(property, out var array) ||
            array.ValueKind != System.Text.Json.JsonValueKind.Array)
            return [];
        var values = new List<string>();
        foreach (var item in array.EnumerateArray())
        {
            if (item.ValueKind == System.Text.Json.JsonValueKind.Object)
            {
                var name = item.TryGetProperty("jobPositionName", out var nameNode)
                    ? nameNode.GetString()
                    : null;
                var fit = item.TryGetProperty(scoreProperty, out var fitNode)
                    && fitNode.ValueKind != System.Text.Json.JsonValueKind.Null
                    ? fitNode.ToString()
                    : null;
                if (!string.IsNullOrWhiteSpace(name))
                    values.Add(string.IsNullOrWhiteSpace(fit) ? name : $"{name}: {fit}/100");
            }
            else if (item.ValueKind == System.Text.Json.JsonValueKind.String)
            {
                values.Add(item.GetString() ?? "");
            }
        }
        return values;
    }

    private static IReadOnlyList<string> ReadDetectedSkills(System.Text.Json.JsonElement result)
    {
        var values = new List<string>();
        if (result.ValueKind != System.Text.Json.JsonValueKind.Object ||
            !result.TryGetProperty("detectedSkills", out var skills) ||
            skills.ValueKind != System.Text.Json.JsonValueKind.Array)
            return values;
        foreach (var skill in skills.EnumerateArray())
        {
            var name = skill.TryGetProperty("name", out var nameNode) ? nameNode.GetString() : null;
            var code = skill.TryGetProperty("skillCode", out var codeNode) ? codeNode.GetString() : null;
            if (string.IsNullOrWhiteSpace(name) && string.IsNullOrWhiteSpace(code)) continue;
            var verified = skill.TryGetProperty("evidenceVerified", out var verifiedNode)
                && verifiedNode.ValueKind == System.Text.Json.JsonValueKind.True;
            var evidenceType = skill.TryGetProperty("evidenceType", out var typeNode)
                && typeNode.ValueKind == System.Text.Json.JsonValueKind.String
                ? typeNode.GetString()
                : null;
            var status = !verified
                ? "Chưa đủ thông tin"
                : string.Equals(evidenceType, "Applied", StringComparison.OrdinalIgnoreCase)
                    ? "Có trình bày trong CV · Có ngữ cảnh sử dụng"
                    : string.Equals(evidenceType, "Mentioned", StringComparison.OrdinalIgnoreCase)
                        ? "Có trình bày trong CV · Chỉ liệt kê"
                        : "Có trình bày trong CV";
            values.Add($"{name ?? code} — {status}");
        }
        return values.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    private static IReadOnlyList<string> ReadMissingSkills(System.Text.Json.JsonElement result)
    {
        if (result.ValueKind != System.Text.Json.JsonValueKind.Object ||
            !result.TryGetProperty("careerRecommendations", out var recommendations) ||
            recommendations.ValueKind != System.Text.Json.JsonValueKind.Array)
            return [];
        var values = new List<string>();
        foreach (var recommendation in recommendations.EnumerateArray())
        {
            if (!recommendation.TryGetProperty("missingSkills", out var missing) ||
                missing.ValueKind != System.Text.Json.JsonValueKind.Array)
                continue;
            foreach (var skill in missing.EnumerateArray())
            {
                var name = skill.TryGetProperty("name", out var nameNode) ? nameNode.GetString() : null;
                var code = skill.TryGetProperty("skillCode", out var codeNode) ? codeNode.GetString() : null;
                if (!string.IsNullOrWhiteSpace(name) || !string.IsNullOrWhiteSpace(code))
                    values.Add(name ?? code ?? "");
            }
        }
        return values.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    private static IReadOnlyList<string> ReadObjectStrings(System.Text.Json.JsonElement result, string property)
    {
        if (result.ValueKind != System.Text.Json.JsonValueKind.Object ||
            !result.TryGetProperty(property, out var array) ||
            array.ValueKind != System.Text.Json.JsonValueKind.Array)
            return [];
        var values = new List<string>();
        foreach (var item in array.EnumerateArray())
        {
            if (item.ValueKind == System.Text.Json.JsonValueKind.String)
                values.Add(item.GetString() ?? "");
            else if (item.ValueKind == System.Text.Json.JsonValueKind.Object)
            {
                var parts = item.EnumerateObject()
                    .Where(entry => entry.Value.ValueKind == System.Text.Json.JsonValueKind.String)
                    .Select(entry => entry.Value.GetString())
                    .Where(value => !string.IsNullOrWhiteSpace(value))
                    .ToArray();
                if (parts.Length > 0) values.Add(string.Join(": ", parts));
            }
        }
        return values;
    }
}
