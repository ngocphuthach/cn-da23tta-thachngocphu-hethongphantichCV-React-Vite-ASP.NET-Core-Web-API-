using CvAdvisor.Api.Data;
using Microsoft.AspNetCore.Http;

namespace CvAdvisor.Api.Services;

public static class DatabaseReadinessCheck
{
    public static async Task<bool> IsDatabaseReadyAsync(
        CvCareerDbContext dbContext,
        TimeSpan? timeout = null,
        CancellationToken cancellationToken = default)
    {
        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeoutCts.CancelAfter(timeout ?? TimeSpan.FromSeconds(3));
        try
        {
            return await dbContext.Database.CanConnectAsync(timeoutCts.Token);
        }
        catch
        {
            return false;
        }
    }

    public static async Task<IResult> ExecuteEndpointAsync(
        CvCareerDbContext dbContext,
        TimeSpan? timeout = null,
        CancellationToken cancellationToken = default)
    {
        var ready = await IsDatabaseReadyAsync(dbContext, timeout, cancellationToken);
        return ready
            ? Results.Ok(new { status = "ready" })
            : Results.Json(new { status = "not_ready" }, statusCode: StatusCodes.Status503ServiceUnavailable);
    }
}
