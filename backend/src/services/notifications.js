// Notification outbox + background worker. Producers call `queue()` INSIDE the same DB
// transaction as the change, so a notification exists if and only if the change committed.
// The worker delivers in the background: failures back off and retry, then land in a 'failed'
// state that admins can inspect and retry. Delivery is idempotent (unique dedupe_key), so a retry
// can never create a duplicate in-app notification.
const { nowIso } = require('../lib/time')

function createNotifier({ repos, config, logger, channel }) {
  const send = channel || {
    // Pluggable external channel (email/SMS/push would go here). Default only logs, redacted.
    log: async (job) => logger.info('notification.delivered', { userId: job.user_id, kind: job.kind, title: job.title }),
    none: async () => {},
  }[config.notifyChannel] || (async () => {})

  const queue = (job) => repos.jobs.enqueue(job)

  async function processDue({ limit = 20 } = {}) {
    const jobs = repos.jobs.due(limit)
    let done = 0; let failed = 0
    for (const job of jobs) {
      try {
        repos.jobs.deliverInApp(job)   // idempotent
        await send(job)
        repos.jobs.markDone(job.id)
        done += 1
      } catch (err) {
        const attempts = job.attempts + 1
        const final = attempts >= config.notificationMaxAttempts
        const delayMs = Math.min(2 ** attempts * 30_000, 3_600_000)
        repos.jobs.markFailedAttempt(job.id, err.message || err, attempts, new Date(Date.now() + delayMs).toISOString(), final)
        failed += 1
        logger.warn('notification.failed', { jobId: job.id, attempts, final })
      }
    }
    return { processed: jobs.length, done, failed }
  }

  function start(intervalMs = 5000) {
    const timer = setInterval(() => { processDue().catch((e) => logger.error('worker.error', { message: e.message })) }, intervalMs)
    timer.unref()
    return () => clearInterval(timer)
  }

  return { queue, processDue, start, now: nowIso }
}

module.exports = { createNotifier }
