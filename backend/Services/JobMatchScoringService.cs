using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace CvAdvisor.Api.Services;

public sealed record JobMatchScoreResult(
    string Json,
    decimal MatchScore,
    string Verdict);

public sealed class JobMatchScoringService
{
    public const string AlgorithmVersion = "weighted-job-match-v1";
    public const decimal RequiredWeight = 3m;
    public const decimal PreferredWeight = 1m;
    public const int MaxResultJsonBytes = 1024 * 1024;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public JobMatchScoreResult ValidateAndScore(
        string aiJson,
        string fallbackCompanyName,
        string fallbackPositionTitle)
    {
        if (string.IsNullOrWhiteSpace(aiJson) || Encoding.UTF8.GetByteCount(aiJson) > MaxResultJsonBytes)
        {
            throw new InvalidDataException("Kết quả đối chiếu từ AI vượt quá kích thước hoặc bị rỗng.");
        }

        using var document = JsonDocument.Parse(aiJson, new JsonDocumentOptions { MaxDepth = 32 });
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("evaluations", out var evaluationsProp)
            || evaluationsProp.ValueKind != JsonValueKind.Array
            || !root.TryGetProperty("matchedRequirements", out var matchedProp)
            || matchedProp.ValueKind != JsonValueKind.Array
            || !root.TryGetProperty("missingRequirements", out var missingProp)
            || missingProp.ValueKind != JsonValueKind.Array)
        {
            throw new InvalidDataException("Kết quả đối chiếu thiếu trường đánh giá tiêu chí bắt buộc.");
        }

        var matchedIds = ExtractUniqueIds(matchedProp, "matchedRequirements");
        var missingIds = ExtractUniqueIds(missingProp, "missingRequirements");
        if (matchedIds.Overlaps(missingIds))
        {
            throw new InvalidDataException("Một tiêu chí không thể đồng thời nằm ở cả đã đạt và còn thiếu.");
        }

        var seenCriterionIds = new HashSet<string>(StringComparer.Ordinal);
        decimal totalCriteriaWeight = 0m;
        decimal matchedCriteriaWeight = 0m;
        decimal totalRequiredWeight = 0m;
        decimal matchedRequiredWeight = 0m;

        var totalRequiredCriteria = 0;
        var matchedRequiredCriteria = 0;
        var totalPreferredCriteria = 0;
        var matchedPreferredCriteria = 0;

        var missingRequiredCriteria = new List<object>();
        var unverifiedCriteria = new List<object>();

