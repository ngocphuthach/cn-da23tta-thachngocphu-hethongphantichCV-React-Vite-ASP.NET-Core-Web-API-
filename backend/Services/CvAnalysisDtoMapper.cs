using System.Text.Json;
using CvAdvisor.Api.Models.Cvs;
using CvAdvisor.Api.Models.Entities;

namespace CvAdvisor.Api.Services;

public static class CvAnalysisDtoMapper
{
    public static CvAnalysisListDto ToListDto(
        Guid analysisId,
        Guid cvId,
        DateTime createdAt,
        CvAnalysisStatus status,
        decimal? overallScore,
        string? resultJson,
        string? cvTitle = null)
    {
        var (bestJobCode, algorithmVersion, catalogVersion) = ExtractListMetadata(resultJson);
        return new(analysisId, cvId, createdAt, status.ToString(), overallScore, bestJobCode, algorithmVersion, catalogVersion, cvTitle);
    }

    public static CvAnalysisDetailDto ToDetailDto(CvAnalysis analysis) =>
        new(
            analysis.AnalysisId,
            analysis.CvId,
            analysis.CreatedAt,
            analysis.CompletedAt,
            analysis.Status.ToString(),
            analysis.OverallScore,
            analysis.Status == CvAnalysisStatus.Failed ? null : ParseResult(analysis.ResultJson),
            analysis.Status == CvAnalysisStatus.Failed ? ParseFailureReason(analysis.ResultJson) : null);

    private static string ParseFailureReason(string? resultJson)
    {
        if (string.IsNullOrWhiteSpace(resultJson))
        {
            return "Không thể hoàn tất phân tích CV. Vui lòng thử lại sau.";
        }

        try
        {
            using var document = JsonDocument.Parse(resultJson);
            if (document.RootElement.ValueKind == JsonValueKind.Object
                && document.RootElement.TryGetProperty("failureReason", out var reason)
                && reason.ValueKind == JsonValueKind.String
                && !string.IsNullOrWhiteSpace(reason.GetString()))
            {
                return reason.GetString()!;
            }
        }
        catch (JsonException)
        {
            // A failed analysis should not expose a malformed stored result.
        }

        return "Không thể hoàn tất phân tích CV. Vui lòng thử lại sau.";
    }

    private static (string? BestJobCode, string? AlgorithmVersion, long? CatalogVersion) ExtractListMetadata(string? resultJson)
    {
        if (string.IsNullOrWhiteSpace(resultJson))
        {
            return (null, null, null);
        }

        try
        {
            using var document = JsonDocument.Parse(resultJson);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                return (null, null, null);
            }

            string? bestJobCode = null;
            if (root.TryGetProperty("backendRanking", out var ranking)
                && ranking.ValueKind == JsonValueKind.Array)
            {
                foreach (var entry in ranking.EnumerateArray())
                {
                    if (entry.ValueKind == JsonValueKind.Object
                        && entry.TryGetProperty("backendFitScore", out var score)
                        && score.ValueKind == JsonValueKind.Number
                        && entry.TryGetProperty("jobPositionCode", out var code)
                        && code.ValueKind == JsonValueKind.String)
                    {
                        bestJobCode = code.GetString();
                        break;
                    }
                }
            }

            string? algorithmVersion = null;
            if (root.TryGetProperty("algorithmVersion", out var algoProp) && algoProp.ValueKind == JsonValueKind.String)
            {
                algorithmVersion = algoProp.GetString();
            }
            else if (root.TryGetProperty("scoringAlgorithm", out var legacyAlgoProp) && legacyAlgoProp.ValueKind == JsonValueKind.String)
            {
                algorithmVersion = legacyAlgoProp.GetString();
            }

            long? catalogVersion = root.TryGetProperty("catalogVersion", out var catalogProp)
                && catalogProp.ValueKind == JsonValueKind.Number
                && catalogProp.TryGetInt64(out var parsedCatalogVersion)
                ? parsedCatalogVersion
                : null;

            return (bestJobCode, algorithmVersion, catalogVersion);
        }
        catch (JsonException)
        {
            // Database CHECK constraints normally prevent invalid stored JSON.
            return (null, null, null);
        }
    }

    private static JsonElement? ParseResult(string? resultJson)
    {
        if (string.IsNullOrWhiteSpace(resultJson))
        {
            return null;
        }

        using var document = JsonDocument.Parse(resultJson);
        return document.RootElement.Clone();
    }
}
