namespace CvAdvisor.Api.Models.Entities;

public sealed class AlternativeSkillGroupMember
{
    public int GroupId { get; set; }
    public int SkillId { get; set; }
    public AlternativeSkillGroup Group { get; set; } = null!;
    public Skill Skill { get; set; } = null!;
}
