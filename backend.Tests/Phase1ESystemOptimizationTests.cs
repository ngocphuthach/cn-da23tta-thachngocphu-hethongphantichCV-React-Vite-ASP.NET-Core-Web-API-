using System.Text.Json;
using CvAdvisor.Api.Services;
using Xunit;

namespace CvAdvisor.Api.Tests;

public sealed class Phase1ESystemOptimizationTests
{
    private readonly CareerScoringService _service = new();

    private static CareerCatalogSnapshot StandardCatalog() =>
        new(
            2026,
            [
                new("csharp", "C#"),
                new("aspnet-core", "ASP.NET Core"),
                new("sql-server", "SQL Server"),
                new("git", "Git"),
                new("docker", "Docker"),
                new("java", "Java"),
            ],
            [
                new(
                    "backend-dotnet",
                    "Backend .NET Developer",
                    [
                        new("csharp", "C#", 5, true),
                        new("aspnet-core", "ASP.NET Core", 5, true),
                        new("sql-server", "SQL Server", 4, true),
                        new("docker", "Docker", 2, false),
                    ]),
                new(
                    "backend-java",
                    "Backend Java Developer",
                    [
                        new("java", "Java", 5, true),
                        new("git", "Git", 4, false),
                        new("docker", "Docker", 4, false),
                    ]),
            ]);

    [Fact]
    public void ValidateAndScore_SynthesizesBackendCareerRecommendations_FromSimplifiedAiPayloadWithoutCareerRecommendations()
    {
        var simplifiedAiJson = JsonSerializer.Serialize(new
        {
            schemaVersion = "1.0",
            summary = "Ứng viên có kinh nghiệm thực tế C# và ASP.NET Core.",
            detectedSkills = new[]
            {
                new
                {
                    skillCode = "csharp",
                    name = "C#",
                    level = "Intermediate",
                    evidence = "Xây dựng API bằng C#",
                    evidenceVerified = true,
                    verificationStatus = "Verified",
                    evidenceType = "Applied",
                },
            },
            cvImprovements = new[]
            {
                new { section = "Dự án", issue = "Thiếu KPI", suggestion = "Thêm số liệu." }
            },
            otherSkills = Array.Empty<object>(),
        });

        var catalog = StandardCatalog();
        var (enrichedJson, overallScore) = _service.ValidateAndScore(simplifiedAiJson, catalog);

        // backend-dotnet: matched csharp (5/15 = 33.33%), required matched = 1 (beats backend-java 0 required)
        Assert.Equal(33.33m, overallScore);

        using var doc = JsonDocument.Parse(enrichedJson);
        var root = doc.RootElement;
        Assert.Equal("backend", root.GetProperty("recommendationsSource").GetString());
        Assert.Equal("backend-dotnet", root.GetProperty("scoreBreakdown").GetProperty("topPositionCode").GetString());

        var recs = root.GetProperty("careerRecommendations");
        Assert.Equal(2, recs.GetArrayLength());
        Assert.Equal("backend-dotnet", recs[0].GetProperty("jobPositionCode").GetString());
        Assert.Equal(33.33m, recs[0].GetProperty("fitScore").GetDecimal());

        var missing = recs[0].GetProperty("missingSkills");
        // Missing: aspnet-core (req imp=5), sql-server (req imp=4), docker (opt imp=2)
        Assert.Equal(3, missing.GetArrayLength());
        Assert.Equal("aspnet-core", missing[0].GetProperty("skillCode").GetString());
        Assert.Equal(5, missing[0].GetProperty("importance").GetInt32());
        Assert.True(missing[0].GetProperty("isRequired").GetBoolean());
        Assert.Equal("sql-server", missing[1].GetProperty("skillCode").GetString());
        Assert.Equal("docker", missing[2].GetProperty("skillCode").GetString());
        Assert.False(missing[2].GetProperty("isRequired").GetBoolean());
    }

