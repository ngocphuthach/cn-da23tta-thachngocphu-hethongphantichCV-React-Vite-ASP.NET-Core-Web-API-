using System.Security.Claims;
using CvAdvisor.Api.Data;
using CvAdvisor.Api.Models.Cvs;
using CvAdvisor.Api.Models.Entities;
using CvAdvisor.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CvAdvisor.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/cv-analyses")]
public sealed class CvAnalysesController(
    CvCareerDbContext dbContext,
    CvAnalysisService analysisService,
    CareerReportPdfGenerator pdfGenerator) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<PagedCvAnalysisResponse>> ListMine(
        int page = 1,
        int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        if (!TryGetUserId(out var userId))
        {
            return Unauthorized();
        }

        page = Math.Clamp(page, 1, 1_000_000);
        pageSize = Math.Clamp(pageSize, 1, 100);
        await analysisService.MarkExpiredPendingForUserAsync(userId, null, cancellationToken);

        var query = dbContext.CVAnalyses.AsNoTracking()
            .Where(analysis => analysis.Cv.UserId == userId);
        var totalCount = await query.CountAsync(cancellationToken);
        var rows = await query
            .OrderByDescending(analysis => analysis.CreatedAt)
            .ThenBy(analysis => analysis.AnalysisId)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(analysis => new
            {
                analysis.AnalysisId,
                analysis.CvId,
                CvTitle = analysis.Cv.Title,
                analysis.CreatedAt,
                analysis.Status,
                analysis.OverallScore,
                analysis.ResultJson,
            })
            .ToListAsync(cancellationToken);
        var items = rows.Select(row => CvAnalysisDtoMapper.ToListDto(
            row.AnalysisId,
            row.CvId,
            row.CreatedAt,
            row.Status,
            row.OverallScore,
            row.ResultJson,
            row.CvTitle)).ToArray();

        return Ok(new PagedCvAnalysisResponse(page, pageSize, totalCount, items));
    }

    [HttpGet("{analysisId:guid}")]
    public async Task<ActionResult<CvAnalysisDetailDto>> GetDetail(
        Guid analysisId,
        CancellationToken cancellationToken)
    {
        if (!TryGetUserId(out var userId))
        {
            return Unauthorized();
        }

        var cvId = await dbContext.CVAnalyses.AsNoTracking()
            .Where(analysis => analysis.AnalysisId == analysisId && analysis.Cv.UserId == userId)
            .Select(analysis => (Guid?)analysis.CvId)
            .SingleOrDefaultAsync(cancellationToken);
        if (cvId is null)
        {
            return NotFound();
        }

        await analysisService.MarkExpiredPendingForUserAsync(userId, cvId, cancellationToken);
        var analysis = await dbContext.CVAnalyses.AsNoTracking()
            .SingleOrDefaultAsync(
                item => item.AnalysisId == analysisId && item.Cv.UserId == userId,
                cancellationToken);

        return analysis is null ? NotFound() : Ok(CvAnalysisDtoMapper.ToDetailDto(analysis));
    }

    [HttpGet("{analysisId:guid}/pdf")]
    [Microsoft.AspNetCore.Mvc.Produces("application/pdf")]
    public async Task<IActionResult> DownloadPdf(
        Guid analysisId,
        CancellationToken cancellationToken)
    {
        if (!TryGetUserId(out var userId)) return Unauthorized();

        var analysis = await dbContext.CVAnalyses
            .Include(item => item.Cv)
            .AsNoTracking()
            .SingleOrDefaultAsync(
                item => item.AnalysisId == analysisId
                    && item.Cv.UserId == userId,
                cancellationToken);
        if (analysis is null) return NotFound();
        if (analysis.Status != CvAnalysisStatus.Completed)
            return Conflict(new { message = "Chỉ có thể tải PDF sau khi phân tích hoàn tất." });

        decimal? qualityScore = null;
        var quality = await dbContext.CvQualityAssessments.AsNoTracking()
            .Where(item => item.CvId == analysis.CvId)
            .OrderByDescending(item => item.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);
        if (quality is not null)
        {
            try
            {
                using var qualityJson = System.Text.Json.JsonDocument.Parse(quality.ResultJson);
                if (qualityJson.RootElement.TryGetProperty("score", out var scoreNode)
                    && scoreNode.TryGetDecimal(out var parsed))
                    qualityScore = parsed;
            }
            catch (System.Text.Json.JsonException) { }
        }

        var roadmap = await dbContext.CareerRoadmaps.AsNoTracking()
            .Where(item => item.UserId == userId && item.SourceAnalysisId == analysisId)
            .OrderByDescending(item => item.UpdatedAt)
            .FirstOrDefaultAsync(cancellationToken);
        IReadOnlyList<CareerRoadmapPdfItem>? roadmapItems = null;
        if (roadmap is not null)
        {
            try
            {
                var items = System.Text.Json.JsonSerializer.Deserialize<IReadOnlyList<CareerRoadmapItem>>(
                    roadmap.ItemsJson);
                roadmapItems = items?.Select(item =>
                    new CareerRoadmapPdfItem(item.SkillCode, item.Stage, item.Completed)).ToArray();
            }
            catch (System.Text.Json.JsonException) { }
        }

        var pdf = pdfGenerator.Generate(analysis, analysis.Cv, qualityScore, roadmapItems);
        var safeTitle = SanitizeFileName(analysis.Cv.Title);
        var fileName = $"{safeTitle}-career-report.pdf";
        Response.Headers.CacheControl = "no-store";
        return File(pdf, "application/pdf", fileName);
    }

    private static string SanitizeFileName(string value)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var cleaned = new string(value.Select(character =>
            char.IsControl(character) || invalid.Contains(character) ? '-' : character).ToArray());
        cleaned = string.Join("-", cleaned.Split('-', StringSplitOptions.RemoveEmptyEntries))
            .Trim();
        if (string.IsNullOrWhiteSpace(cleaned)) cleaned = "career-report";
        return cleaned.Length <= 80 ? cleaned : cleaned[..80];
    }

    private bool TryGetUserId(out Guid userId) =>
        Guid.TryParse(User.FindFirstValue("sub"), out userId);
}
