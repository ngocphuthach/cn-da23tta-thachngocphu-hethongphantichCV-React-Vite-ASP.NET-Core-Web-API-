using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CvAdvisor.Api.Migrations
{
    /// <inheritdoc />
    public partial class AlternativeSkillGroups : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "AlternativeSkillGroups",
                columns: table => new
                {
                    GroupId = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    Code = table.Column<string>(type: "varchar(60)", unicode: false, maxLength: 60, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: false),
                    Description = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    IsActive = table.Column<bool>(type: "bit", nullable: false, defaultValue: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AlternativeSkillGroups", x => x.GroupId);
                });

            migrationBuilder.CreateTable(
                name: "AlternativeSkillGroupMembers",
                columns: table => new
                {
                    GroupId = table.Column<int>(type: "int", nullable: false),
                    SkillId = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AlternativeSkillGroupMembers", x => new { x.GroupId, x.SkillId });
                    table.ForeignKey(
                        name: "FK_AlternativeSkillGroupMembers_AlternativeSkillGroups_GroupId",
                        column: x => x.GroupId,
                        principalTable: "AlternativeSkillGroups",
                        principalColumn: "GroupId",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_AlternativeSkillGroupMembers_Skills_SkillId",
                        column: x => x.SkillId,
                        principalTable: "Skills",
                        principalColumn: "SkillId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_AlternativeSkillGroupMembers_SkillId",
                table: "AlternativeSkillGroupMembers",
                column: "SkillId");

            migrationBuilder.CreateIndex(
                name: "UX_AlternativeSkillGroups_Code",
                table: "AlternativeSkillGroups",
                column: "Code",
                unique: true);

            migrationBuilder.Sql("""
IF NOT EXISTS (SELECT 1 FROM [AlternativeSkillGroups] WHERE [Code] = 'cloud-platform')
BEGIN
    INSERT INTO [AlternativeSkillGroups] ([Code], [Name], [Description], [IsActive])
    VALUES ('cloud-platform', N'Nền tảng đám mây thay thế', N'Nhận một điểm cho nhóm khi ứng viên có bằng chứng về ít nhất một nền tảng đám mây.', 1);
END;

IF NOT EXISTS (SELECT 1 FROM [AlternativeSkillGroups] WHERE [Code] = 'mobile-ui-framework')
BEGIN
    INSERT INTO [AlternativeSkillGroups] ([Code], [Name], [Description], [IsActive])
    VALUES ('mobile-ui-framework', N'Framework giao diện mobile thay thế', N'Nhận một điểm cho nhóm khi ứng viên có bằng chứng về ít nhất một framework mobile phù hợp.', 1);
END;

IF NOT EXISTS (SELECT 1 FROM [AlternativeSkillGroups] WHERE [Code] = 'frontend-framework')
BEGIN
    INSERT INTO [AlternativeSkillGroups] ([Code], [Name], [Description], [IsActive])
    VALUES ('frontend-framework', N'Framework frontend thay thế', N'Nhận một điểm cho nhóm khi ứng viên có bằng chứng về ít nhất một framework frontend.', 1);
END;

INSERT INTO [AlternativeSkillGroupMembers] ([GroupId], [SkillId])
SELECT g.[GroupId], s.[SkillId]
FROM [AlternativeSkillGroups] g
CROSS JOIN [Skills] s
WHERE g.[Code] = 'cloud-platform'
  AND s.[Code] IN ('aws', 'azure', 'gcp')
  AND NOT EXISTS (
      SELECT 1 FROM [AlternativeSkillGroupMembers] m
      WHERE m.[GroupId] = g.[GroupId] AND m.[SkillId] = s.[SkillId]);

INSERT INTO [AlternativeSkillGroupMembers] ([GroupId], [SkillId])
SELECT g.[GroupId], s.[SkillId]
FROM [AlternativeSkillGroups] g
CROSS JOIN [Skills] s
WHERE g.[Code] = 'mobile-ui-framework'
  AND s.[Code] IN ('flutter', 'react-native', 'dotnet-maui')
  AND NOT EXISTS (
      SELECT 1 FROM [AlternativeSkillGroupMembers] m
      WHERE m.[GroupId] = g.[GroupId] AND m.[SkillId] = s.[SkillId]);

INSERT INTO [AlternativeSkillGroupMembers] ([GroupId], [SkillId])
SELECT g.[GroupId], s.[SkillId]
FROM [AlternativeSkillGroups] g
CROSS JOIN [Skills] s
WHERE g.[Code] = 'frontend-framework'
  AND s.[Code] IN ('react', 'vue', 'angular')
  AND NOT EXISTS (
      SELECT 1 FROM [AlternativeSkillGroupMembers] m
      WHERE m.[GroupId] = g.[GroupId] AND m.[SkillId] = s.[SkillId]);

UPDATE [CatalogRevisions]
SET [Version] = [Version] + 1
WHERE [RevisionId] = 1;
""");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
DELETE FROM [AlternativeSkillGroupMembers];
DELETE FROM [AlternativeSkillGroups]
WHERE [Code] IN ('cloud-platform', 'mobile-ui-framework', 'frontend-framework');

UPDATE [CatalogRevisions]
SET [Version] = CASE WHEN [Version] > 1 THEN [Version] - 1 ELSE [Version] END
WHERE [RevisionId] = 1;
""");
            migrationBuilder.DropTable(
                name: "AlternativeSkillGroupMembers");

            migrationBuilder.DropTable(
                name: "AlternativeSkillGroups");
        }
    }
}
