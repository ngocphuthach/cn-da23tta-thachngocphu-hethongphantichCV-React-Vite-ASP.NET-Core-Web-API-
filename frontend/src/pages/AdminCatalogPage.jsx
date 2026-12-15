import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router-dom'
import { useAdminAuth } from '../context/useAdminAuth'
import { adminService } from '../services/adminService'
import { ApiError } from '../services/apiClient'

const codePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const emptyJob = { code: '', name: '', category: '', description: '' }
const emptySkill = { code: '', name: '', category: '' }

function errorText(error) {
  if (error instanceof ApiError) {
    const messages = { 400: 'Dữ liệu chưa hợp lệ. Kiểm tra các trường được đánh dấu.', 401: 'Phiên quản trị đã hết hạn. Vui lòng đăng nhập lại.', 403: 'Tài khoản không có quyền thực hiện thao tác này.', 409: 'Danh mục đã được thay đổi ở nơi khác. Tải lại dữ liệu trước khi lưu.', 429: 'Bạn thao tác quá nhanh. Vui lòng đợi rồi thử lại.', 503: 'Dịch vụ danh mục tạm thời không khả dụng.' }
    return error.payload?.message || messages[error.status] || 'Không thể hoàn tất thao tác. Vui lòng thử lại.'
  }
  return 'Không thể kết nối máy chủ. Vui lòng thử lại sau.'
}

