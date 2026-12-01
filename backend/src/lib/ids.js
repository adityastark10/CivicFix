const crypto = require('crypto')
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url')
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b))
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}
module.exports = { sha256, randomToken, safeEqual }
