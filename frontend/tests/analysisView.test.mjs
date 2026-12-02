import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeAnalysisDisplay } from '../src/utils/analysisView.js'

test('preserves Backend ranking order even when optional-only second role has higher raw score', () => {
  const analysis = {
    overallScore: 40,
    result: {
      recommendationsSource: 'backend',
      scoreBreakdown: { topPositionCode: 'backend-dotnet' },
      backendRanking: [
        { jobPositionCode: 'backend-dotnet', jobPositionName: 'Backend .NET', backendFitScore: 40 },
        { jobPositionCode: 'backend-java', jobPositionName: 'Backend Java', backendFitScore: 44.44 },
      ],
      careerRecommendations: [
        {
          jobPositionCode: 'backend-dotnet',
          jobPositionName: 'Backend .NET',
          fitScore: 40,
          missingSkills: [{ skillCode: 'aspnet-core', name: 'ASP.NET Core', importance: 5 }],
        },
        {
          jobPositionCode: 'backend-java',
          jobPositionName: 'Backend Java',
          fitScore: 44.44,
          missingSkills: [{ skillCode: 'java', name: 'Java', importance: 5 }],
        },
      ],
    },
  }

  const view = normalizeAnalysisDisplay(analysis)
  assert.equal(view.ranking[0].jobPositionCode, 'backend-dotnet')
  assert.equal(view.ranking[1].jobPositionCode, 'backend-java')
  assert.equal(view.topJob.jobPositionCode, 'backend-dotnet')
  assert.equal(view.topJob.backendFitScore, 40)
  assert.equal(view.overallScoreNum, 40)
  assert.equal(view.missingSkills[0].importance, 5)
})

test('legacy v2 historical record overrides conflicting AI fitScore with Backend score', () => {
  const analysis = {
    overallScore: 60,
    result: {
      backendRanking: [
        {
          jobPositionCode: 'backend-dotnet',
          jobPositionName: 'Backend .NET',
          backendFitScore: 60,
          missingRequiredSkills: [{ skillCode: 'sql-server', name: 'SQL Server', importance: 4 }],
        },
        {
          jobPositionCode: 'qa-engineer',
          jobPositionName: 'QA Engineer',
          backendFitScore: 25,
          missingRequiredSkills: [],
        },
      ],
      careerRecommendations: [
        { jobPositionCode: 'qa-engineer', jobPositionName: 'QA Engineer', fitScore: 95, missingSkills: [] },
        { jobPositionCode: 'backend-dotnet', jobPositionName: 'Backend .NET', fitScore: 42, missingSkills: [] },
      ],
    },
  }

  const view = normalizeAnalysisDisplay(analysis)
  assert.equal(view.jobs[0].jobPositionCode, 'backend-dotnet')
  assert.equal(view.jobs[0].fitScore, 60)
  assert.equal(view.jobs[1].jobPositionCode, 'qa-engineer')
  assert.equal(view.jobs[1].fitScore, 25)
  assert.equal(view.missingSkills[0].skillCode, 'sql-server')
})

test('legacy v1 record without backendRanking remains compatible', () => {
  const analysis = {
    overallScore: 72,
    result: {
      careerRecommendations: [
        {
          jobPositionCode: 'frontend',
          jobPositionName: 'Frontend Developer',
          fitScore: 72,
          missingSkills: [{ skillCode: 'typescript', name: 'TypeScript', importance: 4, reason: 'Legacy v1' }],
        },
      ],
    },
  }

  const view = normalizeAnalysisDisplay(analysis)
  assert.equal(view.hasBackendRanking, false)
  assert.equal(view.jobs[0].fitScore, 72)
  assert.equal(view.missingSkills[0].skillCode, 'typescript')
})