    [Fact]
    public void ValidateAndScore_OverridesManipulatedAiRecommendations_AndAlignsTopJobWithOverallScore()
    {
        // High optional score on backend-java (git+docker = 4/9 = 44.44%, 0 required met)
        // vs backend-dotnet (csharp = 5/15 = 33.33%, 1 required met) -> backend-dotnet MUST win overallScore & top rec!
        var tamperedAiJson = JsonSerializer.Serialize(new
        {
            schemaVersion = "1.0",
            summary = "Tóm tắt.",
            detectedSkills = new[]
            {
                new { skillCode = "csharp", name = "C#", level = "Intermediate", evidence = "C#", evidenceVerified = true, verificationStatus = "Verified", evidenceType = "Applied" },
                new { skillCode = "git", name = "Git", level = "Intermediate", evidence = "Git", evidenceVerified = true, verificationStatus = "Verified", evidenceType = "Mentioned" },
                new { skillCode = "docker", name = "Docker", level = "Intermediate", evidence = "Docker", evidenceVerified = true, verificationStatus = "Verified", evidenceType = "Applied" },
            },
            careerRecommendations = new[]
            {
                new
                {
                    jobPositionCode = "backend-java",
                    jobPositionName = "Backend Java Developer",
                    fitScore = 99,
                    strengths = new[] { "Bịa đặt 5 năm Java" },
                    missingSkills = Array.Empty<object>(),
                    nextSteps = Array.Empty<string>(),
                }
            },
            cvImprovements = Array.Empty<object>(),
            otherSkills = Array.Empty<object>(),
        });

        var catalog = StandardCatalog();
        var (enrichedJson, overallScore) = _service.ValidateAndScore(tamperedAiJson, catalog);

        // backend-dotnet: csharp (5) + docker (2*0.5=1) = 6 / 15 = 40.00% (1 required met)
        // backend-java: git (4*0.5=2) + docker (4*0.5=2) = 4 / 9 = 44.44% (0 required met)
        Assert.Equal(40.00m, overallScore);

        using var doc = JsonDocument.Parse(enrichedJson);
        var root = doc.RootElement;
        Assert.Equal("backend-dotnet", root.GetProperty("backendRanking")[0].GetProperty("jobPositionCode").GetString());
        Assert.Equal(40.00m, root.GetProperty("backendRanking")[0].GetProperty("backendFitScore").GetDecimal());
        Assert.Equal("backend-java", root.GetProperty("backendRanking")[1].GetProperty("jobPositionCode").GetString());
        Assert.Equal(44.44m, root.GetProperty("backendRanking")[1].GetProperty("backendFitScore").GetDecimal());

        Assert.Equal("backend-dotnet", root.GetProperty("careerRecommendations")[0].GetProperty("jobPositionCode").GetString());
        Assert.Equal(40.00m, root.GetProperty("careerRecommendations")[0].GetProperty("fitScore").GetDecimal());
        Assert.Equal("backend-dotnet", root.GetProperty("scoreBreakdown").GetProperty("topPositionCode").GetString());
    }

    [Fact]
    public void BuildCareerRecommendations_DistinguishesUnverifiedFromNotFound_AndAwardsZeroPointsToBoth()
    {
        var aiJson = JsonSerializer.Serialize(new
        {
            schemaVersion = "1.0",
            summary = "Tóm tắt.",
            detectedSkills = new[]
            {
                new { skillCode = "csharp", name = "C#", level = "Intermediate", evidence = "C#", evidenceVerified = true, verificationStatus = "Verified", evidenceType = "Applied" },
                new { skillCode = "aspnet-core", name = "ASP.NET Core", level = "NotAssessed", evidence = "có kinh nghiệm ASP.NET Core", evidenceVerified = false, verificationStatus = "Unverified", evidenceType = "None" },
            },
            cvImprovements = Array.Empty<object>(),
            otherSkills = Array.Empty<object>(),
        });

        var catalog = StandardCatalog();
        var (enrichedJson, overallScore) = _service.ValidateAndScore(aiJson, catalog);

        // Only verified csharp (5/15 = 33.33%) receives points; Unverified aspnet-core & NotFound sql-server/docker receive 0.
        Assert.Equal(33.33m, overallScore);

        using var doc = JsonDocument.Parse(enrichedJson);
        var missing = doc.RootElement.GetProperty("careerRecommendations")[0].GetProperty("missingSkills");
        Assert.Equal("aspnet-core", missing[0].GetProperty("skillCode").GetString());
        Assert.Equal("Unverified", missing[0].GetProperty("verificationStatus").GetString());
        Assert.Equal("sql-server", missing[1].GetProperty("skillCode").GetString());
        Assert.Equal("NotFound", missing[1].GetProperty("verificationStatus").GetString());
        Assert.Equal("docker", missing[2].GetProperty("skillCode").GetString());
        Assert.Equal("NotFound", missing[2].GetProperty("verificationStatus").GetString());
    }
}
