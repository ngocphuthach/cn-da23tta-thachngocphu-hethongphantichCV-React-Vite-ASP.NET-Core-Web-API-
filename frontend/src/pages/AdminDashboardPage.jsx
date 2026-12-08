import { useEffect, useMemo, useState } from 'react'
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'
import { useAdminAuth } from '../context/useAdminAuth'
import { adminService } from '../services/adminService'
import { ApiError } from '../services/apiClient'
import { useCountUp } from '../hooks/useCountUp'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { ImmersiveThreeScene } from '../components/ImmersiveThreeScene'

function messageFor(error) {
  return error instanceof ApiError
    ? error.payload?.message || 'Không thể tải bảng điều khiển.'
    : 'Không thể kết nối máy chủ.'
}

function AnimatedCount({ value }) {
  const count = useCountUp(value)
  const numeric = Number(value)
  return <>{Math.floor(Math.min(count, numeric)).toLocaleString('vi-VN')}</>
}

const number = (value) => Number(value || 0).toLocaleString('vi-VN')

export function AdminDashboardPage() {
  const { token } = useAdminAuth()
  const reducedMotion = useReducedMotion()
  const [days, setDays] = useState('30')
  const [loadedStats, setLoadedStats] = useState(null)
  const [requestError, setRequestError] = useState(null)

  useEffect(() => {
    let active = true
    adminService.stats(token, days === 'all' ? null : Number(days))
      .then((result) => { if (active) { setLoadedStats({ days, value: result }); setRequestError(null) } })
      .catch((error) => { if (active) setRequestError({ days, message: messageFor(error) }) })
    return () => { active = false }
  }, [token, days])

  const stats = loadedStats?.days === days ? loadedStats.value : null
  const error = requestError?.days === days ? requestError.message : ''

  const completionRate = stats && stats.completedAnalyses + stats.failedAnalyses > 0
    ? Math.round(stats.completedAnalyses / (stats.completedAnalyses + stats.failedAnalyses) * 100)
    : null
  const cards = stats ? [
    ['Người dùng', stats.totalUsers, 'Tổng tài khoản'],
    ['CV', stats.totalCvs, 'Hồ sơ đã lưu'],
    ['Lượt phân tích', stats.totalAnalyses, 'Trong khoảng thời gian chọn'],
    ['Hoàn tất', stats.completedAnalyses, `${completionRate ?? '—'}% trong các lượt đã kết thúc`],
    ['Thất bại / đang chờ', stats.failedAnalyses + stats.pendingAnalyses, `${number(stats.failedAnalyses)} thất bại · ${number(stats.pendingAnalyses)} đang chờ`],
    ['Danh mục', stats.activeJobPositionCount + stats.activeSkillCount + stats.alternativeSkillGroupCount, `${number(stats.activeJobPositionCount)} nghề · ${number(stats.activeSkillCount)} kỹ năng · ${number(stats.alternativeSkillGroupCount)} nhóm tương đương`],
  ] : []
  const trend = useMemo(() => (stats?.analysisTrend || []).map((item) => ({
    ...item,
    date: new Date(`${item.date}T00:00:00`).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }),
  })), [stats])

  return <section className="admin-page">
    <header className="page-heading">
      <ImmersiveThreeScene variant="dashboard" className="cc-admin-dashboard-object" />
      <div><p className="eyebrow">TỔNG QUAN HỆ THỐNG</p><h1>Dashboard</h1><p className="muted">Thống kê tổng hợp từ dữ liệu hệ thống, không hiển thị nội dung CV.</p></div>
      <label className="admin-dashboard-filter">Khoảng thời gian phân tích
        <select value={days} onChange={(event) => setDays(event.target.value)}>
          <option value="7">7 ngày</option><option value="30">30 ngày</option><option value="90">90 ngày</option><option value="365">365 ngày</option><option value="all">Toàn bộ</option>
        </select>
      </label>
    </header>
    {error && <div role="alert" className="notice error">{error}</div>}
    {!stats && !error && <div className="panel empty-state">Đang tải thống kê…</div>}
    {stats && <>
      <div className="admin-stat-grid">{cards.map(([label, value, detail]) => <article className="panel admin-stat-card" key={label}><span>{label}</span><strong><AnimatedCount value={value} /></strong><small>{detail}</small></article>)}</div>
      <p className="muted admin-catalog-meta">Danh mục phiên bản {stats.catalogVersion} · {number(stats.activeJobPositionCount)} nghề và {number(stats.activeSkillCount)} kỹ năng đang hoạt động · {number(stats.alternativeSkillGroupCount)} nhóm kỹ năng tương đương.</p>

      <div className="admin-charts-grid">
        <section className="panel admin-panel admin-chart-panel">
          <h2>Xu hướng phân tích</h2><p className="muted">Tối đa 1.000 lượt gần nhất trong bộ lọc đang chọn.</p>
          {trend.length === 0 ? <div className="empty-state">Chưa có dữ liệu trong khoảng thời gian này.</div> : <div className="admin-chart admin-trend-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={trend}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} width={34} /><Tooltip /><Legend /><Line type="monotone" dataKey="completed" name="Hoàn tất" stroke="var(--success)" strokeWidth={3} isAnimationActive={!reducedMotion} animationDuration={450} /><Line type="monotone" dataKey="failed" name="Thất bại" stroke="var(--danger)" strokeWidth={2} isAnimationActive={!reducedMotion} animationDuration={450} /><Line type="monotone" dataKey="pending" name="Đang chờ" stroke="var(--warning)" strokeWidth={2} isAnimationActive={!reducedMotion} animationDuration={450} /></LineChart></ResponsiveContainer></div>}
        </section>
        <section className="panel admin-panel admin-chart-panel">
          <h2>Nghề xếp hạng đầu</h2><p className="muted">Số lần đứng hạng 1 trong {number(stats.scannedCompletedAnalyses)} phân tích hoàn tất gần nhất (tối đa 1.000).</p>
          {stats.topJobs.length === 0 ? <div className="empty-state">Chưa có kết quả xếp hạng hợp lệ.</div> : <div className="admin-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={stats.topJobs} layout="vertical" margin={{ left: 8, right: 20, top: 4, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="jobPositionName" width={130} tick={{ fontSize: 11 }} /><Tooltip formatter={(value) => [`${number(value)} lượt`, 'Xếp hạng đầu']} /><Bar dataKey="count" name="Xếp hạng đầu" fill="var(--primary)" radius={[0, 5, 5, 0]} isAnimationActive={!reducedMotion} animationDuration={450} /></BarChart></ResponsiveContainer></div>}
        </section>
      </div>

      <section className="panel admin-panel admin-chart-panel">
        <h2>Kỹ năng được nhận diện</h2><p className="muted">Phân loại bằng chứng trong các kết quả đã hoàn tất được quét. Không hiển thị trích dẫn CV.</p>
        {stats.skillUsage.length === 0 ? <div className="empty-state">Chưa có kỹ năng được tổng hợp.</div> : <div className="admin-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={stats.skillUsage} layout="vertical" margin={{ left: 10, right: 24, top: 5, bottom: 5 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="skillName" width={145} tick={{ fontSize: 11 }} /><Tooltip /><Legend /><Bar dataKey="applied" name="Đã áp dụng" stackId="evidence" fill="var(--primary)" isAnimationActive={!reducedMotion} animationDuration={450} /><Bar dataKey="mentioned" name="Được nhắc đến" stackId="evidence" fill="var(--secondary)" isAnimationActive={!reducedMotion} animationDuration={450} /><Bar dataKey="otherVerified" name="Đã đối chiếu" stackId="evidence" fill="var(--warning)" isAnimationActive={!reducedMotion} animationDuration={450} /><Bar dataKey="unverified" name="Chưa đủ thông tin" stackId="evidence" fill="var(--text-muted)" isAnimationActive={!reducedMotion} animationDuration={450} /></BarChart></ResponsiveContainer></div>}
      </section>

      <div className="admin-charts-grid">
        <section className="panel admin-panel admin-chart-panel"><h2>Kỹ năng còn thiếu thường gặp</h2><p className="muted">Số phân tích hoàn tất có đề xuất thiếu kỹ năng đó, mỗi phân tích chỉ đếm một lần.</p>
          {stats.commonMissingSkills.length === 0 ? <div className="empty-state">Chưa có dữ liệu kỹ năng còn thiếu.</div> : <div className="admin-list">{stats.commonMissingSkills.map((skill) => <article className="admin-item" key={skill.skillCode}><strong>{skill.skillName}</strong><span className="code-label">{number(skill.count)} lượt</span></article>)}</div>}
        </section>
        <section className="panel admin-panel admin-chart-panel"><h2>Hoạt động gần đây</h2>
          {stats.recentActivity.length === 0 ? <div className="empty-state">Chưa có hoạt động.</div> : <div className="admin-list">{stats.recentActivity.map((item) => <article className="admin-item" key={item.analysisId}><div><strong>{item.status}</strong><span className="code-label">{new Date(item.createdAt).toLocaleString('vi-VN')} · {item.overallScore == null ? 'Chưa có điểm' : `${item.overallScore}%`}</span></div><span className="code-label">{item.failureCode || ''}</span></article>)}</div>}
        </section>
      </div>
      <p className="muted">Backend và SQL Server đang phản hồi vì dashboard tải được dữ liệu. Trạng thái AI không được hiển thị do chưa có API quản trị cung cấp phép kiểm tra riêng.</p>
    </>}
  </section>
}
