export interface User { id: string; email: string; name: string; isOwner: boolean }

/** `status` is 0 when the server could not be reached. */
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`./api/${path}`, {
      method,
      headers: { 'x-wine-tracker': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new ApiError(0, 'No connection. Check your internet and try again.')
  }
  const data = await response.json().catch(() => null)
  // A proxy in front can answer with a page of its own while the server restarts.
  if (!data) throw new ApiError(0, 'The server is not answering. Try again in a moment.')
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Something went wrong.')
  return data as T
}
