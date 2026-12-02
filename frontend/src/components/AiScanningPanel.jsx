import { useReducedMotion } from '../hooks/useReducedMotion'
import {
  RefreshCwIcon,
  SparklesIcon,
} from './Icons'

export function AiScanningPanel({ mode = 'cv', status = 'Processing', title, message, tip }) {
  const reducedMotion = useReducedMotion()

  const defaultTitle = mode === 'recruiter'
    ? 'AI đang đối chiếu CV với tiêu chí Nhà tuyển dụng'
    : 'AI đang quét & phân tích chuyên sâu CV của bạn'

  const isPending = status === 'Pending'
  const stateLabel = isPending ? 'Đang chờ xử lý' : 'Backend đang xử lý'
  const defaultMessage = isPending
    ? 'Yêu cầu đã được tiếp nhận và đang chờ đến lượt xử lý.'
    : 'Hệ thống đang phân tích hồ sơ. Thời gian còn lại phụ thuộc vào dịch vụ xử lý.'

  return (
    <div className={`ai-scanner-panel ${isPending ? 'is-pending' : 'is-processing'}`} role="status" aria-live="polite">
      <div className="ai-scanner-layout">
        <div className="ai-scan-doc-wrap" aria-hidden="true">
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
