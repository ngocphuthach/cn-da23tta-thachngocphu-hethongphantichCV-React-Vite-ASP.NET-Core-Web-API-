using System.IO.Compression;
using System.Net;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using CvAdvisor.Api.Configuration;
using CvAdvisor.Api.Controllers;
using CvAdvisor.Api.Data;
using CvAdvisor.Api.Models.Cvs;
using CvAdvisor.Api.Models.Entities;
using CvAdvisor.Api.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace CvAdvisor.Api.Tests;

public sealed class Phase1DSystemRegressionTests
{
    private sealed class StubHostEnvironment : IWebHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "CvAdvisor.Api.Tests";
        public string WebRootPath { get; set; } = "";
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
        public string ContentRootPath { get; set; } = Path.GetTempPath();
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private static CareerCatalogSnapshot StandardCatalog() => new(
        CatalogVersion: 2026,
        Skills:
        [
            new CareerSkillSnapshot("aspnet-core", "ASP.NET Core"),
            new CareerSkillSnapshot("sql-server", "SQL Server"),
            new CareerSkillSnapshot("docker", "Docker"),
            new CareerSkillSnapshot("java", "Java"),
            new CareerSkillSnapshot("react", "React"),
        ],
        JobPositions:
        [
            new CareerJobPositionSnapshot(
                "backend-dotnet",
                "Backend .NET Developer",
                [
                    new CareerJobSkillSnapshot("aspnet-core", "ASP.NET Core", Importance: 5, IsRequired: true),
                    new CareerJobSkillSnapshot("sql-server", "SQL Server", Importance: 4, IsRequired: true),
                    new CareerJobSkillSnapshot("docker", "Docker", Importance: 2, IsRequired: false),
                ]),
            new CareerJobPositionSnapshot(
                "zero-weight-role",
                "Zero Weight Role",
                []),
        ]);

