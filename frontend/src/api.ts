export const API_BASE = import.meta.env.VITE_API_BASE_URL

function csrfToken(): string {
  const prefix = 'csrftoken='
  const cookie = document.cookie.split('; ').find((entry) => entry.startsWith(prefix))
  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : ''
}

function apiMutate(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken() },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export function apiGet(path: string): Promise<Response> {
  // Django's CSRF protection only applies to unsafe methods -- GET needs no token.
  return fetch(`${API_BASE}${path}`, { credentials: 'include' })
}

export function apiPost(path: string, body?: unknown): Promise<Response> {
  return apiMutate('POST', path, body)
}

export function apiPatch(path: string, body?: unknown): Promise<Response> {
  return apiMutate('PATCH', path, body)
}

export function apiDelete(path: string): Promise<Response> {
  return apiMutate('DELETE', path)
}

export function apiPostForm(path: string, formData: FormData): Promise<Response> {
  // No Content-Type header -- fetch sets multipart/form-data with the
  // correct boundary itself only when it's left unset.
  return fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRFToken': csrfToken() },
    body: formData,
  })
}
