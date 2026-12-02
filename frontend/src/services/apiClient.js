const baseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(status, message, payload = null) {
    super(message)
    this.status = status
    this.payload = payload
  }
}

let unauthorizedHandler = () => {}
export function setUnauthorizedHandler(handler) { unauthorizedHandler = handler }

export const DEFAULT_API_TIMEOUT_MS = 30_000

export function createLinkedAbortSignal(externalSignal, timeoutMs = DEFAULT_API_TIMEOUT_MS) {
  const controller = new AbortController()
  let timedOut = false
  let timeoutId = null
  const onExternalAbort = () => controller.abort(externalSignal?.reason)

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason)
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  if (timeoutMs > 0) {
    timeoutId = globalThis.setTimeout(() => {
      timedOut = true
      controller.abort(new DOMException('Request timeout', 'TimeoutError'))
    }, timeoutMs)
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timeoutId !== null) globalThis.clearTimeout(timeoutId)
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort)
    },
  }
}

export async function apiRequest(
  path,
  { token, body, signal, method = 'GET', headers = {}, timeoutMs = DEFAULT_API_TIMEOUT_MS } = {},
) {
  const requestHeaders = new Headers(headers)
  if (token) requestHeaders.set('Authorization', `Bearer ${token}`)
  if (body && !(body instanceof FormData)) requestHeaders.set('Content-Type', 'application/json')

  const { signal: linkedSignal, didTimeout, cleanup } = createLinkedAbortSignal(signal, timeoutMs)
  let response
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: requestHeaders,
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
      signal: linkedSignal,
    })
  } catch (error) {
    if (didTimeout() && !signal?.aborted) {
      throw new ApiError(408, 'Yêu cầu xử lý quá thời gian cho phép.', { errorCode: 'CLIENT_TIMEOUT' })
    }
    throw error
  } finally {
    cleanup()
  }

  if (!response.ok) {
    if (response.status === 401 && token) unauthorizedHandler()
    let message = ''
    let payload = null
    try {
      payload = await response.json()
      message = payload.message || payload.title || ''
    } catch { /* Response bodies can be empty. */ }
    throw new ApiError(response.status, message, payload)
  }
  if (response.status === 204) return null
  return response.json()
}

export async function apiDownload(path, { token, filename, timeoutMs = 60_000 } = {}) {
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const controller = new AbortController()
  const timeoutId = timeoutMs > 0
    ? globalThis.setTimeout(() => controller.abort(new DOMException('Request timeout', 'TimeoutError')), timeoutMs)
    : null
  let response
  try {
    response = await fetch(`${baseUrl}${path}`, { method: 'GET', headers, signal: controller.signal })
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      throw new ApiError(408, 'Yêu cầu tải PDF quá thời gian cho phép.')
    }
    throw error
  } finally {
    if (timeoutId !== null) globalThis.clearTimeout(timeoutId)
  }
  if (!response.ok) {
    let message = ''
    try {
      const payload = await response.json()
      message = payload.message || ''
    } catch { /* No JSON body. */ }
    throw new ApiError(response.status, message)
  }
  const blob = await response.blob()
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = filename || 'career-compass-report.pdf'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  return blob
}

export function getFriendlyError(error, context = 'general') {
  if (error?.name === 'TimeoutError') return 'Yêu cầu xử lý quá thời gian cho phép. Vui lòng thử lại sau.'
  if (error?.name === 'AbortError') return 'Yêu cầu đã được hủy.'
  if (!(error instanceof ApiError)) return 'Không thể kết nối máy chủ. Vui lòng thử lại sau.'
  if (context === 'auth' && (error.status === 401 || error.status === 429)) {
    return error.status === 429
      ? 'Bạn đã thử quá nhiều lần. Vui lòng chờ một chút rồi thử lại.'
      : 'Thông tin đăng nhập không hợp lệ.'
  }
  switch (error.status) {
    case 400: return error.payload?.message || 'Thông tin hoặc file chưa hợp lệ. Vui lòng kiểm tra và thử lại.'
    case 401: return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    case 403: return 'Bạn không có quyền thực hiện thao tác này.'
    case 404: return 'Không tìm thấy CV hoặc kết quả phân tích này.'
    case 408:
    case 504: return 'Hệ thống xử lý quá thời gian cho phép. Vui lòng thử lại sau.'
    case 409:
      if (context === 'auth') return error.payload?.message || 'Email này đã được sử dụng.'
      if (error.payload?.message?.includes('giới hạn 50 CV')) {
        return 'Bạn đã đạt giới hạn 50 CV. Hãy xóa một CV trước khi thêm CV mới.'
      }
      return error.payload?.message || 'CV đang được phân tích. Vui lòng chờ rồi thử lại.'
    case 429: return 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng chờ trước khi thử lại.'
    case 499: return 'Yêu cầu đã được hủy.'
    case 502:
    case 503: return 'Dịch vụ phân tích tạm thời không khả dụng. Vui lòng thử lại sau.'
    default: return 'Đã xảy ra lỗi. Vui lòng thử lại sau.'
  }
}