    private static string BuildCareerAiJson(params (string Code, string Name, bool Verified, string EvidenceType)[] skills)
    {
        return JsonSerializer.Serialize(new
        {
            schemaVersion = "1.0",
            summary = "Đánh giá tự động.",
            detectedSkills = skills.Select(s => new
            {
                skillCode = s.Code,
                name = s.Name,
                level = s.Verified ? "Intermediate" : "NotAssessed",
                evidence = s.Verified ? "Đã làm dự án thực tế" : "Bẫy hoặc chưa xác minh",
                evidenceVerified = s.Verified,
                verificationStatus = s.Verified ? "Verified" : "Unverified",
                evidenceType = s.EvidenceType,
            }),
            careerRecommendations = new[]
            {
                new
                {
                    jobPositionCode = "backend-dotnet",
                    jobPositionName = "Backend .NET Developer",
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

    private static string BuildJobMatchAiJson(
        (string Id, string Req, string Type, string Status, bool Verified)[] evals)
    {
        return JsonSerializer.Serialize(new
        {
            companyName = "Phase1D Tech",
            positionTitle = "Backend .NET Developer",
            summary = "Tổng hợp đánh giá.",
            criteria = evals.Select(e => new
            {
                criterionId = e.Id,
                requirement = e.Req,
                requirementType = e.Type,
                category = "Technical",
                jobDescriptionEvidence = e.Req,
            }),
            evaluations = evals.Select(e => new
            {
                criterionId = e.Id,
                requirement = e.Req,
                requirementType = e.Type,
                category = "Technical",
                jobDescriptionEvidence = e.Req,
                status = e.Status,
                evidence = e.Verified ? $"Áp dụng {e.Req} trong dự án" : "",
                evidenceVerified = e.Verified,
                reason = e.Verified ? "Đáp ứng." : "Chưa đáp ứng.",
            }),
            matchedRequirements = evals
                .Where(e => e.Status == "Matched" && e.Verified)
                .Select(e => new
                {
                    criterionId = e.Id,
                    requirement = e.Req,
                    requirementType = e.Type,
                    evidence = $"Áp dụng {e.Req} trong dự án",
                    evidenceVerified = true,
                    status = "Matched",
                    reason = "Đáp ứng.",
                }),
            missingRequirements = evals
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
                    reason = "Chưa đáp ứng.",
                }),
            recruiterAdvice = Array.Empty<string>(),
        });
    }

    [Fact]
    public void Task2_CareerScoring_WeightedV2_HandlesFullPartialTrapsDuplicatesAndZeroWeight()
    {
        var service = new CareerScoringService();
        var catalog = StandardCatalog();
        // Required: ASP.NET Core (5*1.0=5), SQL Server (4*1.0=4); Optional: Docker (2*0.5=1). Total = 10.

        // 1. All Verified + duplicate skillCode ignored -> 100
        var fullJson = BuildCareerAiJson(
            ("aspnet-core", "ASP.NET Core", true, "Applied"),
            ("aspnet-core", "ASP.NET Core", true, "Applied"),
            ("sql-server", "SQL Server", true, "Applied"),
            ("docker", "Docker", true, "Applied"));
        var (scoredFullJson, fullScore) = service.ValidateAndScore(fullJson, catalog);
        Assert.Equal(100m, fullScore);
        using (var doc = JsonDocument.Parse(scoredFullJson))
        {
            Assert.Equal("weighted-skills-v2", doc.RootElement.GetProperty("algorithmVersion").GetString());
            Assert.Equal(2026, doc.RootElement.GetProperty("catalogVersion").GetInt32());
            var top = doc.RootElement.GetProperty("backendRanking")[0];
            Assert.Equal("backend-dotnet", top.GetProperty("jobPositionCode").GetString());
            Assert.Equal(100m, top.GetProperty("backendFitScore").GetDecimal());
        }

        // 2. Only unverified / lookalike / negated skills -> 0 score for backend-dotnet, critical required gaps listed
        var trapJson = BuildCareerAiJson(
            ("java", "Java", false, "None"),
            ("react", "React", false, "None"),
            ("docker", "Docker", false, "None"));
        var (scoredTrapJson, trapScore) = service.ValidateAndScore(trapJson, catalog);
        Assert.Equal(0m, trapScore);
        using (var doc = JsonDocument.Parse(scoredTrapJson))
        {
            var top = doc.RootElement.GetProperty("backendRanking")[0];
            Assert.True(top.GetProperty("hasCriticalRequiredGap").GetBoolean());
            Assert.Equal(2, top.GetProperty("missingRequiredSkills").GetArrayLength());
            Assert.Equal(0m, top.GetProperty("requiredCoveragePercent").GetDecimal());
        }

        // 3. Catalog with only zero-weight position -> overallScore must be null
        var zeroCatalog = new CareerCatalogSnapshot(
            99,
            [new CareerSkillSnapshot("aspnet-core", "ASP.NET Core")],
            [new CareerJobPositionSnapshot("zero-role", "Zero Role", [])]);
        var zeroAiJson = BuildCareerAiJson(("aspnet-core", "ASP.NET Core", true, "Applied"));
        var (_, zeroScore) = service.ValidateAndScore(zeroAiJson, zeroCatalog);
        Assert.Null(zeroScore);
    }

    [Theory]
    [InlineData("Case A", "Matched", true, "Matched", true, "Matched", true, 100)]
    [InlineData("Case B", "NotMet", false, "Matched", true, "NotFound", false, 43)]
    [InlineData("Case C", "NotFound", false, "NotFound", false, "Matched", true, 14)]
    [InlineData("Case D", "NotFound", false, "NotFound", false, "NotFound", false, 0)]
    public void Task3_JobMatchScoring_ExactWeighted3To1_CasesABCD(
        string caseName,
        string s1, bool v1,
        string s2, bool v2,
        string s3, bool v3,
        int expectedScore)
    {
        var aiJson = BuildJobMatchAiJson(
        [
            ("CRIT-01", "Có ít nhất 2 năm kinh nghiệm ASP.NET Core", "Required", s1, v1),
            ("CRIT-02", "Biết sử dụng SQL Server", "Required", s2, v2),
            ("CRIT-03", "Biết sử dụng Docker", "Preferred", s3, v3),
        ]);

        var result = new JobMatchScoringService().ValidateAndScore(aiJson, "Phase1D Tech", "Backend .NET Developer");

        Assert.Equal((decimal)expectedScore, result.MatchScore);
        if (caseName == "Case C")
        {
            Assert.Contains("Chưa đáp ứng tiêu chí bắt buộc", result.Verdict);
        }
    }

    [Fact]
    public void Task7And8_FileStorageBlocksPathTraversal_AndValidatorBlocksXxeXml()
    {
        var root = Path.Combine(Path.GetTempPath(), $"cvadvisor-path-test-{Guid.NewGuid():N}");
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Storage:CvRoot"] = root,
        }).Build();
        var storage = new CvFileStorage(config, new StubHostEnvironment());

        Assert.Throws<InvalidOperationException>(() => storage.GetFullPath("../../etc/passwd"));
        Assert.Throws<InvalidOperationException>(() => storage.GetFullPath("..\\outside.pdf"));

        // DOCX containing DTD / XXE entity declaration must be rejected
        byte[] xxeDocxBytes;
        using (var ms = new MemoryStream())
        {
            using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            {
                var entry = zip.CreateEntry("word/document.xml");
                using var writer = new StreamWriter(entry.Open(), Encoding.UTF8);
                writer.Write("<!DOCTYPE foo [<!ENTITY xxe SYSTEM \"file:///etc/passwd\">]><document>&xxe;</document>");
            }
            xxeDocxBytes = ms.ToArray();
        }

        Assert.Throws<InvalidCvUploadException>(() =>
            new CvUploadValidator().ValidateAndGetExtension("xxe.docx", xxeDocxBytes));
    }

    private sealed class SequencedHttpHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> fn)
        : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => fn(request, cancellationToken);
    }

    [Fact]
    public async Task Task6_SqlServer_RealEngine_MigrationsFkTransactionsRecoveryAndLegacyHistory()
    {
        var connStr = Environment.GetEnvironmentVariable("CVADVISOR_SQL_TEST_CONN");
        if (string.IsNullOrWhiteSpace(connStr))
        {
            // Offline unit run: SQL Server connection is injected only during Task 6 SQL integration run.
            return;
        }

        if (!connStr.Contains("_Phase1D_Test", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Safety guard: Task 6 test only runs against an isolated *_Phase1D_Test database.");
        }

        var options = new DbContextOptionsBuilder<CvCareerDbContext>()
            .UseSqlServer(connStr)
            .Options;

        await using var db = new CvCareerDbContext(options);
        try
        {
            // Clean slate for the isolated test database (never touches CvAdvisorDb).
            await db.Database.EnsureDeletedAsync();
            await db.Database.MigrateAsync();

            var pending = (await db.Database.GetPendingMigrationsAsync()).ToArray();
            var applied = (await db.Database.GetAppliedMigrationsAsync()).ToArray();
            Assert.Empty(pending);
            Assert.True(applied.Length >= 5);

            // 1. Seeded active catalog read via repeatable-read transaction
            var catalogReader = new CareerCatalogSnapshotReader(db);
            var catalog = await catalogReader.ReadActiveAsync(CancellationToken.None);
            Assert.True(catalog.CatalogVersion >= 1);
            Assert.NotEmpty(catalog.Skills);
            Assert.NotEmpty(catalog.JobPositions);

            // 2. Foreign key enforcement (orphan CvAnalysis must throw DbUpdateException)
            db.CVAnalyses.Add(new CvAnalysis
            {
                AnalysisId = Guid.NewGuid(),
                CvId = Guid.NewGuid(),
                Status = CvAnalysisStatus.Pending,
                CreatedAt = DateTime.UtcNow,
            });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
            db.ChangeTracker.Clear();

            // 3. Transaction rollback verification
            await using (var tx = await db.Database.BeginTransactionAsync())
            {
                db.Users.Add(new User
                {
                    UserId = Guid.NewGuid(),
                    Email = "rollback@test.local",
                    FullName = "Rollback User",
                    PasswordHash = "hash",
                    Role = UserRoles.User,
                    IsActive = true,
                });
                await db.SaveChangesAsync();
                await tx.RollbackAsync();
            }
            db.ChangeTracker.Clear();
            Assert.False(await db.Users.AnyAsync(u => u.Email == "rollback@test.local"));

            // 4. Create isolated user & manual CV, test CreatePendingAsync + duplicate pending guard + Shutdown recovery + Completed
            var user = new User
            {
                UserId = Guid.NewGuid(),
                Email = "sqltest@phase1d.local",
                FullName = "SQL Test User",
                PasswordHash = "hash",
                Role = UserRoles.User,
                IsActive = true,
            };
            var cv = new Cv
            {
                CvId = Guid.NewGuid(),
                UserId = user.UserId,
                SourceType = CvSourceType.Manual,
                Title = "SQL Integration CV",
                ContentText = ManualCvContent.Serialize(new ManualCvContentDto(
                    "SQL Integration CV", "ĐH CNTT", "SQL Server, ASP.NET Core", "2 năm", "API", "Backend")),
            };
            db.Users.Add(user);
            db.CVs.Add(cv);
            await db.SaveChangesAsync();

            var topPosition = catalog.JobPositions.First(p => p.Skills.Count > 0);
            var firstSkill = topPosition.Skills[0];
            var careerAiPayload = JsonSerializer.Serialize(new
            {
                schemaVersion = "1.0",
                summary = "SQL Server test summary.",
                detectedSkills = new[]
                {
                    new
                    {
                        skillCode = firstSkill.Code,
                        name = firstSkill.Name,
                        level = "Intermediate",
                        evidence = "2 năm",
                        evidenceVerified = true,
                        verificationStatus = "Verified",
                        evidenceType = "Applied",
                    }
                },
                careerRecommendations = new[]
                {
                    new
                    {
                        jobPositionCode = topPosition.Code,
                        jobPositionName = topPosition.Name,
                        fitScore = 88,
                        strengths = new[] { firstSkill.Name },
                        missingSkills = Array.Empty<object>(),
                        nextSteps = Array.Empty<string>(),
                    }
                },
                cvImprovements = Array.Empty<object>(),
                otherSkills = Array.Empty<object>(),
            });

            using var workerCts = new CancellationTokenSource();
            var aiAttempt = 0;
            var httpClient = new HttpClient(new SequencedHttpHandler((_, ct) =>
            {
                aiAttempt++;
                if (aiAttempt == 1)
                {
                    workerCts.Cancel();
                    ct.ThrowIfCancellationRequested();
                }

                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(careerAiPayload, Encoding.UTF8, "application/json")
                });
            }))
            {
                BaseAddress = new Uri("http://ai-service.test/")
            };

            var aiClient = new AiServiceClient(
                httpClient,
                Options.Create(new AiServiceOptions
                {
                    BaseUrl = "http://ai-service.test/",
                    InternalApiKey = "phase1d-sql-test-key",
                    TimeoutSeconds = 30,
                }));
            var storageConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:CvRoot"] = Path.Combine(Path.GetTempPath(), $"cvadvisor-sql-test-{Guid.NewGuid():N}"),
            }).Build();
            var storage = new CvFileStorage(storageConfig, new StubHostEnvironment());
            var analysisService = new CvAnalysisService(
                db, storage, aiClient, catalogReader, new CareerScoringService(), NullLogger<CvAnalysisService>.Instance);

            var pendingAnalysis = await analysisService.CreatePendingAsync(user.UserId, cv.CvId, CancellationToken.None);
            await Assert.ThrowsAsync<AnalysisAlreadyPendingException>(() =>
                analysisService.CreatePendingAsync(user.UserId, cv.CvId, CancellationToken.None));

            // Attempt 1 cancelled by shutdown -> ExecuteUpdateAsync on real SQL Server resets Processing -> Pending
            await analysisService.ProcessPendingAsync(pendingAnalysis.AnalysisId, workerCts.Token);
            db.ChangeTracker.Clear();
            var resetRow = await db.CVAnalyses.AsNoTracking().SingleAsync(a => a.AnalysisId == pendingAnalysis.AnalysisId);
            Assert.Equal(CvAnalysisStatus.Pending, resetRow.Status);

            // Attempt 2 recovery completes without creating duplicate analysis rows
            await analysisService.ProcessPendingAsync(pendingAnalysis.AnalysisId, CancellationToken.None);
            db.ChangeTracker.Clear();
            var completedRow = await db.CVAnalyses.AsNoTracking().SingleAsync(a => a.AnalysisId == pendingAnalysis.AnalysisId);
            Assert.Equal(CvAnalysisStatus.Completed, completedRow.Status);
            Assert.NotNull(completedRow.OverallScore);
            Assert.Equal(1, await db.CVAnalyses.CountAsync(a => a.CvId == cv.CvId));

            // 5. Legacy v1 ResultJson compatibility alongside v2 row
            var legacyV1 = new CvAnalysis
            {
                AnalysisId = Guid.NewGuid(),
                CvId = cv.CvId,
                Status = CvAnalysisStatus.Completed,
                OverallScore = 71.50m,
                CreatedAt = DateTime.UtcNow.AddDays(-5),
                CompletedAt = DateTime.UtcNow.AddDays(-5),
                ResultJson = JsonSerializer.Serialize(new
                {
                    schemaVersion = "1.0",
                    summary = "Legacy v1 analysis",
                    algorithmVersion = "weighted-required-skills-v1",
                    detectedSkills = Array.Empty<object>(),
                    careerRecommendations = Array.Empty<object>(),
                    cvImprovements = Array.Empty<object>(),
                    otherSkills = Array.Empty<object>(),
                }),
            };
            db.CVAnalyses.Add(legacyV1);
            await db.SaveChangesAsync();

            var analysesController = new CvAnalysesController(db, analysisService, new CareerReportPdfGenerator())
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext
                    {
                        User = new ClaimsPrincipal(new ClaimsIdentity(
                            [new Claim("sub", user.UserId.ToString()), new Claim("role", UserRoles.User)],
                            "Bearer")),
                    }
                }
            };
            var pagedOk = Assert.IsType<OkObjectResult>((await analysesController.ListMine(1, 20, CancellationToken.None)).Result);
            var pagedPayload = Assert.IsType<PagedCvAnalysisResponse>(pagedOk.Value);
            Assert.Equal(2, pagedPayload.TotalCount);

            // 6. Real SQL Server persistence for CvJobMatches API == DB parity & user isolation
            var matchHttpClient = new HttpClient(new SequencedHttpHandler((_, _) =>
                Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(BuildJobMatchAiJson(
                    [
                        ("CRIT-01", "ASP.NET Core", "Required", "Matched", true),
                        ("CRIT-02", "Docker", "Preferred", "NotFound", false),
                    ]), Encoding.UTF8, "application/json")
                })))
            {
                BaseAddress = new Uri("http://ai-service.test/")
            };
            var matchController = new CvsController(
                db,
                new CvUploadValidator(),
                storage,
                analysisService,
                new AnalysisWorkQueue(),
                new AiServiceClient(matchHttpClient, Options.Create(new AiServiceOptions
                {
                    BaseUrl = "http://ai-service.test/",
                    InternalApiKey = "phase1d-sql-test-key",
                    TimeoutSeconds = 30,
                })),
                new EmployerJobService(db),
                new JobMatchScoringService(),
                NullLogger<CvsController>.Instance)
            {
                ControllerContext = analysesController.ControllerContext,
            };

            var matchRes = Assert.IsType<ContentResult>(await matchController.MatchJob(
                cv.CvId, new CvsController.MatchJobRequest("SQL Co", "Dev", "ASP.NET Core"), CancellationToken.None));
            var dbMatch = await db.CvJobMatches.AsNoTracking().SingleAsync(m => m.CvId == cv.CvId);
            Assert.Equal(75m, dbMatch.MatchScore);
            Assert.Equal(matchRes.Content, dbMatch.ResultJson);
        }
        finally
        {
            await db.Database.EnsureDeletedAsync();
        }
    }
}
