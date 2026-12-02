/**
 * Build the set of verified skill codes from an analysis result.
 * @param {object | null | undefined} result
 * @returns {Set<string>}
 */
export const verifiedCodes = (result) =>
  new Set(
    (result?.detectedSkills || [])
      .filter(
        (skill) =>
          skill.evidenceVerified === true &&
          !['Unverified', 'NotFound'].includes(skill.verificationStatus),
      )
      .map((skill) => skill.skillCode),
  )

/**
 * Compute sorted skill gap rows for a target job position against an analysis result,
 * collapsing AlternativeSkillGroups (OR-groups) when 2+ members appear in the job.
 * @param {object | null | undefined} job
 * @param {object | null | undefined} result
 * @param {Array<object>} [alternativeGroups]
 */
export function skillGap(job, result, alternativeGroups = []) {
  const verified = verifiedCodes(result)
  const detected = new Map((result?.detectedSkills || []).map((skill) => [skill.skillCode, skill]))
  const skills = job?.skills || []
  const byCode = new Map(skills.map((skill) => [skill.code, skill]))
  const consumed = new Set()
  const rows = []

  for (const group of alternativeGroups || []) {
    const memberCodes = [
      ...new Set(
        (group?.skillCodes || [])
          .map((code) => String(code || '').trim())
          .filter((code) => byCode.has(code) && !consumed.has(code)),
      ),
    ]
    if (memberCodes.length < 2) continue

    const members = memberCodes.map((code) => byCode.get(code))
    members.forEach((skill) => consumed.add(skill.code))

    const representative = [...members].sort(
      (a, b) =>
        Number(b.isRequired) - Number(a.isRequired) ||
        b.importance - a.importance ||
        a.name.localeCompare(b.name, 'vi'),
    )[0]

    const verifiedMember = members.find((skill) => verified.has(skill.code))
    const detectedMember = verifiedMember || members.find((skill) => detected.has(skill.code))

    rows.push({
      code: verifiedMember?.code || `alt:${group.code}`,
      name: group.name || representative.name,
      importance: representative.importance,
      isRequired: representative.isRequired,
      alternativeNames: members.map((skill) => skill.name),
      state: verifiedMember ? 'Verified' : detectedMember ? 'Unverified' : 'NotFound',
      evidenceType: detectedMember ? detected.get(detectedMember.code)?.evidenceType || null : null,
    })
  }

  for (const skill of skills) {
    if (consumed.has(skill.code)) continue
    rows.push({
      ...skill,
      state: verified.has(skill.code)
        ? 'Verified'
        : detected.has(skill.code)
          ? 'Unverified'
          : 'NotFound',
      evidenceType: detected.get(skill.code)?.evidenceType || null,
    })
  }

  return rows.sort(
    (a, b) =>
      Number(b.isRequired) - Number(a.isRequired) ||
      b.importance - a.importance ||
      a.name.localeCompare(b.name, 'vi'),
  )
}

/**
 * Compute weighted skill coverage percentage (0..100) from gap rows.
 * Required skills have weight 1.0 * importance; preferred skills have weight 0.5 * importance.
 * @param {Array<object>} rows
 * @returns {number | null}
 */
export function coverage(rows) {
  const total = rows.reduce((sum, skill) => sum + skill.importance * (skill.isRequired ? 1 : 0.5), 0)
  const matched = rows
    .filter((skill) => skill.state === 'Verified')
    .reduce((sum, skill) => sum + skill.importance * (skill.isRequired ? 1 : 0.5), 0)

  return total ? Math.round((matched / total) * 10000) / 100 : null
}

/**
 * Compare two completed CV analysis records and explain score compatibility.
 * @param {object | null | undefined} a
 * @param {object | null | undefined} b
 */
