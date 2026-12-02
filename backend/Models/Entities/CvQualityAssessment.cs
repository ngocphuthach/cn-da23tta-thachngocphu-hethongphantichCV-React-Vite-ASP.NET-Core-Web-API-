namespace CvAdvisor.Api.Models.Entities;

public sealed class CvQualityAssessment
{
    public Guid AssessmentId { get; set; } = Guid.NewGuid();

    public Guid CvId { get; set; }

    public string RubricVersion { get; set; } = string.Empty;

    public string ResultJson { get; set; } = string.Empty;

    public DateTime CreatedAt { get; set; }

    public Cv Cv { get; set; } = null!;
}
