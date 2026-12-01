class HttpError extends Error {
  constructor(status, message, details) {
    super(message)
    this.status = status
    this.details = details
  }
}
module.exports = {
  HttpError,
  badRequest: (m, d) => new HttpError(400, m, d),
  unauthorized: (m = 'Please sign in to continue.') => new HttpError(401, m),
  forbidden: (m = 'You do not have permission to do that.') => new HttpError(403, m),
  notFound: (m = 'Not found.') => new HttpError(404, m),
  conflict: (m, d) => new HttpError(409, m, d),
  invalid: (m, fieldErrors) => new HttpError(422, m, { fieldErrors }),
}