        foreach (var item in evaluationsProp.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object
                || !item.TryGetProperty("criterionId", out var idProp)
                || idProp.ValueKind != JsonValueKind.String
                || !item.TryGetProperty("requirement", out var reqProp)
                || reqProp.ValueKind != JsonValueKind.String
                || !item.TryGetProperty("requirementType", out var typeProp)
                || typeProp.ValueKind != JsonValueKind.String
                || !item.TryGetProperty("status", out var statusProp)
                || statusProp.ValueKind != JsonValueKind.String
                || !item.TryGetProperty("evidenceVerified", out var verifiedProp)
                || verifiedProp.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            {
                throw new InvalidDataException("Thông tin tiêu chí đánh giá từ AI Service không hợp lệ.");
            }

            var criterionId = idProp.GetString()?.Trim();
            var requirement = reqProp.GetString()?.Trim();
            var requirementType = typeProp.GetString()?.Trim();
            var status = statusProp.GetString()?.Trim();
            var evidenceVerified = verifiedProp.GetBoolean();

            if (string.IsNullOrWhiteSpace(criterionId) || string.IsNullOrWhiteSpace(requirement))
            {
                throw new InvalidDataException("Mã hoặc nội dung tiêu chí bị rỗng.");
            }

            if (!seenCriterionIds.Add(criterionId))
            {
                throw new InvalidDataException($"Phát hiện tiêu chí trùng lặp: {criterionId}.");
            }

            var weight = requirementType switch
            {
                "Required" => RequiredWeight,
                "Preferred" => PreferredWeight,
                _ => throw new InvalidDataException($"Loại tiêu chí không hợp lệ: {requirementType}."),
            };

            if (status is not ("Matched" or "Unverified" or "NotFound" or "NotMet"))
            {
                throw new InvalidDataException($"Trạng thái tiêu chí không hợp lệ: {status}.");
            }

            var isMatchedAndVerified = status == "Matched" && evidenceVerified;
            totalCriteriaWeight += weight;

            if (requirementType == "Required")
            {
                totalRequiredCriteria++;
                totalRequiredWeight += weight;
                if (isMatchedAndVerified)
                {
                    matchedRequiredCriteria++;
                    matchedRequiredWeight += weight;
                }
                else
                {
                    missingRequiredCriteria.Add(new
                    {
                        criterionId,
                        requirement,
                        status,
                    });
                }
            }
            else
            {
                totalPreferredCriteria++;
                if (isMatchedAndVerified)
                {
                    matchedPreferredCriteria++;
                }
            }

            if (isMatchedAndVerified)
            {
                matchedCriteriaWeight += weight;
            }
            else if (status == "Unverified")
            {
                unverifiedCriteria.Add(new
                {
                    criterionId,
                    requirement,
                    requirementType,
                });
            }
        }

        if (totalCriteriaWeight <= 0m)
        {
            throw new InvalidDataException("Danh sách tiêu chí đánh giá có tổng trọng số bằng 0.");
        }

        var matchScore = Math.Clamp(
            Math.Round(100m * matchedCriteriaWeight / totalCriteriaWeight, 0, MidpointRounding.AwayFromZero),
            0m,
            100m);

        decimal? requiredCoveragePercent = totalRequiredWeight > 0m
            ? Math.Clamp(
                Math.Round(100m * matchedRequiredWeight / totalRequiredWeight, 2, MidpointRounding.AwayFromZero),
                0m,
                100m)
            : null;

        var verdict = DetermineVerdict(
            matchScore,
            totalRequiredCriteria,
            matchedRequiredCriteria,
            requiredCoveragePercent);

        var explanation = BuildScoreExplanation(
            matchedRequiredCriteria,
            totalRequiredCriteria,
            matchedPreferredCriteria,
            totalPreferredCriteria,
            matchedCriteriaWeight,
            totalCriteriaWeight,
            unverifiedCriteria.Count);

        var enriched = JsonNode.Parse(aiJson)?.AsObject() ?? throw new InvalidDataException();
        var companyNameValue = (enriched["companyName"] as JsonValue)?.TryGetValue<string>(out var parsedCompany) == true
            ? parsedCompany
            : null;
        if (string.IsNullOrWhiteSpace(companyNameValue))
        {
            enriched["companyName"] = fallbackCompanyName;
        }
        var positionTitleValue = (enriched["positionTitle"] as JsonValue)?.TryGetValue<string>(out var parsedPosition) == true
            ? parsedPosition
            : null;
        if (string.IsNullOrWhiteSpace(positionTitleValue))
        {
            enriched["positionTitle"] = fallbackPositionTitle;
        }

        enriched["matchScore"] = matchScore;
        enriched["verdict"] = verdict;
        enriched["algorithmVersion"] = AlgorithmVersion;
        enriched["scoreBreakdown"] = JsonSerializer.SerializeToNode(new
        {
            jobMatchScore = matchScore,
            algorithmVersion = AlgorithmVersion,
            totalCriteriaWeight,
            matchedCriteriaWeight,
            totalRequiredCriteria,
            matchedRequiredCriteria,
            totalPreferredCriteria,
            matchedPreferredCriteria,
            requiredCoveragePercent,
            missingRequiredCriteria,
            unverifiedCriteria,
            scoreExplanation = explanation,
        }, JsonOptions);

