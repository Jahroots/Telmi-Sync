// Sequential queue of background tasks (pack builds, story transfers): one task at a time per queue.
// Pure logic, no Electron: `start(job, {progress, done})` runs a job, reports progress with
// progress(message, current, total), calls done({status: 'done'|'error', message}) once, and returns
// {cancel()} to abort it. `onChange(snapshot)` is called after every change.
// A job is {title, key?, ...anything else}: only title/progress go into snapshots (the rest, e.g. API keys
// held by the job, never leaves this process).
const
  createTaskQueue = ({start, onChange, maxFinished = 20}) => {
    let
      nextId = 1,
      running = null,
      handle = null,
      waiting = [],
      finished = []

    const
      snapshot = () => ({
        running: running === null ? null : {
          id: running.id,
          title: running.title,
          message: running.message,
          current: running.current,
          total: running.total
        },
        waiting: waiting.map((j) => ({id: j.id, title: j.title})),
        finished: finished.map((j) => ({...j}))
      }),
      notify = () => onChange(snapshot()),

      finish = (job, status, message) => {
        finished = [{id: job.id, title: job.title, status, message: message || null}, ...finished].slice(0, maxFinished)
        running = null
        handle = null
        notify()
        next()
      },

      next = () => {
        if (running !== null || !waiting.length) {
          return
        }
        const job = waiting.shift()
        Object.assign(job, {message: 'initialize', current: 0, total: 1})
        running = job
        notify()

        let ended = false
        const done = (result) => {
          if (ended) {
            return
          }
          ended = true
          // a job that completed just as it was cancelled is still a success
          finish(job, result.status === 'done' ? 'done' : (job.cancelled ? 'cancelled' : result.status), result.message)
        }

        try {
          handle = start(job, {
            progress: (message, current, total) => {
              if (!ended) {
                Object.assign(job, {message, current: Number(current), total: Number(total)})
                notify()
              }
            },
            done
          })
        } catch (e) {
          done({status: 'error', message: e.message})
        }
      }

    return {
      // returns the job id, or null when the same `key` is already waiting or running
      enqueue: (job) => {
        const sameKey = (j) => job.key !== undefined && j !== null && j.key === job.key
        if (sameKey(running) || waiting.some(sameKey)) {
          return null
        }
        const queued = {...job, id: nextId++}
        waiting.push(queued)
        notify()
        next()
        return queued.id
      },

      // running job: asks it to stop (its `done` then reports 'cancelled'); waiting job: removed
      cancel: (id) => {
        if (running !== null && running.id === id) {
          running.cancelled = true
          handle && handle.cancel()
        } else if (waiting.some((j) => j.id === id)) {
          waiting = waiting.filter((j) => j.id !== id)
          notify()
        }
      },

      clearFinished: () => {
        finished = []
        notify()
      },

      isActive: () => running !== null || waiting.length > 0,
      snapshot
    }
  }

export {createTaskQueue}
