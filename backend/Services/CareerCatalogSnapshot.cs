using System.Data;
using CvAdvisor.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace CvAdvisor.Api.Services;

public sealed record CareerCatalogSnapshot(
    long CatalogVersion,
    IReadOnlyList<CareerSkillSnapshot> Skills,
    IReadOnlyList<CareerJobPositionSnapshot> JobPositions,
    IReadOnlyList<AlternativeSkillGroupSnapshot>? AlternativeSkillGroups = null);

public sealed record CareerSkillSnapshot(string Code, string Name);

public sealed record CareerJobPositionSnapshot(
    string Code,
    string Name,
    IReadOnlyList<CareerJobSkillSnapshot> Skills,
    string? Description = null);

public sealed record CareerJobSkillSnapshot(string Code, string Name, byte Importance, bool IsRequired);

public sealed record AlternativeSkillGroupSnapshot(
    string Code,
    string Name,
    IReadOnlyList<string> SkillCodes);

public sealed class CareerCatalogSnapshotReader(CvCareerDbContext dbContext)
{
    public async Task<CareerCatalogSnapshot> ReadActiveAsync(CancellationToken cancellationToken)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(
            IsolationLevel.RepeatableRead, cancellationToken);
        var version = await dbContext.CatalogRevisions.AsNoTracking()
            .Where(item => item.RevisionId == 1).Select(item => item.Version)
            .SingleAsync(cancellationToken);
        var skills = await dbContext.Skills.AsNoTracking().Where(item => item.IsActive)
            .OrderBy(item => item.Code)
            .Select(item => new CareerSkillSnapshot(item.Code, item.Name))
            .ToListAsync(cancellationToken);
        var positionsRaw = await dbContext.JobPositions.AsNoTracking().Where(item => item.IsActive)
            .OrderBy(item => item.Code)
            .Select(position => new
            {
                position.Code,
                position.Name,
                position.Description,
                Skills = position.JobPositionSkills.Where(link => link.Skill.IsActive)
                    .OrderBy(link => link.Skill.Code)
                    .Select(link => new CareerJobSkillSnapshot(
                        link.Skill.Code, link.Skill.Name, link.Importance, link.IsRequired))
                    .ToList(),
            }).ToListAsync(cancellationToken);
        var positions = positionsRaw.Select(item => new CareerJobPositionSnapshot(
            item.Code, item.Name, item.Skills, item.Description)).ToArray();
        var alternativeGroups = await dbContext.AlternativeSkillGroups.AsNoTracking()
            .Where(item => item.IsActive)
            .OrderBy(item => item.Code)
            .Select(item => new AlternativeSkillGroupSnapshot(
                item.Code,
                item.Name,
                item.Members
                    .Where(member => member.Skill.IsActive)
                    .Select(member => member.Skill.Code)
                    .ToArray()))
            .ToListAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return new(version, skills, positions, alternativeGroups);
    }
}
