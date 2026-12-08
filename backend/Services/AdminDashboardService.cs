using System.Text;
using System.Text.Json;
using CvAdvisor.Api.Data;
using CvAdvisor.Api.Models.Admin;
using CvAdvisor.Api.Models.Entities;
using Microsoft.EntityFrameworkCore;

namespace CvAdvisor.Api.Services;

public sealed class AdminDashboardService(CvCareerDbContext dbContext)
{
    private const int RecentAnalysisLimit = 1000;
    private const int MaxResultJsonBytes = 1024 * 1024;
    private static readonly TimeSpan PendingTimeout = TimeSpan.FromMinutes(10);

    public async Task<AdminDashboardStatsDto> GetStatsAsync(int? days, CancellationToken cancellationToken)
    {
        var cutoff = DateTime.UtcNow - PendingTimeout;
        var periodStart = days.HasValue ? DateTime.UtcNow.Date.AddDays(-days.Value + 1) : (DateTime?)null;
        var analyses = dbContext.CVAnalyses.AsNoTracking();
        if (periodStart.HasValue) analyses = analyses.Where(item => item.CreatedAt >= periodStart.Value);
        var totalUsers = await dbContext.Users.AsNoTracking().LongCountAsync(cancellationToken);
        var totalCvs = await dbContext.CVs.AsNoTracking().LongCountAsync(cancellationToken);
        var completed = await analyses
            .LongCountAsync(item => item.Status == CvAnalysisStatus.Completed, cancellationToken);
        var explicitFailed = await analyses
            .LongCountAsync(item => item.Status == CvAnalysisStatus.Failed, cancellationToken);
        var expiredPending = await analyses.LongCountAsync(
            item => item.Status == CvAnalysisStatus.Pending && item.CreatedAt <= cutoff, cancellationToken);
        var pending = await analyses.LongCountAsync(
            item => item.Status == CvAnalysisStatus.Processing
                || (item.Status == CvAnalysisStatus.Pending && item.CreatedAt > cutoff), cancellationToken);

        var revision = await dbContext.CatalogRevisions.AsNoTracking()
            .Where(item => item.RevisionId == 1).Select(item => (long?)item.Version)
            .SingleOrDefaultAsync(cancellationToken) ?? 0;
        var activeJobs = await dbContext.JobPositions.AsNoTracking()
            .CountAsync(item => item.IsActive, cancellationToken);
        var activeSkills = await dbContext.Skills.AsNoTracking()
            .CountAsync(item => item.IsActive, cancellationToken);
        var totalAnalyses = await analyses.LongCountAsync(cancellationToken);
        var alternativeSkillGroupCount = await dbContext.AlternativeSkillGroups.AsNoTracking()
            .CountAsync(cancellationToken);
        var recentResults = await analyses
            .Where(item => item.Status == CvAnalysisStatus.Completed)
            .OrderByDescending(item => item.CreatedAt).ThenByDescending(item => item.AnalysisId)
            .Select(item => item.ResultJson)
            .Take(RecentAnalysisLimit)
            .ToListAsync(cancellationToken);
        var recentActivity = await analyses
            .OrderByDescending(item => item.CreatedAt).ThenByDescending(item => item.AnalysisId)
            .Select(item => new { item.AnalysisId, item.CreatedAt, item.Status, item.OverallScore, item.FailureCode })
            .Take(10)
            .ToListAsync(cancellationToken);
        var trendRecords = await analyses
            .OrderByDescending(item => item.CreatedAt).ThenByDescending(item => item.AnalysisId)
            .Select(item => new { item.CreatedAt, item.Status })
            .Take(RecentAnalysisLimit)
            .ToListAsync(cancellationToken);
        var activeNames = await dbContext.JobPositions.AsNoTracking()
            .Where(item => item.IsActive)
            .Select(item => new { item.Code, item.Name })
            .ToDictionaryAsync(item => item.Code, item => item.Name, StringComparer.Ordinal, cancellationToken);
        var activeSkillNames = await dbContext.Skills.AsNoTracking()
            .Where(item => item.IsActive)
            .Select(item => new { item.Code, item.Name })
            .ToDictionaryAsync(item => item.Code, item => item.Name, StringComparer.Ordinal, cancellationToken);

        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        var skillCounts = new Dictionary<string, int[]>(StringComparer.Ordinal);
        var missingCounts = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var json in recentResults)
        {
            if (string.IsNullOrEmpty(json) || Encoding.UTF8.GetByteCount(json) > MaxResultJsonBytes)
                continue;
            try
            {
                using var document = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 16 });
                var skillsSeenInAnalysis = new HashSet<string>(StringComparer.Ordinal);
                if (document.RootElement.TryGetProperty("backendRanking", out var ranking)
                    && ranking.ValueKind == JsonValueKind.Array
                    && ranking.GetArrayLength() > 0)
                {
                    var first = ranking[0];
                    if (first.ValueKind == JsonValueKind.Object
                        && TryReadCode(first, "jobPositionCode", out var code))
                        counts[code] = counts.GetValueOrDefault(code) + 1;
                }

