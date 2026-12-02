using System.Text.Json;
using CvAdvisor.Api.Models.Entities;

namespace CvAdvisor.Api.Models.Cvs;

public sealed record CvAnalysisListDto(
    Guid AnalysisId,
    Guid CvId,
    DateTime CreatedAt,
    string Status,
    decimal? OverallScore,
    string? BestJobPositionCode,
    string? AlgorithmVersion = null,
    long? CatalogVersion = null,
    string? CvTitle = null);

public sealed record CvAnalysisDetailDto(
    Guid AnalysisId,
    Guid CvId,
    DateTime CreatedAt,
    DateTime? CompletedAt,
    string Status,
    decimal? OverallScore,
    JsonElement? Result,
    string? FailureReason);

public sealed record PagedCvAnalysisResponse(
    int Page,
    int PageSize,
    int TotalCount,
    IReadOnlyList<CvAnalysisListDto> Items);

public sealed record CvAnalysisStartedDto(
    Guid AnalysisId,
    string Status,
    string Message);

public sealed record CvSkillWeightDetail(
    string SkillCode,
    string Name,
    byte Importance,
    bool IsRequired,
    decimal Weight);

public sealed record CvAnalysisRankingEntry(
    string JobPositionCode,
    string JobPositionName,
    decimal? BackendFitScore,
    decimal? TotalWeight = null,
    decimal? MatchedWeight = null,
    decimal? RequiredTotalWeight = null,
    decimal? RequiredMatchedWeight = null,
    decimal? OptionalTotalWeight = null,
    decimal? OptionalMatchedWeight = null,
    decimal? RequiredCoveragePercent = null,
    bool HasCriticalRequiredGap = false,
    IReadOnlyList<CvSkillWeightDetail>? MatchedRequiredSkills = null,
    IReadOnlyList<CvSkillWeightDetail>? MissingRequiredSkills = null,
    IReadOnlyList<CvSkillWeightDetail>? MatchedOptionalSkills = null,
    string? ScoreExplanation = null);
