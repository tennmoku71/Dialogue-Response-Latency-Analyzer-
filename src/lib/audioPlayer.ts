/** Pause/seek-friendly playback from a decoded AudioBuffer. */
export class AudioBufferPlayer {
  private ctx: AudioContext | null = null
  private buffer: AudioBuffer | null = null
  private source: AudioBufferSourceNode | null = null
  private startedAt = 0
  private offset = 0
  private _playing = false
  private generation = 0
  private onEnded: (() => void) | null = null

  get playing() {
    return this._playing
  }

  get duration() {
    return this.buffer?.duration ?? 0
  }

  get hasBuffer() {
    return this.buffer !== null
  }

  setBuffer(buffer: AudioBuffer) {
    this.stop()
    this.buffer = buffer
    this.offset = 0
  }

  setOnEnded(cb: (() => void) | null) {
    this.onEnded = cb
  }

  private ensureCtx() {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext()
    }
    return this.ctx
  }

  currentTime() {
    if (!this.buffer) return 0
    if (!this._playing || !this.ctx) return this.offset
    const t = this.offset + (this.ctx.currentTime - this.startedAt)
    return Math.min(this.buffer.duration, Math.max(0, t))
  }

  async play(from?: number) {
    if (!this.buffer) return false
    const ctx = this.ensureCtx()
    if (ctx.state === 'suspended') await ctx.resume()

    const gen = ++this.generation
    this.stopSourceOnly()
    if (from !== undefined) this.offset = from
    if (this.offset >= this.buffer.duration) this.offset = 0

    const source = ctx.createBufferSource()
    source.buffer = this.buffer
    source.connect(ctx.destination)
    const startOffset = this.offset
    source.onended = () => {
      if (this.source !== source || this.generation !== gen) return
      this._playing = false
      this.source = null
      this.offset = this.buffer?.duration ?? 0
      this.onEnded?.()
    }
    source.start(0, startOffset)
    this.source = source
    this.startedAt = ctx.currentTime
    this._playing = true
    return true
  }

  pause() {
    if (!this._playing) return this.offset
    this.offset = this.currentTime()
    this.generation += 1
    this.stopSourceOnly()
    this._playing = false
    return this.offset
  }

  async seek(time: number, resume: boolean) {
    const duration = this.buffer?.duration ?? 0
    const next = Math.min(duration, Math.max(0, time))
    this.generation += 1
    this.stopSourceOnly()
    this.offset = next
    this._playing = false
    if (resume) return this.play(next)
    return false
  }

  stop() {
    this.generation += 1
    this.stopSourceOnly()
    this._playing = false
    this.offset = 0
  }

  private stopSourceOnly() {
    if (this.source) {
      this.source.onended = null
      try {
        this.source.stop()
      } catch {
        /* already stopped */
      }
      try {
        this.source.disconnect()
      } catch {
        /* already disconnected */
      }
      this.source = null
    }
  }

  dispose() {
    this.stop()
    const ctx = this.ctx
    this.ctx = null
    this.buffer = null
    if (ctx && ctx.state !== 'closed') void ctx.close()
  }
}
