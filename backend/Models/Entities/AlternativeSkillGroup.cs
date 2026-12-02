namespace CvAdvisor.Api.Models.Entities;

public sealed class AlternativeSkillGroup
{
    public int GroupId { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public bool IsActive { get; set; } = true;
    public ICollection<AlternativeSkillGroupMember> Members { get; set; } = new List<AlternativeSkillGroupMember>();
}