                if (document.RootElement.TryGetProperty("detectedSkills", out var detected)
                    && detected.ValueKind == JsonValueKind.Array)
                {
                    foreach (var skill in detected.EnumerateArray().Take(200))
                    {
                        if (skill.ValueKind != JsonValueKind.Object
                            || !TryReadCode(skill, "skillCode", out var skillCode)) continue;
                        if (!skillsSeenInAnalysis.Add(skillCode)) continue;
                        if (!skillCounts.TryGetValue(skillCode, out var values))
                            skillCounts[skillCode] = values = new int[4];
                        var verified = skill.TryGetProperty("evidenceVerified", out var verifiedNode)
                            && verifiedNode.ValueKind == JsonValueKind.True;
                        if (!verified) values[3]++;
                        else if (skill.TryGetProperty("evidenceType", out var typeNode)
                            && typeNode.ValueKind == JsonValueKind.String
                            && string.Equals(typeNode.GetString(), "Applied", StringComparison.OrdinalIgnoreCase)) values[0]++;
                        else if (skill.TryGetProperty("evidenceType", out typeNode)
                            && typeNode.ValueKind == JsonValueKind.String
                            && string.Equals(typeNode.GetString(), "Mentioned", StringComparison.OrdinalIgnoreCase)) values[1]++;
                        else values[2]++;
                    }
                }

                if (document.RootElement.TryGetProperty("careerRecommendations", out var recommendations)
                    && recommendations.ValueKind == JsonValueKind.Array)
                {
                    var missingSeenInAnalysis = new HashSet<string>(StringComparer.Ordinal);
                    foreach (var recommendation in recommendations.EnumerateArray().Take(5))
                    {
                        if (recommendation.ValueKind != JsonValueKind.Object
                            || !recommendation.TryGetProperty("missingSkills", out var missing)
                            || missing.ValueKind != JsonValueKind.Array) continue;
                        foreach (var skill in missing.EnumerateArray().Take(100))
                            if (skill.ValueKind == JsonValueKind.Object
                                && TryReadCode(skill, "skillCode", out var missingCode)
                                && missingSeenInAnalysis.Add(missingCode))
                                missingCounts[missingCode] = missingCounts.GetValueOrDefault(missingCode) + 1;
                    }
                }
            }
            catch (JsonException)
            {
                // Skip malformed historical analysis data; never return raw JSON.
            }
            catch (InvalidOperationException)
            {
                // Skip records whose JSON shape is not the current result shape.
            }
        }

        var topJobs = counts.OrderByDescending(item => item.Value).ThenBy(item => item.Key, StringComparer.Ordinal)
            .Take(5)
            .Select(item => new AdminTopJobDto(item.Key, activeNames.GetValueOrDefault(item.Key, item.Key), item.Value))
            .ToArray();

        var skillUsage = skillCounts.OrderByDescending(item => item.Value.Sum()).ThenBy(item => item.Key, StringComparer.Ordinal)
            .Take(10)
            .Select(item => new AdminSkillUsageDto(item.Key, activeSkillNames.GetValueOrDefault(item.Key, item.Key),
                item.Value[0], item.Value[1], item.Value[2], item.Value[3]))
            .ToArray();
        var commonMissingSkills = missingCounts.OrderByDescending(item => item.Value).ThenBy(item => item.Key, StringComparer.Ordinal)
            .Take(10)
            .Select(item => new AdminMissingSkillDto(item.Key, activeSkillNames.GetValueOrDefault(item.Key, item.Key), item.Value))
            .ToArray();
        var analysisTrend = trendRecords.GroupBy(item => item.CreatedAt.ToString("yyyy-MM-dd"))
            .OrderBy(item => item.Key)
            .TakeLast(30)
            .Select(group => new AdminAnalysisTrendDto(group.Key,
                group.Count(item => item.Status == CvAnalysisStatus.Completed),
                group.Count(item => item.Status == CvAnalysisStatus.Failed
                    || (item.Status == CvAnalysisStatus.Pending && item.CreatedAt <= cutoff)),
                group.Count(item => item.Status == CvAnalysisStatus.Processing
                    || (item.Status == CvAnalysisStatus.Pending && item.CreatedAt > cutoff))))
            .ToArray();
        var recentActivityDtos = recentActivity.Select(item => new AdminRecentAnalysisDto(item.AnalysisId,
            item.CreatedAt, item.Status == CvAnalysisStatus.Pending && item.CreatedAt <= cutoff
                ? "Failed" : item.Status.ToString(), item.OverallScore, item.FailureCode?.ToString())).ToArray();

        return new AdminDashboardStatsDto(totalUsers, totalCvs, completed, explicitFailed + expiredPending,
            pending, revision, activeJobs, activeSkills, recentResults.Count, topJobs, totalAnalyses,
            alternativeSkillGroupCount, skillUsage, commonMissingSkills, analysisTrend, recentActivityDtos);
    }

    private static bool TryReadCode(JsonElement item, string property, out string code)
    {
        code = "";
        if (!item.TryGetProperty(property, out var node) || node.ValueKind != JsonValueKind.String) return false;
        var value = node.GetString();
        if (string.IsNullOrWhiteSpace(value) || value.Length > 60) return false;
        code = value;
        return true;
    }
}
