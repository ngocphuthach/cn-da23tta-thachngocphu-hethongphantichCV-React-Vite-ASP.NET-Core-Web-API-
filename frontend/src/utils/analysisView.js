export function normalizeAnalysisDisplay(analysis) {
  const result = analysis?.result || {}
  const ranking = Array.isArray(result.backendRanking) ? result.backendRanking : []
  const hasBackendRanking = ranking.length > 0
  const rankingByCode = new Map(ranking.map((job) => [job.jobPositionCode, job]))
  const isBackendRecommendations = result.recommendationsSource === 'backend'

  const rawJobs = Array.isArray(result.careerRecommendations) ? result.careerRecommendations : []
  let jobs
  if (!hasBackendRanking) {
    jobs = rawJobs
  } else if (isBackendRecommendations) {
    jobs = rawJobs.map((job) => {
      const backendEntry = rankingByCode.get(job.jobPositionCode)
      return backendEntry
        ? { ...job, fitScore: backendEntry.backendFitScore }
        : job
    })
  } else {
    const rankIndexByCode = new Map(ranking.map((entry, idx) => [entry.jobPositionCode, idx]))
    jobs = [...rawJobs]
      .sort((a, b) => {
        const idxA = rankIndexByCode.has(a.jobPositionCode) ? rankIndexByCode.get(a.jobPositionCode) : Number.MAX_SAFE_INTEGER
        const idxB = rankIndexByCode.has(b.jobPositionCode) ? rankIndexByCode.get(b.jobPositionCode) : Number.MAX_SAFE_INTEGER
        return idxA - idxB
      })
      .map((job) => {
        const backendEntry = rankingByCode.get(job.jobPositionCode)
        return backendEntry
          ? { ...job, fitScore: backendEntry.backendFitScore }
          : { ...job, fitScore: null }
      })
  }

  const radarJobs = ranking
    .filter((job) => job.backendFitScore !== null && job.backendFitScore !== undefined && Number.isFinite(Number(job.backendFitScore)))
    .slice(0, 5)
    .map((job) => ({ ...job, backendFitScore: Number(job.backendFitScore) }))

  const topPositionCode = result.scoreBreakdown?.topPositionCode
  const topJob =
    (topPositionCode ? rankingByCode.get(topPositionCode) : null) ||
    ranking.find((job) => job.backendFitScore !== null && job.backendFitScore !== undefined && Number.isFinite(Number(job.backendFitScore))) ||
    ranking[0] ||
    null

  let missingSkills
  if (!hasBackendRanking || isBackendRecommendations) {
    missingSkills = jobs.flatMap((job) =>
      Array.isArray(job.missingSkills)
        ? job.missingSkills.map((skill) => ({ ...skill, jobName: job.jobPositionName }))
        : []
    )
  } else {
    const backendMissing = ranking.slice(0, 3).flatMap((job) =>
      Array.isArray(job.missingRequiredSkills)
        ? job.missingRequiredSkills.map((skill) => ({
            ...skill,
            jobName: job.jobPositionName,
            reason: `Chưa thấy nội dung trình bày rõ về ${skill.name} trong CV (kỹ năng bắt buộc, mức độ ${skill.importance}/5).`,
          }))
        : []
    )
    missingSkills = backendMissing.length > 0
      ? backendMissing
      : jobs.flatMap((job) =>
          Array.isArray(job.missingSkills)
            ? job.missingSkills.map((skill) => ({ ...skill, jobName: job.jobPositionName }))
            : []
        )
  }

  const skills = Array.isArray(result.detectedSkills) ? result.detectedSkills : []
  const improvements = Array.isArray(result.cvImprovements) ? result.cvImprovements : []
  const hasValidOverallScore =
    analysis?.overallScore !== null &&
    analysis?.overallScore !== undefined &&
    Number.isFinite(Number(analysis.overallScore))
  const overallScoreNum = hasValidOverallScore ? Number(analysis.overallScore) : null

  return {
    result,
    ranking,
    hasBackendRanking,
    jobs,
    radarJobs,
    skills,
    missingSkills,
    improvements,
    topJob,
    hasValidOverallScore,
    overallScoreNum,
  }
}
