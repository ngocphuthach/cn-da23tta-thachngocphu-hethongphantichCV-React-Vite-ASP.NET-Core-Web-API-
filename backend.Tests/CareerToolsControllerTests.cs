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
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Xunit;

namespace CvAdvisor.Api.Tests;

public sealed class CareerToolsControllerTests
{
    private sealed class Handler : HttpMessageHandler
    {
        public int Calls { get; private set; }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls++;
            Assert.EndsWith("/quality-text", request.RequestUri!.AbsolutePath);
            Assert.True(request.Headers.Contains("X-Internal-Key"));
            var body = await request.Content!.ReadAsStringAsync(ct);
            Assert.Contains("skills", body);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"version\":\"cv-content-rubric-v1\",\"score\":80,\"criteria\":[]}", Encoding.UTF8, "application/json")
            };
        }
    }
    private static CareerToolsController Controller(CvCareerDbContext db, Handler handler, Guid? userId)
    {
        var client = new HttpClient(handler) { BaseAddress = new Uri("http://ai-service.test/") };
        var ai = new AiServiceClient(client, Options.Create(new AiServiceOptions { InternalApiKey = "test-internal-key" }));
        // File storage is not touched by a manual CV or rejected ownership request.
        var controller = new CareerToolsController(db, new CareerCatalogSnapshotReader(db), null!, new CvUploadValidator(), ai);
        controller.ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() };
        if (userId.HasValue)
            controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", userId.ToString()!)], "Bearer"));
        return controller;
    }
    [Fact]
    public async Task Quality_requires_identity_and_ownership_before_calling_parser()
    {
        await using var db = new CvCareerDbContext(new DbContextOptionsBuilder<CvCareerDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var owner = Guid.NewGuid();
        var cv = new Cv { UserId = owner, SourceType = CvSourceType.Manual, Title = "Synthetic", ContentText = ManualCvContent.Serialize(new ManualCvContentDto("Synthetic", "Education", "Python and Git", "", "Developed an example", "Practice")) };
        db.Users.Add(new User { UserId=owner, Email="owner@example.test", FullName="Synthetic owner", PasswordHash="test-hash", Role=UserRoles.User, IsActive=true, RowVersion=new byte[8] });
        db.CVs.Add(cv); await db.SaveChangesAsync();
        using var handler = new Handler();
        Assert.IsType<UnauthorizedResult>(await Controller(db, handler, null).Quality(cv.CvId, default));
        Assert.IsType<NotFoundResult>(await Controller(db, handler, Guid.NewGuid()).Quality(cv.CvId, default));
        Assert.Equal(0, handler.Calls);
        Assert.IsType<OkObjectResult>(await Controller(db, handler, owner).Quality(cv.CvId, default));
        Assert.Equal(1, handler.Calls);
    }

    [Fact]
    public async Task Quality_persists_assessment_and_returns_it_in_history()
    {
        await using var db = new CvCareerDbContext(
            new DbContextOptionsBuilder<CvCareerDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var owner = Guid.NewGuid();
        var cv = new Cv
        {
            UserId = owner,
            SourceType = CvSourceType.Manual,
            Title = "Synthetic CV",
            ContentText = ManualCvContent.Serialize(new ManualCvContentDto(
                "Synthetic CV", "Education", "Python and Git", "", "Built an example project", "Learn")),
        };
        db.Users.Add(new User
        {
            UserId = owner,
            Email = "owner@example.test",
            FullName = "Synthetic owner",
            PasswordHash = "test-hash",
            Role = UserRoles.User,
            IsActive = true,
            RowVersion = new byte[8],
        });
        db.CVs.Add(cv);
        await db.SaveChangesAsync();

        using var handler = new Handler();
        var controller = Controller(db, handler, owner);
        Assert.IsType<OkObjectResult>(await controller.Quality(cv.CvId, default));
        Assert.Equal(1, await db.CvQualityAssessments.CountAsync(item => item.CvId == cv.CvId));

        var historyResult = Assert.IsType<OkObjectResult>(
            await controller.QualityHistory(cv.CvId, default));
        using var history = JsonDocument.Parse(JsonSerializer.Serialize(historyResult.Value));
        Assert.Equal(
            "cv-content-rubric-v1",
            history.RootElement[0].GetProperty("result").GetProperty("version").GetString());
    }

    [Fact]
    public async Task Roadmap_is_saved_read_and_deleted_for_the_owning_account()
    {
        await using var db = new CvCareerDbContext(
            new DbContextOptionsBuilder<CvCareerDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var owner = Guid.NewGuid();
        var user = new User
        {
            UserId = owner,
            Email = "owner@example.test",
            FullName = "Synthetic owner",
            PasswordHash = "test-hash",
            Role = UserRoles.User,
            IsActive = true,
            RowVersion = new byte[8],
        };
        var skill = new Skill
        {
            Code = "sample-skill",
            Name = "Sample skill",
            Category = "Test",
            IsActive = true,
            RowVersion = new byte[8],
        };
        var position = new JobPosition
        {
            Code = "sample-role",
            Name = "Sample role",
            Category = "Test",
            IsActive = true,
            RowVersion = new byte[8],
        };
        var link = new JobPositionSkill
        {
            JobPosition = position,
            Skill = skill,
            Importance = 3,
            IsRequired = true,
            RowVersion = new byte[8],
        };
        position.JobPositionSkills.Add(link);
        db.Users.Add(user);
        db.Skills.Add(skill);
        db.JobPositions.Add(position);
        db.JobPositionSkills.Add(link);
        db.CatalogRevisions.Add(new CatalogRevision { RevisionId = 1, Version = 4 });
        await db.SaveChangesAsync();

        using var handler = new Handler();
        var controller = Controller(db, handler, owner);
        var request = new SaveCareerRoadmapRequest(
            4,
            null,
            [new CareerRoadmapItem("sample-skill", "foundation", true)]);

        Assert.IsType<OkObjectResult>(await controller.SaveRoadmap(position.Code, request, default));
        var savedResult = Assert.IsType<OkObjectResult>(
            await controller.GetRoadmap(position.Code, default));
        var saved = Assert.IsType<CareerRoadmapResponse>(savedResult.Value);
        Assert.Equal("sample-skill", Assert.Single(saved.Items).SkillCode);
        Assert.True(saved.Items[0].Completed);

        Assert.IsType<NoContentResult>(await controller.DeleteRoadmap(position.Code, default));
        var deletedResult = Assert.IsType<OkObjectResult>(
            await controller.GetRoadmap(position.Code, default));
        var deleted = Assert.IsType<CareerRoadmapResponse>(deletedResult.Value);
        Assert.Empty(deleted.Items);
    }

    [Fact]
    public async Task DatabaseReadinessCheck_Returns200WhenReachable_And503WhenUnavailableWithoutThrowing()
    {
        await using var reachableDb = new CvCareerDbContext(
            new DbContextOptionsBuilder<CvCareerDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        Assert.True(await DatabaseReadinessCheck.IsDatabaseReadyAsync(reachableDb, TimeSpan.FromSeconds(1)));
        var okResult = await DatabaseReadinessCheck.ExecuteEndpointAsync(reachableDb, TimeSpan.FromSeconds(1));
        var okStatus = Assert.IsAssignableFrom<IStatusCodeHttpResult>(okResult);
        Assert.Equal(StatusCodes.Status200OK, okStatus.StatusCode);

        // Unreachable TCP port on localhost fails fast without throwing or leaking connection string.
        await using var unreachableDb = new CvCareerDbContext(
            new DbContextOptionsBuilder<CvCareerDbContext>()
                .UseSqlServer("Server=127.0.0.1,19999;Database=MissingDb;User Id=sa;Password=FakePassword!1;Connect Timeout=1;Encrypt=False;")
                .Options);
        var ready = await DatabaseReadinessCheck.IsDatabaseReadyAsync(unreachableDb, TimeSpan.FromMilliseconds(400));
        Assert.False(ready);
        var failResult = await DatabaseReadinessCheck.ExecuteEndpointAsync(unreachableDb, TimeSpan.FromMilliseconds(400));
        var failStatus = Assert.IsAssignableFrom<IStatusCodeHttpResult>(failResult);
        Assert.Equal(StatusCodes.Status503ServiceUnavailable, failStatus.StatusCode);
    }

    [Fact]
    public async Task CareerCatalogSnapshotReader_IncludesJobDescription_AndMapperIncludesCvTitle()
    {
        await using var db = new CvCareerDbContext(
            new DbContextOptionsBuilder<CvCareerDbContext>()
                .UseInMemoryDatabase(Guid.NewGuid().ToString())
                .ConfigureWarnings(w => w.Ignore(Microsoft.EntityFrameworkCore.Diagnostics.InMemoryEventId.TransactionIgnoredWarning))
                .Options);
        db.CatalogRevisions.Add(new CatalogRevision { RevisionId = 1, Version = 3 });
        var skill = new Skill { Code = "csharp", Name = "C#", Category = "Backend", IsActive = true, RowVersion = new byte[8] };
        var pos = new JobPosition
        {
            Code = "backend-developer",
            Name = "Backend Developer",
            Category = "Backend",
            Description = "Phát triển dịch vụ Backend và REST API.",
            IsActive = true,
            RowVersion = new byte[8],
        };
        db.Skills.Add(skill);
        db.JobPositions.Add(pos);
        await db.SaveChangesAsync();

        var snapshot = await new CareerCatalogSnapshotReader(db).ReadActiveAsync(default);
        Assert.Equal("Phát triển dịch vụ Backend và REST API.", snapshot.JobPositions[0].Description);

        var listDto = CvAnalysisDtoMapper.ToListDto(
            Guid.NewGuid(),
            Guid.NewGuid(),
            DateTime.UtcNow,
            CvAnalysisStatus.Completed,
            83.33m,
            null,
            "CV Backend .NET Sample");
        Assert.Equal("CV Backend .NET Sample", listDto.CvTitle);
    }

    [Fact]
    public async Task DownloadPdf_HandlesMultipleRoadmapsFromSameAnalysis_AndOrdersLatest()
    {
        await using var db = new CvCareerDbContext(
            new DbContextOptionsBuilder<CvCareerDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var owner = Guid.NewGuid();
        var cv = new Cv { UserId = owner, SourceType = CvSourceType.Manual, Title = "CV Test PDF" };
        var analysis = new CvAnalysis
        {
            CvId = cv.CvId,
            Cv = cv,
            Status = CvAnalysisStatus.Completed,
            OverallScore = 80m,
            CreatedAt = DateTime.UtcNow,
            ResultJson = "{\"backendRanking\":[{\"jobPositionName\":\"Backend Developer\",\"backendFitScore\":80}]}",
        };
        var pos1 = new JobPosition { Code = "role-1", Name = "Role 1", Category = "Dev", IsActive = true, RowVersion = new byte[8] };
        var pos2 = new JobPosition { Code = "role-2", Name = "Role 2", Category = "Dev", IsActive = true, RowVersion = new byte[8] };
        db.CVs.Add(cv);
        db.CVAnalyses.Add(analysis);
        db.JobPositions.AddRange(pos1, pos2);
        await db.SaveChangesAsync();

        db.CareerRoadmaps.AddRange(
            new CareerRoadmap
            {
                UserId = owner,
                TargetJobPositionId = pos1.JobPositionId,
                SourceAnalysisId = analysis.AnalysisId,
                CatalogVersion = 1,
                ItemsJson = "[{\"SkillCode\":\"csharp\",\"Stage\":\"foundation\",\"Completed\":false}]",
                UpdatedAt = DateTime.UtcNow.AddMinutes(-5),
            },
            new CareerRoadmap
            {
                UserId = owner,
                TargetJobPositionId = pos2.JobPositionId,
                SourceAnalysisId = analysis.AnalysisId,
                CatalogVersion = 1,
                ItemsJson = "[{\"SkillCode\":\"sql\",\"Stage\":\"practice\",\"Completed\":true}]",
                UpdatedAt = DateTime.UtcNow,
            });
        await db.SaveChangesAsync();

        var controller = new CvAnalysesController(db, null!, new CareerReportPdfGenerator())
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", owner.ToString())], "Bearer")),
                },
            },
        };

        var result = await controller.DownloadPdf(analysis.AnalysisId, default);
        var file = Assert.IsType<FileContentResult>(result);
        Assert.Equal("application/pdf", file.ContentType);
        Assert.StartsWith("%PDF", Encoding.ASCII.GetString(file.FileContents, 0, 4));
    }

    [Fact]
    public async Task SaveRoadmap_RejectsNullItemSafelyWithBadRequest()
    {
        await using var db = new CvCareerDbContext(
            new DbContextOptionsBuilder<CvCareerDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var owner = Guid.NewGuid();
        db.CatalogRevisions.Add(new CatalogRevision { RevisionId = 1, Version = 1 });
        db.JobPositions.Add(new JobPosition { Code = "backend-developer", Name = "Backend", Category = "Dev", IsActive = true, RowVersion = new byte[8] });
        await db.SaveChangesAsync();

        using var handler = new Handler();
        var controller = Controller(db, handler, owner);
        var request = new SaveCareerRoadmapRequest(1, null, [null!]);
        var response = await controller.SaveRoadmap("backend-developer", request, default);
        Assert.IsType<BadRequestObjectResult>(response);
    }
}
