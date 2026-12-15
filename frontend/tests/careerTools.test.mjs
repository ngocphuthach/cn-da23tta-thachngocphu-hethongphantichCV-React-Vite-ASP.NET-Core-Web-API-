import test from 'node:test'
import assert from 'node:assert/strict'
import {
  skillGap,
  coverage,
  compareAnalyses,
  roadmap,
} from '../src/utils/careerTools.mjs'

const job = {
  skills: [
    { code: 'a', name: 'A', importance: 5, isRequired: true },
    { code: 'b', name: 'B', importance: 3, isRequired: true },
    { code: 'c', name: 'C', importance: 4, isRequired: false },
  ],
}

const result = {
  algorithmVersion: 'weighted-skills-v2',
  catalogVersion: 1,
  detectedSkills: [
    { skillCode: 'a', evidenceVerified: true, verificationStatus: 'Verified', evidenceType: 'Mentioned' },
    { skillCode: 'b', evidenceVerified: false, verificationStatus: 'Unverified' },
  ],
}

test('required and optional weights, only verified', () => {
  const rows = skillGap(job, result)
  assert.equal(coverage(rows), 50)
  assert.equal(rows[1].state, 'Unverified')
  assert.equal(rows[2].state, 'NotFound')
})

test('empty denominator is null', () => {
  assert.equal(coverage([]), null)
})

test('roadmap prioritizes foundation, practice, advanced and includes guidance', () => {
  const extendedJob = {
    skills: [
      { code: 'req-high', name: 'C#', importance: 5, isRequired: true },
      { code: 'req-mid', name: 'Git', importance: 3, isRequired: true },
      { code: 'opt', name: 'Docker', importance: 4, isRequired: false },
      { code: 'done', name: 'SQL', importance: 5, isRequired: true },
    ],
  }
  const partialResult = {
    algorithmVersion: 'weighted-skills-v2',
    catalogVersion: 1,
    detectedSkills: [
      { skillCode: 'done', evidenceVerified: true, verificationStatus: 'Verified', evidenceType: 'Project' },
      { skillCode: 'req-mid', evidenceVerified: false, verificationStatus: 'Unverified' },
    ],
  }

  const stages = roadmap(skillGap(extendedJob, partialResult))
  assert.equal(stages.length, 3)
  assert.match(stages[0].title, /Nền tảng/)
  assert.match(stages[1].title, /Thực hành/)
  assert.match(stages[2].title, /Mở rộng/)
  assert.deepEqual(
    stages.flatMap((stage) => stage.skills.map((skill) => skill.code)),
    ['req-high', 'req-mid', 'opt'],
  )
  for (const stage of stages) {
    assert.ok(stage.goal && stage.knowledge && stage.duration && stage.difficulty)
    assert.ok(stage.miniProject && stage.capstone && stage.outcome)
    assert.ok(stage.resources.length > 0)
    for (const skill of stage.skills) {
      assert.ok(skill.goal && skill.goal.length > 10)
      assert.ok(skill.exercise && skill.exercise.length > 10)
    }
  }
})

test('different catalog cannot compare score delta and provides reason', () => {
  const a = { analysisId: '1', status: 'Completed', overallScore: 50, result }
  const b = { analysisId: '2', status: 'Completed', overallScore: 60, result: { ...result, catalogVersion: 2 } }
  const cmp = compareAnalyses(a, b)
  assert.equal(cmp.compatible, false)
  assert.equal(cmp.delta, null)
  assert.match(cmp.reason, /danh mục/i)
})

test('different algorithm cannot compare score delta and provides reason', () => {
  const a = { analysisId: '1', status: 'Completed', overallScore: 50, result }
  const b = { analysisId: '2', status: 'Completed', overallScore: 65, result: { ...result, algorithmVersion: 'v1' } }
  const cmp = compareAnalyses(a, b)
  assert.equal(cmp.compatible, false)
  assert.equal(cmp.delta, null)
  assert.match(cmp.reason, /thuật toán/i)
})

test('same catalog and algorithm can compare', () => {
  const a = { analysisId: '1', status: 'Completed', overallScore: 50, result }
  const b = { analysisId: '2', status: 'Completed', overallScore: 60, result }
  const cmp = compareAnalyses(a, b)
  assert.equal(cmp.compatible, true)
  assert.equal(cmp.delta, 10)
})

test('compatible comparison preserves decreasing and unchanged score differences', () => {
  const a = { analysisId: '1', status: 'Completed', overallScore: 67.5, result }
  const lower = { analysisId: '2', status: 'Completed', overallScore: 50, result }
  const unchanged = { analysisId: '3', status: 'Completed', overallScore: 67.5, result }
  assert.equal(compareAnalyses(a, lower).delta, -17.5)
  assert.equal(compareAnalyses(a, unchanged).delta, 0)
})

test('alternative skill groups collapse 2+ job skills cleanly without double-counting', () => {
  const altJob = {
    skills: [
      { code: 'react', name: 'React', importance: 4, isRequired: true },
      { code: 'vue', name: 'Vue.js', importance: 4, isRequired: true },
      { code: 'sql-server', name: 'SQL Server', importance: 4, isRequired: true },
    ],
  }
  const altResult = {
    algorithmVersion: 'weighted-skills-v3',
    catalogVersion: 5,
    detectedSkills: [
      { skillCode: 'react', evidenceVerified: true, verificationStatus: 'Verified', evidenceType: 'Applied' },
    ],
  }
  const groups = [
    { code: 'fe-fw', name: 'Frontend Framework', skillCodes: ['react', 'vue', 'angular'] },
    { code: 'overlap', name: 'Overlapping Group', skillCodes: ['vue', 'sql-server'] },
  ]
  const rows = skillGap(altJob, altResult, groups)
  assert.equal(rows.length, 2)
  assert.equal(coverage(rows), 50)
  const feRow = rows.find((item) => item.name === 'Frontend Framework')
  assert.equal(feRow.state, 'Verified')
  assert.deepEqual(feRow.alternativeCodes, ['react', 'vue'])
  assert.equal(feRow.alternativeGroupCode, 'fe-fw')
  assert.equal(roadmap(rows, altJob).flatMap((stage) => stage.skills).some((skill) => skill.alternativeGroupCode === 'fe-fw'), false)
  const sqlRow = rows.find((item) => item.code === 'sql-server')
  assert.equal(sqlRow.state, 'NotFound')
})
