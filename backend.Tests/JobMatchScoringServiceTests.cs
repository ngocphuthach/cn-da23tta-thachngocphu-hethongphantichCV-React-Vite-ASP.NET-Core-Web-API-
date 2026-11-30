using System.Text.Json;
using CvAdvisor.Api.Services;
using Xunit;

namespace CvAdvisor.Api.Tests;

public sealed class JobMatchScoringServiceTests
{
    private readonly JobMatchScoringService _service = new();

    private static string BuildAiMatchJson(
        params (string Id, string Req, string Type, string Status, bool Verified)[] evaluations)
    {
        var evalNodes = evaluations.Select(e => new
        {
            criterionId = e.Id,
            requirement = e.Req,
            requirementType = e.Type,
            category = "Technical",
            jobDescriptionEvidence = e.Req,
            status = e.Status,
            evidence = e.Verified ? $"Đã làm dự án với {e.Req}" : "",
            evidenceVerified = e.Verified,
            reason = e.Verified ? "Đạt yêu cầu." : "Chưa đáp ứng hoặc chưa đủ bằng chứng.",
        });

        var matchedNodes = evaluations
            .Where(e => e.Status == "Matched" && e.Verified)
            .Select(e => new
            {
                criterionId = e.Id,
                requirement = e.Req,
                requirementType = e.Type,
                evidence = $"Đã làm dự án với {e.Req}",
                evidenceVerified = true,
                status = "Matched",
                reason = "Đạt yêu cầu.",
            });

        var missingNodes = evaluations
            .Where(e => !(e.Status == "Matched" && e.Verified))
            .Select(e => new
            {
                criterionId = e.Id,
                requirement = e.Req,
                requirementType = e.Type,
                status = e.Status,
                evidence = "",
                evidenceVerified = false,
                importance = e.Type == "Required" ? 4 : 2,
                reason = "Chưa đáp ứng hoặc chưa đủ bằng chứng.",
            });

        return JsonSerializer.Serialize(new
        {
            companyName = "FPT Software",
            positionTitle = ".NET Developer",
            summary = "Nhận xét tổng quan.",
            criteria = evaluations.Select(e => new
            {
                criterionId = e.Id,
                requirement = e.Req,
                requirementType = e.Type,
                category = "Technical",
                jobDescriptionEvidence = e.Req,
            }),
            evaluations = evalNodes,
            matchedRequirements = matchedNodes,
            missingRequirements = missingNodes,
            recruiterAdvice = new[] { "Bổ sung số liệu dự án." },
        });
    }

    [Fact]
    public void ValidateAndScore_FullMatch_Returns100AndPositiveVerdict()
    {
        var aiJson = BuildAiMatchJson(
            ("CRIT-01", "ASP.NET Core", "Required", "Matched", true),
            ("CRIT-02", "SQL Server", "Required", "Matched", true),
            ("CRIT-03", "Docker", "Preferred", "Matched", true));

        var result = _service.ValidateAndScore(aiJson, "FPT", "Dev");

        Assert.Equal(100m, result.MatchScore);
        Assert.Contains("Rất phù hợp", result.Verdict);
        using var doc = JsonDocument.Parse(result.Json);
        Assert.Equal("weighted-job-match-v1", doc.RootElement.GetProperty("algorithmVersion").GetString());
        Assert.Equal(100m, doc.RootElement.GetProperty("matchScore").GetDecimal());
        Assert.Equal(7m, doc.RootElement.GetProperty("scoreBreakdown").GetProperty("totalCriteriaWeight").GetDecimal());
        Assert.Equal(7m, doc.RootElement.GetProperty("scoreBreakdown").GetProperty("matchedCriteriaWeight").GetDecimal());
    }

    [Fact]
    public void ValidateAndScore_PartialMatchWithVerifiedCheck_IgnoresUnverifiedAndCountsDenominator()
    {
        // Required (3) Matched & Verified = 3
        // Required (3) Unverified -> 0 points (but stays in denominator = 3)
        // Preferred (1) NotFound -> 0 points (stays in denominator = 1)
        // Total = 7, Matched = 3 -> Round(300 / 7) = 43
        var aiJson = BuildAiMatchJson(
            ("CRIT-01", "ASP.NET Core", "Required", "Matched", true),
            ("CRIT-02", "SQL Server", "Required", "Unverified", false),
            ("CRIT-03", "Docker", "Preferred", "NotFound", false));

        var result = _service.ValidateAndScore(aiJson, "FPT", "Dev");

        Assert.Equal(43m, result.MatchScore);
        using var doc = JsonDocument.Parse(result.Json);
        var bd = doc.RootElement.GetProperty("scoreBreakdown");
        Assert.Equal(7m, bd.GetProperty("totalCriteriaWeight").GetDecimal());
        Assert.Equal(3m, bd.GetProperty("matchedCriteriaWeight").GetDecimal());
        Assert.Equal(50.00m, bd.GetProperty("requiredCoveragePercent").GetDecimal());
        Assert.Single(bd.GetProperty("unverifiedCriteria").EnumerateArray());
        Assert.Single(bd.GetProperty("missingRequiredCriteria").EnumerateArray());
    }

    [Fact]
    public void ValidateAndScore_MissingAllRequired_DespitePreferredMatches_NeverReturnsHighSuitabilityVerdict()
    {
        // Required (3) NotMet
        // Preferred (1) Matched, Preferred (1) Matched, Preferred (1) Matched, Preferred (1) Matched
        // Score = 4 / 7 = 57, Verdict MUST state no required criteria met!
        var aiJson = BuildAiMatchJson(
            ("CRIT-01", "ASP.NET Core", "Required", "NotMet", false),
            ("CRIT-02", "Git", "Preferred", "Matched", true),
            ("CRIT-03", "Docker", "Preferred", "Matched", true),
            ("CRIT-04", "CI/CD", "Preferred", "Matched", true),
            ("CRIT-05", "Linux", "Preferred", "Matched", true));

        var result = _service.ValidateAndScore(aiJson, "FPT", "Dev");

        Assert.Equal(57m, result.MatchScore);
        Assert.Contains("Chưa đáp ứng tiêu chí bắt buộc", result.Verdict);
    }

    [Fact]
    public void ValidateAndScore_RejectsDuplicateCriteriaIds()
    {
        var aiJson = BuildAiMatchJson(
            ("CRIT-01", "ASP.NET Core", "Required", "Matched", true),
            ("CRIT-01", "ASP.NET Core", "Required", "Matched", true));

        Assert.Throws<InvalidDataException>(() => _service.ValidateAndScore(aiJson, "FPT", "Dev"));
    }

    [Fact]
    public void ValidateAndScore_RejectsEmptyCriteria_InsteadOfZeroDivisionOrFake70()
    {
        var aiJson = BuildAiMatchJson();

        Assert.Throws<InvalidDataException>(() => _service.ValidateAndScore(aiJson, "FPT", "Dev"));
    }

    [Fact]
    public void ValidateAndScore_IgnoresLlmScore_IfManipulated()
    {
        var aiJson = BuildAiMatchJson(
            ("CRIT-01", "ASP.NET Core", "Required", "NotFound", false));
        // Even if someone injects matchScore = 95, Backend recalculates 0.
        var tampered = aiJson.Replace("\"summary\"", "\"matchScore\": 95, \"summary\"");

        var result = _service.ValidateAndScore(tampered, "FPT", "Dev");

        Assert.Equal(0m, result.MatchScore);
        using var doc = JsonDocument.Parse(result.Json);
        Assert.Equal(0m, doc.RootElement.GetProperty("matchScore").GetDecimal());
    }
}
