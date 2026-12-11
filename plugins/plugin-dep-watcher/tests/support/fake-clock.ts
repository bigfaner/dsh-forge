import type { WatcherClock } from '../../src/watcher.js'

export class FakeClock implements WatcherClock<number> {
  private readonly tasks = new Map<number, { at: number; fn: () => void }>()
  private seq = 0
  private now = 0

  setTimeout(fn: () => void, ms: number): number {
    const id = ++this.seq
    this.tasks.set(id, { at: this.now + ms, fn })
    return id
  }

  clearTimeout(handle: number): void {
    this.tasks.delete(handle)
  }

  advance(ms: number): void {
    const deadline = this.now + ms
    for (;;) {
      let due: { id: number; at: number; fn: () => void } | undefined
      for (const [id, task] of this.tasks) {
        if (task.at > deadline) continue
        if (due === undefined || task.at < due.at) {
          due = { id, at: task.at, fn: task.fn }
        }
      }
      if (due === undefined) break
      this.tasks.delete(due.id)
      this.now = due.at
      due.fn()
    }
    this.now = deadline
  }
}
