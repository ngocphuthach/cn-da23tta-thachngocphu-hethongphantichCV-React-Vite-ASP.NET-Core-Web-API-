import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { apiRequest, getFriendlyError } from '../services/apiClient'
import { cvService } from '../services/cvService'
import { ImmersiveThreeScene } from '../components/ImmersiveThreeScene'
import {
  compareAnalyses,
  coverage,
  roadmap,
  skillGap,
  verifiedCodes,
} from '../utils/careerTools.mjs'
import {
  ArrowRightIcon,
  BriefcaseIcon,
  CompassIcon,
  FileTextIcon,
  TrendingUpIcon,
} from '../components/Icons'

const STATUS_LABELS = {
  Verified: 'Có trình bày trong CV',
  Unverified: 'Chưa đủ thông tin',
  NotFound: 'Chưa tìm thấy trong CV',
}

const TABS = [
  ['explore', 'Khám phá nghề'],
  ['quality', 'Chất lượng CV'],
  ['gap', 'Khoảng cách kỹ năng'],
  ['roadmap', 'Lộ trình học'],
  ['compare', 'So sánh CV'],
]

const percent = (value) =>
  value == null ? '—' : `${Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`
const pointValue = (value) => Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 })

const dateLabel = (value) => (value ? new Date(value).toLocaleDateString('vi-VN') : '')

const rankingOf = (analysis) => Array.isArray(analysis?.result?.backendRanking) ? analysis.result.backendRanking : []
const scoreOf = (analysis, jobCode, meta) => {
  const entry = rankingOf(analysis).find((item) => item.jobPositionCode === jobCode)
  const rankedScore = entry?.backendFitScore
  if (rankedScore !== null && rankedScore !== undefined && Number.isFinite(Number(rankedScore))) return Number(rankedScore)
  if (jobCode === (meta?.bestJobPositionCode || analysis?.bestJobPositionCode)
    && analysis?.overallScore !== null && analysis?.overallScore !== undefined
    && Number.isFinite(Number(analysis.overallScore))) return Number(analysis.overallScore)
  return null
}

function comparisonSummary(delta, addedCount, removedCount, jobName, canCompare) {
  if (!canCompare) {
    return 'Chưa thể tính mức cải thiện trực tiếp. Hãy kiểm tra nghề mục tiêu và thông tin tương thích trong Chi tiết kỹ thuật.'
  }
  const scoreText = delta > 0
    ? `Mức khớp theo dữ liệu CV tăng ${pointValue(delta)} điểm phần trăm`
    : delta < 0
      ? `Mức khớp theo dữ liệu CV giảm ${pointValue(Math.abs(delta))} điểm phần trăm`
      : 'Mức khớp theo dữ liệu CV không thay đổi'
  return `${scoreText} cho nghề ${jobName}. CV sau trình bày thêm ${addedCount} kỹ năng và không còn trình bày ${removedCount} kỹ năng trong danh mục nghề.`
}

const analysisLabel = (analysis) => {
  const titlePrefix = analysis.cvTitle ? `${analysis.cvTitle} · ` : ''
  return `${titlePrefix}${dateLabel(analysis.createdAt)} · ${analysis.bestJobPositionCode || 'Phân tích CV'} · ${percent(analysis.overallScore)}`
}

async function loadHistory(token) {
  const first = await cvService.listAnalyses(token, 1, 100)
  const items = [...(first.items || [])]
  const pages = Math.ceil((first.totalCount || 0) / (first.pageSize || 100))

  for (let page = 2; page <= pages; page += 1) {
    const next = await cvService.listAnalyses(token, page, 100)
    items.push(...(next.items || []))
  }

  return { ...first, items }
}

function useRemote(fetcher) {
  const [state, setState] = useState({ data: null, loading: true, error: '' })
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    Promise.resolve()
      .then(() => {
        if (active) {
          setState({ data: null, loading: true, error: '' })
        }
        return fetcher()
      })
      .then((data) => {
        if (active) {
          setState({ data, loading: false, error: '' })
        }
      })
      .catch((err) => {
        if (active) {
          setState({ data: null, loading: false, error: getFriendlyError(err) })
        }
      })

    return () => {
      active = false
    }
  }, [fetcher, revision])

  const retry = useCallback(() => {
    setRevision((prev) => prev + 1)
  }, [])

  return { ...state, retry }
}

function RemoteState({ state }) {
  if (state.loading) {
    return (
      <div className="cc-empty" role="status">
        Đang tải dữ liệu…
      </div>
    )
  }

  if (state.error) {
    return (
      <div className="notice error" role="alert">
        {state.error}{' '}
        <button type="button" className="button button-quiet" onClick={state.retry}>
          Thử lại
        </button>
      </div>
    )
  }

  return null
}

function Empty({ children }) {
  return <div className="cc-empty">{children}</div>
}

function Ring({ value }) {
  const numeric = Number(value)
  const clamped = Number.isFinite(numeric) ? Math.max(0, Math.min(100, numeric)) : 0
  return (
    <div className="cc-ring" style={{ '--value': `${clamped}%` }}>
      <strong>{percent(value)}</strong>
    </div>
  )
}

function ComparisonRing({ value, label }) {
  const numeric = value !== null && value !== undefined && Number.isFinite(Number(value))
  const score = numeric ? Math.max(0, Math.min(100, Number(value))) : 0
  const circumference = 2 * Math.PI * 43
  return (
    <div className="cc-compare-ring" role="img" aria-label={label + ': ' + (numeric ? percent(score) : 'ch\u01b0a c\u00f3 \u0111i\u1ec3m')}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="cc-compare-ring-track" cx="50" cy="50" r="43" />
        <circle className="cc-compare-ring-value" cx="50" cy="50" r="43" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - score / 100)} />
      </svg>
      <div><strong>{numeric ? percent(score) : '\u2014'}</strong><small>M\u1ee9c kh\u1edbp</small></div>
    </div>
  )
}

function PrintHeader({ title, subtitle, meta, printedAt }) {
  return (
    <header className="cc-print-header print-only">
      <p className="cc-print-brand">Career Compass · Career Studio</p>
      <h2>{title}</h2>
      {subtitle && <p className="cc-print-subtitle">{subtitle}</p>}
      <div className="cc-print-meta">
        {meta.map((entry) => (
          <span key={entry}>{entry}</span>
        ))}
        {printedAt && <span>In lúc: {printedAt}</span>}
      </div>
      <p className="cc-print-note">
        Tài liệu tham khảo hỗ trợ định hướng nghề nghiệp dựa trên dữ liệu CV đã lưu; không thay thế đánh giá tuyển dụng chính thức.
      </p>
    </header>
  )
}

