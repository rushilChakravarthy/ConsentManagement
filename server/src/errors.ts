export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}
export const notFound = (what = 'record') => new ApiError(404, 'not_found', `That ${what} was not found.`)
export const conflict = (code: string, message: string) => new ApiError(409, code, message)
export const invalid = (message: string, code = 'invalid_request') => new ApiError(400, code, message)