export function compareAnalyses(a, b) {
  if (!a || !b || a.analysisId === b.analysisId || a.status !== 'Completed' || b.status !== 'Completed') {
    return null
  }

  const x = a.result || {}
  const y = b.result || {}
  const algorithmOf = (record) => record.algorithmVersion || record.scoringAlgorithm || null
  const algA = algorithmOf(x)
  const algB = algorithmOf(y)
  const catA = x.catalogVersion ?? null
  const catB = y.catalogVersion ?? null
  const pipeA = x.extractionPipelineVersion ?? null
  const pipeB = y.extractionPipelineVersion ?? null

  const reasons = []
  if (!algA || !algB || algA !== algB) {
    reasons.push(`khác phiên bản thuật toán (${algA || 'chưa rõ'} vs ${algB || 'chưa rõ'})`)
  }
  if (catA == null || catB == null || catA !== catB) {
    reasons.push(`khác phiên bản danh mục (${catA ?? 'chưa rõ'} vs ${catB ?? 'chưa rõ'})`)
  }
  if (pipeA !== pipeB) {
    reasons.push(`khác pipeline trích xuất (${pipeA || 'mặc định'} vs ${pipeB || 'mặc định'})`)
  }

  const compatible = reasons.length === 0
  const va = verifiedCodes(x)
  const vb = verifiedCodes(y)
  const hasNumericScores = Number.isFinite(a.overallScore) && Number.isFinite(b.overallScore)

  return {
    compatible,
    reason: compatible ? '' : `Không tính chênh lệch điểm trực tiếp vì ${reasons.join(', ')}.`,
    delta: compatible && hasNumericScores ? Math.round((b.overallScore - a.overallScore) * 100) / 100 : null,
    added: [...vb].filter((code) => !va.has(code)),
    removed: [...va].filter((code) => !vb.has(code)),
    retained: [...vb].filter((code) => va.has(code)),
  }
}

function buildSkillGuidance(skill, stageType) {
  if (skill.state === 'Unverified') {
    return {
      goal: `Bổ sung bằng chứng xác thực cho ${skill.name} (CV đã nhắc tới nhưng chưa đủ ngữ cảnh).`,
      exercise: `Viết 1–2 gạch đầu dòng theo mẫu Hành động + Công cụ + Kết quả nêu rõ bạn đã dùng ${skill.name} trong dự án hoặc môn học nào.`,
    }
  }

  if (stageType === 'foundation') {
    return {
      goal: `Nắm vững khái niệm cốt lõi và áp dụng ${skill.name} vào bài toán thực tế.`,
      exercise: `Thực hiện một module hoặc mini-project nhỏ sử dụng ${skill.name}, viết README mô tả cách chạy và kiểm thử.`,
    }
  }

  if (stageType === 'practice') {
    return {
      goal: `Củng cố kỹ năng thực hành ${skill.name} theo yêu cầu công việc.`,
      exercise: `Luyện tập 1 bài toán tích hợp ${skill.name} vào dự án hiện có và ghi lại kết quả đo được vào CV.`,
    }
  }

  return {
    goal: `Mở rộng lợi thế cạnh tranh với kỹ năng ưu tiên ${skill.name}.`,
    exercise: `Tìm hiểu best practice của ${skill.name} và thử áp dụng một tính năng phụ trợ vào dự án cá nhân.`,
  }
}

/**
 * Group missing/unverified skills into ordered learning roadmap stages:
 * Foundation -> Practice -> Advanced, each skill enriched with practical goal and exercise.
 * @param {Array<object>} rows
 */
export function roadmap(rows) {
  const missing = rows.filter((skill) => skill.state !== 'Verified')
  const enrich = (skills, stageType) =>
    skills.map((skill) => ({
      ...skill,
      ...buildSkillGuidance(skill, stageType),
    }))

  return [
    {
      title: '01 · Nền tảng (Foundation)',
      description: 'Ưu tiên các kỹ năng bắt buộc có trọng số cao (4–5/5): nắm chắc nguyên lý và tạo bằng chứng dự án.',
      skills: enrich(
        missing.filter((skill) => skill.isRequired && skill.importance >= 4),
        'foundation',
      ),
    },
    {
      title: '02 · Thực hành (Practice)',
      description: 'Củng cố các kỹ năng bắt buộc mức vừa (1–3/5) thông qua bài tập thực hành có thể giải thích được.',
      skills: enrich(
        missing.filter((skill) => skill.isRequired && skill.importance < 4),
        'practice',
      ),
    },
    {
      title: '03 · Mở rộng (Advanced)',
      description: 'Bổ sung kỹ năng ưu tiên (không bắt buộc) để tăng mức độ phù hợp với định hướng công việc.',
      skills: enrich(
        missing.filter((skill) => !skill.isRequired),
        'advanced',
      ),
    },
  ].filter((stage) => stage.skills.length > 0)
}
