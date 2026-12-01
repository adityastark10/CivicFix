const { config } = require('../src/config')
const { openDatabase } = require('../src/db/connection')
const { seedReference } = require('../src/db/seedReference')
const db = openDatabase(config.databasePath)   // opening runs pending migrations
seedReference(db)
console.log(`Database ready at ${config.databasePath}`)
db.close()
