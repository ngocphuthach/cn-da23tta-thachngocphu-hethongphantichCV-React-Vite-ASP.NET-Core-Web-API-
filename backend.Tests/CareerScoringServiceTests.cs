using System.Text.Json;
using CvAdvisor.Api.Models.Entities;
using CvAdvisor.Api.Services;
using Xunit;

namespace CvAdvisor.Api.Tests;

public sealed class CareerScoringServiceTests
{
    private readonly CareerScoringService _service = new();

    private static CareerCatalogSnapshot CreateCatalog(params CareerJobPositionSnapshot[] positions)
    {
        var skills = positions
            .SelectMany(p => p.Skills)
            .DistinctBy(s => s.Code, StringComparer.Ordinal)
            .Select(s => new CareerSkillSnapshot(s.Code, s.Name))
            .ToArray();
        return new CareerCatalogSnapshot(1, skills, positions);
    }

    private static string BuildAiJson(params (string Code, bool Verified, string? Status, string? EvidenceType)[] detected)
    {
        var detectedNodes = detected.Select(item => new
        {
            skillCode = item.Code,
            name = item.Code,
            level = "Intermediate",
            evidence = item.Verified ? $"Phát triển dự án sử dụng {item.Code}" : "không có bằng chứng",
            evidenceVerified = item.Verified,
            verificationStatus = item.Status ?? (item.Verified ? "Verified" : "Unverified"),
            evidenceType = item.EvidenceType ?? (item.Verified ? "Applied" : "None"),
        });

        return JsonSerializer.Serialize(new
        {
            schemaVersion = "1.0",
            summary = "Tóm tắt kiểm thử.",
            detectedSkills = detectedNodes,
            careerRecommendations = new[]
            {
                new
                {
                    jobPositionCode = "backend-developer",
                    jobPositionName = "Backend Developer",
                    fitScore = 99,
                    strengths = Array.Empty<string>(),
                    missingSkills = Array.Empty<object>(),
                    nextSteps = Array.Empty<string>(),
                }
            },
            cvImprovements = Array.Empty<object>(),
            otherSkills = Array.Empty<object>(),
        });
    }

    [Fact]
    public void ValidateAndScore_CalculatesExactWeightedScore_ForRequiredAndOptionalSkills()
    {
        // Required: csharp (imp 4 -> 4.0), aspnet-core (imp 4 -> 4.0)
        // Optional: docker (imp 4 -> 4 * 0.5 = 2.0)
        // Total weight = 10.0; Matched (csharp + docker) = 4.0 + 2.0 = 6.0 -> Score = 60.00
        var catalog = CreateCatalog(
            new CareerJobPositionSnapshot("backend-developer", "Backend Developer",
            [
                new CareerJobSkillSnapshot("csharp", "C#", 4, true),
                new CareerJobSkillSnapshot("aspnet-core", "ASP.NET Core", 4, true),
                new CareerJobSkillSnapshot("docker", "Docker", 4, false),
            ]));

        var aiJson = BuildAiJson(
            ("csharp", true, "Verified", "Applied"),
            ("docker", true, "Verified", "Applied"));

        var (enrichedJson, overallScore) = _service.ValidateAndScore(aiJson, catalog);

        Assert.Equal(60.00m, overallScore);
        using var doc = JsonDocument.Parse(enrichedJson);
        Assert.Equal("weighted-skills-v2", doc.RootElement.GetProperty("algorithmVersion").GetString());
        var breakdown = doc.RootElement.GetProperty("scoreBreakdown");
        Assert.Equal(60.00m, breakdown.GetProperty("careerFitScore").GetDecimal());
        Assert.True(breakdown.GetProperty("cvQualityScore").ValueKind == JsonValueKind.Null);
        Assert.True(breakdown.GetProperty("jobMatchScore").ValueKind == JsonValueKind.Null);
        Assert.Equal(10.0m, breakdown.GetProperty("topPositionTotalWeight").GetDecimal());
        Assert.Equal(6.0m, breakdown.GetProperty("topPositionMatchedWeight").GetDecimal());
        Assert.Equal(50.00m, breakdown.GetProperty("topPositionRequiredCoveragePercent").GetDecimal());
        Assert.True(breakdown.GetProperty("hasCriticalRequiredGap").GetBoolean());
    }

