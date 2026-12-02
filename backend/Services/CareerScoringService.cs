using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using CvAdvisor.Api.Models.Cvs;

namespace CvAdvisor.Api.Services;

public sealed class CareerScoringService
{
    public const string AlgorithmVersionV2 = "weighted-skills-v2";
    public const string AlgorithmVersionV3 = "weighted-skills-v3";
    public const int MaxResultJsonBytes = 1024 * 1024;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public (string Json, decimal? OverallScore) ValidateAndScore(
        string aiJson,
        CareerCatalogSnapshot catalogSnapshot)
    {
        if (Encoding.UTF8.GetByteCount(aiJson) > MaxResultJsonBytes)
        {
            throw new InvalidDataException("Kết quả phân tích vượt quá kích thước cho phép.");
        }

        using var document = JsonDocument.Parse(aiJson, new JsonDocumentOptions { MaxDepth = 32 });
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("schemaVersion", out var schemaVersion)
            || schemaVersion.ValueKind != JsonValueKind.String
            || schemaVersion.GetString() != "1.0"
            || !root.TryGetProperty("detectedSkills", out var detectedSkills)
            || detectedSkills.ValueKind != JsonValueKind.Array)
        {
            throw new InvalidDataException("Cấu trúc JSON phân tích từ AI Service không hợp lệ.");
        }

        if (root.TryGetProperty("careerRecommendations", out var recommendations)
            && recommendations.ValueKind != JsonValueKind.Array)
        {
            throw new InvalidDataException("Cấu trúc careerRecommendations từ AI Service không hợp lệ.");
        }

        var knownSkillCodes = catalogSnapshot.Skills
            .Select(skill => skill.Code)
            .ToHashSet(StringComparer.Ordinal);

        var seenDetectedCodes = new HashSet<string>(StringComparer.Ordinal);
        var verifiedSkillCodes = new HashSet<string>(StringComparer.Ordinal);
        var unverifiedSkillCodes = new HashSet<string>(StringComparer.Ordinal);
        var appliedSkillCount = 0;
        var mentionedOnlySkillCount = 0;

