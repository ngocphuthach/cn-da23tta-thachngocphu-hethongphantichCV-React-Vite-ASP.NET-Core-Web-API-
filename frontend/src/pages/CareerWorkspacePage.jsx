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

const dateLabel = (value) => (value ? new Date(value).toLocaleDateString('vi-VN') : '')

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
    'Xác định kỹ năng đã có bằng chứng và kỹ năng cần bổ sung.',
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
        <p className="muted">Mỗi quyết định nghề nghiệp bắt đầu từ những kỹ năng có bằng chứng.</p>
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
                <p style={{ margin: '6px 0' }}>Với mỗi nhóm, chỉ cần có bằng chứng cho một kỹ năng thành viên để nhóm được tính; trọng số đại diện ưu tiên liên kết bắt buộc, rồi tới Importance cao nhất.</p>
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
                  Đối chiếu bằng chứng đã lưu với danh mục hiện tại (phiên bản {catalog.catalogVersion}). Kết quả chỉ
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
                  <strong>Lưu ý:</strong> “Chưa tìm thấy trong CV” chỉ mô tả nội dung được nhận diện trong tài liệu, không khẳng định bạn thiếu kỹ năng ngoài thực tế. “Chưa đủ thông tin” nghĩa là kết quả hiện có chưa đủ để xác nhận bằng chứng.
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
                    <p className="muted">Các kỹ năng đã có bằng chứng trong CV không được đưa lại vào lộ trình; kế hoạch tập trung vào yêu cầu còn thiếu hoặc chưa đủ thông tin.</p>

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
        <section className="saas-card cc-panel">
          <PrintHeader
            title="So sánh hai kết quả phân tích CV"
            subtitle={
              firstData && secondData
                ? `${firstMeta?.cvTitle || 'CV 1'} vs ${secondMeta?.cvTitle || 'CV 2'}`
                : undefined
            }
            meta={
              comparison
                ? [
                    `Điểm #1: ${percent(firstData?.overallScore)}`,
                    `Điểm #2: ${percent(secondData?.overallScore)}`,
                    comparison.compatible
                      ? `Chênh lệch: ${comparison.delta == null ? '—' : `${comparison.delta > 0 ? '+' : ''}${comparison.delta} điểm`}`
                      : 'Không cùng chuẩn chấm điểm',
                  ]
                : []
            }
            printedAt={printedAt}
          />

          <h2>So sánh hai kết quả CV</h2>
          <p className="muted">
            Đối chiếu kỹ năng đã được xác minh bằng chứng và kiểm tra tính tương thích thuật toán/danh mục giữa hai
            phiên phân tích.
          </p>

          <RemoteState state={historyState} />

          <div className="cc-toolbar no-print">
            {selectFirst}
            <AnalysisSelect
              id="career-analysis-secondary"
              items={items}
              value={secondId}
              onChange={setSecondId}
              label="Kết quả thứ hai"
            />
          </div>

          {analysisId && <RemoteState state={first} />}
          {secondId && <RemoteState state={second} />}

          {analysisId && secondId && analysisId === secondId && (
            <Empty>Vui lòng chọn hai kết quả phân tích khác nhau để đối chiếu.</Empty>
          )}

          {comparison && (
            <>
              <div className="cc-metrics">
                <article>
                  <small>Kết quả thứ nhất</small>
                  <strong>{percent(firstData.overallScore)}</strong>
                  <span className="cc-metric-meta">
                    {firstMeta?.cvTitle || 'CV'} · {dateLabel(firstData.createdAt)} · Alg{' '}
                    {firstData.result?.algorithmVersion || '—'} · Cat v{firstData.result?.catalogVersion ?? '—'}
                  </span>
                </article>
                <article>
                  <small>Kết quả thứ hai</small>
                  <strong>{percent(secondData.overallScore)}</strong>
                  <span className="cc-metric-meta">
                    {secondMeta?.cvTitle || 'CV'} · {dateLabel(secondData.createdAt)} · Alg{' '}
                    {secondData.result?.algorithmVersion || '—'} · Cat v{secondData.result?.catalogVersion ?? '—'}
                  </span>
                </article>
                <article>
                  <small>Chênh lệch điểm</small>
                  <strong>
                    {comparison.delta == null
                      ? '—'
                      : `${comparison.delta > 0 ? '+' : ''}${comparison.delta.toLocaleString('vi-VN')} đ`}
                  </strong>
                  <span className="cc-metric-meta">
                    {comparison.compatible ? 'Cùng thuật toán & danh mục' : 'Không cùng chuẩn điểm'}
                  </span>
                </article>
              </div>

              {!comparison.compatible && <div className="notice warning">{comparison.reason}</div>}

              <div className="cc-feature-grid">
                {[
                  ['Kỹ năng mới có bằng chứng', comparison.added],
                  ['Không còn bằng chứng', comparison.removed],
                  ['Vẫn có bằng chứng', comparison.retained],
                ].map(([label, list]) => (
                  <article className="cc-tool-card" key={label}>
                    <h3>{label}</h3>
                    <div className="cc-chips">
                      {list.length ? list.map((code) => <span key={code}>{nameOf(code)}</span>) : <span>Không có</span>}
                    </div>
                  </article>
                ))}
              </div>

              <p className="muted">
                Khác biệt giữa hai lần trích xuất phản ánh nội dung từng bản CV và ngữ cảnh được xác minh; không chứng
                minh năng lực cá nhân tăng hoặc giảm.
              </p>

              <button type="button" className="button button-secondary no-print" onClick={handlePrint}>In trang</button>
            </>
          )}
        </section>
      )}
    </div>
  )
}
