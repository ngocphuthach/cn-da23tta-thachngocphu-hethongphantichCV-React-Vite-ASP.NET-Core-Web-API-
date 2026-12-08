import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { ImmersiveThreeScene } from './ImmersiveThreeScene'
import '../styles/ai-scanner.css'
import {
  RefreshCwIcon,
  SparklesIcon,
} from './Icons'

export function AiScanningPanel({ mode = 'cv', status = 'Processing', title, message, tip, fullScreen = false, active = true, onRetry, onDismiss }) {
  const reducedMotion = useReducedMotion()
  const panelRef = useRef(null)

  const defaultTitle = mode === 'recruiter'
    ? 'AI đang đối chiếu CV với tiêu chí Nhà tuyển dụng'
    : 'AI đang quét & phân tích chuyên sâu CV của bạn'

  const isPending = status === 'Pending'
  const isFailed = status === 'Failed'
  const stateLabel = isFailed ? 'Phân tích thất bại' : isPending ? 'Đang chờ xử lý' : 'Backend đang xử lý'
  const defaultMessage = isPending
    ? 'Yêu cầu đã được tiếp nhận và đang chờ đến lượt xử lý.'
    : 'Hệ thống đang phân tích hồ sơ. Thời gian còn lại phụ thuộc vào dịch vụ xử lý.'

  useEffect(() => {
    if (!fullScreen) return undefined
    panelRef.current?.focus()
    return undefined
  }, [fullScreen])

  if (fullScreen) {
    const scanner = (
      <section
        ref={panelRef}
        className={`ai-scanner-fullscreen${isFailed ? ' is-failed' : ''}${reducedMotion ? ' is-reduced-motion' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-scanner-title"
        aria-describedby="ai-scanner-message"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return
          const focusable = [...event.currentTarget.querySelectorAll('button:not(:disabled)')]
          if (!focusable.length) {
            event.preventDefault()
            return
          }
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }}
      >
        <div className="ai-scanner-space-grid" aria-hidden="true" />
        <header className="ai-scanner-topbar">
          <div className="ai-scanner-brand">
            <span className="ai-scanner-brand-mark"><SparklesIcon size={18} /></span>
            <span>Career Compass <small>AI DOCUMENT SCANNER</small></span>
          </div>
          <span className={`ai-scanner-status${isPending ? ' is-pending' : isFailed ? ' is-failed' : ''}`}>
            <i aria-hidden="true" /> {stateLabel}
          </span>
        </header>

        <div className="ai-scanner-main">
          <div className="ai-scanner-heading">
            <p className="ai-scanner-eyebrow">DEEP SPACE · PHÂN TÍCH HỒ SƠ</p>
            <h1 id="ai-scanner-title">{isFailed ? 'Chưa thể hoàn tất phân tích' : title || 'AI đang phân tích hồ sơ của bạn'}</h1>
            <p id="ai-scanner-message">{isFailed ? message || 'Đã xảy ra lỗi khi phân tích. CV của bạn vẫn được giữ trong danh sách.' : message || defaultMessage}</p>
          </div>

          <div className="ai-scanner-workspace">
            <aside className="ai-scanner-side-card ai-scanner-side-left">
              <span className="ai-scanner-panel-icon"><RefreshCwIcon size={16} /></span>
              <small>TRẠNG THÁI YÊU CẦU</small>
              <strong>{isFailed ? 'Đã dừng' : isPending ? 'Đã tiếp nhận' : 'Đang xử lý'}</strong>
              <span>{isFailed ? 'Có thể thử lại từ CV này.' : isPending ? 'Đang chờ backend nhận tác vụ.' : 'Backend đang chờ dịch vụ phân tích trả kết quả.'}</span>
            </aside>

            <div className={`ai-scanner-document-stage${isPending ? ' is-pending' : ''}`} aria-hidden="true">
              <div className="ai-scanner-stage-orbit ai-scanner-stage-orbit-one" />
              <div className="ai-scanner-stage-orbit ai-scanner-stage-orbit-two" />
              {!isFailed && (
                <ImmersiveThreeScene
                  variant={isPending ? 'scan-pending' : 'scan'}
                  active={active}
                  eager
                  className="cc-scanner-full-object"
                />
              )}
              <div className={`ai-scan-doc-wrap ai-scanner-css-document${!reducedMotion && !isPending && !isFailed ? ' is-scanning' : ''}`}>
                <div className="ai-scan-doc">
                  {!reducedMotion && !isPending && !isFailed && <div className="ai-scan-doc-beam" />}
                  <div className="ai-scan-doc-top">
                    <span className="ai-scan-avatar" />
                    <div className="ai-scan-title-lines"><span className="ai-scan-line w-75" /><span className="ai-scan-line w-50 muted-line" /></div>
                  </div>
                  <div className="ai-scan-doc-body">
                    <span className="ai-scan-line w-90" /><span className="ai-scan-line w-80" /><span className="ai-scan-line w-65" />
                    <div className="ai-scan-chips"><span className="ai-scan-chip" /><span className="ai-scan-chip" /><span className="ai-scan-chip" /></div>
                    <span className="ai-scan-line w-85" /><span className="ai-scan-line w-60" />
                  </div>
                </div>
              </div>
              <span className="ai-scanner-data-point point-one" /><span className="ai-scanner-data-point point-two" /><span className="ai-scanner-data-point point-three" />
              <span className="ai-scanner-stage-label">CV · CAREER PROFILE</span>
            </div>

            <aside className="ai-scanner-side-card ai-scanner-side-right">
              <span className="ai-scanner-panel-icon is-purple"><SparklesIcon size={16} /></span>
              <small>KẾT QUẢ PHÂN TÍCH</small>
              <strong>{isFailed ? 'Cần thử lại' : 'Chưa có kết quả'}</strong>
              <span>{isFailed ? 'Lượt này đã kết thúc. Bạn có thể gửi lại yêu cầu.' : 'Kết quả sẽ xuất hiện sau khi backend hoàn tất.'}</span>
              {!isPending && !isFailed && tip && <p className="ai-scanner-tip"><SparklesIcon size={13} /> {tip}</p>}
            </aside>
          </div>

          <div className="ai-scanner-bottomline">
            <span className="ai-scanner-live-dot" aria-hidden="true" />
            <span>{isFailed ? 'CV vẫn được giữ trong danh sách của bạn.' : isPending ? 'Đang chờ xử lý · chưa có phần trăm tiến độ.' : 'Đang xử lý · backend không cung cấp phần trăm tiến độ.'}</span>
          </div>

          {isFailed && (
            <div className="ai-scanner-failure-actions">
              <button type="button" className="button button-primary" onClick={onRetry}>Thử phân tích lại</button>
              <button type="button" className="button button-secondary" onClick={onDismiss}>Về danh sách CV</button>
            </div>
          )}
        </div>
        <p className="ai-scanner-privacy-note">Giao diện này chỉ theo dõi trạng thái thực do Backend trả về; không tạo tiến độ hoặc kết quả giả.</p>
      </section>
    )

    return createPortal(scanner, document.body)
  }

  return (
    <div className={`ai-scanner-panel ${isPending ? 'is-pending' : 'is-processing'}`} role="status" aria-live="polite">
      <div className="ai-scanner-layout">
        <div className="ai-scan-doc-wrap" aria-hidden="true">
          {!isPending && !reducedMotion && <ImmersiveThreeScene variant="scan" active={active} className="cc-scan-object" />}
          <div className={`ai-scan-doc ${!reducedMotion && !isPending ? 'is-scanning' : ''}`}>
            {!reducedMotion && !isPending && <div className="ai-scan-doc-beam" />}
            <div className="ai-scan-doc-top">
              <span className="ai-scan-avatar" />
              <div className="ai-scan-title-lines">
                <span className="ai-scan-line w-75" />
                <span className="ai-scan-line w-50 muted-line" />
              </div>
            </div>
            <div className="ai-scan-doc-body">
              <span className="ai-scan-line w-90" />
              <span className="ai-scan-line w-80" />
              <span className="ai-scan-line w-65" />
              <div className="ai-scan-chips">
                <span className="ai-scan-chip" />
                <span className="ai-scan-chip" />
                <span className="ai-scan-chip" />
              </div>
              <span className="ai-scan-line w-85" />
              <span className="ai-scan-line w-60" />
            </div>
          </div>
          <div className="ai-scan-orbit-badge">
            {isPending ? <RefreshCwIcon size={14} /> : <SparklesIcon size={14} />}
          </div>
        </div>

        <div className="ai-scanner-content">
          <div className="ai-scanner-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div className={`pulse-radar-dot ${isPending ? 'is-muted' : ''}`} />
              <strong style={{ fontSize: '1.05rem', color: 'var(--ink)' }}>
                {title || defaultTitle}
              </strong>
              <span className="badge-ai" style={{ fontSize: '0.72rem' }}>
                <RefreshCwIcon size={12} className={isPending ? '' : 'spin'} /> {stateLabel}
              </span>
            </div>
            <p style={{ margin: '6px 0 0', fontSize: '0.86rem', color: 'var(--muted)' }}>
              {message || defaultMessage}
            </p>
          </div>

          <div className="ai-scan-progress-track" aria-label={stateLabel}>
            {!reducedMotion && !isPending && <div className="ai-scan-indeterminate" />}
          </div>

          <p className="ai-scan-note">
            {isPending
              ? 'Chưa bắt đầu xử lý. Trạng thái sẽ cập nhật khi backend nhận tác vụ.'
              : 'Tiến trình chi tiết không được backend cung cấp; thanh này chỉ báo đang chờ, không biểu thị phần trăm.'}
          </p>

          {tip && (
            <div className="ai-scan-tip">
              <SparklesIcon size={14} />
              <span>
                <strong>Mẹo tối ưu CV:</strong> {tip}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
