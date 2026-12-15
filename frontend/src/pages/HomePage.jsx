import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { BrandMark } from '../components/BrandMark'
import { ThreeUIAction } from '../components/ThreeUIVisual'
import { ImmersiveThreeScene } from '../components/ImmersiveThreeScene'
import {
  ArrowRightIcon,
  BriefcaseIcon,
  CompassIcon,
  FileTextIcon,
  ShieldCheckIcon,
  TrendingUpIcon,
} from '../components/Icons'

const FEATURES = [
  ['01', 'Phân tích CV', 'Trích xuất kỹ năng, đối chiếu nội dung được trình bày và tính điểm phù hợp theo trọng số.', FileTextIcon],
  ['02', 'Khám phá nghề', 'Tìm hiểu danh mục nghề IT và những kỹ năng liên quan.', CompassIcon],
  ['03', 'Lộ trình phát triển', 'Xác định khoảng cách kỹ năng và từng bước thực hành.', TrendingUpIcon],
  ['04', 'So khớp tuyển dụng', 'Đối chiếu yêu cầu bắt buộc và ưu tiên với nội dung CV.', BriefcaseIcon],
]

const PROCESS_STEPS = [
  ['Tải hồ sơ', 'PDF, DOCX hoặc nhập nội dung CV.'],
  ['Xem kết quả', 'AI trích xuất; Backend xác minh điểm theo danh mục.'],
  ['Lên kế hoạch', 'Chọn nghề mục tiêu, xác định kỹ năng thiếu và học có trọng tâm.'],
]

const PREVIEW_SKILLS = [
  ['C#', 100],
  ['ASP.NET Core', 90],
  ['SQL Server', 80],
  ['REST API', 20],
]

