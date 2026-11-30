using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using CvAdvisor.Api.Configuration;
using CvAdvisor.Api.Controllers;
using CvAdvisor.Api.Data;
using CvAdvisor.Api.Models.Cvs;
using CvAdvisor.Api.Models.Entities;
using CvAdvisor.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace CvAdvisor.Api.Tests;

public sealed class Phase1CSecurityReliabilityTests
{
    private sealed class StubHttpMessageHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler) : HttpMessageHandler
    {
        public int CallCount { get; private set; }
        public List<HttpRequestMessage> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            CallCount++;
            Requests.Add(request);
            return handler(request, cancellationToken);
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

    private static (CvsController Controller, CvAnalysisService AnalysisService, StubHttpMessageHandler Handler) CreateHarness(
        CvCareerDbContext dbContext,
        Guid userId,
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> aiResponder)
    {
        var handler = new StubHttpMessageHandler(aiResponder);
        var httpClient = new HttpClient(handler)
        {
            BaseAddress = new Uri("http://ai-service.test/")
        };
        var aiOptions = Options.Create(new AiServiceOptions
        {
            BaseUrl = "http://ai-service.test/",
            InternalApiKey = "super-secret-internal-key-123",
            TimeoutSeconds = 30,
        });
        var aiClient = new AiServiceClient(httpClient, aiOptions);
        var storageConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Storage:CvRoot"] = Path.Combine(Path.GetTempPath(), "cvadvisor-phase1c-tests"),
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
            NullLogger<CvsController>.Instance)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    TraceIdentifier = "trace-phase1c-test",
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        [new Claim("sub", userId.ToString()), new Claim("role", UserRoles.User)],
                        "Bearer")),
                }
            }
        };

        return (controller, analysisService, handler);
    }

    private static CvCareerDbContext CreateInMemoryDb(string name)
    {
        var options = new DbContextOptionsBuilder<CvCareerDbContext>()
            .UseInMemoryDatabase(name)
            .Options;
        return new CvCareerDbContext(options);
    }

    private static async Task<(Guid UserId, Guid CvId)> SeedManualCvAsync(CvCareerDbContext db)
    {
        var user = new User
        {
            UserId = Guid.NewGuid(),
            Email = "cand@example.test",
            FullName = "Nguyễn Văn Test",
            PasswordHash = "hash",
            Role = UserRoles.User,
            IsActive = true,
            RowVersion = new byte[8],
        };
        var content = ManualCvContent.Serialize(new ManualCvContentDto(
            "Backend CV",
            "ĐH CNTT",
            "ASP.NET Core",
            "2 năm ASP.NET Core",
            "Web API",
            "Backend"));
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

    [Fact]
    public void JobMatchScoring_PreferredOnlyJd_ReturnsExplicitPreferredVerdictAndExplanation()
    {
        var aiJson = JsonSerializer.Serialize(new
        {
            companyName = "ACME",
            positionTitle = "Dev",
            summary = "Đạt tiêu chí ưu tiên.",
            criteria = new[]
            {
                new { criterionId = "CRIT-01", requirement = "Docker", requirementType = "Preferred", category = "Technical", jobDescriptionEvidence = "Ưu tiên Docker" },
                new { criterionId = "CRIT-02", requirement = "Redis", requirementType = "Preferred", category = "Technical", jobDescriptionEvidence = "Ưu tiên Redis" },
            },
            evaluations = new[]
            {
                new { criterionId = "CRIT-01", requirement = "Docker", requirementType = "Preferred", category = "Technical", jobDescriptionEvidence = "Ưu tiên Docker", status = "Matched", evidence = "Triển khai Docker", evidenceVerified = true, reason = "Đạt." },
                new { criterionId = "CRIT-02", requirement = "Redis", requirementType = "Preferred", category = "Technical", jobDescriptionEvidence = "Ưu tiên Redis", status = "Matched", evidence = "Dùng Redis cache", evidenceVerified = true, reason = "Đạt." },
            },
            matchedRequirements = new[]
            {
                new { criterionId = "CRIT-01", requirement = "Docker", requirementType = "Preferred", evidence = "Triển khai Docker", evidenceVerified = true, status = "Matched", reason = "Đạt." },
                new { criterionId = "CRIT-02", requirement = "Redis", requirementType = "Preferred", evidence = "Dùng Redis cache", evidenceVerified = true, status = "Matched", reason = "Đạt." },
            },
            missingRequirements = Array.Empty<object>(),
            recruiterAdvice = Array.Empty<string>(),
        });

        var scored = new JobMatchScoringService().ValidateAndScore(aiJson, "ACME", "Dev");

        Assert.Equal(100m, scored.MatchScore);
        Assert.Contains("không có tiêu chí bắt buộc", scored.Verdict);
        Assert.DoesNotContain("Đáp ứng đầy đủ tiêu chí bắt buộc", scored.Verdict);
        using var doc = JsonDocument.Parse(scored.Json);
        var explanation = doc.RootElement.GetProperty("scoreBreakdown").GetProperty("scoreExplanation").GetString();
        Assert.Contains("JD không nêu tiêu chí bắt buộc", explanation);
    }

    [Fact]
    public async Task AiServiceClient_Maps504TimeoutWithoutRetryLoop_AndSendsInternalAndCorrelationHeaders()
    {
        var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.GatewayTimeout)
            {
                Content = new StringContent("{\"detail\":\"Timeout\"}", Encoding.UTF8, "application/json")
            }));
        var client = new AiServiceClient(
            new HttpClient(handler) { BaseAddress = new Uri("http://ai-service.test/") },
            Options.Create(new AiServiceOptions
            {
                BaseUrl = "http://ai-service.test/",
                InternalApiKey = "secret-key-xyz",
                TimeoutSeconds = 30,
            }));

        var ex = await Assert.ThrowsAsync<AiServiceUnavailableException>(() =>
            client.MatchJobTextAsync("cv", "co", "pos", "req", CancellationToken.None));

        Assert.Equal(1, handler.CallCount);
        Assert.True(ex.IsTimeout);
        Assert.Equal(504, ex.HttpStatusCode);
        var sentReq = Assert.Single(handler.Requests);
        Assert.Equal("secret-key-xyz", Assert.Single(sentReq.Headers.GetValues("X-Internal-Key")));
        Assert.False(string.IsNullOrWhiteSpace(Assert.Single(sentReq.Headers.GetValues("X-Correlation-Id"))));
    }

    [Fact]
    public async Task CvsController_MatchJob_MapsTimeoutTo504_CancelTo499_AndEnforcesOwnership()
    {
        await using var db = CreateInMemoryDb(nameof(CvsController_MatchJob_MapsTimeoutTo504_CancelTo499_AndEnforcesOwnership));
        var (userId, cvId) = await SeedManualCvAsync(db);

        // 1. Upstream 504 -> Controller 504 with safe errorCode and traceId (no secret leaked)
        var (timeoutController, _, _) = CreateHarness(db, userId, (_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.GatewayTimeout)
            {
                Content = new StringContent("secret-internal-detail", Encoding.UTF8, "text/plain")
            }));
        var res504 = Assert.IsType<ObjectResult>(await timeoutController.MatchJob(
            cvId, new CvsController.MatchJobRequest("Co", "Dev", "ASP.NET Core"), CancellationToken.None));
        Assert.Equal(504, res504.StatusCode);
        var json504 = JsonSerializer.Serialize(res504.Value);
        Assert.Contains("AI_TIMEOUT", json504);
        Assert.Contains("trace-phase1c-test", json504);
        Assert.DoesNotContain("super-secret-internal-key-123", json504);

        // 2. Client disconnect CancellationToken -> Controller 499 REQUEST_CANCELLED
        using var cts = new CancellationTokenSource();
        var (cancelController, _, _) = CreateHarness(db, userId, (_, ct) =>
        {
            cts.Cancel();
            ct.ThrowIfCancellationRequested();
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
        });
        var res499 = Assert.IsType<ObjectResult>(await cancelController.MatchJob(
            cvId, new CvsController.MatchJobRequest("Co", "Dev", "ASP.NET Core"), cts.Token));
        Assert.Equal(499, res499.StatusCode);
        Assert.Contains("REQUEST_CANCELLED", JsonSerializer.Serialize(res499.Value));

        // 3. Another user cannot access this CV -> 404 NotFound
        var (otherUserController, _, otherHandler) = CreateHarness(db, Guid.NewGuid(), (_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));
        Assert.IsType<NotFoundResult>(await otherUserController.MatchJob(
            cvId, new CvsController.MatchJobRequest("Co", "Dev", "ASP.NET Core"), CancellationToken.None));
        Assert.Equal(0, otherHandler.CallCount);
    }

    [Fact]
    public void Upload_HasManualCvRateLimit_AndValidatorRejectsInvalidFilesAndSizeOver5Mb()
    {
        var uploadMethod = typeof(CvsController).GetMethod(nameof(CvsController.Upload));
        Assert.NotNull(uploadMethod);
        var rateLimitAttr = uploadMethod!.GetCustomAttribute<EnableRateLimitingAttribute>();
        Assert.NotNull(rateLimitAttr);
        Assert.Equal("ManualCvByUser", rateLimitAttr!.PolicyName);

        var validator = new CvUploadValidator();
        Assert.Equal(".pdf", validator.ValidateAndGetExtension("resume.pdf", "%PDF-1.4\nhello"u8.ToArray()));
        byte[] validDocxBytes;
        using (var ms = new MemoryStream())
        {
            using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            {
                var entry = zip.CreateEntry("word/document.xml");
                using var writer = new StreamWriter(entry.Open());
                writer.Write("<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"/>");
            }
            validDocxBytes = ms.ToArray();
        }
        Assert.Equal(".docx", validator.ValidateAndGetExtension("resume.docx", validDocxBytes));

        Assert.Throws<InvalidCvUploadException>(() =>
            validator.ValidateAndGetExtension("malware.exe", "MZ"u8.ToArray()));
        Assert.Throws<InvalidCvUploadException>(() =>
            validator.ValidateAndGetExtension("fake.pdf", "PK\x03\x04notpdf"u8.ToArray()));
        Assert.Throws<InvalidCvUploadException>(() =>
            validator.ValidateAndGetExtension("fake.docx", "%PDF-notdocx"u8.ToArray()));
        Assert.Throws<InvalidCvUploadException>(() =>
            validator.ValidateAndGetExtension("empty.pdf", Array.Empty<byte>()));
        Assert.Throws<InvalidCvUploadException>(() =>
            validator.ValidateAndGetExtension("huge.pdf", new byte[CvUploadValidator.MaxFileBytes + 1]));
    }

    [Fact]
    public void AdminControllers_EnforceAdminRoleAndRateLimiting()
    {
        var adminControllers = typeof(CvsController).Assembly
            .GetTypes()
            .Where(t => t.IsClass && !t.IsAbstract && t.Name.StartsWith("Admin", StringComparison.Ordinal) && t.Name.EndsWith("Controller", StringComparison.Ordinal))
            .ToArray();

        Assert.NotEmpty(adminControllers);
        foreach (var controllerType in adminControllers)
        {
            if (controllerType == typeof(AdminAuthController))
            {
                var loginMethod = controllerType.GetMethod(nameof(AdminAuthController.Login));
                Assert.NotNull(loginMethod);
                var loginLimit = loginMethod!.GetCustomAttribute<EnableRateLimitingAttribute>();
                Assert.Equal("AdminLoginByIp", loginLimit?.PolicyName);
                continue;
            }

            var authAttr = controllerType.GetCustomAttribute<AuthorizeAttribute>();
            Assert.NotNull(authAttr);
            Assert.Equal("Admin", authAttr!.Roles);

            var rateAttr = controllerType.GetCustomAttribute<EnableRateLimitingAttribute>();
            Assert.NotNull(rateAttr);
            Assert.Equal("AdminByUser", rateAttr!.PolicyName);
        }
    }

    [Fact]
    public async Task CvAnalysisService_MarkQueueFailureAndRecoverySafety_DoNotLeakInternalSecrets()
    {
        await using var db = CreateInMemoryDb(nameof(CvAnalysisService_MarkQueueFailureAndRecoverySafety_DoNotLeakInternalSecrets));
        var (userId, cvId) = await SeedManualCvAsync(db);
        var pending = new CvAnalysis
        {
            AnalysisId = Guid.NewGuid(),
            CvId = cvId,
            Status = CvAnalysisStatus.Pending,
            CreatedAt = DateTime.UtcNow,
        };
        db.CVAnalyses.Add(pending);
        await db.SaveChangesAsync();

        var (_, analysisService, _) = CreateHarness(db, userId, (_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));

        await analysisService.MarkQueueFailureAsync(pending.AnalysisId, "Hệ thống đang bận xử lý các yêu cầu phân tích.");

        var updated = await db.CVAnalyses.AsNoTracking().SingleAsync(x => x.AnalysisId == pending.AnalysisId);
        Assert.Equal(CvAnalysisStatus.Failed, updated.Status);
        Assert.NotNull(updated.ResultJson);
        Assert.Contains("failureReason", updated.ResultJson);
        Assert.DoesNotContain("Server=", updated.ResultJson);
        Assert.DoesNotContain("super-secret-internal-key-123", updated.ResultJson);
    }
}
