using CvAdvisor.Api.Models.Admin;
using CvAdvisor.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CvAdvisor.Api.Controllers;

[ApiController]
[Authorize(Roles = "Admin")]
[EnableRateLimiting("AdminByUser")]
[Route("api/admin/stats")]
public sealed class AdminDashboardController(AdminDashboardService dashboardService) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<AdminDashboardStatsDto>> Get([FromQuery] int? days, CancellationToken cancellationToken)
    {
        if (days is not (null or 7 or 30 or 90 or 365))
            return BadRequest(new { message = "Khoảng thời gian phải là 7, 30, 90 hoặc 365 ngày; bỏ trống để xem toàn bộ." });
        try
        {
            return Ok(await dashboardService.GetStatsAsync(days, cancellationToken));
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch
        {
            return StatusCode(503, new { message = "Không thể tải thống kê quản trị lúc này." });
        }
    }
}
