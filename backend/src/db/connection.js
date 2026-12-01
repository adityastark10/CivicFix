const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')
const { runMigrations } = require('./migrate')

function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  return db
}
module.exports = { openDatabase }
