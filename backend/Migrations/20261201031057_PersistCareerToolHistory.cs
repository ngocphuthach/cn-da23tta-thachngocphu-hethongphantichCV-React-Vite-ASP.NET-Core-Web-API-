using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CvAdvisor.Api.Migrations
{
    /// <inheritdoc />
    public partial class PersistCareerToolHistory : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "CareerRoadmaps",
                columns: table => new
                {
                    RoadmapId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TargetJobPositionId = table.Column<int>(type: "int", nullable: false),
                    CatalogVersion = table.Column<long>(type: "bigint", nullable: false),
                    SourceAnalysisId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ItemsJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false, defaultValueSql: "SYSUTCDATETIME()"),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CareerRoadmaps", x => x.RoadmapId);
                    table.CheckConstraint("CK_CareerRoadmaps_ItemsJson_IsJson", "ISJSON([ItemsJson]) = 1");
                    table.ForeignKey(
                        name: "FK_CareerRoadmaps_CVAnalyses_SourceAnalysisId",
                        column: x => x.SourceAnalysisId,
                        principalTable: "CVAnalyses",
                        principalColumn: "AnalysisId");
                    table.ForeignKey(
                        name: "FK_CareerRoadmaps_JobPositions_TargetJobPositionId",
                        column: x => x.TargetJobPositionId,
                        principalTable: "JobPositions",
                        principalColumn: "JobPositionId");
                    table.ForeignKey(
                        name: "FK_CareerRoadmaps_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "UserId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "CvQualityAssessments",
                columns: table => new
                {
                    AssessmentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CvId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RubricVersion = table.Column<string>(type: "varchar(80)", unicode: false, maxLength: 80, nullable: false),
                    ResultJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false, defaultValueSql: "SYSUTCDATETIME()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CvQualityAssessments", x => x.AssessmentId);
                    table.CheckConstraint("CK_CvQualityAssessments_ResultJson_IsJson", "ISJSON([ResultJson]) = 1");
                    table.ForeignKey(
                        name: "FK_CvQualityAssessments_CVs_CvId",
                        column: x => x.CvId,
                        principalTable: "CVs",
                        principalColumn: "CvId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_CareerRoadmaps_SourceAnalysisId",
                table: "CareerRoadmaps",
                column: "SourceAnalysisId");

            migrationBuilder.CreateIndex(
                name: "IX_CareerRoadmaps_TargetJobPositionId",
                table: "CareerRoadmaps",
                column: "TargetJobPositionId");

            migrationBuilder.CreateIndex(
                name: "UX_CareerRoadmaps_UserId_TargetJobPositionId",
                table: "CareerRoadmaps",
                columns: new[] { "UserId", "TargetJobPositionId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_CvQualityAssessments_CvId_CreatedAt",
                table: "CvQualityAssessments",
                columns: new[] { "CvId", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CareerRoadmaps");

            migrationBuilder.DropTable(
                name: "CvQualityAssessments");
        }
    }
}
