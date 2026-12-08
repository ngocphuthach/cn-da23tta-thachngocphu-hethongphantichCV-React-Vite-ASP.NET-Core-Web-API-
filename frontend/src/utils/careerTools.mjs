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
      // Keep a real catalog skill code so the existing roadmap persistence API accepts it.
      code: verifiedMember?.code || detectedMember?.code || representative.code,
      name: group.name || representative.name,
      importance: representative.importance,
      isRequired: representative.isRequired,
      alternativeNames: members.map((skill) => skill.name),
      alternativeCodes: members.map((skill) => skill.code),
      alternativeGroupCode: group.code,
      alternativeGroupName: group.name || 'Nhóm kỹ năng tương đương',
      state: verifiedMember ? 'Verified' : detectedMember ? 'Unverified' : 'NotFound',
      evidenceType: detectedMember ? detected.get(detectedMember.code)?.evidenceType || null : null,
      evidence: detectedMember ? detected.get(detectedMember.code)?.evidence || '' : '',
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
      evidence: detected.get(skill.code)?.evidence || '',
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

const OFFICIAL_RESOURCES = {
  dotnet: { label: 'Microsoft Learn · .NET', url: 'https://learn.microsoft.com/dotnet/' },
  aspnet: { label: 'Microsoft Learn · ASP.NET Core', url: 'https://learn.microsoft.com/aspnet/core/' },
  efcore: { label: 'Microsoft Learn · EF Core', url: 'https://learn.microsoft.com/ef/core/' },
  sqlserver: { label: 'Microsoft Learn · SQL Server', url: 'https://learn.microsoft.com/sql/' },
  web: { label: 'MDN Web Docs', url: 'https://developer.mozilla.org/en-US/docs/Learn' },
  react: { label: 'React Learn', url: 'https://react.dev/learn' },
  typescript: { label: 'TypeScript Handbook', url: 'https://www.typescriptlang.org/docs/handbook/intro.html' },
  android: { label: 'Android Developers', url: 'https://developer.android.com/docs' },
  kotlin: { label: 'Kotlin Documentation', url: 'https://kotlinlang.org/docs/home.html' },
  swift: { label: 'The Swift Programming Language', url: 'https://docs.swift.org/swift-book/documentation/the-swift-programming-language/' },
  python: { label: 'Python Documentation', url: 'https://docs.python.org/3/' },
  pandas: { label: 'pandas User Guide', url: 'https://pandas.pydata.org/docs/user_guide/' },
  sklearn: { label: 'scikit-learn User Guide', url: 'https://scikit-learn.org/stable/user_guide.html' },
  powerbi: { label: 'Microsoft Learn · Power BI', url: 'https://learn.microsoft.com/power-bi/' },
  postgres: { label: 'PostgreSQL Documentation', url: 'https://www.postgresql.org/docs/' },
  docker: { label: 'Docker Documentation', url: 'https://docs.docker.com/' },
  actions: { label: 'GitHub Actions Documentation', url: 'https://docs.github.com/actions' },
  selenium: { label: 'Selenium Documentation', url: 'https://www.selenium.dev/documentation/' },
  git: { label: 'Git Documentation', url: 'https://git-scm.com/doc' },
}

const ROLE_TRACKS = {
  'backend-developer': { focus: 'API, nghiệp vụ phía máy chủ, dữ liệu và kiểm thử dịch vụ', resources: ['dotnet', 'aspnet', 'efcore', 'sqlserver'] },
  'frontend-developer': { focus: 'giao diện web, khả năng truy cập, trạng thái và tích hợp API', resources: ['web', 'react', 'typescript'] },
  'fullstack-developer': { focus: 'luồng hoàn chỉnh từ giao diện tới API và cơ sở dữ liệu', resources: ['web', 'react', 'aspnet', 'sqlserver'] },
  'mobile-developer': { focus: 'vòng đời ứng dụng, giao diện di động, lưu trữ và gọi dịch vụ', resources: ['android', 'kotlin', 'swift', 'dotnet'] },
  'data-analyst': { focus: 'chất lượng dữ liệu, truy vấn, phân tích và truyền đạt phát hiện', resources: ['python', 'pandas', 'powerbi', 'postgres'] },
  'data-engineer': { focus: 'nạp dữ liệu, pipeline, kho dữ liệu và vận hành ổn định', resources: ['python', 'pandas', 'postgres', 'docker'] },
  'qa-engineer': { focus: 'thiết kế kiểm thử, API, tự động hóa và quản lý lỗi', resources: ['web', 'selenium', 'actions', 'git'] },
  'devops-engineer': { focus: 'Linux, đóng gói, CI/CD, triển khai và quan sát hệ thống', resources: ['docker', 'actions', 'git'] },
  'ai-ml-engineer': { focus: 'chuẩn bị dữ liệu, mô hình, đánh giá và tái lập thí nghiệm', resources: ['python', 'pandas', 'sklearn', 'docker'] },
}

