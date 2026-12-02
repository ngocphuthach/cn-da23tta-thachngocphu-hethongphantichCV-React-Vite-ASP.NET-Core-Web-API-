using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using CvAdvisor.Api.Data;
using CvAdvisor.Api.Models.Cvs;
using CvAdvisor.Api.Models.Entities;
using CvAdvisor.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CvAdvisor.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/career-tools")]
public sealed class CareerToolsController(CvCareerDbContext db, CareerCatalogSnapshotReader catalogReader,
    CvFileStorage storage, CvUploadValidator validator, AiServiceClient ai) : ControllerBase
{
    [HttpGet("catalog")]
    public async Task<IActionResult> Catalog(CancellationToken ct)
    {
        // One snapshot supplies version and mapping consistently; no user or admin data.
        var snapshot = await catalogReader.ReadActiveAsync(ct);
        return Ok(snapshot);
    }

    [HttpPost("quality/{cvId:guid}")]
    [EnableRateLimiting("ManualCvByUser")]
    public async Task<IActionResult> Quality(Guid cvId, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue("sub"), out var userId)) return Unauthorized();
        Response.Headers.CacheControl = "no-store";
        var cv = await db.CVs.AsNoTracking().SingleOrDefaultAsync(x => x.CvId == cvId && x.UserId == userId, ct);
        if (cv is null) return NotFound();
        try
        {
            AiServiceResponse response;
            if (cv.SourceType == CvSourceType.Manual)
            {
                var content = ManualCvContent.Deserialize(cv.ContentText);
                if (content is null) return BadRequest(new { message = "CV không có nội dung hợp lệ." });
                response = await ai.QualityTextAsync(content, ct);
            }
            else
            {
                if (string.IsNullOrWhiteSpace(cv.FileStorageKey) || string.IsNullOrWhiteSpace(cv.FileExtension))
                    return BadRequest(new { message = "Không tìm thấy file CV." });
                var path = storage.GetFullPath(cv.FileStorageKey);
                await using var stream = System.IO.File.OpenRead(path);
                if (stream.Length <= 0 || stream.Length > CvUploadValidator.MaxFileBytes)
                    return BadRequest(new { message = "File CV không hợp lệ." });
                using var buffer = new MemoryStream();
                await stream.CopyToAsync(buffer, ct);
                var bytes = buffer.ToArray();
                var extension = validator.ValidateAndGetExtension("cv" + cv.FileExtension, bytes);
                using var input = new MemoryStream(bytes, writable: false);
                response = await ai.QualityFileAsync(input, extension, ct);
            }
            if (Encoding.UTF8.GetByteCount(response.Json) > 256 * 1024)
                return StatusCode(502, new { message = "Kết quả đánh giá vượt quá giới hạn cho phép." });

            var result = JsonNode.Parse(response.Json) as JsonObject;
            if (result is null)
                return StatusCode(502, new { message = "Kết quả đánh giá không hợp lệ." });

            if (result["version"] is not JsonValue versionNode
                || !versionNode.TryGetValue<string>(out var rubricVersion)
                || string.IsNullOrWhiteSpace(rubricVersion)
                || rubricVersion.Length > 80)
                return StatusCode(502, new { message = "Phiên bản rubric không hợp lệ." });

            var assessment = new CvQualityAssessment
            {
                CvId = cvId,
                RubricVersion = rubricVersion,
                ResultJson = result.ToJsonString(),
                CreatedAt = DateTime.UtcNow,
            };
            db.CvQualityAssessments.Add(assessment);
            await db.SaveChangesAsync(ct);

            result["assessmentId"] = assessment.AssessmentId;
            result["createdAt"] = assessment.CreatedAt;
            return Ok(result);
        }
        catch (Exception ex) when (ex is InvalidCvUploadException or IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            return BadRequest(new { message = ex is InvalidCvUploadException ? "File CV không hợp lệ." : "Không đọc được file CV." });
        }
        catch (AiServiceUnavailableException ex)
        {
            return StatusCode(ex.HttpStatusCode == 400 ? 400 : 503, new { message = ex.HttpStatusCode == 400
                ? "Không trích xuất được văn bản CV. Hãy kiểm tra chất lượng trang scan hoặc thử tải PDF có lớp văn bản."
                : "Dịch vụ đánh giá nội dung tạm thời không khả dụng." });
        }
        catch (JsonException) { return StatusCode(502, new { message = "Kết quả đánh giá không hợp lệ." }); }
    }

    [HttpGet("quality/{cvId:guid}/history")]
    public async Task<IActionResult> QualityHistory(Guid cvId, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue("sub"), out var userId)) return Unauthorized();
        var ownsCv = await db.CVs.AsNoTracking().AnyAsync(
            item => item.CvId == cvId && item.UserId == userId, ct);
        if (!ownsCv) return NotFound();

        var history = await db.CvQualityAssessments.AsNoTracking()
            .Where(item => item.CvId == cvId)
            .OrderByDescending(item => item.CreatedAt)
            .Take(20)
            .Select(item => new
            {
                item.AssessmentId,
                item.RubricVersion,
                item.CreatedAt,
                item.ResultJson,
            })
            .ToListAsync(ct);
        return Ok(history.Select(item => new
        {
            assessmentId = item.AssessmentId,
            rubricVersion = item.RubricVersion,
            createdAt = item.CreatedAt,
            result = JsonSerializer.Deserialize<JsonElement>(item.ResultJson),
        }));
    }

    [HttpGet("roadmaps/{jobPositionCode}")]
    public async Task<IActionResult> GetRoadmap(string jobPositionCode, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue("sub"), out var userId)) return Unauthorized();

        var position = await db.JobPositions.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Code == jobPositionCode && item.IsActive, ct);
        if (position is null) return NotFound();
        var version = await GetCatalogVersionAsync(ct);
        var roadmap = await db.CareerRoadmaps.AsNoTracking()
            .SingleOrDefaultAsync(item => item.UserId == userId
                && item.TargetJobPositionId == position.JobPositionId, ct);
        if (roadmap is null)
            return Ok(new CareerRoadmapResponse(position.Code, version, null, []));

        return Ok(new CareerRoadmapResponse(
            position.Code,
            roadmap.CatalogVersion,
            roadmap.SourceAnalysisId,
            JsonSerializer.Deserialize<IReadOnlyList<CareerRoadmapItem>>(roadmap.ItemsJson) ?? []));
    }

    [HttpPut("roadmaps/{jobPositionCode}")]
    public async Task<IActionResult> SaveRoadmap(
        string jobPositionCode,
        [FromBody] SaveCareerRoadmapRequest request,
        CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue("sub"), out var userId)) return Unauthorized();
        if (request.Items is null || request.Items.Count > 100)
            return BadRequest(new { message = "Lộ trình phải có tối đa 100 kỹ năng." });

        var position = await db.JobPositions.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Code == jobPositionCode && item.IsActive, ct);
        if (position is null) return NotFound();

        var currentVersion = await GetCatalogVersionAsync(ct);
        if (request.CatalogVersion != currentVersion)
            return Conflict(new { message = "Danh mục nghề đã thay đổi. Hãy tải lại lộ trình.", catalogVersion = currentVersion });

        var validCodes = await db.JobPositionSkills.AsNoTracking()
            .Where(item => item.JobPositionId == position.JobPositionId && item.Skill.IsActive)
            .Select(item => item.Skill.Code)
            .ToHashSetAsync(ct);
        if (request.Items.Any(item =>
                item is null
                || string.IsNullOrWhiteSpace(item.SkillCode)
                || !validCodes.Contains(item.SkillCode)
                || item.Stage is not ("foundation" or "practice" or "extension"))
            || request.Items.Select(item => item.SkillCode).Distinct(StringComparer.Ordinal).Count() != request.Items.Count)
            return BadRequest(new { message = "Lộ trình chứa kỹ năng trùng lặp hoặc không thuộc nghề đã chọn." });

        if (request.SourceAnalysisId.HasValue)
        {
            var ownsAnalysis = await db.CVAnalyses.AsNoTracking().AnyAsync(item =>
                item.AnalysisId == request.SourceAnalysisId.Value && item.Cv.UserId == userId, ct);
            if (!ownsAnalysis) return NotFound();
        }

        var now = DateTime.UtcNow;
        var existing = await db.CareerRoadmaps.SingleOrDefaultAsync(item =>
            item.UserId == userId && item.TargetJobPositionId == position.JobPositionId, ct);
        if (existing is null)
        {
            existing = new CareerRoadmap
            {
                UserId = userId,
                TargetJobPositionId = position.JobPositionId,
                CreatedAt = now,
            };
            db.CareerRoadmaps.Add(existing);
        }

        existing.CatalogVersion = currentVersion;
        existing.SourceAnalysisId = request.SourceAnalysisId;
        existing.ItemsJson = JsonSerializer.Serialize(request.Items);
        existing.UpdatedAt = now;
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            return Conflict(new { message = "Lộ trình vừa được cập nhật ở phiên khác. Vui lòng thử lại." });
        }

        return Ok(new CareerRoadmapResponse(
            position.Code, existing.CatalogVersion, existing.SourceAnalysisId, request.Items));
    }

    [HttpDelete("roadmaps/{jobPositionCode}")]
    public async Task<IActionResult> DeleteRoadmap(string jobPositionCode, CancellationToken ct)
    {
        if (!Guid.TryParse(User.FindFirstValue("sub"), out var userId)) return Unauthorized();
        var positionId = await db.JobPositions.AsNoTracking()
            .Where(item => item.Code == jobPositionCode && item.IsActive)
            .Select(item => (int?)item.JobPositionId)
            .SingleOrDefaultAsync(ct);
        if (positionId is null) return NotFound();

        var roadmap = await db.CareerRoadmaps.SingleOrDefaultAsync(item =>
            item.UserId == userId && item.TargetJobPositionId == positionId.Value, ct);
        if (roadmap is null) return NoContent();
        db.CareerRoadmaps.Remove(roadmap);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    private Task<long> GetCatalogVersionAsync(CancellationToken ct) =>
        db.CatalogRevisions.AsNoTracking()
            .Where(item => item.RevisionId == 1)
            .Select(item => item.Version)
            .SingleAsync(ct);
}

public sealed record CareerRoadmapItem(string SkillCode, string Stage, bool Completed);

public sealed record CareerRoadmapResponse(
    string JobPositionCode,
    long CatalogVersion,
    Guid? SourceAnalysisId,
    IReadOnlyList<CareerRoadmapItem> Items);

public sealed record SaveCareerRoadmapRequest(
    long CatalogVersion,
    Guid? SourceAnalysisId,
    IReadOnlyList<CareerRoadmapItem> Items);