    [Fact]
    public void ValidateAndScore_DoesNotAwardPoints_ForUnverifiedSkills()
    {
        var catalog = CreateCatalog(
            new CareerJobPositionSnapshot("backend-developer", "Backend Developer",
            [
                new CareerJobSkillSnapshot("csharp", "C#", 5, true),
                new CareerJobSkillSnapshot("aspnet-core", "ASP.NET Core", 5, true),
            ]));

        var aiJson = BuildAiJson(
            ("csharp", true, "Verified", "Applied"),
            ("aspnet-core", false, "Unverified", "None"));

        var (enrichedJson, overallScore) = _service.ValidateAndScore(aiJson, catalog);

        Assert.Equal(50.00m, overallScore);
        using var doc = JsonDocument.Parse(enrichedJson);
        Assert.Equal(1, doc.RootElement.GetProperty("evidenceUnverifiedCount").GetInt32());
        Assert.Equal(1, doc.RootElement.GetProperty("scoreBreakdown").GetProperty("verifiedSkillCount").GetInt32());
    }

    [Fact]
    public void ValidateAndScore_DeduplicatesRepeatedDetectedAndPositionSkills()
    {
        var catalog = CreateCatalog(
            new CareerJobPositionSnapshot("backend-developer", "Backend Developer",
            [
                new CareerJobSkillSnapshot("csharp", "C#", 5, true),
                new CareerJobSkillSnapshot("csharp", "C#", 5, true),
                new CareerJobSkillSnapshot("sql", "SQL", 5, true),
            ]));

        var aiJson = BuildAiJson(
            ("csharp", true, "Verified", "Applied"),
            ("csharp", true, "Verified", "Applied"));

        var (_, overallScore) = _service.ValidateAndScore(aiJson, catalog);

        Assert.Equal(50.00m, overallScore);
    }

    [Fact]
    public void ValidateAndScore_ReturnsNullScore_WhenTotalWeightIsZeroOrCatalogEmpty()
    {
        var zeroWeightCatalog = CreateCatalog(
            new CareerJobPositionSnapshot("empty-role", "Empty Role", []));
        var aiJson = BuildAiJson();

        var (_, score1) = _service.ValidateAndScore(aiJson, zeroWeightCatalog);
        Assert.Null(score1);

        var emptyCatalog = new CareerCatalogSnapshot(1, [], []);
        var (_, score2) = _service.ValidateAndScore(aiJson, emptyCatalog);
        Assert.Null(score2);
    }

    [Fact]
    public void ValidateAndScore_RejectsHallucinatedSkillCode_OutsideCatalog()
    {
        var catalog = CreateCatalog(
            new CareerJobPositionSnapshot("backend-developer", "Backend Developer",
            [
                new CareerJobSkillSnapshot("csharp", "C#", 4, true),
            ]));
        var aiJson = BuildAiJson(("non-existent-skill", true, "Verified", "Applied"));

        Assert.Throws<InvalidDataException>(() => _service.ValidateAndScore(aiJson, catalog));
    }

    [Fact]
    public void ValidateAndScore_RejectsOutOfRangeImportance()
    {
        var catalog = CreateCatalog(
            new CareerJobPositionSnapshot("backend-developer", "Backend Developer",
            [
                new CareerJobSkillSnapshot("csharp", "C#", 6, true),
            ]));
        var aiJson = BuildAiJson(("csharp", true, "Verified", "Applied"));

        Assert.Throws<InvalidDataException>(() => _service.ValidateAndScore(aiJson, catalog));
    }

    [Fact]
    public void ScorePositions_DoesNotLetOptionalOnlyRoleOutrankRoleWithMatchedRequiredSkills()
    {
        // Role A: Required csharp (5, matched) + aspnet (5, missing) -> 50% required coverage, 50% total
        // Role B: Required java (3, missing) + Optional git (5, matched) + Optional docker (5, matched) -> 0% required coverage, 5/8 = 62.5% raw
        // Role A MUST outrank Role B because Role B satisfies 0 required skills.
        var positions = new[]
        {
            new CareerJobPositionSnapshot("role-a", "Role A",
            [
                new CareerJobSkillSnapshot("csharp", "C#", 5, true),
                new CareerJobSkillSnapshot("aspnet", "ASP.NET", 5, true),
            ]),
            new CareerJobPositionSnapshot("role-b", "Role B",
            [
                new CareerJobSkillSnapshot("java", "Java", 3, true),
                new CareerJobSkillSnapshot("git", "Git", 5, false),
                new CareerJobSkillSnapshot("docker", "Docker", 5, false),
            ]),
        };
        var verified = new HashSet<string>(StringComparer.Ordinal) { "csharp", "git", "docker" };

        var ranking = _service.ScorePositions(positions, verified);

        Assert.Equal("role-a", ranking[0].JobPositionCode);
        Assert.Equal("role-b", ranking[1].JobPositionCode);
        Assert.True(ranking[1].HasCriticalRequiredGap);
        Assert.Equal(0m, ranking[1].RequiredCoveragePercent);
    }