const SKILL_NOTES = {
  csharp: 'Kiểu dữ liệu, collection, xử lý lỗi, async/await và kiểm thử đơn vị.',
  'aspnet-core': 'Dependency injection, middleware, validation, authentication và cấu trúc API.',
  'rest-api': 'HTTP method/status, thiết kế resource, validation, phân trang và hợp đồng lỗi.',
  'sql-server': 'Mô hình quan hệ, khóa, index, transaction và truy vấn có kế hoạch.',
  'ef-core': 'Entity, relationship, LINQ, migration, transaction và concurrency.',
  javascript: 'Scope, module, promise, xử lý bất đồng bộ và thao tác DOM an toàn.',
  typescript: 'Kiểu đối tượng, union, generic, narrowing và kiểm tra kiểu trong dự án.',
  react: 'Component, props/state, form, effect, routing và tổ chức giao diện.',
  python: 'Kiểu dữ liệu, module, exception, môi trường ảo và viết kiểm thử.',
  pandas: 'Đọc dữ liệu, lọc, join, xử lý thiếu và kiểm tra chất lượng dữ liệu.',
  'machine-learning': 'Chia tập dữ liệu, baseline, leakage, metric và đánh giá tổng quát hóa.',
  'test-design': 'Phân tích yêu cầu, equivalence partition, boundary value và traceability.',
  'api-testing': 'Request/response, schema, auth, dữ liệu biên và assertion.',
  docker: 'Image, container, volume, network và cấu hình theo môi trường.',
  'ci-cd': 'Build có thể lặp lại, kiểm tra tự động, artifact và triển khai có kiểm soát.',
}

