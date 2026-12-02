namespace CvAdvisor.Api.Models.Entities;

public sealed class CareerRoadmap
{
    public Guid RoadmapId { get; set; } = Guid.NewGuid();

    public Guid UserId { get; set; }

    public int TargetJobPositionId { get; set; }

    public long CatalogVersion { get; set; }

    public Guid? SourceAnalysisId { get; set; }

    public string ItemsJson { get; set; } = "[]";

    public DateTime CreatedAt { get; set; }

    public DateTime UpdatedAt { get; set; }

    public User User { get; set; } = null!;

    public JobPosition TargetJobPosition { get; set; } = null!;

    public CvAnalysis? SourceAnalysis { get; set; }
}
