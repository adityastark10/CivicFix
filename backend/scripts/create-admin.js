// Creates (or refuses to duplicate) a super administrator.
//   ADMIN_PASSWORD='...' npm run create-admin -- --phone 9876543210 --name "Full Name"
// The password comes from the environment so it never lands in shell history or the repo.
const bcrypt = require('bcryptjs')
const { config } = require('../src/config')
const { openDatabase } = require('../src/db/connection')
const { seedReference } = require('../src/db/seedReference')
const { registerSchema } = require('../src/validators/auth')

const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : undefined }
const parsed = registerSchema.safeParse({ fullName: arg('name'), phone: arg('phone'), password: process.env.ADMIN_PASSWORD })
if (!parsed.success) {
  console.error('Usage: ADMIN_PASSWORD=... npm run create-admin -- --phone 10digits --name "Full Name"')
  for (const i of parsed.error.issues) console.error(` - ${i.path.join('.')}: ${i.message}`)
  process.exit(1)
}
const db = openDatabase(config.databasePath); seedReference(db)
if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(parsed.data.phone)) { console.error('A user with that phone already exists.'); process.exit(1) }
db.prepare(`INSERT INTO users (full_name, phone, password_hash, role, active, created_at) VALUES (?, ?, ?, 'super_admin', 1, ?)`)
  .run(parsed.data.fullName, parsed.data.phone, bcrypt.hashSync(parsed.data.password, 12), new Date().toISOString())
console.log(`Super administrator created for ${parsed.data.phone}.`)