    [Fact]
    public void ValidateAndScore_IsDeterministicAcrossRepeatedRuns()
    {
        var catalog = CreateCatalog(
            new CareerJobPositionSnapshot("backend-developer", "Backend Developer",
            [
                new CareerJobSkillSnapshot("csharp", "C#", 5, true),
                new CareerJobSkillSnapshot("sql", "SQL", 4, true),
                new CareerJobSkillSnapshot("git", "Git", 2, false),
            ]));
        var aiJson = BuildAiJson(
            ("csharp", true, "Verified", "Applied"),
            ("git", true, "Verified", "Mentioned"));

        var run1 = _service.ValidateAndScore(aiJson, catalog);
        var run2 = _service.ValidateAndScore(aiJson, catalog);

        Assert.Equal(run1.OverallScore, run2.OverallScore);
        Assert.Equal(run1.Json, run2.Json);
    }

    [Fact]
    public void ScorePositions_SupportsRoleWithOnlyOptionalSkills()
    {
        var positions = new[]
        {
            new CareerJobPositionSnapshot("optional-only", "Optional Role",
            [
                new CareerJobSkillSnapshot("git", "Git", 4, false),
                new CareerJobSkillSnapshot("docker", "Docker", 2, false),
            ]),
        };
        var verified = new HashSet<string>(StringComparer.Ordinal) { "git" };

        var ranking = _service.ScorePositions(positions, verified);

        // Total weight = 4*0.5 + 2*0.5 = 3.0; matched = 2.0 => 66.67
        Assert.Single(ranking);
        Assert.Equal(66.67m, ranking[0].BackendFitScore);
        Assert.False(ranking[0].HasCriticalRequiredGap);
        Assert.Null(ranking[0].RequiredCoveragePercent);
    }

    [Fact]
    public void CvAnalysisDtoMapper_ExtractsAlgorithmAndCatalogVersion_ForCrossVersionGuard()
    {
        var legacyJson = JsonSerializer.Serialize(new
        {
            scoringAlgorithm = "weighted-required-skills-v1",
            catalogVersion = 1,
            backendRanking = new[] { new { jobPositionCode = "backend-developer", backendFitScore = 80 } },
        });
        var v2Json = JsonSerializer.Serialize(new
        {
            algorithmVersion = "weighted-skills-v2",
            catalogVersion = 2,
            backendRanking = new[] { new { jobPositionCode = "backend-developer", backendFitScore = 75 } },
        });

        var legacyDto = CvAnalysisDtoMapper.ToListDto(
            Guid.NewGuid(), Guid.NewGuid(), DateTime.UtcNow, Models.Entities.CvAnalysisStatus.Completed, 80m, legacyJson);
        var v2Dto = CvAnalysisDtoMapper.ToListDto(
            Guid.NewGuid(), Guid.NewGuid(), DateTime.UtcNow, Models.Entities.CvAnalysisStatus.Completed, 75m, v2Json);

        Assert.Equal("weighted-required-skills-v1", legacyDto.AlgorithmVersion);
        Assert.Equal(1L, legacyDto.CatalogVersion);
        Assert.Equal("weighted-skills-v2", v2Dto.AlgorithmVersion);
        Assert.Equal(2L, v2Dto.CatalogVersion);
    }

