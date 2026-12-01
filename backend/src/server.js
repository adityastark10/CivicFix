const { config } = require('./config')
const { openDatabase } = require('./db/connection')
const { seedReference } = require('./db/seedReference')
const { createApp } = require('./app')

const db = openDatabase(config.databasePath)
seedReference(db)
const { app, ctx } = createApp({ config, db })
const stopWorker = ctx.notifier.start()

const server = app.listen(config.port, () => {
  ctx.logger.info('server.started', { port: config.port, env: config.nodeEnv })
})
function shutdown() { stopWorker(); server.close(() => { db.close(); process.exit(0) }) }
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
