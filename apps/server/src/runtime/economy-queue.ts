import type { CharacterId, SimulationTick } from '@viesma/domain'
import { EconomyCommitUncertain, postgresErrorCode } from '@viesma/persistence'

type Apply = (tick: SimulationTick) => void
type JobState =
  { kind: 'waiting'; after: number } | { kind: 'running' } | { kind: 'finished'; apply: Apply } | { kind: 'failed'; error: unknown }

interface EconomyJob {
  readonly ids: readonly CharacterId[]
  readonly run: () => Promise<Apply>
  readonly reject?: Apply | undefined
  attempts: number
  fenced: boolean
  state: JobState
}

const maxActiveTransactions = 8
const maxCommands = 128
const retryDelays = [100, 250]
const probeDelay = 2000

function failure(error: unknown) {
  const code = postgresErrorCode(error) ?? ''
  let message = ''
  for (let cause = error; cause instanceof Error; cause = cause.cause) message += ' ' + cause.message
  const unavailable =
    /^(?:08|57P0[1-3]|53300|ECONN|EHOST|ENET|EPIPE|ETIMEDOUT)/.test(code) ||
    /connection terminated|connection is closed|timeout exceeded when trying to connect/i.test(message)
  return { unavailable, retryable: unavailable || ['40001', '40P01', '55P03', '57014'].includes(code) }
}

export function createEconomyQueue(now: () => number) {
  const jobs = new Set<EconomyJob>()
  let commands = 0
  let openUntil = 0
  let stopped = false
  let active = 0

  function enqueue(ids: readonly CharacterId[], run: EconomyJob['run'], reject?: Apply) {
    if (reject) commands++
    jobs.add({ ids: [...new Set(ids)].sort(), run, reject, attempts: 0, fenced: false, state: { kind: 'waiting', after: 0 } })
  }

  return {
    canAdmit: () => !stopped && !openUntil,
    hasPending: () => jobs.size > 0,
    needsProbe: () => openUntil > 0,
    enqueue,
    enqueueCommand(ids: readonly CharacterId[], run: EconomyJob['run'], reject: Apply) {
      if (stopped || openUntil || commands >= maxCommands || [...jobs].some((job) => job.fenced && job.ids.some((id) => ids.includes(id))))
        return false
      enqueue(ids, run, reject)
      return true
    },
    advance(tick: SimulationTick) {
      const time = now()
      for (const job of jobs) {
        if (job.state.kind === 'finished') {
          jobs.delete(job)
          if (job.reject) commands--
          job.state.apply(tick)
        } else if (job.state.kind === 'failed') {
          const { error } = job.state
          const { unavailable, retryable } = failure(error)
          job.fenced = error instanceof EconomyCommitUncertain
          if (unavailable) openUntil = time + probeDelay
          const delay = retryDelays[job.attempts - 1]
          if (delay !== undefined && (retryable || job.fenced)) {
            job.state = { kind: 'waiting', after: time + delay }
          } else if (job.fenced || (!job.reject && retryable)) {
            // Retain the original job, locks in this queue, and lease for a later probe.
            job.state = { kind: 'waiting', after: time + probeDelay }
            job.attempts = 0
          } else if (job.reject) {
            console.warn('Viesma economy command did not commit', postgresErrorCode(error))
            job.state = { kind: 'finished', apply: job.reject }
          } else {
            stopped = true
            job.state = { kind: 'waiting', after: Infinity }
            console.error('Viesma economy stopped after a durable job failed', postgresErrorCode(error))
          }
        }
      }

      const reserved = new Set<CharacterId>()
      for (const job of jobs) {
        const behind = job.ids.some((id) => reserved.has(id))
        for (const id of job.ids) reserved.add(id)
        if (
          job.state.kind !== 'waiting' ||
          job.state.after > time ||
          behind ||
          active >= maxActiveTransactions ||
          (openUntil > 0 && (time < openUntil || active > 0))
        )
          continue
        job.state = { kind: 'running' }
        job.attempts++
        active++
        void Promise.resolve()
          .then(job.run)
          .then(
            (apply) => {
              active--
              openUntil = 0
              job.state = { kind: 'finished', apply }
            },
            (error: unknown) => {
              active--
              job.state = { kind: 'failed', error }
            }
          )
      }
    },
  }
}