    [Fact]
    public void AlternativeSkillGroupCountsOnce_WhenMultipleMembersAreVerified()
    {
        var positions = new[]
        {
            new CareerJobPositionSnapshot("cloud-role", "Cloud Role",
            [
                new CareerJobSkillSnapshot("aws", "AWS", 5, true),
                new CareerJobSkillSnapshot("azure", "Azure", 5, true),
                new CareerJobSkillSnapshot("gcp", "GCP", 5, true),
                new CareerJobSkillSnapshot("linux", "Linux", 5, true),
            ]),
        };
        var groups = new[]
        {
            new AlternativeSkillGroupSnapshot(
                "cloud-platform",
                "Nền tảng đám mây thay thế",
                ["aws", "azure", "gcp"]),
        };
        var verified = new HashSet<string>(StringComparer.Ordinal) { "aws", "azure", "gcp", "linux" };

        var ranking = _service.ScorePositions(positions, verified, groups);

        Assert.Equal(100m, ranking[0].BackendFitScore);
        Assert.Equal(10m, ranking[0].TotalWeight);
        Assert.Equal(10m, ranking[0].MatchedWeight);
    }

    [Fact]
    public void AlternativeSkillGroupDoesNotCountUnverifiedMember()
    {
        var positions = new[]
        {
            new CareerJobPositionSnapshot("cloud-role", "Cloud Role",
            [
                new CareerJobSkillSnapshot("aws", "AWS", 5, true),
                new CareerJobSkillSnapshot("azure", "Azure", 5, true),
            ]),
        };
        var groups = new[]
        {
            new AlternativeSkillGroupSnapshot(
                "cloud-platform",
                "Nền tảng đám mây thay thế",
                ["aws", "azure"]),
        };
        var verified = new HashSet<string>(StringComparer.Ordinal) { "azure" };

        var ranking = _service.ScorePositions(positions, verified, groups);

        Assert.Equal(100m, ranking[0].BackendFitScore);
        Assert.Equal(5m, ranking[0].TotalWeight);
        Assert.Equal(5m, ranking[0].MatchedWeight);
    }

    [Fact]
    public void CareerReportPdfGeneratorProducesPdfWithVietnameseContent()
    {
        var cv = new Cv
        {
            CvId = Guid.NewGuid(),
            Title = "CV Nguyễn Văn An",
            SourceType = CvSourceType.Manual,
        };
        var analysis = new CvAnalysis
        {
            AnalysisId = Guid.NewGuid(),
            CvId = cv.CvId,
            Cv = cv,
            Status = CvAnalysisStatus.Completed,
            OverallScore = 82m,
            CreatedAt = DateTime.UtcNow,
            ResultJson = JsonSerializer.Serialize(new
            {
                careerRecommendations = new[]
                {
                    new { jobPositionName = "Kỹ sư dữ liệu", fitScore = 82 },
                },
                detectedSkills = new[]
                {
                    new { skillCode = "python", name = "Python", evidenceVerified = true },
                },
                cvImprovements = new[] { "Thêm số liệu định lượng vào dự án." },
            }),
        };

        var pdf = new CareerReportPdfGenerator().Generate(
            analysis,
            cv,
            75m,
            [new CareerRoadmapPdfItem("python", "foundation", false)]);

        Assert.NotEmpty(pdf);
        Assert.Equal('%', (char)pdf[0]);
        Assert.Equal('P', (char)pdf[1]);
        Assert.Equal('D', (char)pdf[2]);
        Assert.Equal('F', (char)pdf[3]);
    }

    [Fact]
    public void AlternativeSkillGroup_DoesNotDoubleCountOverlappingGroups_AndDoesNotCollapseSingleMember()
    {
        var positions = new[]
        {
            new CareerJobPositionSnapshot("cloud-frontend", "Cloud Frontend",
            [
                new CareerJobSkillSnapshot("aws", "AWS", 5, true),
                new CareerJobSkillSnapshot("azure", "Azure", 5, true),
                new CareerJobSkillSnapshot("react", "React", 4, true),
            ]),
        };
        var groups = new[]
        {
            new AlternativeSkillGroupSnapshot("cloud-a", "Cloud A", ["aws", "azure"]),
            new AlternativeSkillGroupSnapshot("cloud-b", "Cloud B", ["aws"]),
            new AlternativeSkillGroupSnapshot("frontend-framework", "Framework frontend", ["react"]),
        };
        var verified = new HashSet<string>(StringComparer.Ordinal) { "aws", "react" };

        var ranking = _service.ScorePositions(positions, verified, groups);
        Assert.Single(ranking);
        // cloud-a collapses aws+azure (weight 5), cloud-b is skipped (consumed), react remains uncollapsed (weight 4) => total=9, matched=9
        Assert.Equal(9m, ranking[0].TotalWeight);
        Assert.Equal(9m, ranking[0].MatchedWeight);
        Assert.Equal(100m, ranking[0].BackendFitScore);
    }
}
