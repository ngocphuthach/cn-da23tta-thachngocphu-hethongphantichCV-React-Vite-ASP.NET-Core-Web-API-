import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAdminAuth } from '../context/useAdminAuth'
import { adminService } from '../services/adminService'
import { ApiError } from '../services/apiClient'

const codePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const emptyJob = { code: '', name: '', category: '', description: '', isActive: true }
const emptySkill = { code: '', name: '', category: '', isActive: true }
const emptyGroup = { code: '', name: '', description: '', isActive: true }
const pageSize = 10

function errorText(error) {
  if (error instanceof ApiError) {
    const messages = {
      400: 'Dữ liệu chưa hợp lệ. Hãy kiểm tra các trường được đánh dấu.',
      401: 'Phiên quản trị đã hết hạn. Vui lòng đăng nhập lại.',
      403: 'Tài khoản không có quyền thực hiện thao tác này.',
      409: 'Danh mục đã được thay đổi ở nơi khác. Tải lại dữ liệu trước khi lưu.',
      429: 'Bạn thao tác quá nhanh. Vui lòng đợi rồi thử lại.',
      408: 'Yêu cầu quá thời gian chờ. Hãy tải lại danh mục để xác nhận trạng thái trước khi thử lại.',
      503: 'Dịch vụ danh mục tạm thời không khả dụng.',
    }
    return error.payload?.message || messages[error.status] || 'Không thể hoàn tất thao tác. Vui lòng thử lại.'
  }
  return 'Không thể kết nối máy chủ. Vui lòng thử lại sau.'
}

function itemMatchesStatus(item, statusFilter) {
  return statusFilter === 'all' || String(item.isActive) === statusFilter
}

function loadCatalogData(token) {
  return Promise.all([
    adminService.jobs(token), adminService.skills(token), adminService.alternativeGroups(token),
  ])
}

function CatalogFilters({ search, setSearch, statusFilter, setStatusFilter }) {
  return (
    <div className="admin-catalog-filters">
      <label>Tìm kiếm<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tên, mã hoặc nhóm" /></label>
      <label>Trạng thái<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">Tất cả</option><option value="true">Đang hoạt động</option><option value="false">Đã vô hiệu hóa</option></select></label>
    </div>
  )
}

function CatalogPagination({ count, page, setPage }) {
  const pageCount = Math.max(1, Math.ceil(count / pageSize))
  if (count <= pageSize) return null
  return (
    <div className="admin-catalog-pagination">
      <span>{count} mục · trang {page}/{pageCount}</span>
      <button type="button" className="button button-secondary" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Trước</button>
      <button type="button" className="button button-secondary" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>Sau</button>
    </div>
  )
}

function CatalogList({ items, selectedId, getId, onSelect, onEdit, renderMeta, emptyText }) {
  if (!items.length) return <p className="empty-state">{emptyText}</p>
  return (
    <div className="admin-list admin-catalog-list">
      {items.map((item) => {
        const id = String(getId(item))
        const selected = id === String(selectedId)
        return (
          <article className={`admin-item admin-catalog-item ${selected ? 'is-selected' : ''} ${item.isActive === false ? 'is-inactive' : ''}`} key={id}>
            <button type="button" className="admin-catalog-item-select" aria-pressed={selected} onClick={() => onSelect(item)}>
              <strong>{item.name}</strong>
              <span className="code-label">{renderMeta(item)}</span>
            </button>
            <button type="button" className="button button-quiet" aria-label={`Sửa ${item.name}`} onClick={() => onEdit(item)}>Sửa</button>
          </article>
        )
      })}
    </div>
  )
}

function EditorActions({ saving, editing, entityName, onCancel }) {
  return (
    <div className="admin-actions">
      <button type="submit" className="button button-primary" disabled={saving}>
        {saving ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : `Thêm ${entityName}`}
      </button>
      {editing && <button type="button" className="button button-secondary" disabled={saving} onClick={onCancel}>Hủy</button>}
    </div>
  )
}

function EditorNotice({ error }) {
  return error ? <div className="notice error admin-catalog-form-error" role="alert">{error}</div> : null
}

