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
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace CvAdvisor.Api.Tests;

public sealed class CvsControllerMatchIntegrationTests
{
    private sealed class StubHttpMessageHandler(Func<HttpRequestMessage, HttpResponseMessage> handler) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(handler(request));
    }

    private sealed class FailingSaveInterceptor : SaveChangesInterceptor
    {
        public bool FailNextSave { get; set; }

        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (FailNextSave)
            {
                throw new DbUpdateException("Simulated SQL persistence error.");
            }

            return base.SavingChangesAsync(eventData, result, cancellationToken);
        }
    }

    private sealed class StubHostEnvironment : IWebHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "CvAdvisor.Api.Tests";
        public string WebRootPath { get; set; } = "";
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
        public string ContentRootPath { get; set; } = Path.GetTempPath();
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private static CvsController CreateController(
        CvCareerDbContext dbContext,
        Guid userId,
        Func<HttpRequestMessage, HttpResponseMessage> aiResponder)
    {
        var httpClient = new HttpClient(new StubHttpMessageHandler(aiResponder))
        {
            BaseAddress = new Uri("http://ai-service.test/")
        };
        var aiOptions = Options.Create(new AiServiceOptions
        {
            BaseUrl = "http://ai-service.test/",
            InternalApiKey = "test-internal-key",
            TimeoutSeconds = 30,
        });
        var aiClient = new AiServiceClient(httpClient, aiOptions);
        var storageConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Storage:CvRoot"] = Path.Combine(Path.GetTempPath(), "cvadvisor-tests"),
        }).Build();
        var storage = new CvFileStorage(storageConfig, new StubHostEnvironment());
        var catalogReader = new CareerCatalogSnapshotReader(dbContext);
        var careerScoring = new CareerScoringService();
        var analysisService = new CvAnalysisService(
            dbContext, storage, aiClient, catalogReader, careerScoring, NullLogger<CvAnalysisService>.Instance);
        var queue = new AnalysisWorkQueue();
        var employerJobService = new EmployerJobService(dbContext);
        var jobMatchScoring = new JobMatchScoringService();

        var controller = new CvsController(
            dbContext,
            new CvUploadValidator(),
            storage,
            analysisService,
            queue,
            aiClient,
            employerJobService,
            jobMatchScoring,
            NullLogger<CvsController>.Instance);

        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim("sub", userId.ToString()), new Claim("role", UserRoles.User)],
                    "Bearer"))
            }
        };
        return controller;
    }

    private static (CvCareerDbContext Db, FailingSaveInterceptor Interceptor) CreateInMemoryDb(string dbName)
    {
        var interceptor = new FailingSaveInterceptor();
        var options = new DbContextOptionsBuilder<CvCareerDbContext>()
            .UseInMemoryDatabase(dbName)
            .AddInterceptors(interceptor)
            .Options;
        return (new CvCareerDbContext(options), interceptor);
    }

    private static async Task<(Guid UserId, Guid CvId)> SeedManualCvAsync(CvCareerDbContext db)
    {
        var user = new User
        {
            UserId = Guid.NewGuid(),
            Email = "user@example.test",
            FullName = "Nguyễn Văn A",
            PasswordHash = "hash",
            Role = UserRoles.User,
            IsActive = true,
            RowVersion = new byte[8],
        };
        var content = ManualCvContent.Serialize(new ManualCvContentDto(
            "Backend CV",
            "Học vấn ĐH",
            "ASP.NET Core, SQL Server",
            "2 năm ASP.NET Core",
            "Web API",
            "Phát triển backend"));
        var cv = new Cv
        {
            CvId = Guid.NewGuid(),
            UserId = user.UserId,
            SourceType = CvSourceType.Manual,
            Title = "Backend CV",
            ContentText = content,
        };
        db.Users.Add(user);
        db.CVs.Add(cv);
        await db.SaveChangesAsync();
        return (user.UserId, cv.CvId);
    }

    private static string SampleAiServiceMatchResponse() => JsonSerializer.Serialize(new
    {
        companyName = "FPT Software",
        positionTitle = ".NET Developer",
        summary = "Phù hợp phần lớn yêu cầu.",
        criteria = new[]
        {
            new { criterionId = "CRIT-01", requirement = "ASP.NET Core", requirementType = "Required", category = "Technical", jobDescriptionEvidence = "ASP.NET Core" },
            new { criterionId = "CRIT-02", requirement = "Docker", requirementType = "Preferred", category = "Technical", jobDescriptionEvidence = "Docker" },
        },
        evaluations = new[]
        {
            new { criterionId = "CRIT-01", requirement = "ASP.NET Core", requirementType = "Required", category = "Technical", jobDescriptionEvidence = "ASP.NET Core", status = "Matched", evidence = "2 năm ASP.NET Core", evidenceVerified = true, reason = "Đạt." },
            new { criterionId = "CRIT-02", requirement = "Docker", requirementType = "Preferred", category = "Technical", jobDescriptionEvidence = "Docker", status = "NotFound", evidence = "", evidenceVerified = false, reason = "Chưa thấy trong CV." },
        },
        matchedRequirements = new[]
        {
            new { criterionId = "CRIT-01", requirement = "ASP.NET Core", requirementType = "Required", evidence = "2 năm ASP.NET Core", evidenceVerified = true, status = "Matched", reason = "Đạt." },
        },
        missingRequirements = new[]
        {
            new { criterionId = "CRIT-02", requirement = "Docker", requirementType = "Preferred", status = "NotFound", evidence = "", evidenceVerified = false, importance = 2, reason = "Chưa thấy trong CV." },
        },
        recruiterAdvice = new[] { "Bổ sung Docker." },
    });

    [Fact]
    public async Task MatchJob_PersistsExactBackendScoreAndJson_MatchingApiResponse()
    {
        var (db, _) = CreateInMemoryDb(nameof(MatchJob_PersistsExactBackendScoreAndJson_MatchingApiResponse));
        await using var _db = db;
        var (userId, cvId) = await SeedManualCvAsync(db);
        var controller = CreateController(db, userId, _ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(SampleAiServiceMatchResponse(), Encoding.UTF8, "application/json")
        });

        var actionResult = await controller.MatchJob(
            cvId,
            new CvsController.MatchJobRequest("FPT Software", ".NET Developer", "Yêu cầu ASP.NET Core, ưu tiên Docker."),
            CancellationToken.None);

        var contentResult = Assert.IsType<ContentResult>(actionResult);
        var saved = await db.CvJobMatches.SingleAsync();
        // Required (3) matched / Total (3 + 1 = 4) => 75
        Assert.Equal(75m, saved.MatchScore);
        Assert.Equal(saved.ResultJson, contentResult.Content);
        using var apiDoc = JsonDocument.Parse(contentResult.Content!);
        Assert.Equal(75m, apiDoc.RootElement.GetProperty("matchScore").GetDecimal());
        Assert.Equal("weighted-job-match-v1", apiDoc.RootElement.GetProperty("algorithmVersion").GetString());
    }

    [Fact]
    public async Task MatchJob_DoesNotReturn200Ok_WhenSaveChangesAsyncFails()
    {
        var (db, interceptor) = CreateInMemoryDb(nameof(MatchJob_DoesNotReturn200Ok_WhenSaveChangesAsyncFails));
        await using var _db = db;
        var (userId, cvId) = await SeedManualCvAsync(db);
        interceptor.FailNextSave = true;

        var controller = CreateController(db, userId, _ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(SampleAiServiceMatchResponse(), Encoding.UTF8, "application/json")
        });

        var actionResult = await controller.MatchJob(
            cvId,
            new CvsController.MatchJobRequest("FPT Software", ".NET Developer", "Yêu cầu ASP.NET Core"),
            CancellationToken.None);

        var objectResult = Assert.IsType<ObjectResult>(actionResult);
        Assert.Equal(StatusCodes.Status500InternalServerError, objectResult.StatusCode);
        Assert.DoesNotContain("Simulated SQL", JsonSerializer.Serialize(objectResult.Value));
    }

    [Fact]
    public async Task MatchJob_Returns404_WhenAccessingUnownedCv()
    {
        var (db, _) = CreateInMemoryDb(nameof(MatchJob_Returns404_WhenAccessingUnownedCv));
        await using var _db = db;
        var (_, cvId) = await SeedManualCvAsync(db);
        var otherUserId = Guid.NewGuid();
        var controller = CreateController(db, otherUserId, _ => new HttpResponseMessage(HttpStatusCode.OK));

        var actionResult = await controller.MatchJob(
            cvId,
            new CvsController.MatchJobRequest("FPT", "Dev", "Yêu cầu C#"),
            CancellationToken.None);

        Assert.IsType<NotFoundResult>(actionResult);
    }

    [Fact]
    public async Task MatchJob_Returns504_OnAiServiceTimeout()
    {
        var (db, _) = CreateInMemoryDb(nameof(MatchJob_Returns504_OnAiServiceTimeout));
        await using var _db = db;
        var (userId, cvId) = await SeedManualCvAsync(db);
        var controller = CreateController(db, userId, _ => throw new OperationCanceledException("Timeout"));

        var actionResult = await controller.MatchJob(
            cvId,
            new CvsController.MatchJobRequest("FPT", "Dev", "Yêu cầu C#"),
            CancellationToken.None);

        var objectResult = Assert.IsType<ObjectResult>(actionResult);
        Assert.Equal(StatusCodes.Status504GatewayTimeout, objectResult.StatusCode);
    }

    [Fact]
    public async Task ListJobMatches_PreservesHistoricalLegacyResultsWithoutRecalculation()
    {
        var (db, _) = CreateInMemoryDb(nameof(ListJobMatches_PreservesHistoricalLegacyResultsWithoutRecalculation));
        await using var _db = db;
        var (userId, cvId) = await SeedManualCvAsync(db);
        var legacyJson = JsonSerializer.Serialize(new
        {
            companyName = "Legacy Co",
            positionTitle = "Dev",
            matchScore = 82,
            verdict = "Rất phù hợp",
            summary = "Bản lưu cũ trước Phase 1B.",
            matchedRequirements = new[] { new { requirement = "C#", evidence = "C#", status = "Đạt yêu cầu" } },
            missingRequirements = Array.Empty<object>(),
            recruiterAdvice = Array.Empty<string>(),
        });
        db.CvJobMatches.Add(new CvJobMatch
        {
            CvId = cvId,
            CompanyName = "Legacy Co",
            PositionTitle = "Dev",
            MatchScore = 82m,
            Verdict = "Rất phù hợp",
            ResultJson = legacyJson,
        });
        await db.SaveChangesAsync();

        var controller = CreateController(db, userId, _ => new HttpResponseMessage(HttpStatusCode.OK));
        var result = await controller.ListJobMatches(CancellationToken.None);
        var okResult = Assert.IsType<OkObjectResult>(result.Result);
        var items = Assert.IsAssignableFrom<IReadOnlyList<CvsController.CvJobMatchHistoryDto>>(okResult.Value);
        Assert.Single(items);
        Assert.Equal(82m, items[0].MatchScore);
        Assert.Equal(legacyJson, items[0].ResultJson);
    }
}