        foreach (var skill in detectedSkills.EnumerateArray())
        {
            if (skill.ValueKind != JsonValueKind.Object
                || !skill.TryGetProperty("skillCode", out var codeElement)
                || codeElement.ValueKind != JsonValueKind.String
                || !skill.TryGetProperty("evidenceVerified", out var verifiedElement)
                || verifiedElement.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            {
                throw new InvalidDataException("Thông tin kỹ năng từ AI Service không hợp lệ.");
            }

            var code = codeElement.GetString();
            if (string.IsNullOrWhiteSpace(code) || !knownSkillCodes.Contains(code))
            {
                throw new InvalidDataException("Kỹ năng được AI trả về không nằm trong danh mục hợp lệ.");
            }

            var verificationStatus = skill.TryGetProperty("verificationStatus", out var statusElement)
                && statusElement.ValueKind == JsonValueKind.String
                ? statusElement.GetString()
                : null;

            var isVerified = verifiedElement.GetBoolean()
                && !string.Equals(verificationStatus, "Unverified", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(verificationStatus, "NotFound", StringComparison.OrdinalIgnoreCase);

            // Prevent duplicate skill scoring even if upstream payload repeats a skillCode.
            if (!seenDetectedCodes.Add(code))
            {
                continue;
            }

            if (isVerified)
            {
                verifiedSkillCodes.Add(code);
                var evidenceType = skill.TryGetProperty("evidenceType", out var typeElement)
                    && typeElement.ValueKind == JsonValueKind.String
                    ? typeElement.GetString()
                    : null;
                if (string.Equals(evidenceType, "Mentioned", StringComparison.OrdinalIgnoreCase))
                {
                    mentionedOnlySkillCount++;
                }
                else
                {
                    appliedSkillCount++;
                }
            }
            else
            {
                unverifiedSkillCodes.Add(code);
            }
        }

        if (catalogSnapshot.JobPositions.SelectMany(position => position.Skills)
            .Any(link => link.Importance is < 1 or > 5))
        {
            throw new InvalidDataException("Trọng số kỹ năng trong danh mục phải nằm trong khoảng 1–5.");
        }

        var algorithmVersion = catalogSnapshot.AlternativeSkillGroups is { Count: > 0 }
            ? AlgorithmVersionV3
            : AlgorithmVersionV2;
        var ranking = ScorePositions(
            catalogSnapshot.JobPositions,
            verifiedSkillCodes,
            catalogSnapshot.AlternativeSkillGroups);
        var synthesizedRecommendations = BuildCareerRecommendations(
            ranking, catalogSnapshot.JobPositions, verifiedSkillCodes, unverifiedSkillCodes,
            catalogSnapshot.AlternativeSkillGroups);

        var topScored = ranking.FirstOrDefault(item => item.BackendFitScore.HasValue);
        decimal? resultScore = topScored?.BackendFitScore;

        var enriched = JsonNode.Parse(aiJson)?.AsObject() ?? throw new InvalidDataException();
        enriched["careerRecommendations"] = JsonSerializer.SerializeToNode(synthesizedRecommendations, JsonOptions);
        enriched["recommendationsSource"] = "backend";
        enriched["backendRanking"] = JsonSerializer.SerializeToNode(ranking, JsonOptions);
        enriched["evidenceUnverifiedCount"] = unverifiedSkillCodes.Count;
        enriched["catalogVersion"] = catalogSnapshot.CatalogVersion;
        enriched["algorithmVersion"] = algorithmVersion;
        enriched["scoringAlgorithm"] = algorithmVersion;
        enriched["scoreBreakdown"] = JsonSerializer.SerializeToNode(new
        {
            algorithmVersion,
            careerFitScore = resultScore,
            jobMatchScore = (decimal?)null,
            cvQualityScore = (decimal?)null,
            verifiedSkillCount = verifiedSkillCodes.Count,
            unverifiedSkillCount = unverifiedSkillCodes.Count,
            appliedSkillCount,
            mentionedOnlySkillCount,
            topPositionCode = topScored?.JobPositionCode,
            topPositionName = topScored?.JobPositionName,
            topPositionTotalWeight = topScored?.TotalWeight,
            topPositionMatchedWeight = topScored?.MatchedWeight,
            topPositionRequiredCoveragePercent = topScored?.RequiredCoveragePercent,
            hasCriticalRequiredGap = topScored?.HasCriticalRequiredGap ?? false,
            missingCriticalRequiredSkills = topScored?.MissingRequiredSkills?
                .Where(s => s.Importance >= 4)
                .ToArray() ?? [],
            explanation = topScored?.ScoreExplanation
                ?? "Danh mục nghề nghiệp hiện chưa có kỹ năng có trọng số để tính điểm.",
        }, JsonOptions);

        var serialized = enriched.ToJsonString();
        if (Encoding.UTF8.GetByteCount(serialized) > MaxResultJsonBytes)
        {
            throw new InvalidDataException("Kết quả phân tích sau khi tổng hợp vượt quá giới hạn kích thước.");
        }

        return (serialized, resultScore);
    }

    public IReadOnlyList<CvAnalysisRankingEntry> ScorePositions(
        IReadOnlyList<CareerJobPositionSnapshot> positions,
        IReadOnlySet<string> verifiedSkillCodes,
        IReadOnlyList<AlternativeSkillGroupSnapshot>? alternativeSkillGroups = null)
    {
        if (positions.Count == 0)
        {
            return [];
        }

        var entries = positions.Select(position =>
        {
            // Deduplicate skills per position while keeping the stricter requirement / higher importance.
            var deduplicatedLinks = CollapseAlternativeLinks(position.Skills, alternativeSkillGroups);

            var requiredLinks = deduplicatedLinks.Where(link => link.IsRequired).ToArray();
            var optionalLinks = deduplicatedLinks.Where(link => !link.IsRequired).ToArray();

            var requiredTotalWeight = requiredLinks.Sum(link => link.Importance * 1.0m);
            var optionalTotalWeight = optionalLinks.Sum(link => link.Importance * 0.5m);
            var totalWeight = requiredTotalWeight + optionalTotalWeight;

            var matchedRequired = requiredLinks
                .Where(link => IsAlternativeLinkMatched(link, verifiedSkillCodes, alternativeSkillGroups))
                .ToArray();
            var missingRequired = requiredLinks
                .Where(link => !IsAlternativeLinkMatched(link, verifiedSkillCodes, alternativeSkillGroups))
                .ToArray();
            var matchedOptional = optionalLinks
                .Where(link => IsAlternativeLinkMatched(link, verifiedSkillCodes, alternativeSkillGroups))
                .ToArray();

            var requiredMatchedWeight = matchedRequired.Sum(link => link.Importance * 1.0m);
            var optionalMatchedWeight = matchedOptional.Sum(link => link.Importance * 0.5m);
            var matchedWeight = requiredMatchedWeight + optionalMatchedWeight;

            decimal? score = null;
            if (totalWeight > 0m)
            {
                var computed = Math.Round(100m * matchedWeight / totalWeight, 2, MidpointRounding.AwayFromZero);
                score = Math.Clamp(computed, 0m, 100m);
            }

            decimal? requiredCoveragePercent = requiredTotalWeight > 0m
                ? Math.Clamp(
                    Math.Round(100m * requiredMatchedWeight / requiredTotalWeight, 2, MidpointRounding.AwayFromZero),
                    0m,
                    100m)
                : null;

            var hasCriticalRequiredGap = requiredLinks.Length > 0
                && (missingRequired.Any(link => link.Importance >= 4) || matchedRequired.Length == 0);

            var missingDtos = missingRequired
                .OrderByDescending(link => link.Importance)
                .ThenBy(link => link.Code, StringComparer.Ordinal)
                .Select(link => new CvSkillWeightDetail(link.Code, link.Name, link.Importance, link.IsRequired, link.Importance * 1.0m))
                .ToArray();

            var matchedRequiredDtos = matchedRequired
                .OrderByDescending(link => link.Importance)
                .Select(link => new CvSkillWeightDetail(link.Code, link.Name, link.Importance, true, link.Importance * 1.0m))
                .ToArray();

            var matchedOptionalDtos = matchedOptional
                .OrderByDescending(link => link.Importance)
                .Select(link => new CvSkillWeightDetail(link.Code, link.Name, link.Importance, false, link.Importance * 0.5m))
                .ToArray();

            var explanation = totalWeight <= 0m
                ? "Vị trí chưa có kỹ năng có trọng số trong danh mục."
                : BuildExplanation(
                    matchedRequired.Length,
                    requiredLinks.Length,
                    matchedOptional.Length,
                    optionalLinks.Length,
                    matchedWeight,
                    totalWeight,
                    missingDtos);

            return new CvAnalysisRankingEntry(
                position.Code,
                position.Name,
                score,
                totalWeight,
                matchedWeight,
                requiredTotalWeight,
                requiredMatchedWeight,
                optionalTotalWeight,
                optionalMatchedWeight,
                requiredCoveragePercent,
                hasCriticalRequiredGap,
                matchedRequiredDtos,
                missingDtos,
                matchedOptionalDtos,
                explanation);
        });

        // Do not let optional-only points outrank roles where at least one required skill is met.
        return entries
            .OrderByDescending(item => item.BackendFitScore.HasValue)
            .ThenByDescending(item => !(item.RequiredTotalWeight > 0m && item.RequiredMatchedWeight == 0m))
            .ThenByDescending(item => item.BackendFitScore)
            .ThenByDescending(item => item.RequiredCoveragePercent ?? 0m)
            .ThenBy(item => item.JobPositionCode, StringComparer.Ordinal)
            .ToArray();
    }

    private static bool IsAlternativeLinkMatched(
        CareerJobSkillSnapshot link,
        IReadOnlySet<string> verifiedSkillCodes,
        IReadOnlyList<AlternativeSkillGroupSnapshot>? groups)
    {
        if (verifiedSkillCodes.Contains(link.Code)) return true;
        var group = groups?.SingleOrDefault(item =>
            string.Equals(item.Code, link.Code, StringComparison.Ordinal));
        return group is not null
            && group.SkillCodes.Any(code => verifiedSkillCodes.Contains(code));
    }

    private static bool IsAlternativeLinkUnverified(
        CareerJobSkillSnapshot link,
        IReadOnlySet<string> unverifiedSkillCodes,
        IReadOnlyList<AlternativeSkillGroupSnapshot>? groups)
    {
        if (unverifiedSkillCodes.Contains(link.Code)) return true;
        var group = groups?.SingleOrDefault(item =>
            string.Equals(item.Code, link.Code, StringComparison.Ordinal));
        return group is not null
            && group.SkillCodes.Any(code => unverifiedSkillCodes.Contains(code));
    }

    private static IReadOnlyList<CareerJobSkillSnapshot> CollapseAlternativeLinks(
        IReadOnlyList<CareerJobSkillSnapshot> links,
        IReadOnlyList<AlternativeSkillGroupSnapshot>? groups)
    {
        var byCode = links
            .GroupBy(link => link.Code, StringComparer.Ordinal)
            .ToDictionary(
                group => group.Key,
                group => group
                    .OrderByDescending(link => link.IsRequired)
                    .ThenByDescending(link => link.Importance)
                    .First(),
                StringComparer.Ordinal);

        if (groups is not { Count: > 0 })
        {
            return byCode.Values.ToArray();
        }

        var collapsed = new Dictionary<string, CareerJobSkillSnapshot>(StringComparer.Ordinal);
        var consumed = new HashSet<string>(StringComparer.Ordinal);

        foreach (var group in groups)
        {
            var members = group.SkillCodes
                .Distinct(StringComparer.Ordinal)
                .Where(code => !consumed.Contains(code))
                .Select(code => byCode.TryGetValue(code, out var link) ? link : null)
                .Where(link => link is not null)
                .Cast<CareerJobSkillSnapshot>()
                .ToArray();
            if (members.Length < 2) continue;

            var representative = members
                .OrderByDescending(link => link.IsRequired)
                .ThenByDescending(link => link.Importance)
                .First();
            collapsed[group.Code] = new CareerJobSkillSnapshot(
                group.Code,
                group.Name,
                representative.Importance,
                representative.IsRequired);
            foreach (var member in members) consumed.Add(member.Code);
        }

        foreach (var (code, link) in byCode)
        {
            if (!consumed.Contains(code))
            {
                collapsed[code] = link;
            }
        }

        return collapsed.Values.ToArray();
    }

    private static string BuildExplanation(
        int matchedRequiredCount,
        int totalRequiredCount,
        int matchedOptionalCount,
        int totalOptionalCount,
        decimal matchedWeight,
        decimal totalWeight,
        IReadOnlyList<CvSkillWeightDetail> missingRequired)
    {
        var baseSummary =
            $"Đáp ứng {matchedRequiredCount}/{totalRequiredCount} kỹ năng bắt buộc, " +
            $"{matchedOptionalCount}/{totalOptionalCount} kỹ năng ưu tiên " +
            $"(tổng trọng số {matchedWeight:0.##}/{totalWeight:0.##}).";
        if (missingRequired.Count == 0)
        {
            return baseSummary;
        }

        var missingNames = string.Join(", ", missingRequired.Take(3).Select(item => item.Name));
        if (totalRequiredCount > 0 && matchedRequiredCount == 0)
        {
            return $"{baseSummary} Cảnh báo: chưa đáp ứng kỹ năng bắt buộc nào ({missingNames}).";
        }

        var hasCritical = missingRequired.Any(item => item.Importance >= 4);
        return hasCritical
            ? $"{baseSummary} Thiếu kỹ năng bắt buộc quan trọng: {missingNames}."
            : $"{baseSummary} Còn thiếu: {missingNames}.";
    }

    private static IReadOnlyList<object> BuildCareerRecommendations(
        IReadOnlyList<CvAnalysisRankingEntry> ranking,
        IReadOnlyList<CareerJobPositionSnapshot> positions,
        IReadOnlySet<string> verifiedSkillCodes,
        IReadOnlySet<string> unverifiedSkillCodes,
        IReadOnlyList<AlternativeSkillGroupSnapshot>? alternativeSkillGroups)
    {
        if (ranking.Count == 0)
        {
            return [];
        }

        var positionsByCode = positions.ToDictionary(position => position.Code, StringComparer.Ordinal);
        var recommendations = new List<object>(Math.Min(3, ranking.Count));

        foreach (var entry in ranking.Take(3))
        {
            if (!positionsByCode.TryGetValue(entry.JobPositionCode, out var position))
            {
                continue;
            }

            var deduplicatedLinks = CollapseAlternativeLinks(position.Skills, alternativeSkillGroups);

            var missingSkills = deduplicatedLinks
                .Where(link => !IsAlternativeLinkMatched(link, verifiedSkillCodes, alternativeSkillGroups))
                .OrderByDescending(link => link.IsRequired)
                .ThenByDescending(link => link.Importance)
                .ThenBy(link => link.Code, StringComparer.Ordinal)
                .Select(link =>
                {
                    var isUnverified = IsAlternativeLinkUnverified(link, unverifiedSkillCodes, alternativeSkillGroups);
                    var status = isUnverified ? "Unverified" : "NotFound";
                    var kindLabel = link.IsRequired ? "kỹ năng bắt buộc" : "kỹ năng ưu tiên";
                    var reason = isUnverified
                        ? $"Kỹ năng {link.Name} có được nhắc tới nhưng bằng chứng trong CV chưa được xác minh hợp lệ ({kindLabel}, mức độ quan trọng {link.Importance}/5)."
                        : $"Chưa thấy bằng chứng về {link.Name} trong CV ({kindLabel}, mức độ quan trọng {link.Importance}/5).";
                    return new
                    {
                        skillCode = link.Code,
                        name = link.Name,
                        importance = (int)link.Importance,
                        isRequired = link.IsRequired,
                        verificationStatus = status,
                        reason,
                    };
                })
                .ToArray();

            var strengths = new List<string>();
            if (entry.MatchedRequiredSkills is { Count: > 0 } matchedReq)
            {
                strengths.Add($"Đáp ứng {matchedReq.Count} kỹ năng bắt buộc: {string.Join(", ", matchedReq.Select(s => s.Name))}.");
            }
            if (entry.MatchedOptionalSkills is { Count: > 0 } matchedOpt)
            {
                strengths.Add($"Có thêm {matchedOpt.Count} kỹ năng ưu tiên: {string.Join(", ", matchedOpt.Select(s => s.Name))}.");
            }
            if (entry.RequiredCoveragePercent.HasValue && entry.RequiredCoveragePercent.Value >= 80m)
            {
                strengths.Add($"Đạt {entry.RequiredCoveragePercent.Value:0.##}% trọng số kỹ năng bắt buộc của vị trí.");
            }

            var nextSteps = new List<string>();
            var missingRequired = missingSkills.Where(s => s.isRequired).Take(3).ToArray();
            var missingOptional = missingSkills.Where(s => !s.isRequired).Take(3).ToArray();
            if (missingRequired.Length > 0)
            {
                nextSteps.Add($"Bổ sung kinh nghiệm thực hành hoặc dự án minh chứng cho kỹ năng bắt buộc còn thiếu: {string.Join(", ", missingRequired.Select(s => s.name))}.");
            }
            if (missingOptional.Length > 0)
            {
                nextSteps.Add($"Cân nhắc rèn luyện thêm kỹ năng ưu tiên ({string.Join(", ", missingOptional.Select(s => s.name))}) để tăng mức độ phù hợp.");
            }
            if (nextSteps.Count == 0 && entry.BackendFitScore.HasValue)
            {
                nextSteps.Add("Đã đáp ứng các kỹ năng cốt lõi trong danh mục; nên làm rõ thêm vai trò cá nhân và kết quả định lượng trong dự án.");
            }

            recommendations.Add(new
            {
                jobPositionCode = entry.JobPositionCode,
                jobPositionName = entry.JobPositionName,
                fitScore = entry.BackendFitScore,
                strengths = strengths.ToArray(),
                missingSkills,
                nextSteps = nextSteps.ToArray(),
            });
        }

        return recommendations;
    }
}
