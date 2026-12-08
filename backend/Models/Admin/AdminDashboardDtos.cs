namespace CvAdvisor.Api.Models.Admin;

public sealed record AdminDashboardStatsDto(
    long TotalUsers,
    long TotalCvs,
    long CompletedAnalyses,
    long FailedAnalyses,
    long PendingAnalyses,
    long CatalogVersion,
    int ActiveJobPositionCount,
    int ActiveSkillCount,
    int ScannedCompletedAnalyses,
    IReadOnlyList<AdminTopJobDto> TopJobs,
    long TotalAnalyses,
    int AlternativeSkillGroupCount,
    IReadOnlyList<AdminSkillUsageDto> SkillUsage,
    IReadOnlyList<AdminMissingSkillDto> CommonMissingSkills,
    IReadOnlyList<AdminAnalysisTrendDto> AnalysisTrend,
    IReadOnlyList<AdminRecentAnalysisDto> RecentActivity);

public sealed record AdminTopJobDto(string JobPositionCode, string JobPositionName, int Count);
public sealed record AdminSkillUsageDto(string SkillCode, string SkillName, int Applied, int Mentioned, int OtherVerified, int Unverified);
public sealed record AdminMissingSkillDto(string SkillCode, string SkillName, int Count);
public sealed record AdminAnalysisTrendDto(string Date, int Completed, int Failed, int Pending);
public sealed record AdminRecentAnalysisDto(Guid AnalysisId, DateTime CreatedAt, string Status, decimal? OverallScore, string? FailureCode);