function AnalysisSelect({ items, value, onChange, label = 'Chọn kết quả phân tích', id = 'career-analysis-select' }) {
  return (
    <label className="cc-field" htmlFor={id}>
      {label}
      <select id={id} name={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Chọn kết quả…</option>
        {items.map((analysis) => (
          <option key={analysis.analysisId} value={analysis.analysisId}>
            {analysisLabel(analysis)}
          </option>
        ))}
      </select>
    </label>
  )
}

function SkillTable({ rows }) {
  return (
    <div className="cc-skill-list">
      {rows.map((skill) => (
        <div className="cc-skill-row" key={skill.code}>
          <div>
            <strong>{skill.name}</strong>
            <small>
              {skill.isRequired ? 'Bắt buộc' : 'Ưu tiên'} · Mức {skill.importance}/5
              {skill.evidenceType === 'Mentioned' && skill.state === 'Verified' ? ' · Chỉ liệt kê' : ''}
            </small>
          </div>
          <span className={`cc-status ${skill.state}`}>{STATUS_LABELS[skill.state]}</span>
          {skill.state === 'Verified' && <small>{skill.evidenceType === 'Mentioned' ? 'Chỉ liệt kê trong CV' : skill.evidenceType === 'Applied' ? 'Có ngữ cảnh sử dụng trong CV' : 'Trích dẫn đã đối chiếu'}</small>}
          {skill.evidence && <details><summary>Nội dung được nhận diện</summary><small>{skill.evidence}</small></details>}
          {skill.alternativeNames?.length > 1 && <small>Một lựa chọn trong nhóm tương đương: {skill.alternativeNames.join(' / ')}</small>}
        </div>
      ))}
    </div>
  )
}

export function WorkspaceDashboard() {
  const { token, user } = useAuth()

  const loadDashboard = useCallback(
    () =>
      Promise.all([
        cvService.listCvs(token),
        loadHistory(token),
        apiRequest('/api/career-tools/catalog', { token }),
      ]),
    [token],
  )

  const state = useRemote(loadDashboard)
  const [cvs, history, catalog] = state.data || [[], { items: [] }, null]
  const items = history.items || []
  const latest = items.find((item) => item.status === 'Completed')

  const dashboardDescriptions = [
    'Tìm hiểu vai trò, mô tả nghề và kỹ năng liên quan.',
    'Kiểm tra độ đầy đủ và cấu trúc nội dung CV.',
    'Xác định kỹ năng đã được trình bày trong CV và kỹ năng cần bổ sung.',
    'Lập kế hoạch thực hành và đồng bộ tiến độ với hồ sơ của bạn.',
    'Đối chiếu hai kết quả phân tích đã lưu cùng siêu dữ liệu.',
  ]

  return (
    <div className="cc-workspace">
      <div className="cc-welcome">
        <div>
          <p className="cc-kicker">KHÔNG GIAN NGHỀ NGHIỆP / 01</p>
          <h1>Chào bạn{user?.fullName ? `, ${user.fullName}` : ''}.</h1>
          <p>Khám phá thế mạnh, hoàn thiện CV và lên kế hoạch cho vị trí IT tiếp theo.</p>
          <div className="cc-actions">
            <Link to="/cvs" className="button button-primary">
              Phân tích CV <ArrowRightIcon size={18} />
            </Link>
            <Link to="/career?tab=explore" className="button button-secondary">
              Khám phá nghề
            </Link>
          </div>
        </div>
        <div className="cc-welcome-art" aria-hidden="true">
          <ImmersiveThreeScene variant="workspace" className="cc-workspace-object" />
          <div className="cc-orbit">
            <CompassIcon size={92} />
          </div>
          <span>YOUR NEXT MOVE</span>
        </div>
      </div>

      <RemoteState state={state} />

      <div className="cc-metrics">
        <article>
          <FileTextIcon />
          <small>Hồ sơ CV</small>
          <strong>{state.data ? cvs.length : '—'}</strong>
        </article>
        <article>
          <TrendingUpIcon />
          <small>Điểm lần phân tích gần nhất</small>
          <strong>{percent(latest?.overallScore)}</strong>
        </article>
        <article>
          <BriefcaseIcon />
          <small>Nghề trong danh mục hiện tại</small>
          <strong>{catalog?.jobPositions?.length ?? '—'}</strong>
        </article>
      </div>

      <div className="cc-section-heading">
        <h2>Công cụ phát triển nghề nghiệp</h2>
        <span>Định hướng theo dữ liệu</span>
      </div>

      <div className="cc-feature-grid">
        {TABS.map(([id, title], index) => (
          <Link key={id} className="cc-tool-card" to={`/career?tab=${id}`}>
            <span className="cc-card-index">0{index + 1}</span>
            <h3>{title}</h3>
            <p>{dashboardDescriptions[index]}</p>
            <ArrowRightIcon size={19} />
          </Link>
        ))}
      </div>

      <section className="saas-card cc-panel">
        <div className="cc-section-heading">
          <h2>Phân tích gần đây</h2>
          <Link to="/history">Xem tất cả</Link>
        </div>
        {items.length ? (
          items.slice(0, 5).map((item) => (
            <Link key={item.analysisId} className="cc-history-row" to={`/analyses/${item.analysisId}`}>
              <span>
                {item.cvTitle ? `${item.cvTitle} · ` : ''}
                {dateLabel(item.createdAt)} · {item.bestJobPositionCode || 'CV'}
              </span>
              <strong>{item.status === 'Completed' ? percent(item.overallScore) : item.status}</strong>
            </Link>
          ))
        ) : (
          <Empty>
            Chưa có kết quả. <Link to="/cvs">Tạo hồ sơ đầu tiên</Link>.
          </Empty>
        )}
      </section>
    </div>
  )
}

export function CareerWorkspacePage() {
  const { token } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = TABS.some((item) => item[0] === params.get('tab')) ? params.get('tab') : 'explore'

  const loadCatalog = useCallback(() => apiRequest('/api/career-tools/catalog', { token }), [token])
  const loadAnalyses = useCallback(() => loadHistory(token), [token])
  const loadCvs = useCallback(() => cvService.listCvs(token), [token])

  const catalogState = useRemote(loadCatalog)
  const historyState = useRemote(loadAnalyses)
  const cvState = useRemote(loadCvs)

  const catalog = catalogState.data
  const items = useMemo(
    () => (historyState.data?.items || []).filter((item) => item.status === 'Completed'),
    [historyState.data],
  )
  const cvs = cvState.data || []

  const [query, setQuery] = useState('')
  const [role, setRole] = useState('')
  const [analysisId, setAnalysisId] = useState('')
  const [secondId, setSecondId] = useState('')
  const [comparisonJobCode, setComparisonJobCode] = useState('')
  const [cvId, setCvId] = useState('')
  const [quality, setQuality] = useState(null)
  const [busy, setBusy] = useState(false)
  const [qualityError, setQualityError] = useState('')
  const [roadmapErrorState, setRoadmapErrorState] = useState(null)
  const [roadmapSaving, setRoadmapSaving] = useState(false)
  const [roadmapOverrideState, setRoadmapOverrideState] = useState(null)
  const [roadmapChoiceOverrideState, setRoadmapChoiceOverrideState] = useState(null)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfError, setPdfError] = useState('')

  const roles = useMemo(() => catalog?.jobPositions || [], [catalog])
  const job = roles.find((item) => item.code === role) || roles[0]
  const selectedRole = job?.code || ''

  const fetchRoadmap = useCallback(
    () => selectedRole
      ? apiRequest(`/api/career-tools/roadmaps/${encodeURIComponent(selectedRole)}`, { token })
      : Promise.resolve(null),
    [selectedRole, token],
  )
  const roadmapState = useRemote(fetchRoadmap)
  const fetchQualityHistory = useCallback(
    () => cvId
      ? apiRequest(`/api/career-tools/quality/${cvId}/history`, { token })
      : Promise.resolve([]),
    [cvId, token],
  )
  const qualityHistoryState = useRemote(fetchQualityHistory)
  const storedItems = roadmapState.data?.jobPositionCode === selectedRole ? roadmapState.data.items || [] : []
  const storedRoadmap = storedItems.length
    ? Object.fromEntries(storedItems.filter((item) => item.completed).map((item) => [item.skillCode, true]))
    : {}
  const roadmapContextKey = `${selectedRole}:${catalog?.catalogVersion ?? ''}:${analysisId}`
  const roadmapOverride = roadmapOverrideState?.key === roadmapContextKey
    ? roadmapOverrideState.map
    : null
  const checked = roadmapOverride ?? storedRoadmap
  const roadmapError = roadmapErrorState?.key === roadmapContextKey
    ? roadmapErrorState.message
    : ''

  const [printedAt, setPrintedAt] = useState(() => new Date().toLocaleString('vi-VN'))
  useEffect(() => {
    const onBeforePrint = () => setPrintedAt(new Date().toLocaleString('vi-VN'))
    window.addEventListener('beforeprint', onBeforePrint)
    return () => window.removeEventListener('beforeprint', onBeforePrint)
  }, [])

  const fetchFirstAnalysis = useCallback(
    () => (analysisId ? cvService.getAnalysis(token, analysisId) : Promise.resolve(null)),
    [token, analysisId],
  )
  const fetchSecondAnalysis = useCallback(
    () => (secondId ? cvService.getAnalysis(token, secondId) : Promise.resolve(null)),
    [token, secondId],
  )

  const first = useRemote(fetchFirstAnalysis)
  const second = useRemote(fetchSecondAnalysis)

  const firstData =
    first.data?.analysisId === analysisId && first.data?.status === 'Completed' ? first.data : null
  const secondData =
    second.data?.analysisId === secondId && second.data?.status === 'Completed' ? second.data : null

  const firstMeta = items.find((item) => item.analysisId === analysisId) || null
  const secondMeta = items.find((item) => item.analysisId === secondId) || null

  const result = firstData?.result
  const rows = useMemo(
    () => (job && result ? skillGap(job, result, catalog?.alternativeSkillGroups) : []),
    [job, result, catalog],
  )
  const roadmapStages = useMemo(() => (rows.length ? roadmap(rows, job) : []), [rows, job])
  const storedRoadmapChoices = Object.fromEntries(rows.filter((row) => row.alternativeGroupCode).map((row) => {
    const selected = storedItems.find((item) => row.alternativeCodes?.includes(item.skillCode))
    return [row.alternativeGroupCode, selected?.skillCode || row.code]
  }))
  const roadmapChoices = roadmapChoiceOverrideState?.key === roadmapContextKey
    ? roadmapChoiceOverrideState.map
    : storedRoadmapChoices
  const comparison = compareAnalyses(firstData, secondData)
  const commonComparisonJobs = useMemo(() => {
    if (!firstData || !secondData) return []
    const secondCodes = new Set(rankingOf(secondData).map((item) => item.jobPositionCode).filter(Boolean))
    const ranked = rankingOf(firstData)
      .filter((item) => item.jobPositionCode && secondCodes.has(item.jobPositionCode))
      .map((item) => ({ code: item.jobPositionCode, name: item.jobPositionName || item.jobPositionCode }))
    if (ranked.length) return ranked
    const firstCode = firstMeta?.bestJobPositionCode || firstData.bestJobPositionCode
    const secondCode = secondMeta?.bestJobPositionCode || secondData.bestJobPositionCode
    return firstCode && firstCode === secondCode ? [{ code: firstCode, name: firstCode }] : []
  }, [firstData, secondData, firstMeta, secondMeta])
  const effectiveComparisonJobCode = commonComparisonJobs.some((item) => item.code === comparisonJobCode)
    ? comparisonJobCode
    : commonComparisonJobs[0]?.code || ''
  const selectedComparisonJob = roles.find((item) => item.code === effectiveComparisonJobCode)
  const firstRoleEntry = rankingOf(firstData).find((item) => item.jobPositionCode === effectiveComparisonJobCode)
  const secondRoleEntry = rankingOf(secondData).find((item) => item.jobPositionCode === effectiveComparisonJobCode)
  const firstComparisonScore = scoreOf(firstData, effectiveComparisonJobCode, firstMeta)
  const secondComparisonScore = scoreOf(secondData, effectiveComparisonJobCode, secondMeta)
  const scoreCompatible = Boolean(
    comparison?.compatible
    && effectiveComparisonJobCode
    && firstComparisonScore !== null
    && secondComparisonScore !== null,
  )
  const scoreDelta = scoreCompatible
    ? Math.round((secondComparisonScore - firstComparisonScore) * 100) / 100
    : null
  const firstAlgorithm = firstData?.result?.algorithmVersion || firstData?.result?.scoringAlgorithm
  const secondAlgorithm = secondData?.result?.algorithmVersion || secondData?.result?.scoringAlgorithm
  const firstCatalogVersion = firstData?.result?.catalogVersion
  const secondCatalogVersion = secondData?.result?.catalogVersion
  const firstPipeline = firstData?.result?.extractionPipelineVersion || 'default'
  const secondPipeline = secondData?.result?.extractionPipelineVersion || 'default'
  const comparisonReason = !comparison?.compatible
    ? (!firstAlgorithm || !secondAlgorithm || firstAlgorithm !== secondAlgorithm
      ? 'Kh?ng th? so s?nh tr?c ti?p v? hai k?t qu? thi?u ho?c kh?c phi?n b?n thu?t to?n.'
      : firstCatalogVersion == null || secondCatalogVersion == null || firstCatalogVersion !== secondCatalogVersion
        ? 'Kh?ng th? so s?nh tr?c ti?p v? hai k?t qu? thi?u ho?c kh?c phi?n b?n danh m?c.'
        : firstPipeline !== secondPipeline
          ? 'Kh?ng th? so s?nh tr?c ti?p v? hai k?t qu? d?ng quy tr?nh tr?ch xu?t kh?c nhau.'
          : 'Kh?ng th? so s?nh tr?c ti?p do metadata c?a hai k?t qu? kh?ng t??ng th?ch.')
    : !effectiveComparisonJobCode
      ? 'Hai k?t qu? kh?ng c? ngh? m?c ti?u chung trong d? li?u ?? l?u.'
      : firstComparisonScore === null || secondComparisonScore === null
        ? 'Thi?u ?i?m theo c?ng ngh? m?c ti?u trong m?t ho?c c? hai k?t qu? ?? l?u.'
        : ''
  const comparisonSkillRows = useMemo(() => {
    if (!firstData || !secondData || !effectiveComparisonJobCode) return []
    const catalogVersion = catalog?.catalogVersion
    const firstVersion = firstData.result?.catalogVersion
    const secondVersion = secondData.result?.catalogVersion
    if (catalogVersion == null || catalogVersion !== firstVersion || catalogVersion !== secondVersion) return []
    const job = roles.find((item) => item.code === effectiveComparisonJobCode)
    if (!job) return []
    const firstVerified = verifiedCodes(firstData.result)
    const secondVerified = verifiedCodes(secondData.result)
    return (job.skills || []).map((skill) => ({
      ...skill,
      before: firstVerified.has(skill.code),
      after: secondVerified.has(skill.code),
    }))
  }, [catalog, effectiveComparisonJobCode, firstData, roles, secondData])
  const selectedCv = cvs.find((item) => item.cvId === cvId)
  const roleAlternativeGroups = useMemo(() => (catalog?.alternativeSkillGroups || [])
    .map((group) => {
      const members = (group.skillCodes || []).map((code) => job?.skills?.find((skill) => skill.code === code)).filter(Boolean)
      if (members.length < 2) return null
      const representative = [...members].sort((a, b) => Number(b.isRequired) - Number(a.isRequired) || b.importance - a.importance)[0]
      return { ...group, members, importance: representative.importance, isRequired: representative.isRequired }
    })
    .filter(Boolean), [catalog, job])

  const skillNameMap = useMemo(
    () => new Map((catalog?.skills || []).map((skill) => [skill.code, skill.name])),
    [catalog],
  )
  const nameOf = (code) => skillNameMap.get(code) || code

  const normalizedQuery = query.trim().toLocaleLowerCase('vi')
  const filteredRoles = useMemo(
    () =>
      roles.filter((item) =>
        `${item.name} ${item.code} ${item.description || ''} ${item.skills?.map((s) => s.name).join(' ')}`
          .toLocaleLowerCase('vi')
          .includes(normalizedQuery),
      ),
    [roles, normalizedQuery],
  )

  const gapSummary = useMemo(() => {
    const verifiedCount = rows.filter((item) => item.state === 'Verified').length
    const unverifiedCount = rows.filter((item) => item.state === 'Unverified').length
    const notFoundCount = rows.filter((item) => item.state === 'NotFound').length
    const missingRequiredCount = rows.filter((item) => item.isRequired && item.state !== 'Verified').length
    const missingPreferredCount = rows.filter((item) => !item.isRequired && item.state !== 'Verified').length
    return {
      verifiedCount,
      unverifiedCount,
      notFoundCount,
      missingRequiredCount,
      missingPreferredCount,
    }
  }, [rows])

  async function runQuality() {
    if (!cvId || busy) return
    setBusy(true)
    setQuality(null)
    setQualityError('')
    try {
      const response = await apiRequest(`/api/career-tools/quality/${cvId}`, {
        token,
        method: 'POST',
        timeoutMs: 60000,
      })
      setQuality(response)
      qualityHistoryState.retry()
    } catch (err) {
      setQualityError(getFriendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  function handleSelectAnalysis(nextId) {
    setAnalysisId(nextId)
    if (!nextId) return

    const chosenSummary = items.find((item) => item.analysisId === nextId)
    const recommendedRole = chosenSummary?.bestJobPositionCode
    if (recommendedRole && roles.some((item) => item.code === recommendedRole)) {
      setRole(recommendedRole)
    }
  }

  async function toggleRoadmapSkill(skillCode, isDone) {
    const next = { ...checked, [skillCode]: isDone }
    await saveRoadmap(next, roadmapChoices)
  }

  async function selectAlternativeSkill(groupCode, skillCode) {
    const row = rows.find((item) => item.alternativeGroupCode === groupCode)
    if (!row) return
    const nextProgress = { ...checked }
    row.alternativeCodes.forEach((code) => { nextProgress[code] = false })
    const nextChoices = { ...roadmapChoices, [groupCode]: skillCode }
    await saveRoadmap(nextProgress, nextChoices)
  }

  async function saveRoadmap(progress, choices = roadmapChoices) {
    if (!selectedRole || !catalog || roadmapSaving) return
    const itemsToSave = roadmapStages.flatMap((stage) => stage.skills.map((skill) => {
      const skillCode = skill.alternativeGroupCode ? choices[skill.alternativeGroupCode] || skill.code : skill.code
      return {
        skillCode,
        stage: stage.title.includes('Foundation')
          ? 'foundation'
          : stage.title.includes('Practice')
            ? 'practice'
            : 'extension',
        completed: Boolean(progress[skillCode]),
      }
    }))
    setRoadmapOverrideState({ key: roadmapContextKey, map: progress })
    setRoadmapChoiceOverrideState({ key: roadmapContextKey, map: choices })
    setRoadmapErrorState({ key: roadmapContextKey, message: '' })
    setRoadmapSaving(true)
    try {
      await apiRequest(`/api/career-tools/roadmaps/${encodeURIComponent(selectedRole)}`, {
        token,
        method: 'PUT',
        body: {
          catalogVersion: catalog.catalogVersion,
          sourceAnalysisId: analysisId || null,
          items: itemsToSave,
        },
      })
      roadmapState.retry()
    } catch (err) {
      setRoadmapOverrideState({ key: roadmapContextKey, map: checked })
      setRoadmapChoiceOverrideState({ key: roadmapContextKey, map: roadmapChoices })
      setRoadmapErrorState({ key: roadmapContextKey, message: getFriendlyError(err) })
    } finally {
      setRoadmapSaving(false)
    }
  }

  async function resetRoadmapChecklist() {
    if (!selectedRole || roadmapSaving) return
    setRoadmapErrorState({ key: roadmapContextKey, message: '' })
    setRoadmapSaving(true)
    try {
      await apiRequest(`/api/career-tools/roadmaps/${encodeURIComponent(selectedRole)}`, {
        token,
        method: 'DELETE',
      })
      setRoadmapOverrideState({ key: roadmapContextKey, map: {} })
      setRoadmapChoiceOverrideState({ key: roadmapContextKey, map: {} })
      roadmapState.retry()
    } catch (err) {
      setRoadmapErrorState({ key: roadmapContextKey, message: getFriendlyError(err) })
    } finally {
      setRoadmapSaving(false)
    }
  }

  function handlePrint() {
    setPrintedAt(new Date().toLocaleString('vi-VN'))
    requestAnimationFrame(() => window.print())
  }

  async function handleDownloadPdf() {
    if (!analysisId || pdfBusy) return
    setPdfBusy(true)
    setPdfError('')
    try {
      await cvService.downloadPdf(token, analysisId)
    } catch (err) {
      setPdfError(getFriendlyError(err))
    } finally {
      setPdfBusy(false)
    }
  }

  const roleSelect = (
    <label className="cc-field" htmlFor="career-target-role">
      Nghề mục tiêu
      <select
        id="career-target-role"
        name="targetRole"
        value={selectedRole}
        onChange={(event) => setRole(event.target.value)}
      >
        {roles.map((item) => (
          <option key={item.code} value={item.code}>
            {item.name}
          </option>
        ))}
      </select>
    </label>
  )

  const selectFirst = (
    <AnalysisSelect
      id="career-analysis-primary"
      items={items}
      value={analysisId}
      onChange={handleSelectAnalysis}
    />
  )

  const completedRoadmapCount = roadmapStages
    .flatMap((stage) => stage.skills)
    .filter((skill) => Boolean(checked[skill.alternativeGroupCode ? roadmapChoices[skill.alternativeGroupCode] || skill.code : skill.code])).length
  const totalRoadmapCount = roadmapStages.reduce((sum, stage) => sum + stage.skills.length, 0)

  return (
    <div className="cc-workspace">
      <section className="cc-heading no-print">
        <p className="cc-kicker">CAREER STUDIO / 02</p>
        <h1>Không gian phát triển</h1>
        <p className="muted">Mỗi quyết định nghề nghiệp bắt đầu từ những kỹ năng được trình bày trong CV.</p>
      </section>

      {pdfError && <div className="notice error no-print" role="alert">{pdfError}</div>}

      <nav className="cc-tabbar no-print" aria-label="Công cụ nghề nghiệp">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'active' : ''}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setParams({ tab: id })}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'explore' && (
        <>
          <RemoteState state={catalogState} />
          <section className="cc-toolbar no-print">
            <label className="cc-field" htmlFor="career-explore-search">
              Tìm nghề hoặc kỹ năng
              <input
                id="career-explore-search"
                name="careerSearch"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Ví dụ: Backend, SQL, Python"
              />
            </label>
            <span>
              {filteredRoles.length} nghề · Danh mục v{catalog?.catalogVersion ?? '—'}
            </span>
          </section>

          <div className="cc-feature-grid">
            {filteredRoles.map((item) => {
              const requiredCount = item.skills.filter((skill) => skill.isRequired).length
              const preferredCount = item.skills.length - requiredCount
              return (
                <article className="cc-tool-card" key={item.code}>
                  <CompassIcon />
                  <h3>{item.name}</h3>
                  {item.description && <p className="cc-role-desc">{item.description}</p>}
                  <p>
                    {requiredCount} bắt buộc · {preferredCount} ưu tiên · {item.skills.length} tổng kỹ năng
                  </p>
                  <div className="cc-chips">
                    {item.skills.slice(0, 4).map((skill) => (
                      <span key={skill.code}>{skill.name}</span>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => {
                      setRole(item.code)
                      requestAnimationFrame(() =>
                        document.getElementById('career-detail')?.scrollIntoView({ block: 'start' }),
                      )
                    }}
                  >
                    Xem kỹ năng
                  </button>
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => {
                      setRole(item.code)
                      setParams({ tab: 'gap' })
                    }}
                  >
                    Phân tích khoảng cách →
                  </button>
                </article>
              )
            })}
          </div>

          {!catalogState.loading && !catalogState.error && filteredRoles.length === 0 && (
            <Empty>Không tìm thấy nghề phù hợp với từ khóa hiện tại.</Empty>
          )}

          {job && (
            <section id="career-detail" className="saas-card cc-panel">
              <div className="cc-section-heading">
                <div>
                  <h2>{job.name}</h2>
                  <p className="muted">
                    {job.description || 'Danh sách kỹ năng chuẩn theo danh mục nghề nghiệp Career Compass.'}
                  </p>
                </div>
                {roleSelect}
              </div>

              <div className="cc-summary-pills">
                <span className="cc-pill">Mã vị trí: {job.code}</span>
                <span className="cc-pill">Bắt buộc: {job.skills.filter((s) => s.isRequired).length}</span>
                <span className="cc-pill">Ưu tiên: {job.skills.filter((s) => !s.isRequired).length}</span>
              </div>

              {roleAlternativeGroups.length > 0 && <div className="notice info" style={{ marginTop: 16 }}>
                <strong>Nhóm kỹ năng tương đương · phép HOẶC</strong>
                <p style={{ margin: '6px 0' }}>Với mỗi nhóm, chỉ cần một kỹ năng thành viên được trình bày trong CV để nhóm được tính; trọng số đại diện ưu tiên liên kết bắt buộc, rồi tới Importance cao nhất.</p>
                {roleAlternativeGroups.map((group) => <p key={group.code} style={{ margin: '5px 0' }}>
                  <strong>{group.name}:</strong> {group.members.map((skill) => skill.name).join(' HOẶC ')} · {group.isRequired ? 'Bắt buộc' : 'Ưu tiên'} · mức {group.importance}/5
                </p>)}
                <small>Ví dụ: trong nhóm nền tảng cloud, AWS HOẶC Azure HOẶC GCP là các hướng lựa chọn — chỉ những thành viên thật sự được gắn vào nghề mới tham gia tính điểm.</small>
              </div>}

              <div className="cc-skill-list">
                {job.skills.map((skill) => (
                  <div className="cc-skill-row" key={skill.code}>
                    <div>
                      <strong>{skill.name}</strong>
                      <small>{skill.code}{roleAlternativeGroups.some((group) => group.skillCodes.includes(skill.code)) ? ' · thuộc nhóm tương đương (HOẶC)' : ''}</small>
                    </div>
                    <span className={`cc-status ${skill.isRequired ? 'Verified' : ''}`}>
                      {skill.isRequired ? 'Bắt buộc' : 'Ưu tiên'} · Mức {skill.importance}/5
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {tab === 'quality' && (
        <section className="saas-card cc-panel">
          <PrintHeader
            title="Báo cáo chất lượng nội dung CV"
            subtitle={selectedCv ? `Hồ sơ: ${selectedCv.title}` : undefined}
            meta={quality ? [`Điểm chất lượng: ${percent(quality.score)}`, `Phiên bản: ${quality.version}`] : []}
            printedAt={printedAt}
          />

          <h2>Chất lượng nội dung CV</h2>
          <p className="muted">
            Checklist dựa trên cấu trúc văn bản thực tế trong CV, độc lập với điểm phù hợp nghề nghiệp. Không gửi CV
            đến LLM.
          </p>

          <RemoteState state={cvState} />

          <div className="cc-toolbar no-print">
            <label className="cc-field" htmlFor="career-cv-quality-select">
              CV cần đánh giá
              <select
                id="career-cv-quality-select"
                name="qualityCvId"
                disabled={busy}
                value={cvId}
                onChange={(event) => {
                  setCvId(event.target.value)
                  setQuality(null)
                  setQualityError('')
                }}
              >
                <option value="">Chọn CV…</option>
                {cvs.map((cv) => (
                  <option key={cv.cvId} value={cv.cvId}>
                    {cv.title}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="button button-primary" disabled={!selectedCv || busy} onClick={runQuality}>
              {busy ? 'Đang đánh giá…' : 'Đánh giá CV'}
            </button>
          </div>

          {!cvState.loading && !cvState.error && cvs.length === 0 && (
            <Empty>
              Bạn chưa có CV nào. <Link to="/cvs">Tải hoặc nhập CV đầu tiên</Link>.
            </Empty>
          )}

          {qualityError && (
            <div className="notice error" role="alert">
              {qualityError}
            </div>
          )}

          {quality && (
            <>
              <div className="cc-score-summary">
                <Ring value={quality.score} />
                <div>
                  <h3>{selectedCv?.title}</h3>
                  <p>{quality.message}</p>
                  <small>{quality.version}</small>
                </div>
              </div>

              <div className="cc-skill-list">
                {quality.criteria?.map((criterion) => (
                  <div className="cc-skill-row" key={criterion.code}>
                    <div>
                      <strong>{criterion.name}</strong>
                      {!criterion.passed && <small>{criterion.advice}</small>}
                    </div>
                    <span className={`cc-status ${criterion.passed ? 'Verified' : 'NotFound'}`}>
                      {criterion.earned}/{criterion.weight}
                    </span>
                  </div>
                ))}
              </div>

              <button type="button" className="button button-secondary no-print" onClick={handlePrint}>In trang</button>
            </>
          )}

          {cvId && (
            <section className="cc-quality-history" aria-labelledby="quality-history-heading">
              <div className="cc-section-heading">
                <h3 id="quality-history-heading">Lịch sử đánh giá</h3>
                <span>Tối đa 20 lần gần nhất</span>
              </div>
              <RemoteState state={qualityHistoryState} />
              {!qualityHistoryState.loading && !qualityHistoryState.error && qualityHistoryState.data?.length === 0 && (
                <Empty>Chưa có lần đánh giá nào được lưu cho CV này.</Empty>
              )}
              {qualityHistoryState.data?.map((entry) => (
                <button
                  type="button"
                  className="cc-quality-history-row"
                  key={entry.assessmentId}
                  onClick={() => setQuality({
                    ...entry.result,
                    assessmentId: entry.assessmentId,
                    createdAt: entry.createdAt,
                  })}
                >
                  <span>
                    <strong>{dateLabel(entry.createdAt)}</strong>
                    <small>{entry.rubricVersion}</small>
                  </span>
                  <b>{percent(entry.result?.score)}</b>
                </button>
              ))}
            </section>
          )}
        </section>
      )}

      {['gap', 'roadmap'].includes(tab) && (
        <>
          <RemoteState state={catalogState} />
          <RemoteState state={historyState} />
          {tab === 'roadmap' && <RemoteState state={roadmapState} />}

          <section className="saas-card cc-panel">
            <PrintHeader
              title={tab === 'gap' ? 'Báo cáo khoảng cách kỹ năng (Skill Gap)' : 'Lộ trình phát triển kỹ năng'}
              subtitle={job ? `Nghề mục tiêu: ${job.name}` : undefined}
              meta={[
                firstMeta?.cvTitle ? `CV: ${firstMeta.cvTitle}` : 'CV đã phân tích',
                `Ngày phân tích: ${dateLabel(firstData?.createdAt)}`,
                `Danh mục v${catalog?.catalogVersion ?? '—'}`,
              ]}
              printedAt={printedAt}
            />

            <div className="cc-toolbar no-print">
              {roleSelect}
              {selectFirst}
            </div>

            {analysisId && <RemoteState state={first} />}

            {!analysisId && (
              <Empty>
                Chọn một kết quả đã hoàn tất để xem {tab === 'gap' ? 'khoảng cách kỹ năng' : 'lộ trình học'}.{' '}
                <Link to="/cvs">Phân tích CV mới</Link> nếu chưa có.
              </Empty>
            )}

            {result && job && catalog && (
              <>
                <p className="muted">
                  Đối chiếu kỹ năng đã nhận diện với danh mục hiện tại (phiên bản {catalog.catalogVersion}). Kết quả chỉ
                  phản ánh nội dung CV, không xác nhận năng lực thực tế.
                  {result.catalogVersion !== catalog.catalogVersion
                    ? ' Lưu ý: danh mục đã cập nhật so với thời điểm phân tích, vì vậy độ phủ hiện tại có thể khác điểm lịch sử.'
                    : ''}
                </p>

                <div className="cc-score-summary">
                  <Ring value={coverage(rows)} />
                  <div>
                    <h2>{job.name}</h2>
                    <p>
                      {gapSummary.verifiedCount}/{rows.length} kỹ năng có nội dung được đối chiếu trong CV.
                    </p>
                    <div className="cc-summary-pills">
                      <span className="cc-pill is-verified">Có trình bày trong CV: {gapSummary.verifiedCount}</span>
                      <span className="cc-pill is-unverified">Chưa đủ thông tin: {gapSummary.unverifiedCount}</span>
                      <span className="cc-pill">Chưa tìm thấy trong CV: {gapSummary.notFoundCount}</span>
                      <span className="cc-pill is-required">
                        Thiếu bắt buộc: {gapSummary.missingRequiredCount} · Thiếu ưu tiên:{' '}
                        {gapSummary.missingPreferredCount}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="notice info">
                  <strong>Lưu ý:</strong> “Chưa tìm thấy trong CV” chỉ mô tả nội dung được nhận diện trong tài liệu, không khẳng định bạn thiếu kỹ năng ngoài thực tế. “Chưa đủ thông tin” nghĩa là nội dung hiện có chưa đủ để xác nhận kỹ năng.
                </div>

                {tab === 'gap' ? (
                  <SkillTable rows={rows} />
                ) : (
                  <div className="cc-roadmap">
                    {roadmapError && <div className="notice error" role="alert">{roadmapError}</div>}
                    {roadmapState.data?.jobPositionCode === selectedRole
                      && roadmapState.data.catalogVersion !== catalog.catalogVersion
                      && roadmapState.data.items?.length > 0 && (
                      <div className="notice warning" role="status">
                        Danh mục đã thay đổi từ phiên bản {roadmapState.data.catalogVersion} lên {catalog.catalogVersion}. Tiến độ theo mã kỹ năng được giữ lại; lưu lần tiếp theo sẽ cập nhật phiên bản.
                      </div>
                    )}
                    <div className="cc-roadmap-bar">
                      <span>
                        Tiến độ tự học: <strong>{completedRoadmapCount}</strong>/{totalRoadmapCount} kỹ năng đã đánh
                        dấu
                      </span>
                      {totalRoadmapCount > 0 && (
                        <button
                          type="button"
                          className="button button-quiet no-print"
                          onClick={resetRoadmapChecklist}
                          disabled={completedRoadmapCount === 0 || roadmapSaving}
                        >
                          {roadmapSaving ? 'Đang lưu…' : 'Đặt lại tiến độ'}
                        </button>
                      )}
                    </div>
                    <p className="muted">Các kỹ năng đã được trình bày trong CV không được đưa lại vào lộ trình; kế hoạch tập trung vào yêu cầu còn thiếu hoặc chưa đủ thông tin.</p>

                    {roadmapStages.map((stage, stageIndex) => (
                      <details className="cc-roadmap-stage" key={stage.title} open={stageIndex === 0}>
                        <summary>
                          <span>
                            <strong>{stage.title}</strong>
                            <small>{stage.description}</small>
                          </span>
                          <span className="cc-roadmap-stage-toggle" aria-hidden="true">⌄</span>
                        </summary>
                        <div className="cc-roadmap-stage-content">
                        <div className="cc-roadmap-phase-meta">
                          {stage.goal && <p><b>Mục tiêu giai đoạn:</b> {stage.goal}</p>}
                          {stage.knowledge && <p><b>Kiến thức trọng tâm:</b> {stage.knowledge}</p>}
                          {stage.duration && <p><b>Ước lượng tham khảo:</b> {stage.duration}</p>}
                          {stage.difficulty && <p><b>Độ khó:</b> {stage.difficulty}</p>}
                          {stage.resources?.length > 0 && <p><b>Tài liệu chính thức:</b> {stage.resources.map((resource, index) => <span key={resource.url}>{index > 0 ? ' · ' : ''}<a href={resource.url} target="_blank" rel="noreferrer">{resource.label}</a></span>)}</p>}
                          {stage.exercise && <p><b>Bài tập giai đoạn:</b> {stage.exercise}</p>}
                          {stage.miniProject && <p><b>Dự án nhỏ:</b> {stage.miniProject}</p>}
                          {stage.capstone && <p><b>Dự án tổng hợp:</b> {stage.capstone}</p>}
                          {stage.outcome && <p><b>Kết quả kỳ vọng:</b> {stage.outcome}</p>}
                        </div>
                        {stage.skills.map((skill) => (
                          <article className="cc-roadmap-item" key={skill.code}>
                            <label>
                              <input
                                type="checkbox"
                                checked={Boolean(checked[skill.alternativeGroupCode ? roadmapChoices[skill.alternativeGroupCode] || skill.code : skill.code])}
                                disabled={roadmapSaving}
                                onChange={(event) => toggleRoadmapSkill(skill.alternativeGroupCode ? roadmapChoices[skill.alternativeGroupCode] || skill.code : skill.code, event.target.checked)}
                              />
                              <span>
                              <strong>
                                {skill.name}{' '}
                                <em>
                                  ({skill.isRequired ? 'Bắt buộc' : 'Ưu tiên'} · Mức {skill.importance}/5 ·{' '}
                                  {STATUS_LABELS[skill.state]})
                                </em>
                              </strong>
                              <small>
                                <b>Mục tiêu:</b> {skill.goal}
                              </small>
                              <small>
                                <b>Thực hành:</b> {skill.exercise}
                              </small>
                              </span>
                            </label>
                            {skill.alternativeGroupCode && skill.alternativeCodes?.length > 1 && <fieldset className="cc-roadmap-alternatives">
                              <legend>{skill.alternativeGroupName || 'Nhóm kỹ năng tương đương'} · chọn một (HOẶC)</legend>
                              {skill.alternativeCodes.map((code) => <label key={code}>
                                <input type="radio" name={`roadmap-${skill.alternativeGroupCode}`} value={code} checked={(roadmapChoices[skill.alternativeGroupCode] || skill.code) === code} disabled={roadmapSaving} onChange={() => selectAlternativeSkill(skill.alternativeGroupCode, code)} />
                                {nameOf(code)}
                              </label>)}
                              <small>Đáp ứng một lựa chọn là đủ cho yêu cầu của nhóm.</small>
                            </fieldset>}
                            {skill.knowledgeFocus && <p><b>Trọng tâm cho kỹ năng này:</b> {skill.knowledgeFocus}</p>}
                          </article>
                        ))}
                        </div>
                      </details>
                    ))}

                    {roadmapStages.length === 0 && (
                      <Empty>Không có kỹ năng còn thiếu trong danh mục nghề đã chọn.</Empty>
                    )}

                    <p className="muted">
                      Tiến độ checklist được lưu vào hồ sơ của bạn và đồng bộ giữa các thiết bị.
                    </p>
                  </div>
                )}

                <button type="button" className="button button-primary no-print" onClick={handleDownloadPdf} disabled={!analysisId || pdfBusy}>
                  {pdfBusy ? 'Đang tạo PDF…' : 'Tải PDF'}
                </button>
                <button type="button" className="button button-secondary no-print" onClick={handlePrint}>In trang</button>
              </>
            )}
          </section>
        </>
      )}

      {tab === 'compare' && (
        <section className="saas-card cc-panel cc-compare-panel">
          <PrintHeader
            title="So sánh phiên bản CV"
            subtitle={firstData && secondData
              ? (firstMeta?.cvTitle || cvs.find((cv) => cv.cvId === firstData.cvId)?.title || 'CV trước cải thiện') + ' vs ' + (secondMeta?.cvTitle || cvs.find((cv) => cv.cvId === secondData.cvId)?.title || 'CV sau cải thiện')
              : undefined}
            meta={comparison
              ? [
                  'CV trước cải thiện: ' + (firstMeta?.cvTitle || cvs.find((cv) => cv.cvId === firstData.cvId)?.title || 'CV'),
                  'CV sau cải thiện: ' + (secondMeta?.cvTitle || cvs.find((cv) => cv.cvId === secondData.cvId)?.title || 'CV'),
                  scoreCompatible
                    ? 'Mức cải thiện: ' + (scoreDelta > 0 ? '+' : '') + pointValue(scoreDelta) + ' điểm phần trăm'
                    : 'Không thể so sánh trực tiếp điểm',
                ]
              : []}
            printedAt={printedAt}
          />

          <div className="cc-compare-heading">
            <div>
              <p className="cc-compare-kicker">CAREER STUDIO / SO SÁNH</p>
              <h2>So sánh phiên bản CV</h2>
              <p className="muted">Đối chiếu nội dung được trình bày giữa hai lần phân tích. Mức điểm phản ánh độ khớp với nghề mục tiêu theo dữ liệu CV, không chứng minh năng lực thực tế tăng hay giảm.</p>
            </div>
            <button
              type="button"
              className="button button-secondary no-print"
              onClick={() => { setAnalysisId(secondId); setSecondId(analysisId) }}
              disabled={!analysisId || !secondId || analysisId === secondId}
              aria-label="Đảo vị trí CV trước cải thiện và CV sau cải thiện"
            >
              Đảo vị trí CV CV
            </button>
          </div>

          <RemoteState state={historyState} />

          <div className="cc-compare-selectors no-print">
            <AnalysisSelect id="career-analysis-primary" items={items} value={analysisId} onChange={setAnalysisId} label="CV trước cải thiện" />
            <AnalysisSelect id="career-analysis-secondary" items={items} value={secondId} onChange={setSecondId} label="CV sau cải thiện" />
          </div>

          {analysisId && <RemoteState state={first} />}
          {secondId && <RemoteState state={second} />}

          {!historyState.loading && !historyState.error && items.length < 2 && (
            <Empty>Để so sánh, cần có ít nhất hai lần phân tích đã hoàn tất.</Empty>
          )}

          {analysisId && secondId && analysisId === secondId && (
            <Empty>Chọn hai lần phân tích khác nhau để đối chiếu các phiên bản CV.</Empty>
          )}

          {!analysisId && !historyState.loading && items.length >= 2 && (
            <Empty>Chọn CV trước cải thiện và CV sau cải thiện để bắt đầu so sánh.</Empty>
          )}

          {analysisId && !secondId && firstData && (
            <Empty>Chọn CV sau cải thiện để xem đối chiếu.</Empty>
          )}

          {!analysisId && secondId && secondData && (
            <Empty>Chọn CV trước cải thiện để xem đối chiếu.</Empty>
          )}

          {comparison && firstData && secondData && (
            <>
              <div className="cc-compare-target no-print">
                <label className="cc-field" htmlFor="career-comparison-target">
                  Nghề mục tiêu chung
                  <select id="career-comparison-target" value={effectiveComparisonJobCode} onChange={(event) => setComparisonJobCode(event.target.value)}>
                    {commonComparisonJobs.map((item) => (
                      <option key={item.code} value={item.code}>{roles.find((jobItem) => jobItem.code === item.code)?.name || item.name}</option>
                    ))}
                  </select>
                </label>
                {!commonComparisonJobs.length && <span className="cc-compare-unavailable">Hai kết quả không có nghề chung trong dữ liệu đã lưu.</span>}
              </div>

              <div className="cc-compare-cv-grid">
                {[
                  { key: 'before', label: 'CV trước cải thiện', analysis: firstData, meta: firstMeta, score: firstComparisonScore, rank: firstRoleEntry, accent: 'before' },
                  { key: 'after', label: 'CV sau cải thiện', analysis: secondData, meta: secondMeta, score: secondComparisonScore, rank: secondRoleEntry, accent: 'after' },
                ].map(({ key, label, analysis, meta, score, rank, accent }) => {
                  const cvTitle = meta?.cvTitle || cvs.find((cv) => cv.cvId === analysis.cvId)?.title || 'CV'
                  const roleName = rank?.jobPositionName
                    || selectedComparisonJob?.name
                    || commonComparisonJobs.find((item) => item.code === effectiveComparisonJobCode)?.name
                    || effectiveComparisonJobCode
                    || 'Chưa có nghề chung'
                  return (
                    <article className={'cc-compare-cv-card is-' + accent} key={key}>
                      <div className="cc-compare-card-heading">
                        <span>{label}</span>
                        <small>{dateLabel(analysis.createdAt) || 'Không có ngày phân tích'}</small>
                      </div>
                      <div className="cc-compare-card-body">
                        <div className="cc-compare-cv-meta">
                          <h3 title={cvTitle}>{cvTitle}</h3>
                          <p>{roleName}</p>
                          <small>Nghề mục tiêu · {effectiveComparisonJobCode || 'chưa xác định'}</small>
                        </div>
                        <ComparisonRing value={score} label={'Mức khớp với ' + roleName} />
                      </div>
                    </article>
                  )
                })}
              </div>

              <section className={'cc-compare-delta ' + (scoreCompatible ? 'is-comparable' : 'is-unavailable')} aria-live="polite">
                <div>
                  <span className="cc-compare-kicker">MỨC CẢI THIỆN</span>
                  <strong>{scoreCompatible
                    ? (scoreDelta > 0 ? '+' : '') + pointValue(scoreDelta) + ' điểm phần trăm'
                    : 'Chưa thể so sánh trực tiếp'}</strong>
                  <p>{scoreCompatible
                    ? 'Mức khớp kỹ năng với nghề ' + (selectedComparisonJob?.name || effectiveComparisonJobCode) + ' theo từng phiên bản CV.'
                    : comparisonReason}</p>
                </div>
                {scoreCompatible && (
                  <span className={'cc-compare-delta-direction ' + (scoreDelta > 0 ? 'is-up' : scoreDelta < 0 ? 'is-down' : 'is-flat')}>
                    {scoreDelta > 0 ? 'Tăng' : scoreDelta < 0 ? 'Giảm' : 'Không đổi'}
                  </span>
                )}
              </section>

              {!scoreCompatible && <div className="notice warning cc-compare-warning">{comparisonReason}</div>}

              <section className="cc-compare-section">
                <div className="cc-compare-section-heading">
                  <div><span className="cc-compare-kicker">ĐỐI CHIẾU THEO NGHỀ</span><h3>Kỹ năng trong danh mục mục tiêu</h3></div>
                  <div className="cc-compare-legend" aria-label="Chú giải trạng thái kỹ năng">
                    <span><i className="is-present" /> Có trình bày trong CV</span>
                    <span><i className="is-absent" /> Chưa được ghi nhận</span>
                  </div>
                </div>
                {comparisonSkillRows.length ? (
                  <div className="cc-compare-skill-chart">
                    {comparisonSkillRows.map((skill) => (
                      <div className="cc-compare-skill-row" key={skill.code}>
                        <strong title={skill.name}>{skill.name}</strong>
                        {[['before', skill.before], ['after', skill.after]].map(([version, present]) => (
                          <div className={'cc-compare-bar-cell ' + (present ? 'is-present' : 'is-absent')} key={version}>
                            <span className="cc-compare-bar-track" aria-hidden="true"><i style={{ '--bar-scale': present ? 1 : 0 }} /></span>
                            <small>{present ? 'Có trình bày trong CV' : 'Chưa được ghi nhận'}</small>
                          </div>
                        ))}
                      </div>
                    ))}
                    <div className="cc-compare-chart-labels"><span>Kỹ năng</span><span>CV trước cải thiện</span><span>CV sau cải thiện</span></div>
                  </div>
                ) : (
                  <Empty>{effectiveComparisonJobCode
                    ? 'Không thể dựng đối chiếu kỹ năng chính xác: phiên bản danh mục của kết quả không khớp danh mục hiện có hoặc thiếu dữ liệu nghề.'
                    : 'Chọn một nghề có trong cả hai kết quả để đối chiếu kỹ năng.'}</Empty>
                )}
              </section>

              <section className="cc-compare-section">
                <div className="cc-compare-section-heading">
                  <div><span className="cc-compare-kicker">THAY ĐỔI NỘI DUNG</span><h3>Kỹ năng được trình bày qua các phiên bản</h3></div>
                  <p className="muted">So sánh trạng thái nhận diện trong CV; không suy ra mức độ thành thạo.</p>
                </div>
                <div className="cc-compare-change-grid">
                  {[
                    ['Kỹ năng được bổ sung', comparison.added, 'added'],
                    ['Kỹ năng được duy trì', comparison.retained, 'retained'],
                    ['Kỹ năng không còn xuất hiện', comparison.removed, 'removed'],
                  ].map(([label, list, variant]) => (
                    <article className={'cc-compare-change-card is-' + variant} key={label}>
                      <div className="cc-compare-change-heading"><h4>{label}</h4><strong>{list.length}</strong></div>
                      <div className="cc-compare-chips">
                        {list.length
                          ? list.map((code) => <span key={code}>{nameOf(code)}</span>)
                          : <small>Không có kỹ năng trong nhóm này.</small>}
                      </div>
                    </article>
                  ))}
                </div>
              </section>

              <section className="cc-compare-summary">
                <span className="cc-compare-kicker">NHẬN XÉT TỪ DỮ LIỆU ĐÃ LƯU</span>
                <p>{comparisonSummary(scoreDelta, comparison.added.length, comparison.removed.length, selectedComparisonJob?.name || effectiveComparisonJobCode, scoreCompatible)}</p>
                <small>Thay đổi nội dung CV không tự chứng minh năng lực thực tế tăng hoặc giảm.</small>
              </section>

              <details className="cc-compare-technical">
                <summary>Chi tiết kỹ thuật</summary>
                <div>
                  <span><b>Thuật toán:</b> {firstData.result?.algorithmVersion || firstData.result?.scoringAlgorithm || 'không có dữ liệu'} / {secondData.result?.algorithmVersion || secondData.result?.scoringAlgorithm || 'không có dữ liệu'}</span>
                  <span><b>Phiên bản danh mục:</b> {firstData.result?.catalogVersion ?? 'không có dữ liệu'} / {secondData.result?.catalogVersion ?? 'không có dữ liệu'}</span>
                  <span><b>Pipeline trích xuất:</b> {firstData.result?.extractionPipelineVersion || 'mặc định'} / {secondData.result?.extractionPipelineVersion || 'mặc định'}</span>
                  <span><b>Quy tắc so sánh:</b> chỉ hiển thị chênh lệch khi cùng nghề mục tiêu, thuật toán và phiên bản danh mục tương thích.</span>
                </div>
              </details>

              <p className="cc-compare-footnote">Kết quả mang tính tham khảo, dựa trên nội dung được trình bày trong CV.</p>
              <button type="button" className="button button-secondary no-print" onClick={handlePrint}>In báo cáo so sánh</button>
            </>
          )}
        </section>
      )}
    </div>
  )
}
