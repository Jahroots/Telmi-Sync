// Run: node public/MainEvents/Helpers/TaskQueue.check.js  (fake runner, no Electron)
import assert from 'node:assert/strict'
import {createTaskQueue} from './TaskQueue.js'

// fake runner: jobs stay "running" until the test calls finishRunning()/ the job is cancelled
const
  make = (opts = {}) => {
    const log = {started: [], changes: [], cancelled: []}
    let current = null
    const queue = createTaskQueue({
      ...opts,
      start: (job, ctl) => {
        assert.equal(current, null, 'never two jobs at the same time')
        current = {job, ctl}
        log.started.push(job.title)
        if (opts.throwOn === job.title) {
          current = null
          throw new Error('cannot start')
        }
        return {
          cancel: () => {
            log.cancelled.push(job.title)
            if (opts.cancelDoesNotEnd) {
              return
            }
            const c = current
            current = null
            c.ctl.done({status: 'error', message: 'killed'}) // a killed process ends with an error status
          }
        }
      },
      onChange: (s) => log.changes.push(s)
    })
    return {
      queue,
      log,
      finishRunning: (result = {status: 'done'}) => {
        const c = current
        current = null
        c.ctl.done(result)
        return c.ctl
      },
      progress: (...args) => current.ctl.progress(...args)
    }
  },
  titles = (list) => list.map((j) => j.title)

// FIFO and sequential
let t = make()
const a = t.queue.enqueue({title: 'A', audioList: 'big', tokens: {'https://abs': 'SECRET'}})
t.queue.enqueue({title: 'B'})
t.queue.enqueue({title: 'C'})
assert.ok(Number.isInteger(a))
assert.deepEqual(t.log.started, ['A'], 'only A started')
assert.deepEqual(titles(t.queue.snapshot().waiting), ['B', 'C'])
assert.equal(t.queue.snapshot().running.title, 'A')
assert.ok(t.queue.isActive())

// progress goes to the snapshot, secrets never do
t.progress('downloading-files', '3', '10')
let snap = t.queue.snapshot()
assert.deepEqual([snap.running.message, snap.running.current, snap.running.total], ['downloading-files', 3, 10])
assert.ok(!JSON.stringify(t.log.changes).includes('SECRET'), 'job payload must not leak into snapshots')
assert.ok(!JSON.stringify(snap).includes('audioList'))

t.finishRunning()
assert.deepEqual(t.log.started, ['A', 'B'], 'B starts when A ends')
t.finishRunning({status: 'error', message: 'error-download-audio'})
t.finishRunning()
snap = t.queue.snapshot()
assert.deepEqual(t.log.started, ['A', 'B', 'C'])
assert.equal(snap.running, null)
assert.ok(!t.queue.isActive())
assert.deepEqual(snap.finished.map((j) => [j.title, j.status]), [['C', 'done'], ['B', 'error'], ['A', 'done']], 'newest first')
assert.equal(snap.finished[1].message, 'error-download-audio')

// cancel: a waiting job is removed, the running job is stopped and reported as cancelled, the next one starts
t = make()
t.queue.enqueue({title: 'A'})
const b = t.queue.enqueue({title: 'B'})
t.queue.enqueue({title: 'C'})
t.queue.cancel(b)
assert.deepEqual(titles(t.queue.snapshot().waiting), ['C'])
t.queue.cancel(t.queue.snapshot().running.id)
assert.deepEqual(t.log.cancelled, ['A'])
snap = t.queue.snapshot()
assert.equal(snap.finished[0].status, 'cancelled')
assert.equal(snap.running.title, 'C', 'queue moves on after a cancel')
t.queue.cancel(9999) // unknown id: ignored
t.finishRunning()
assert.deepEqual(t.log.started, ['A', 'C'], 'B was never started')

// a job that completes just as it is cancelled is still a success
t = make({cancelDoesNotEnd: true})
t.queue.enqueue({title: 'A'})
t.queue.cancel(t.queue.snapshot().running.id)
assert.deepEqual(t.log.cancelled, ['A'])
assert.equal(t.queue.snapshot().running.title, 'A', 'still running until the process really ends')
t.finishRunning({status: 'done'})
assert.equal(t.queue.snapshot().finished[0].status, 'done')

// ...but a cancelled job that ends in error is reported as cancelled, not as an error
t = make({cancelDoesNotEnd: true})
t.queue.enqueue({title: 'A'})
t.queue.cancel(t.queue.snapshot().running.id)
t.finishRunning({status: 'error', message: 'killed'})
assert.equal(t.queue.snapshot().finished[0].status, 'cancelled')

// duplicates: same key waiting or running is ignored, allowed again once finished
t = make()
assert.ok(t.queue.enqueue({title: 'A', key: 'abs://x/1'}) !== null)
assert.equal(t.queue.enqueue({title: 'A again', key: 'abs://x/1'}), null, 'duplicate of the running job')
t.queue.enqueue({title: 'B', key: 'abs://x/2'})
assert.equal(t.queue.enqueue({title: 'B again', key: 'abs://x/2'}), null, 'duplicate of a waiting job')
t.queue.enqueue({title: 'no key 1'})
assert.ok(t.queue.enqueue({title: 'no key 2'}) !== null, 'jobs without key are never duplicates')
t.finishRunning()
assert.ok(t.queue.enqueue({title: 'A later', key: 'abs://x/1'}) !== null, 'allowed once the first one is no longer queued')

// a runner that throws on start is an error, and the queue keeps going
t = make({throwOn: 'BAD'})
t.queue.enqueue({title: 'A'})
t.queue.enqueue({title: 'BAD'})
t.queue.enqueue({title: 'C'})
t.finishRunning()
snap = t.queue.snapshot()
assert.equal(snap.running.title, 'C')
assert.deepEqual(snap.finished.map((j) => [j.title, j.status]), [['BAD', 'error'], ['A', 'done']])
assert.equal(snap.finished[0].message, 'cannot start')

// done() twice is harmless (a process can report its end more than once)
t = make()
t.queue.enqueue({title: 'A'})
t.queue.enqueue({title: 'B'})
const ctl = t.finishRunning()
ctl.done({status: 'error', message: 'late duplicate'})
snap = t.queue.snapshot()
assert.equal(snap.running.title, 'B', 'a duplicate done must not finish the next job')
assert.deepEqual(snap.finished.map((j) => [j.title, j.status]), [['A', 'done']])
ctl.progress('late', 1, 1) // progress after the end is ignored
assert.equal(t.queue.snapshot().running.message, 'initialize')

// finished list is limited and can be cleared
t = make({maxFinished: 3})
for (let i = 0; i < 5; i++) {
  t.queue.enqueue({title: 'J' + i})
  t.finishRunning()
}
assert.deepEqual(titles(t.queue.snapshot().finished), ['J4', 'J3', 'J2'])
t.queue.clearFinished()
assert.deepEqual(t.queue.snapshot().finished, [])

// two queues are independent: a running build does not hold back a transfer (different resources)
const builds = make(), transfers = make()
builds.queue.enqueue({title: 'build 1'})
transfers.queue.enqueue({title: 'transfer 1'})
assert.equal(builds.queue.snapshot().running.title, 'build 1')
assert.equal(transfers.queue.snapshot().running.title, 'transfer 1')
transfers.finishRunning()
assert.equal(builds.queue.snapshot().running.title, 'build 1', 'finishing a transfer leaves the build running')
assert.equal(transfers.queue.snapshot().finished[0].status, 'done')
assert.deepEqual(builds.queue.snapshot().finished, [])

console.log('TaskQueue checks OK')