export function AdminCatalogPage() {
  const { token } = useAdminAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const catalogTab = ['skills', 'alternatives'].includes(searchParams.get('tab')) ? searchParams.get('tab') : 'jobs'
  const [jobs, setJobs] = useState([])
  const [skills, setSkills] = useState([])
  const [alternativeGroups, setAlternativeGroups] = useState([])
  const [selectedJobId, setSelectedJobId] = useState('')
  const [selectedSkillId, setSelectedSkillId] = useState('')
  const [selectedGroupId, setSelectedGroupId] = useState('')
  const [editingJob, setEditingJob] = useState(null)
  const [editingSkill, setEditingSkill] = useState(null)
  const [editingGroup, setEditingGroup] = useState(null)
  const [editingLink, setEditingLink] = useState(null)
  const [jobForm, setJobForm] = useState(emptyJob)
  const [skillForm, setSkillForm] = useState(emptySkill)
  const [groupForm, setGroupForm] = useState(emptyGroup)
  const [linkSkillId, setLinkSkillId] = useState('')
  const [importance, setImportance] = useState(3)
  const [isRequired, setIsRequired] = useState(true)
  const [alternativeSkillId, setAlternativeSkillId] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [initialLoading, setInitialLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [refreshError, setRefreshError] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')

  const selectedJob = jobs.find((item) => String(item.jobPositionId) === String(selectedJobId))
  const selectedGroup = alternativeGroups.find((item) => String(item.groupId) === String(selectedGroupId))
  const activeSkills = useMemo(() => skills.filter((item) => item.isActive), [skills])

  const filteredRows = useMemo(() => {
    const items = catalogTab === 'jobs' ? jobs : catalogTab === 'skills' ? skills : alternativeGroups
    const normalized = search.trim().toLocaleLowerCase('vi')
    return items.filter((item) => itemMatchesStatus(item, statusFilter)
      && (!normalized || `${item.name} ${item.code || ''} ${item.category || ''}`.toLocaleLowerCase('vi').includes(normalized)))
  }, [alternativeGroups, catalogTab, jobs, search, skills, statusFilter])
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const effectivePage = Math.min(page, pageCount)
  const pageRows = filteredRows.slice((effectivePage - 1) * pageSize, effectivePage * pageSize)

  const applyCatalogData = (jobData, skillData, groupData) => {
    setJobs(jobData)
    setSkills(skillData)
    setAlternativeGroups(groupData)
    setSelectedJobId((current) => jobData.some((item) => String(item.jobPositionId) === String(current)) ? current : String(jobData[0]?.jobPositionId || ''))
    setSelectedSkillId((current) => skillData.some((item) => String(item.skillId) === String(current)) ? current : String(skillData[0]?.skillId || ''))
    setSelectedGroupId((current) => groupData.some((item) => String(item.groupId) === String(current)) ? current : String(groupData[0]?.groupId || ''))
  }

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      const [jobData, skillData, groupData] = await loadCatalogData(token)
      applyCatalogData(jobData, skillData, groupData)
      setLoadError('')
      setRefreshError('')
      return true
    } catch (error) {
      const message = errorText(error)
      if (isInitial) setLoadError(message)
      else setRefreshError('Không tải lại được danh mục. ' + message)
      return false
    } finally { setRefreshing(false) }
  }, [token])

  useEffect(() => {
    let active = true
    loadCatalogData(token)
      .then(([jobData, skillData, groupData]) => { if (active) applyCatalogData(jobData, skillData, groupData) })
      .catch((error) => { if (active) setLoadError(errorText(error)) })
      .finally(() => { if (active) setInitialLoading(false) })
    return () => { active = false }
  }, [token])
  const switchTab = (tab) => {
    setSearchParams({ tab })
    setSearch('')
    setStatusFilter('all')
    setPage(1)
    setFormError('')
    setNotice('')
  }

  const run = async (action, success, afterSave) => {
    setSaving(true)
    setFormError('')
    setRefreshError('')
    setNotice('')
    let saved = false
    try {
      await action()
      afterSave?.()
      setNotice(success)
      saved = true
    } catch (error) {
      setFormError(errorText(error))
    } finally {
      setSaving(false)
    }
    if (saved) await refresh(false)
    return saved
  }

  const startNewJob = () => { setEditingJob(null); setJobForm(emptyJob); setFormError(''); setNotice('') }
  const startEditJob = (job) => {
    setSelectedJobId(String(job.jobPositionId))
    setEditingJob(job)
    setJobForm({ code: job.code, name: job.name, category: job.category, description: job.description || '', isActive: job.isActive, rowVersion: job.rowVersion })
    setFormError(''); setNotice('')
  }
  const saveJob = (event) => {
    event.preventDefault()
    if (!jobForm.name.trim() || !jobForm.category.trim() || (!editingJob && !codePattern.test(jobForm.code))) {
      setFormError('Nhập tên, nhóm và mã hợp lệ (chữ thường, số, dấu gạch ngang).')
      return
    }
    if (editingJob && !jobForm.rowVersion) { setFormError('Thiếu RowVersion. Tải lại danh mục trước khi sửa tiếp.'); return }
    const body = editingJob
      ? { name: jobForm.name.trim(), category: jobForm.category.trim(), description: jobForm.description.trim() || null, isActive: jobForm.isActive, rowVersion: jobForm.rowVersion }
      : { ...jobForm, code: jobForm.code.trim(), name: jobForm.name.trim(), category: jobForm.category.trim(), description: jobForm.description.trim() || null }
    run(() => editingJob ? adminService.updateJob(token, editingJob.jobPositionId, body) : adminService.createJob(token, body), 'Đã lưu vị trí nghề và ghi nhật ký thay đổi.', () => { setEditingJob(null); setJobForm(emptyJob) })
  }

  const startNewSkill = () => { setEditingSkill(null); setSkillForm(emptySkill); setFormError(''); setNotice('') }
  const startEditSkill = (skill) => {
    setSelectedSkillId(String(skill.skillId))
    setEditingSkill(skill)
    setSkillForm({ code: skill.code, name: skill.name, category: skill.category, isActive: skill.isActive, rowVersion: skill.rowVersion })
    setFormError(''); setNotice('')
  }
  const saveSkill = (event) => {
    event.preventDefault()
    if (!skillForm.name.trim() || !skillForm.category.trim() || (!editingSkill && !codePattern.test(skillForm.code))) {
      setFormError('Nhập tên, nhóm và mã hợp lệ (chữ thường, số, dấu gạch ngang).')
      return
    }
    if (editingSkill && !skillForm.rowVersion) { setFormError('Thiếu RowVersion. Tải lại danh mục trước khi sửa tiếp.'); return }
    const body = editingSkill
      ? { name: skillForm.name.trim(), category: skillForm.category.trim(), isActive: skillForm.isActive, rowVersion: skillForm.rowVersion }
      : { ...skillForm, code: skillForm.code.trim(), name: skillForm.name.trim(), category: skillForm.category.trim() }
    run(() => editingSkill ? adminService.updateSkill(token, editingSkill.skillId, body) : adminService.createSkill(token, body), 'Đã lưu kỹ năng và ghi nhật ký thay đổi.', () => { setEditingSkill(null); setSkillForm(emptySkill) })
  }

  const startNewLink = () => { setEditingLink(null); setLinkSkillId(''); setImportance(3); setIsRequired(true); setFormError('') }
  const startEditLink = (link) => {
    setEditingLink(link)
    setLinkSkillId(String(link.skillId))
    setImportance(link.importance)
    setIsRequired(link.isRequired)
    setFormError(''); setNotice('')
  }
  const saveLink = (event) => {
    event.preventDefault()
    if (!selectedJob || !linkSkillId) { setFormError('Chọn một nghề và một kỹ năng.'); return }
    const score = Number(importance)
    if (!Number.isInteger(score) || score < 1 || score > 5) { setFormError('Trọng số phải là số nguyên từ 1 đến 5.'); return }
    const existing = selectedJob.skills.find((item) => String(item.skillId) === String(linkSkillId))
    if (editingLink && (String(editingLink.skillId) !== String(linkSkillId) || String(editingLink.jobPositionId || selectedJob.jobPositionId) !== String(selectedJob.jobPositionId))) {
      setFormError('Liên kết đã chọn thay đổi. Chọn lại liên kết để nạp đúng phiên bản trước khi lưu.')
      return
    }
    if (existing && !existing.rowVersion) { setFormError('Liên kết thiếu RowVersion. Tải lại danh mục trước khi cập nhật.'); return }
    const body = { importance: score, isRequired, ...(existing ? { rowVersion: existing.rowVersion } : {}) }
    run(() => adminService.updateLink(token, selectedJob.jobPositionId, Number(linkSkillId), body), 'Đã cập nhật liên kết nghề – kỹ năng.', () => startNewLink())
  }
  const removeLink = (link) => {
    if (!selectedJob || !window.confirm(`Gỡ “${link.skillName}” khỏi nghề này?`)) return
    run(() => adminService.removeLink(token, selectedJob.jobPositionId, link.skillId, link.rowVersion), 'Đã gỡ liên kết.')
  }

  const startNewGroup = () => { setEditingGroup(null); setGroupForm(emptyGroup); setSelectedGroupId(''); setFormError(''); setNotice('') }
  const startEditGroup = (group) => {
    setSelectedGroupId(String(group.groupId))
    setEditingGroup(group)
    setGroupForm({ code: group.code, name: group.name, description: group.description || '', isActive: group.isActive, catalogVersion: group.catalogVersion })
    setFormError(''); setNotice('')
  }
  const saveGroup = (event) => {
    event.preventDefault()
    if (!groupForm.name.trim()) { setFormError('Tên nhóm không được để trống.'); return }
    if (editingGroup) {
      run(() => adminService.updateAlternativeGroup(token, editingGroup.groupId, { name: groupForm.name.trim(), description: groupForm.description.trim() || null, isActive: groupForm.isActive, expectedCatalogVersion: groupForm.catalogVersion }), 'Đã cập nhật nhóm kỹ năng tương đương.', () => setEditingGroup(null))
    } else {
      if (!codePattern.test(groupForm.code)) { setFormError('Mã nhóm chỉ gồm chữ thường, số và dấu gạch ngang.'); return }
      run(() => adminService.createAlternativeGroup(token, { code: groupForm.code.trim(), name: groupForm.name.trim(), description: groupForm.description.trim() || null }), 'Đã tạo nhóm kỹ năng tương đương.', () => setGroupForm(emptyGroup))
    }
  }
  const addAlternativeMember = () => {
    if (!selectedGroup || !alternativeSkillId) { setFormError('Chọn nhóm và kỹ năng cần thêm.'); return }
    if (selectedGroup.skills.some((item) => String(item.skillId) === String(alternativeSkillId))) { setFormError('Kỹ năng này đã có trong nhóm.'); return }
    run(() => adminService.addAlternativeGroupMember(token, selectedGroup.groupId, Number(alternativeSkillId)), 'Đã thêm kỹ năng vào nhóm.')
      .then((saved) => { if (saved) setAlternativeSkillId('') })
  }
  const removeAlternativeMember = (skill) => {
    if (!selectedGroup || !window.confirm(`Gỡ “${skill.skillName}” khỏi nhóm kỹ năng tương đương?`)) return
    run(() => adminService.removeAlternativeGroupMember(token, selectedGroup.groupId, skill.skillId), 'Đã gỡ kỹ năng khỏi nhóm.')
  }

  const filteredJobs = catalogTab === 'jobs' ? pageRows : []
  const filteredSkills = catalogTab === 'skills' ? pageRows : []
  const filteredGroups = catalogTab === 'alternatives' ? pageRows : []
  const groupMemberIds = new Set((selectedGroup?.skills || []).map((skill) => skill.skillId))
  const linkedJobs = selectedGroup ? jobs.map((job) => {
    const members = (job.skills || []).filter((skill) => groupMemberIds.has(skill.skillId))
    return members.length >= 2 ? { job, members } : null
  }).filter(Boolean) : []

  return (
    <section className="admin-page admin-catalog-page" data-testid="admin-catalog-page">
      <header className="page-heading">
        <div><p className="eyebrow">DANH MỤC CNTT</p><h1>Vị trí nghề & kỹ năng</h1><p className="muted">Thay đổi được ghi nhật ký và áp dụng cho các lượt phân tích mới.</p></div>
        <div className="admin-actions"><button type="button" className="button button-secondary" disabled={refreshing} onClick={() => refresh(false)}>{refreshing ? 'Đang tải…' : 'Tải lại danh mục'}</button><Link className="button button-secondary" to="/admin/audit">Nhật ký thay đổi</Link></div>
      </header>
      {refreshError && <div role="alert" className="notice error">{refreshError}</div>}
      {notice && <div role="status" className="notice success">{notice}</div>}
      <nav className="admin-catalog-tabs" aria-label="Danh mục quản trị">
        <button type="button" className={`button ${catalogTab === 'jobs' ? 'button-primary' : 'button-secondary'}`} aria-current={catalogTab === 'jobs' ? 'page' : undefined} onClick={() => switchTab('jobs')}>Vị trí nghề</button>
        <button type="button" className={`button ${catalogTab === 'skills' ? 'button-primary' : 'button-secondary'}`} aria-current={catalogTab === 'skills' ? 'page' : undefined} onClick={() => switchTab('skills')}>Kỹ năng</button>
        <button type="button" className={`button ${catalogTab === 'alternatives' ? 'button-primary' : 'button-secondary'}`} aria-current={catalogTab === 'alternatives' ? 'page' : undefined} onClick={() => switchTab('alternatives')}>Nhóm tương đương</button>
      </nav>

      {loadError && <div role="alert" className="notice error">{loadError}</div>}
      {initialLoading ? <div className="panel admin-catalog-loading" role="status">Đang tải danh mục…</div> : (
        <>
          {(catalogTab === 'jobs' || catalogTab === 'skills') && <div className="admin-catalog-master-detail">
            <section className="panel admin-panel admin-catalog-master">
              <div className="admin-catalog-panel-heading"><h2>{catalogTab === 'jobs' ? 'Vị trí nghề CNTT' : 'Kỹ năng'}</h2><button type="button" className="button button-primary" onClick={catalogTab === 'jobs' ? startNewJob : startNewSkill}>Thêm mới</button></div>
              <CatalogFilters search={search} setSearch={(value) => { setSearch(value); setPage(1) }} statusFilter={statusFilter} setStatusFilter={(value) => { setStatusFilter(value); setPage(1) }} />
              {catalogTab === 'jobs' ? <CatalogList items={filteredJobs} selectedId={selectedJobId} getId={(job) => job.jobPositionId} onSelect={(job) => { setSelectedJobId(String(job.jobPositionId)); startNewLink() }} onEdit={startEditJob} renderMeta={(job) => `${job.code} · ${job.category}${job.isActive ? '' : ' · Đã vô hiệu hóa'}`} emptyText="Không tìm thấy vị trí nghề phù hợp." /> : <CatalogList items={filteredSkills} selectedId={selectedSkillId} getId={(skill) => skill.skillId} onSelect={(skill) => setSelectedSkillId(String(skill.skillId))} onEdit={startEditSkill} renderMeta={(skill) => `${skill.code} · ${skill.category}${skill.isActive ? '' : ' · Đã vô hiệu hóa'}`} emptyText="Không tìm thấy kỹ năng phù hợp." />}
              <CatalogPagination count={filteredRows.length} page={effectivePage} setPage={setPage} />
            </section>

            {catalogTab === 'jobs' && <div className="admin-catalog-detail-column">
              <section className="panel admin-panel admin-catalog-detail" data-testid="catalog-editor">
                <div className="admin-catalog-panel-heading"><div><p className="eyebrow">{editingJob ? 'CHỈNH SỬA' : 'TẠO MỚI'}</p><h2>{editingJob ? 'Chỉnh sửa vị trí nghề' : 'Thêm vị trí nghề'}</h2></div>{editingJob && <span className="code-label">{editingJob.code}</span>}</div>
                <form className="admin-form admin-catalog-editor-form" onSubmit={saveJob}>
                  <label>Mã nghề<input data-testid="job-code" maxLength={50} disabled={Boolean(editingJob)} value={jobForm.code} onChange={(event) => setJobForm({ ...jobForm, code: event.target.value })} required /></label>
                  <label>Tên nghề<input data-testid="job-name" maxLength={120} value={jobForm.name} onChange={(event) => setJobForm({ ...jobForm, name: event.target.value })} required /></label>
                  <label>Nhóm<input maxLength={60} value={jobForm.category} onChange={(event) => setJobForm({ ...jobForm, category: event.target.value })} required /></label>
                  <label className="admin-wide">Mô tả<textarea maxLength={1000} value={jobForm.description || ''} onChange={(event) => setJobForm({ ...jobForm, description: event.target.value })} /></label>
                  {editingJob && <label className="admin-check"><input type="checkbox" checked={jobForm.isActive} onChange={(event) => setJobForm({ ...jobForm, isActive: event.target.checked })} /> Đang hoạt động</label>}
                  <EditorNotice error={formError} />
                  <EditorActions saving={saving} editing={Boolean(editingJob)} entityName="nghề" onCancel={startNewJob} />
                </form>
              </section>

              <section className="panel admin-panel admin-catalog-detail admin-catalog-links">
                <div className="admin-catalog-panel-heading"><div><p className="eyebrow">LIÊN KẾT NGHỀ – KỸ NĂNG</p><h2>{selectedJob?.name || 'Chưa chọn nghề'}</h2></div></div>
                {!selectedJob ? <p className="empty-state">Chọn một nghề để quản lý kỹ năng liên kết.</p> : <>
                  <form className="admin-form admin-catalog-link-editor" onSubmit={saveLink}>
                    <label>Kỹ năng<select value={linkSkillId} onChange={(event) => { setLinkSkillId(event.target.value); setEditingLink(null); setFormError('') }}><option value="">Chọn kỹ năng</option>{activeSkills.map((skill) => <option key={skill.skillId} value={skill.skillId}>{skill.name}</option>)}</select></label>
                    <label>Trọng số (1–5)<input type="number" min="1" max="5" step="1" value={importance} onChange={(event) => setImportance(event.target.value)} required /></label>
                    <label className="admin-check"><input type="checkbox" checked={isRequired} onChange={(event) => setIsRequired(event.target.checked)} /> Bắt buộc</label>
                    <EditorNotice error={formError} />
                    <EditorActions saving={saving} editing={Boolean(editingLink)} entityName="liên kết" onCancel={startNewLink} />
                  </form>
                  <div className="admin-list admin-catalog-list">{selectedJob.skills.map((link) => <article className={`admin-item admin-catalog-item ${editingLink?.skillId === link.skillId ? 'is-selected' : ''}`} key={link.skillId}><div><strong>{link.skillName}</strong><span className="code-label">Trọng số {link.importance}/5 · {link.isRequired ? 'Bắt buộc' : 'Ưu tiên'}</span>{!skills.find((skill) => skill.skillId === link.skillId)?.isActive && <small>Kỹ năng đã vô hiệu hóa</small>}</div><div className="admin-actions"><button type="button" className="button button-quiet" onClick={() => startEditLink({ ...link, jobPositionId: selectedJob.jobPositionId })}>Sửa</button><button type="button" className="button button-quiet danger-text" onClick={() => removeLink(link)}>Gỡ</button></div></article>)}{selectedJob.skills.length === 0 && <p className="empty-state">Nghề này chưa có kỹ năng liên kết.</p>}</div>
                </>}
              </section>
            </div>}

            {catalogTab === 'skills' && <section className="panel admin-panel admin-catalog-detail" data-testid="catalog-editor">
              <div className="admin-catalog-panel-heading"><div><p className="eyebrow">{editingSkill ? 'CHỈNH SỬA' : 'TẠO MỚI'}</p><h2>{editingSkill ? 'Chỉnh sửa kỹ năng' : 'Thêm kỹ năng'}</h2></div>{editingSkill && <span className="code-label">{editingSkill.code}</span>}</div>
              <form className="admin-form admin-catalog-editor-form" onSubmit={saveSkill}>
                <label>Mã kỹ năng<input data-testid="skill-code" maxLength={60} disabled={Boolean(editingSkill)} value={skillForm.code} onChange={(event) => setSkillForm({ ...skillForm, code: event.target.value })} required /></label>
                <label>Tên kỹ năng<input data-testid="skill-name" maxLength={100} value={skillForm.name} onChange={(event) => setSkillForm({ ...skillForm, name: event.target.value })} required /></label>
                <label>Nhóm<input maxLength={60} value={skillForm.category} onChange={(event) => setSkillForm({ ...skillForm, category: event.target.value })} required /></label>
                {editingSkill && <label className="admin-check"><input type="checkbox" checked={skillForm.isActive} onChange={(event) => setSkillForm({ ...skillForm, isActive: event.target.checked })} /> Đang hoạt động</label>}
                <EditorNotice error={formError} />
                <EditorActions saving={saving} editing={Boolean(editingSkill)} entityName="kỹ năng" onCancel={startNewSkill} />
              </form>
            </section>}
          </div>}

          {catalogTab === 'alternatives' && <div className="admin-catalog-master-detail">
            <section className="panel admin-panel admin-catalog-master">
              <div className="admin-catalog-panel-heading"><h2>Nhóm kỹ năng tương đương</h2><button type="button" className="button button-primary" onClick={startNewGroup}>Thêm mới</button></div>
              <p className="muted">Các kỹ năng trong một nhóm được xem là lựa chọn HOẶC khi chấm điểm nghề.</p>
              <CatalogFilters search={search} setSearch={(value) => { setSearch(value); setPage(1) }} statusFilter={statusFilter} setStatusFilter={(value) => { setStatusFilter(value); setPage(1) }} />
              <CatalogList items={filteredGroups} selectedId={selectedGroupId} getId={(group) => group.groupId} onSelect={(group) => setSelectedGroupId(String(group.groupId))} onEdit={startEditGroup} renderMeta={(group) => `${group.code}${group.isActive ? '' : ' · Đã vô hiệu hóa'}`} emptyText="Chưa có nhóm tương đương phù hợp." />
              <CatalogPagination count={filteredRows.length} page={effectivePage} setPage={setPage} />
            </section>
            <div className="admin-catalog-detail-column">
              <section className="panel admin-panel admin-catalog-detail" data-testid="catalog-editor">
                <div className="admin-catalog-panel-heading"><div><p className="eyebrow">{editingGroup ? 'CHỈNH SỬA' : 'TẠO MỚI'}</p><h2>{editingGroup ? 'Chỉnh sửa nhóm tương đương' : 'Thêm nhóm tương đương'}</h2></div>{editingGroup && <span className="code-label">{editingGroup.code}</span>}</div>
                <form className="admin-form admin-catalog-editor-form" onSubmit={saveGroup}>
                  <label>Mã nhóm<input maxLength={60} disabled={Boolean(editingGroup)} value={groupForm.code} onChange={(event) => setGroupForm({ ...groupForm, code: event.target.value })} required /></label>
                  <label>Tên nhóm<input maxLength={120} value={groupForm.name} onChange={(event) => setGroupForm({ ...groupForm, name: event.target.value })} required /></label>
                  <label className="admin-wide">Mô tả<textarea maxLength={500} value={groupForm.description || ''} onChange={(event) => setGroupForm({ ...groupForm, description: event.target.value })} /></label>
                  {editingGroup && <label className="admin-check"><input type="checkbox" checked={groupForm.isActive} onChange={(event) => setGroupForm({ ...groupForm, isActive: event.target.checked })} /> Đang hoạt động</label>}
                  <EditorNotice error={formError} />
                  <EditorActions saving={saving} editing={Boolean(editingGroup)} entityName="nhóm" onCancel={startNewGroup} />
                </form>
              </section>
              {selectedGroup && <section className="panel admin-panel admin-catalog-detail admin-catalog-links">
                <div className="admin-catalog-panel-heading"><div><p className="eyebrow">QUAN HỆ HOẶC</p><h2>{selectedGroup.name}</h2></div></div>
                <div className="admin-catalog-member-add"><label>Kỹ năng<select value={alternativeSkillId} onChange={(event) => setAlternativeSkillId(event.target.value)}><option value="">Chọn kỹ năng</option>{activeSkills.filter((skill) => !groupMemberIds.has(skill.skillId)).map((skill) => <option key={skill.skillId} value={skill.skillId}>{skill.name}</option>)}</select></label><button type="button" className="button button-secondary" disabled={saving || !alternativeSkillId} onClick={addAlternativeMember}>Thêm thành viên</button></div>
                <div className="admin-list admin-catalog-list">{selectedGroup.skills.map((skill) => <article className="admin-item admin-catalog-item" key={skill.skillId}><div><strong>{skill.skillName}</strong><span className="code-label">{skill.skillCode}</span></div><button type="button" className="button button-quiet danger-text" disabled={saving} onClick={() => removeAlternativeMember(skill)}>Gỡ</button></article>)}{!selectedGroup.skills.length && <p className="empty-state">Nhóm này chưa có kỹ năng.</p>}</div>
                <h3>Nghề đang áp dụng nhóm (HOẶC)</h3>
                {linkedJobs.length ? <div className="admin-list admin-catalog-list">{linkedJobs.map(({ job, members }) => <article className="admin-item admin-catalog-item" key={job.jobPositionId}><div><strong>{job.name}</strong><span className="code-label">{members.map((skill) => skill.skillName).join(' HOẶC ')}</span></div></article>)}</div> : <p className="empty-state">Chưa có nghề nào liên kết ít nhất hai kỹ năng trong nhóm.</p>}
              </section>}
            </div>
          </div>}
        </>
      )}
    </section>
  )
}