export function HomePage() {
  const { token } = useAuth()
  const navigate = useNavigate()
  const target = token ? '/workspace' : '/register'

  return (
    <div className="cc-landing">
      <header className="cc-site-header">
        <Link className="cc-logo" to="/">
          <BrandMark />
          <span>
            Career<span className="cc-logo-accent">Compass</span>
            <small>ĐỊNH HƯỚNG NGHỀ NGHIỆP</small>
          </span>
        </Link>

        <nav aria-label="Điều hướng trang chủ">
          <a href="#tools">Công cụ</a>
          <a href="#process">Quy trình</a>
          <a href="#privacy">Quyền riêng tư</a>
        </nav>

        <div className="cc-header-actions">
          {!token && <Link to="/login">Đăng nhập</Link>}
          <Link className="button button-primary" to={target}>
            {token ? 'Workspace' : 'Bắt đầu'} <ArrowRightIcon size={17} />
          </Link>
        </div>
      </header>

      <main>
        <section className="cc-hero">
          <div className="cc-hero-copy">
            <p className="cc-kicker">
              <span /> ĐỊNH HƯỚNG NGHỀ NGHIỆP CNTT
            </p>
            <h1>
              Biết mình đang ở đâu.
              <br />
              <em>Chọn hướng đi tiếp theo.</em>
            </h1>
            <p>
              Biến CV thành bản đồ kỹ năng. Hiểu điểm mạnh, khám phá nghề nghiệp phù hợp và từng bước hoàn thiện hồ sơ
              của bạn.
            </p>
            <div className="cc-actions">
              <ThreeUIAction label="Bắt đầu phân tích" onClick={() => navigate(target)} className="cc-home-action" />
              <a className="button button-secondary" href="#tools">
                Khám phá công cụ
              </a>
            </div>
            <div className="cc-hero-note">
              <ShieldCheckIcon size={20} /> Kết quả dựa trên nội dung được trình bày trong CV, không phải chứng nhận năng lực.
            </div>
          </div>

          <div className="cc-hero-visual" aria-label="Minh họa kết quả phân tích">
            <ImmersiveThreeScene variant="hero" className="cc-home-object" eager />
            <div className="cc-visual-grid" />
            <div className="cc-visual-label">
              <span className="cc-dot" /> GỢI Ý NGHỀ NGHIỆP <span>MINH HỌA</span>
            </div>
            <div className="cc-preview-main">
              <div>
                <small>ĐIỂM KHỚP KỸ NĂNG</small>
                <h2>Lập trình viên Backend</h2>
                <p>Ví dụ kết quả phân tích kỹ năng</p>
              </div>
              <div className="cc-preview-ring">
                <strong>
                  83<span>%</span>
                </strong>
                <small>ĐIỂM KHỚP</small>
              </div>
            </div>
            <div className="cc-preview-skills">
              {PREVIEW_SKILLS.map(([name, percent]) => (
                <div key={name}>
                  <span>{name}</span>
                  <div>
                    <i style={{ width: `${percent}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="cc-visual-footer">
              <span>01 / Kỹ năng</span>
              <span>02 / Đối chiếu</span>
              <span>03 / Lộ trình</span>
            </div>
            <div className="cc-float-tag">
              <CompassIcon size={28} />
              <span>
                Hướng đi tiếp theo
                <small>Khám phá nghề IT</small>
              </span>
            </div>
          </div>
        </section>

        <section className="cc-landing-strip">
          <span>PHÂN TÍCH DỰA TRÊN DỮ LIỆU</span>
          <strong>CV + AI</strong>
          <span>·</span>
          <strong>Evidence Verification</strong>
          <span>·</span>
          <strong>Weighted Scoring</strong>
        </section>

        <section id="tools" className="cc-landing-section">
          <p className="cc-kicker">01 / CÔNG CỤ</p>
          <h2>Mọi thứ cần cho hành trình của bạn.</h2>
          <div className="cc-feature-grid">
            {FEATURES.map(([num, title, desc, Icon]) => (
              <article className="cc-tool-card" key={num}>
                <div className="cc-feature-top">
                  <span>{num}</span>
                  <Icon size={30} />
                </div>
                <h3>{title}</h3>
                <p>{desc}</p>
                <Link to={target}>
                  Khám phá <ArrowRightIcon size={17} />
                </Link>
              </article>
            ))}
          </div>
        </section>

        <section id="process" className="cc-landing-section cc-process">
          <div>
            <p className="cc-kicker">02 / QUY TRÌNH</p>
            <h2>Từ một CV đến một kế hoạch.</h2>
            <p>Ba bước rõ ràng, cùng một không gian làm việc.</p>
          </div>
          <div>
            {PROCESS_STEPS.map(([title, desc], index) => (
              <article key={title}>
                <span>0{index + 1}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{desc}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section id="privacy" className="cc-landing-section cc-privacy">
          <ShieldCheckIcon size={44} />
          <div>
            <h2>Hiểu đúng dữ liệu của bạn.</h2>
            <p>
              Hệ thống kiểm tra quyền truy cập, hạn chế dữ liệu cá nhân trước khi gọi AI và chỉ dùng kết quả để hỗ trợ
              tư vấn. Không đưa thông tin nhạy cảm không cần thiết vào CV dùng thử. Điểm phù hợp không đảm bảo kết
              quả tuyển dụng.
            </p>
          </div>
        </section>

        <section className="cc-landing-section cc-final-cta">
          <p className="cc-kicker">YOUR NEXT MOVE</p>
          <h2>Sẵn sàng cho bước tiếp theo?</h2>
          <Link to={target} className="button button-primary">
            Mở Career Compass <ArrowRightIcon size={19} />
          </Link>
        </section>
      </main>

      <footer className="cc-site-footer">
        <Link to="/" className="cc-logo">
          <BrandMark />
          Career Compass
        </Link>
        <p>Đồ án chuyên ngành · Phân tích CV và tư vấn nghề nghiệp CNTT</p>
        <Link to="/admin/login">Quản trị</Link>
      </footer>
    </div>
  )
}