        var serialized = enriched.ToJsonString();
        if (Encoding.UTF8.GetByteCount(serialized) > MaxResultJsonBytes)
        {
            throw new InvalidDataException("Kết quả đối chiếu sau tổng hợp vượt quá giới hạn kích thước.");
        }

        return new JobMatchScoreResult(serialized, matchScore, verdict);
    }

    public static string DetermineVerdict(
        decimal matchScore,
        int totalRequiredCriteria,
        int matchedRequiredCriteria,
        decimal? requiredCoveragePercent)
    {
        if (totalRequiredCriteria == 0)
        {
            if (matchScore >= 80m)
            {
                return "Phù hợp cao với tiêu chí ưu tiên (JD không có tiêu chí bắt buộc)";
            }

            if (matchScore >= 50m)
            {
                return "Phù hợp một phần với tiêu chí ưu tiên (JD không có tiêu chí bắt buộc)";
            }

            return "Chưa phù hợp với tiêu chí ưu tiên (JD không có tiêu chí bắt buộc)";
        }

        if (matchedRequiredCriteria == 0)
        {
            return "Chưa phù hợp (Chưa đáp ứng tiêu chí bắt buộc nào)";
        }

        var missingRequiredCount = totalRequiredCriteria - matchedRequiredCriteria;
        if (matchScore >= 80m && missingRequiredCount == 0)
        {
            return "Rất phù hợp (Đáp ứng đầy đủ tiêu chí bắt buộc)";
        }

        if (matchScore >= 75m && (requiredCoveragePercent is null || requiredCoveragePercent >= 75m))
        {
            return "Khá phù hợp (Đáp ứng phần lớn tiêu chí bắt buộc)";
        }

        if (matchScore >= 60m && (requiredCoveragePercent is null || requiredCoveragePercent >= 50m))
        {
            return "Phù hợp một phần (Còn thiếu một số tiêu chí bắt buộc)";
        }

        if (matchScore >= 40m)
        {
            return "Cơ bản (Còn thiếu nhiều tiêu chí quan trọng)";
        }

        return "Chưa phù hợp";
    }

    private static HashSet<string> ExtractUniqueIds(JsonElement arrayElement, string fieldName)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in arrayElement.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object
                || !item.TryGetProperty("criterionId", out var idProp)
                || idProp.ValueKind != JsonValueKind.String
                || string.IsNullOrWhiteSpace(idProp.GetString()))
            {
                throw new InvalidDataException($"{fieldName} chứa mục thiếu criterionId hợp lệ.");
            }

            if (!ids.Add(idProp.GetString()!.Trim()))
            {
                throw new InvalidDataException($"{fieldName} chứa criterionId trùng lặp.");
            }
        }

        return ids;
    }

    private static string BuildScoreExplanation(
        int matchedRequired,
        int totalRequired,
        int matchedPreferred,
        int totalPreferred,
        decimal matchedWeight,
        decimal totalWeight,
        int unverifiedCount)
    {
        var baseText = totalRequired == 0
            ? $"JD không nêu tiêu chí bắt buộc; đánh giá dựa trên {matchedPreferred}/{totalPreferred} tiêu chí ưu tiên (×1) " +
              $"— tổng trọng số đạt {matchedWeight:0.##}/{totalWeight:0.##}."
            : $"Đáp ứng {matchedRequired}/{totalRequired} tiêu chí bắt buộc (×3), " +
              $"{matchedPreferred}/{totalPreferred} tiêu chí ưu tiên (×1) " +
              $"— tổng trọng số đạt {matchedWeight:0.##}/{totalWeight:0.##}.";
        if (unverifiedCount > 0)
        {
            return $"{baseText} Có {unverifiedCount} tiêu chí chưa đủ bằng chứng xác minh nên không được cộng điểm.";
        }

        return baseText;
    }
}
