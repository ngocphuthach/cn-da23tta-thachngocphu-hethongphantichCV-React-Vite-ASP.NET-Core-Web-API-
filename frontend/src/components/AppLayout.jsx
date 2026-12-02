import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { BrandMark } from './BrandMark'
import {
  BriefcaseIcon,
  ClockIcon,
  CompassIcon,
  FileTextIcon,
  TrendingUpIcon,
  UserIcon,
} from './Icons'

export function AppLayout() {
  const { user, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const recruiter =
    location.pathname === '/cvs' && new URLSearchParams(location.search).get('tab') === 'recruiter'

  const logout = () => {
    signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="app-shell app-shell-sidebar cc-shell">
      <aside className="app-sidebar">
        <NavLink to="/" className="app-brand">
          <BrandMark />
          <span>
            Career Compass<small>WORKSPACE</small>
          </span>
        </NavLink>

        <span className="cc-nav-caption">KHÔNG GIAN LÀM VIỆC</span>

        <nav className="app-sidebar-nav" aria-label="Điều hướng chính">
          <NavLink to="/workspace">
            <TrendingUpIcon />
            <span>Tổng quan</span>
          </NavLink>
          <NavLink to="/cvs" className={({ isActive }) => (isActive && !recruiter ? 'active' : undefined)}>
            <FileTextIcon />
            <span>Phân tích CV</span>
          </NavLink>
          <Link
            to="/cvs?tab=recruiter"
            className={recruiter ? 'active' : undefined}
            aria-current={recruiter ? 'page' : undefined}
          >
            <BriefcaseIcon />
            <span>So khớp tuyển dụng</span>
          </Link>
          <NavLink to="/career">
            <CompassIcon />
            <span>Career Studio</span>
          </NavLink>
          <NavLink to="/history">
            <ClockIcon />
            <span>Lịch sử</span>
          </NavLink>
          <NavLink to="/profile">
            <UserIcon />
            <span>Hồ sơ cá nhân</span>
          </NavLink>
        </nav>

        <div className="app-account-panel">
          <span className="app-account-avatar" aria-hidden="true">
            {user?.fullName?.trim().charAt(0).toUpperCase() || 'U'}
          </span>
          <span className="app-account-copy">
            <strong>{user?.fullName || 'Tài khoản'}</strong>
            <small>Tài khoản cá nhân</small>
          </span>
          <button className="button button-quiet" onClick={logout}>
            Đăng xuất
          </button>
        </div>
      </aside>

      <div className="app-main-column">
        <header className="app-content-topbar">
          <span className="cc-breadcrumb">
            Career Compass <b>/</b> Workspace
          </span>
          <Link to="/profile" className="cc-profile-link">
            <span className="cc-dot" />
            {user?.fullName || 'Tài khoản'}
          </Link>
        </header>

        <main key={location.pathname} className="page-content app-page-content route-enter">
          <Outlet />
        </main>

        <footer className="footer app-footer">
          <small>Career Compass · Điểm số phản ánh nội dung CV và chỉ mang tính tham khảo.</small>
          <Link to="/">Trang chủ</Link>
        </footer>
      </div>
    </div>
  )
}