export function AdminCatalogPage() {
  const { token } = useAdminAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const catalogTab = ['skills', 'alternatives'].includes(searchParams.get('tab'))
    ? searchParams.get('tab')
    : 'jobs'
  const [jobs, setJobs] = useState([])
  const [skills, setSkills] = useState([])
  const [selectedJobId, setSelectedJobId] = useState('')
  const [jobForm, setJobForm] = useState(emptyJob)
  const [skillForm, setSkillForm] = useState(emptySkill)
  const [editingJob, setEditingJob] = useState(null)
  const [editingSkill, setEditingSkill] = useState(null)
  const [selectedSkillId, setSelectedSkillId] = useState('')
  const [selectedAlternativeSkillId, setSelectedAlternativeSkillId] = useState('')
  const [groupEdit, setGroupEdit] = useState(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(1)
  const pageSize = 10
  const [alternativeGroups, setAlternativeGroups] = useState([])
  const [alternativeGroupForm, setAlternativeGroupForm] = useState({ code: '', name: '', description: '' })
  const [selectedAlternativeGroupId, setSelectedAlternativeGroupId] = useState('')
  const [importance, setImportance] = useState(3)
  const [isRequired, setIsRequired] = useState(true)
  const [editingLink, setEditingLink] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const selectedJob = jobs.find((item) => String(item.jobPositionId) === String(selectedJobId))
  const activeSkills = useMemo(() => skills.filter((item) => item.isActive), [skills])
  const filteredRows = useMemo(() => {
    const items = catalogTab === 'jobs' ? jobs : skills
    const normalized = search.trim().toLocaleLowerCase('vi')
    return items.filter((item) => (statusFilter === 'all' || String(item.isActive) === statusFilter)
      && (!normalized || `${item.name} ${item.code} ${item.category}`.toLocaleLowerCase('vi').includes(normalized)))
  }, [catalogTab, jobs, search, skills, statusFilter])
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const pageRows = filteredRows.slice((page - 1) * pageSize, page * pageSize)

  const refresh = useCallback(async () => {
    const [jobData, skillData, groupData] = await Promise.all([
      adminService.jobs(token),
      adminService.skills(token),
      adminService.alternativeGroups(token),
    ])
    setJobs(jobData)
    setSkills(skillData)
    setAlternativeGroups(groupData)
    setSelectedJobId((current) => current || String(jobData[0]?.jobPositionId || ''))
    setSelectedAlternativeGroupId((current) => current || String(groupData[0]?.groupId || ''))
  }, [token])

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [jobData, skillData, groupData] = await Promise.all([
          adminService.jobs(token),
          adminService.skills(token),
          adminService.alternativeGroups(token),
        ])
        if (!active) return
        setJobs(jobData)
        setSkills(skillData)
        setAlternativeGroups(groupData)
        setSelectedJobId((current) => current || String(jobData[0]?.jobPositionId || ''))
        setSelectedAlternativeGroupId((current) => current || String(groupData[0]?.groupId || ''))
      } catch (err) { if (active) setError(errorText(err)) }
    }
    load()
    return () => { active = false }
  }, [token])

  const run = async (action, success, afterSave) => {
    setBusy(true); setError(''); setNotice('')
    try {
      await action()
      setNotice(success)
      afterSave?.()
      try { await refresh() } catch { setError('Đã lưu thành công nhưng không tải lại được danh sách. Hãy bấm tải lại để đồng bộ.') }
      return true
    } catch (err) { setError(errorText(err)); return false }
    finally { setBusy(false) }
  }

  const saveJob = (event) => {
    event.preventDefault()
    if (!jobForm.name.trim() || !jobForm.category.trim() || (!editingJob && !codePattern.test(jobForm.code))) {
      setError('Vui lòng nhập tên, nhóm và mã hợp lệ (chữ thường, số, dấu gạch ngang).'); return
    }
    if (editingJob && !jobForm.rowVersion) { setError('Thiếu RowVersion. Hủy sửa và tải lại danh mục trước khi thử lại.'); return }
    const body = editingJob
      ? { name: jobForm.name, category: jobForm.category, description: jobForm.description || null, isActive: jobForm.isActive, rowVersion: jobForm.rowVersion }
      : jobForm
    run(() => editingJob ? adminService.updateJob(token, editingJob.jobPositionId, body) : adminService.createJob(token, body), 'Đã lưu nghề và ghi nhật ký thay đổi.', () => { setEditingJob(null); setJobForm(emptyJob) })
  }

  const editJob = (job) => {
    setEditingJob(job)
    setJobForm({ ...job, isActive: job.isActive })
    setError(''); setNotice('')
  }

  const saveSkill = (event) => {
    event.preventDefault()
    if (!skillForm.name.trim() || !skillForm.category.trim() || (!editingSkill && !codePattern.test(skillForm.code))) {
      setError('Vui lòng nhập tên, nhóm và mã hợp lệ (chữ thường, số, dấu gạch ngang).'); return
    }
    if (editingSkill && !skillForm.rowVersion) { setError('Thiếu RowVersion. Hủy sửa và tải lại danh mục trước khi thử lại.'); return }
    const body = editingSkill
      ? { name: skillForm.name, category: skillForm.category, isActive: skillForm.isActive, rowVersion: skillForm.rowVersion }
      : skillForm
    run(() => editingSkill ? adminService.updateSkill(token, editingSkill.skillId, body) : adminService.createSkill(token, body), 'Đã lưu kỹ năng và ghi nhật ký thay đổi.', () => { setEditingSkill(null); setSkillForm(emptySkill) })
  }

  const saveLink = (event) => {
    event.preventDefault()
    if (!selectedJob || !selectedSkillId) { setError('Chọn một nghề và một kỹ năng đang hoạt động.'); return }
    const existingLink = selectedJob.skills.find((link) => String(link.skillId) === String(selectedSkillId))
    const body = { importance: Number(importance), isRequired, ...(existingLink ? { rowVersion: existingLink.rowVersion } : {}) }
    if (existingLink && !body.rowVersion) { setError('Liên kết thiếu RowVersion. Tải lại danh mục trước khi cập nhật.'); return }
    run(() => adminService.updateLink(token, selectedJob.jobPositionId, Number(selectedSkillId), body), 'Đã cập nhật liên kết nghề-kỹ năng.')
      .then((ok) => { if (ok) { setEditingLink(null); setSelectedSkillId(''); setImportance(3); setIsRequired(true) } })
  }

  const removeLink = (link) => {
    if (!window.confirm(`Gỡ kỹ năng “${link.skillName}” khỏi nghề này?`)) return
    run(() => adminService.removeLink(token, selectedJob.jobPositionId, link.skillId, link.rowVersion), 'Đã gỡ liên kết.')
  }

  const beginEditLink = (link) => {
    setEditingLink(link); setSelectedJobId(String(selectedJob?.jobPositionId || '')); setSelectedSkillId(String(link.skillId)); setImportance(link.importance); setIsRequired(link.isRequired); setError('')
  }

  const saveGroup = (event) => {
    event.preventDefault()
    if (!groupEdit?.name.trim()) { setError('Tên nhóm không được để trống.'); return }
    run(() => adminService.updateAlternativeGroup(token, groupEdit.groupId, { name: groupEdit.name, description: groupEdit.description || null, isActive: groupEdit.isActive, expectedCatalogVersion: groupEdit.catalogVersion }), 'Đã cập nhật nhóm kỹ năng tương đương.', () => setGroupEdit(null))
  }

  const createAlternativeGroup = (event) => {
    event.preventDefault()
    if (!codePattern.test(alternativeGroupForm.code) || !alternativeGroupForm.name.trim()) {
      setError('Vui lòng nhập mã và tên hợp lệ cho nhóm kỹ năng tương đương.')
      return
    }
    run(
      () => adminService.createAlternativeGroup(token, alternativeGroupForm),
      'Đã tạo nhóm kỹ năng tương đương.',
    ).then((ok) => { if (ok) setAlternativeGroupForm({ code: '', name: '', description: '' }) })
  }

  const addAlternativeMember = () => {
    if (!selectedAlternativeGroupId || !selectedAlternativeSkillId) {
      setError('Chọn nhóm kỹ năng tương đương và kỹ năng.')
      return
    }
    run(
      () => adminService.addAlternativeGroupMember(
        token,
        Number(selectedAlternativeGroupId),
        Number(selectedAlternativeSkillId),
      ),
      'Đã thêm kỹ năng vào nhóm tương đương.',
    ).then((ok) => { if (ok) setSelectedAlternativeSkillId('') })
  }

  const removeAlternativeMember = (skill) => {
    if (!selectedAlternativeGroupId) return
    if (!window.confirm(`Gỡ “${skill.skillName}” khỏi nhóm kỹ năng tương đương?`)) return
    run(
      () => adminService.removeAlternativeGroupMember(
        token,
        Number(selectedAlternativeGroupId),
        skill.skillId,
      ),
      'Đã gỡ kỹ năng khỏi nhóm tương đương.',
    )
  }

  return (
    <section className="admin-page">
      <header className="page-heading"><div><p className="eyebrow">DANH MỤC CNTT</p><h1>Vị trí nghề & kỹ năng</h1><p className="muted">Thay đổi được ghi nhật ký và áp dụng cho các lượt phân tích mới.</p></div><Link className="button button-secondary" to="/admin/audit">Nhật ký thay đổi</Link></header>
      {error && <div role="alert" className="notice error">{error}</div>}{notice && <div role="status" className="notice success">{notice}</div>}
      <nav className="admin-catalog-tabs" aria-label="Danh mục quản trị">
        <button type="button" className={`button ${catalogTab === 'jobs' ? 'button-primary' : 'button-secondary'}`} aria-current={catalogTab === 'jobs' ? 'page' : undefined} onClick={() => setSearchParams({ tab: 'jobs' })}>Vị trí nghề</button>
        <button type="button" className={`button ${catalogTab === 'skills' ? 'button-primary' : 'button-secondary'}`} aria-current={catalogTab === 'skills' ? 'page' : undefined} onClick={() => setSearchParams({ tab: 'skills' })}>Kỹ năng</button>
        <button type="button" className={`button ${catalogTab === 'alternatives' ? 'button-primary' : 'button-secondary'}`} aria-current={catalogTab === 'alternatives' ? 'page' : undefined} onClick={() => setSearchParams({ tab: 'alternatives' })}>Nhóm thay thế</button>
      </nav>
      <div className="admin-grid">
        {catalogTab === 'jobs' && <>
        <section id="jobs" className="panel admin-panel"><h2>Vị trí nghề CNTT</h2>
          {!editingJob && <form className="admin-form" onSubmit={saveJob}>
            <label>Mã nghề<input maxLength={50} disabled={Boolean(editingJob)} value={jobForm.code} onChange={(e) => setJobForm({ ...jobForm, code: e.target.value })} required /></label>
            <label>Tên nghề<input maxLength={120} value={jobForm.name} onChange={(e) => setJobForm({ ...jobForm, name: e.target.value })} required /></label>
            <label>Nhóm<input maxLength={60} value={jobForm.category} onChange={(e) => setJobForm({ ...jobForm, category: e.target.value })} required /></label>
            <label className="admin-wide">Mô tả<textarea maxLength={1000} value={jobForm.description || ''} onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })} /></label>
            {editingJob && <label className="admin-check"><input type="checkbox" checked={jobForm.isActive} onChange={(e) => setJobForm({ ...jobForm, isActive: e.target.checked })} /> Đang hoạt động</label>}
            <div className="admin-actions"><button className="button button-primary" disabled={busy}>{editingJob ? 'Lưu nghề' : 'Thêm nghề'}</button>{editingJob && <button type="button" className="button button-quiet" onClick={() => { setEditingJob(null); setJobForm(emptyJob) }}>Hủy sửa</button>}</div>
          </form>}
          <CatalogFilters search={search} setSearch={(value) => { setSearch(value); setPage(1) }} statusFilter={statusFilter} setStatusFilter={setStatusFilter} />
          <div className="admin-list">{pageRows.map((job) => <article className={`admin-item ${!job.isActive ? 'is-inactive' : ''}`} key={job.jobPositionId}><div><strong>{job.name}</strong><span className="code-label">{job.code} · {job.category}{job.isActive ? '' : ' · Đã vô hiệu hóa'}</span>{job.warnings?.map((warning) => <small className="notice warning compact" key={warning}>{warning}</small>)}</div><button type="button" className="button button-quiet" onClick={() => { setSelectedJobId(String(job.jobPositionId)); editJob(job) }}>Sửa</button></article>)}</div>
        </section>
        </>}
        {catalogTab === 'alternatives' && (
        <section className="panel admin-panel" style={{ gridColumn: '1 / -1' }}>
          <h2>Nhóm kỹ năng tương đương</h2>
          <p className="muted">Nhóm gồm các kỹ năng có thể thay thế nhau đối với một yêu cầu nghề nghiệp. Ứng viên chỉ cần đáp ứng một kỹ năng phù hợp để đạt điểm của nhóm.</p>
          <form className="admin-form" onSubmit={createAlternativeGroup}>
            <label>Mã nhóm<input maxLength={60} value={alternativeGroupForm.code} onChange={(event) => setAlternativeGroupForm({ ...alternativeGroupForm, code: event.target.value })} required /></label>
            <label>Tên nhóm<input maxLength={120} value={alternativeGroupForm.name} onChange={(event) => setAlternativeGroupForm({ ...alternativeGroupForm, name: event.target.value })} required /></label>
            <label className="admin-wide">Mô tả<textarea maxLength={500} value={alternativeGroupForm.description} onChange={(event) => setAlternativeGroupForm({ ...alternativeGroupForm, description: event.target.value })} /></label>
            <div className="admin-actions"><button className="button button-primary" disabled={busy}>Thêm nhóm</button></div>
          </form>
          <div className="admin-form admin-link-select">
            <label>Nhóm<select value={selectedAlternativeGroupId} onChange={(event) => setSelectedAlternativeGroupId(event.target.value)}>{alternativeGroups.map((group) => <option key={group.groupId} value={group.groupId}>{group.name}</option>)}</select></label>
            <label>Kỹ năng<select value={selectedAlternativeSkillId} onChange={(event) => setSelectedAlternativeSkillId(event.target.value)}><option value="">Chọn kỹ năng</option>{activeSkills.map((skill) => <option key={skill.skillId} value={skill.skillId}>{skill.name}</option>)}</select></label>
            <button type="button" className="button button-primary" onClick={addAlternativeMember} disabled={busy}>Thêm vào nhóm</button>
          </div>
          {(() => {
            const group = alternativeGroups.find((item) => String(item.groupId) === String(selectedAlternativeGroupId))
            if (!group) return <p className="empty-state">Chưa có nhóm kỹ năng tương đương.</p>
            const memberIds = new Set(group.skills.map((skill) => skill.skillId))
            const linkedJobs = jobs.map((job) => {
              const members = (job.skills || []).filter((skill) => memberIds.has(skill.skillId))
              if (members.length < 2) return null
              const representative = [...members].sort((a, b) => Number(b.isRequired) - Number(a.isRequired) || b.importance - a.importance)[0]
              return { job, members, representative }
            }).filter(Boolean)
            return (
              <div>
                <div className="notice info" style={{ marginBottom: 16 }}>
                  <strong>{group.name}: {group.skills.map((skill) => skill.skillName).join(' HOẶC ') || 'chưa có thành viên'}</strong>
                  <p style={{ margin: '6px 0' }}>Trong từng nghề, hệ thống chỉ áp dụng nhóm khi có ít nhất hai thành viên được liên kết. Bằng chứng của một thành viên là đủ; trọng số nhóm lấy từ liên kết bắt buộc trước, sau đó ưu tiên mức Importance cao nhất. Các thành viên không bị cộng điểm riêng lẻ.</p>
                  <small>Ví dụ quy tắc (không phải dữ liệu danh mục): AWS HOẶC Azure HOẶC GCP.</small>
                </div>
                <button type="button" className="button button-secondary" onClick={() => setGroupEdit({ ...group })}>Sửa tên, mô tả, trạng thái nhóm</button>
                <div className="admin-list">
                {group.skills.map((skill) => (
                  <article className="admin-item" key={skill.skillId}>
                    <div><strong>{skill.skillName}</strong><span className="code-label">{skill.skillCode}</span></div>
                  <button type="button" className="text-button danger-text" onClick={() => removeAlternativeMember(skill)}>Gỡ</button>
                  </article>
                ))}
                {group.skills.length === 0 && <p className="empty-state">Nhóm này chưa có kỹ năng tương đương.</p>}
                </div>
                <h3>Nghề đang áp dụng nhóm (HOẶC)</h3>
                {linkedJobs.length === 0 ? <p className="empty-state">Chưa có nghề nào liên kết ít nhất hai thành viên của nhóm.</p> : <div className="admin-list">{linkedJobs.map(({ job, members, representative }) => <article className="admin-item" key={job.jobPositionId}><div><strong>{job.name}</strong><span className="code-label">{members.map((skill) => skill.skillName).join(' HOẶC ')}</span><small>{representative.isRequired ? 'Bắt buộc' : 'Ưu tiên'} · trọng số nhóm {representative.importance}/5</small></div></article>)}</div>}
              </div>
            )
          })()}
        </section>
        )}

        {catalogTab === 'skills' && <>
        <section id="skills" className="panel admin-panel"><h2>Kỹ năng</h2>
          {!editingSkill && <form className="admin-form" onSubmit={saveSkill}>
            <label>Mã kỹ năng<input maxLength={60} disabled={Boolean(editingSkill)} value={skillForm.code} onChange={(e) => setSkillForm({ ...skillForm, code: e.target.value })} required /></label>
            <label>Tên kỹ năng<input maxLength={100} value={skillForm.name} onChange={(e) => setSkillForm({ ...skillForm, name: e.target.value })} required /></label>
            <label>Nhóm<input maxLength={60} value={skillForm.category} onChange={(e) => setSkillForm({ ...skillForm, category: e.target.value })} required /></label>
            {editingSkill && <label className="admin-check"><input type="checkbox" checked={skillForm.isActive} onChange={(e) => setSkillForm({ ...skillForm, isActive: e.target.checked })} /> Đang hoạt động</label>}
            <div className="admin-actions"><button className="button button-primary" disabled={busy}>{editingSkill ? 'Lưu kỹ năng' : 'Thêm kỹ năng'}</button>{editingSkill && <button type="button" className="button button-quiet" onClick={() => { setEditingSkill(null); setSkillForm(emptySkill) }}>Hủy sửa</button>}</div>
          </form>}
          <CatalogFilters search={search} setSearch={(value) => { setSearch(value); setPage(1) }} statusFilter={statusFilter} setStatusFilter={setStatusFilter} />
          <div className="admin-list">{pageRows.map((skill) => <article className={`admin-item ${!skill.isActive ? 'is-inactive' : ''}`} key={skill.skillId}><div><strong>{skill.name}</strong><span className="code-label">{skill.code} · {skill.category}{skill.isActive ? '' : ' · Đã vô hiệu hóa'}</span></div><button className="button button-quiet" onClick={() => { setEditingSkill(skill); setSkillForm({ ...skill }); setError('') }}>Sửa</button></article>)}</div>
        </section>
        </>}
      </div>

      {catalogTab === 'jobs' && (
      <section className="panel admin-panel section-block"><h2>Liên kết kỹ năng với nghề</h2>
        <div className="admin-form admin-link-select"><label>Nghề<select value={selectedJobId} onChange={(e) => { setSelectedJobId(e.target.value); setEditingLink(null) }}>{jobs.map((job) => <option key={job.jobPositionId} value={job.jobPositionId}>{job.name}{job.isActive ? '' : ' (đã tắt)'}</option>)}</select></label>
          <form className="admin-form admin-link-form" onSubmit={saveLink}><label>Kỹ năng<select value={selectedSkillId} onChange={(e) => setSelectedSkillId(e.target.value)}><option value="">Chọn kỹ năng</option>{activeSkills.map((skill) => <option key={skill.skillId} value={skill.skillId}>{skill.name}</option>)}</select></label><label>Trọng số 1–5<input type="number" min="1" max="5" value={importance} onChange={(e) => setImportance(e.target.value)} required /></label><label className="admin-check"><input type="checkbox" checked={isRequired} onChange={(e) => setIsRequired(e.target.checked)} /> Bắt buộc</label><button className="button button-primary" disabled={busy}>{editingLink ? 'Lưu liên kết' : 'Thêm / cập nhật liên kết'}</button></form></div>
        {!selectedJob ? <p className="muted">Chưa có nghề để quản lý.</p> : <div className="table-panel"><table className="admin-table"><thead><tr><th>Kỹ năng</th><th>Trọng số</th><th>Bắt buộc</th><th>Thao tác</th></tr></thead><tbody>{selectedJob.skills.map((link) => <tr key={link.skillId}><td>{link.skillName}{!skills.find((skill) => skill.skillId === link.skillId)?.isActive && <small> · kỹ năng đã tắt</small>}</td><td>{link.importance}</td><td>{link.isRequired ? 'Có' : 'Không'}</td><td><button className="text-button" onClick={() => beginEditLink(link)}>Sửa</button><button className="text-button danger-text" onClick={() => removeLink(link)}>Gỡ</button></td></tr>)}</tbody></table>{selectedJob.skills.length === 0 && <p className="empty-state">Nghề này chưa có kỹ năng liên kết.</p>}</div>}
      </section>
      )}
      {(pageCount > 1 || filteredRows.length > pageSize) && <div className="admin-catalog-pagination"><span>{filteredRows.length} mục · trang {page}/{pageCount}</span><button className="button button-secondary" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Trước</button><button className="button button-secondary" disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)}>Sau</button></div>}
      {editingJob && <EditDialog title="Sửa vị trí nghề" busy={busy} onClose={() => { setEditingJob(null); setJobForm(emptyJob); setError('') }}><form className="admin-form" onSubmit={saveJob}><label>Mã nghề<input value={jobForm.code} disabled /></label><label>Tên nghề<input maxLength={120} value={jobForm.name} onChange={(e) => setJobForm({ ...jobForm, name: e.target.value })} required /></label><label>Nhóm<input maxLength={60} value={jobForm.category} onChange={(e) => setJobForm({ ...jobForm, category: e.target.value })} required /></label><label className="admin-wide">Mô tả<textarea maxLength={1000} value={jobForm.description || ''} onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })} /></label><label className="admin-check"><input type="checkbox" checked={jobForm.isActive} onChange={(e) => setJobForm({ ...jobForm, isActive: e.target.checked })} /> Đang hoạt động</label><DialogActions busy={busy} onCancel={() => setEditingJob(null)} /></form></EditDialog>}
      {editingSkill && <EditDialog title="Sửa kỹ năng" busy={busy} onClose={() => { setEditingSkill(null); setSkillForm(emptySkill); setError('') }}><form className="admin-form" onSubmit={saveSkill}><label>Mã kỹ năng<input value={skillForm.code} disabled /></label><label>Tên kỹ năng<input maxLength={100} value={skillForm.name} onChange={(e) => setSkillForm({ ...skillForm, name: e.target.value })} required /></label><label>Nhóm<input maxLength={60} value={skillForm.category} onChange={(e) => setSkillForm({ ...skillForm, category: e.target.value })} required /></label><label className="admin-check"><input type="checkbox" checked={skillForm.isActive} onChange={(e) => setSkillForm({ ...skillForm, isActive: e.target.checked })} /> Đang hoạt động</label><DialogActions busy={busy} onCancel={() => setEditingSkill(null)} /></form></EditDialog>}
      {editingLink && <EditDialog title="Sửa liên kết nghề – kỹ năng" busy={busy} onClose={() => setEditingLink(null)}><form className="admin-form" onSubmit={saveLink}><label>Nghề<input value={selectedJob?.name || ''} disabled /></label><label>Kỹ năng<input value={editingLink.skillName} disabled /></label><label>Trọng số<input type="number" min="1" max="5" value={importance} onChange={(e) => setImportance(e.target.value)} required /></label><label className="admin-check"><input type="checkbox" checked={isRequired} onChange={(e) => setIsRequired(e.target.checked)} /> Bắt buộc</label><DialogActions busy={busy} onCancel={() => setEditingLink(null)} /></form></EditDialog>}
      {groupEdit && <EditDialog title="Sửa nhóm kỹ năng tương đương" busy={busy} onClose={() => setGroupEdit(null)}><form className="admin-form" onSubmit={saveGroup}><label>Mã nhóm<input value={groupEdit.code} disabled /></label><label>Tên nhóm<input maxLength={120} value={groupEdit.name} onChange={(e) => setGroupEdit({ ...groupEdit, name: e.target.value })} required /></label><label className="admin-wide">Mô tả<textarea maxLength={500} value={groupEdit.description || ''} onChange={(e) => setGroupEdit({ ...groupEdit, description: e.target.value })} /></label><label className="admin-check"><input type="checkbox" checked={groupEdit.isActive} onChange={(e) => setGroupEdit({ ...groupEdit, isActive: e.target.checked })} /> Đang hoạt động</label><DialogActions busy={busy} onCancel={() => setGroupEdit(null)} /></form></EditDialog>}
    </section>
  )
}

function CatalogFilters({ search, setSearch, statusFilter, setStatusFilter }) {
  return <div className="admin-catalog-filters"><label>Tìm kiếm<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tên, mã hoặc nhóm" /></label><label>Trạng thái<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">Tất cả</option><option value="true">Đang hoạt động</option><option value="false">Đã vô hiệu hóa</option></select></label></div>
}

function DialogActions({ busy, onCancel }) {
  return <div className="admin-actions admin-dialog-actions"><button className="button button-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button><button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>Hủy</button></div>
}

function EditDialog({ title, busy, onClose, children }) {
  return createPortal(<div className="catalog-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}><section className="catalog-edit-dialog" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button type="button" className="button button-secondary" disabled={busy} onClick={onClose} aria-label="Đóng">×</button></header>{children}</section></div>, document.body)
}