function buildSkillGuidance(skill, stageType) {
  if (skill.state === 'Unverified') {
    return {
      goal: `Bổ sung nội dung có thể đối chiếu cho ${skill.name}; kết quả hiện tại chưa đủ thông tin để xác nhận.`,
      exercise: `Nếu bạn đã sử dụng ${skill.name}, ghi 1–2 gạch đầu dòng theo mẫu Hành động + Công cụ + Kết quả, dựa trên một dự án hoặc môn học có thật.`,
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

function inferTrack(job, rows) {
  const key = String(job?.code || '').toLowerCase()
  if (ROLE_TRACKS[key]) return ROLE_TRACKS[key]
  const haystack = `${key} ${job?.name || ''} ${rows.map((row) => row.code).join(' ')}`.toLowerCase()
  if (/data|analyst|engineer/.test(haystack) && /etl|warehouse|pandas|power-bi|statistics/.test(haystack)) return ROLE_TRACKS['data-engineer']
  if (/data|analyst|business-intelligence/.test(haystack)) return ROLE_TRACKS['data-analyst']
  if (/test|qa|quality/.test(haystack)) return ROLE_TRACKS['qa-engineer']
  if (/devops|platform|site-reliability|cloud/.test(haystack)) return ROLE_TRACKS['devops-engineer']
  if (/mobile|android|ios/.test(haystack)) return ROLE_TRACKS['mobile-developer']
  if (/ai|ml|machine-learning/.test(haystack)) return ROLE_TRACKS['ai-ml-engineer']
  if (/front|web|ui/.test(haystack)) return ROLE_TRACKS['frontend-developer']
  if (/fullstack|full-stack/.test(haystack)) return ROLE_TRACKS['fullstack-developer']
  return ROLE_TRACKS['backend-developer']
}

function roadmapPhaseContent(track, job, phase) {
  const roleName = job?.name || 'vị trí đã chọn'
  const resources = track.resources.map((key) => OFFICIAL_RESOURCES[key]).filter(Boolean)
  const common = `Lộ trình tham khảo cho ${roleName}, tập trung vào ${track.focus}. Thời lượng chỉ để lập kế hoạch và có thể thay đổi theo nền tảng, thời gian tự học và độ sâu mục tiêu.`
  if (phase === 'foundation') return {
    description: `${common} Giai đoạn nền tảng: củng cố kiến thức cốt lõi trước khi ghép thành sản phẩm.`,
    goal: 'Giải thích được khái niệm chính và hoàn thành một bài tập nhỏ độc lập.',
    knowledge: 'Ôn khái niệm, cú pháp/công cụ, luồng dữ liệu, cấu trúc dự án và cách đọc tài liệu chính thức. Với từng kỹ năng còn thiếu bên dưới, dùng mục Kiến thức trọng tâm tương ứng.',
    duration: 'Khoảng 1–3 tuần tùy quỹ thời gian và nền tảng hiện có.',
    difficulty: 'Cơ bản đến trung bình',
    exercise: 'Tạo một bài tập nhỏ cho từng kỹ năng còn thiếu; ghi input, kết quả mong đợi và cách tự kiểm tra.',
    miniProject: `Tạo một prototype nhỏ liên quan tới ${track.focus}, giới hạn phạm vi ở một luồng chính.`,
    capstone: `Bắt đầu dự án tổng hợp ${roleName}: xác định người dùng, yêu cầu, cấu trúc và tiêu chí nghiệm thu trước khi lập trình.`,
    outcome: 'Có repository chạy được, hướng dẫn thiết lập, ví dụ đầu vào/đầu ra và ghi chú những giới hạn đã biết.',
    resources,
  }
  if (phase === 'practice') return {
    description: `${common} Giai đoạn thực hành: kết nối các kỹ năng bắt buộc thành một luồng có thể kiểm thử.`,
    goal: 'Thực hiện được một chức năng đầu-cuối, có xử lý lỗi và bằng chứng kiểm thử.',
    knowledge: 'Tập trung tích hợp module, cấu trúc dữ liệu, xác thực đầu vào, trường hợp biên, logging không nhạy cảm và kiểm thử tự động phù hợp.',
    duration: 'Khoảng 2–4 tuần, không phải cam kết hoàn thành.',
    difficulty: 'Trung bình',
    exercise: 'Bổ sung các trường hợp biên và lỗi có thể tái hiện; ghi lại kết quả test thay vì chỉ mô tả đã làm.',
    miniProject: `Xây dựng một chức năng nhỏ có API/giao diện/dữ liệu phù hợp với hướng ${track.focus}.`,
    capstone: `Mở rộng dự án tổng hợp bằng một luồng hoàn chỉnh, lưu cấu hình ngoài mã nguồn và bổ sung bộ kiểm tra tự động.`,
    outcome: 'Có thể trình bày kiến trúc, quyết định kỹ thuật, ca kiểm thử và phần việc cá nhân bằng ví dụ cụ thể.',
    resources,
  }
  return {
    description: `${common} Giai đoạn hoàn thiện: tăng độ tin cậy, triển khai và diễn giải kết quả.`,
    goal: 'Đánh giá được chất lượng giải pháp, nhận biết giới hạn và trình bày lựa chọn kỹ thuật.',
    knowledge: 'Ôn bảo mật cơ bản, hiệu năng, quan sát, triển khai, tài liệu vận hành và cách đánh giá kết quả theo tiêu chí đã chọn.',
    duration: 'Khoảng 1–3 tuần tùy phạm vi dự án.',
    difficulty: 'Trung bình đến nâng cao',
    exercise: 'Thực hiện review, kiểm tra dữ liệu lỗi, đo một chỉ số phù hợp và ghi rõ phương pháp đo.',
    miniProject: 'Bổ sung một cải tiến có thể đánh giá được: độ ổn định, khả năng truy cập, khả năng kiểm thử hoặc vận hành.',
    capstone: `Hoàn thiện dự án ${roleName}: có sơ đồ luồng, tài liệu chạy, kiểm thử, giới hạn và demo không chứa dữ liệu cá nhân.`,
    outcome: 'Bộ hồ sơ dự án tái lập được, có quyết định và kết quả thực tế để bổ sung vào CV nếu phù hợp.',
    resources,
  }
}

/**
 * Group missing/unverified skills into ordered learning roadmap stages:
 * Foundation -> Practice -> Advanced, each skill enriched with practical goal and exercise.
 * @param {Array<object>} rows
 */
export function roadmap(rows, job = null) {
  const missing = rows.filter((skill) => skill.state !== 'Verified')
  const track = inferTrack(job, rows)
  const enrich = (skills, stageType) =>
    skills.map((skill) => ({
      ...skill,
      ...buildSkillGuidance(skill, stageType),
      knowledgeFocus: SKILL_NOTES[skill.code] || `Ôn khái niệm và cách áp dụng ${skill.name}; đối chiếu yêu cầu nghề, thử một ví dụ nhỏ và tự kiểm tra kết quả.`,
    }))

  return [
    {
      title: '01 · Nền tảng (Foundation)',
      ...roadmapPhaseContent(track, job, 'foundation'),
      skills: enrich(
        missing.filter((skill) => skill.isRequired && skill.importance >= 4),
        'foundation',
      ),
    },
    {
      title: '02 · Thực hành (Practice)',
      ...roadmapPhaseContent(track, job, 'practice'),
      skills: enrich(
        missing.filter((skill) => skill.isRequired && skill.importance < 4),
        'practice',
      ),
    },
    {
      title: '03 · Mở rộng (Advanced)',
      ...roadmapPhaseContent(track, job, 'advanced'),
      skills: enrich(
        missing.filter((skill) => !skill.isRequired),
        'advanced',
      ),
    },
  ].filter((stage) => stage.skills.length > 0)
}
