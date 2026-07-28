import { useEffect, useRef, useCallback, type PointerEvent } from 'react'
import type { SilenceSegment } from '../lib/audioAnalysis'
import { dbToLinear } from '../lib/audioAnalysis'

type WaveformProps = {
  peaks: Float32Array
  duration: number
  silences: SilenceSegment[]
  thresholdDb: number
  currentTime: number
  onSeek: (time: number) => void
}

export function Waveform({
  peaks,
  duration,
  silences,
  thresholdDb,
  currentTime,
  onSeek,
}: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container || duration <= 0) return

    const dpr = window.devicePixelRatio || 1
    const width = container.clientWidth
    const height = container.clientHeight
    canvas.width = Math.floor(width * dpr)
    canvas.height = Math.floor(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const styles = getComputedStyle(document.documentElement)
    const mute = styles.getPropertyValue('--mute-fill').trim() || 'rgba(196, 92, 62, 0.18)'
    const wave = styles.getPropertyValue('--wave').trim() || '#0d7377'
    const playhead = styles.getPropertyValue('--playhead').trim() || '#c45c3e'
    const grid = styles.getPropertyValue('--grid').trim() || 'rgba(26, 35, 50, 0.08)'
    const thresholdLine = styles.getPropertyValue('--threshold').trim() || 'rgba(196, 92, 62, 0.55)'

    ctx.clearRect(0, 0, width, height)

    // Background
    ctx.fillStyle = styles.getPropertyValue('--wave-bg').trim() || '#f4f7f8'
    ctx.fillRect(0, 0, width, height)

    // Silence regions
    ctx.fillStyle = mute
    for (const s of silences) {
      const x0 = (s.start / duration) * width
      const x1 = (s.end / duration) * width
      ctx.fillRect(x0, 0, Math.max(1, x1 - x0), height)
    }

    // Center line
    const mid = height / 2
    ctx.strokeStyle = grid
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(0, mid)
    ctx.lineTo(width, mid)
    ctx.stroke()

    // Waveform peaks
    const bucketCount = peaks.length / 2
    ctx.fillStyle = wave
    for (let i = 0; i < bucketCount; i++) {
      const min = peaks[i * 2]
      const max = peaks[i * 2 + 1]
      const x = (i / bucketCount) * width
      const y1 = mid - max * mid * 0.92
      const y2 = mid - min * mid * 0.92
      const barW = Math.max(1, width / bucketCount)
      ctx.fillRect(x, y1, barW, Math.max(1, y2 - y1))
    }

    // Threshold guide (± linear amplitude)
    const amp = Math.min(1, dbToLinear(thresholdDb))
    const yTop = mid - amp * mid * 0.92
    const yBot = mid + amp * mid * 0.92
    ctx.strokeStyle = thresholdLine
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.moveTo(0, yTop)
    ctx.lineTo(width, yTop)
    ctx.moveTo(0, yBot)
    ctx.lineTo(width, yBot)
    ctx.stroke()
    ctx.setLineDash([])

    // Playhead
    const px = (currentTime / duration) * width
    ctx.strokeStyle = playhead
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(px, 0)
    ctx.lineTo(px, height)
    ctx.stroke()
  }, [peaks, duration, silences, thresholdDb, currentTime])

  useEffect(() => {
    draw()
    const ro = new ResizeObserver(() => draw())
    if (containerRef.current) ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [draw])

  const handlePointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect || duration <= 0) return
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    onSeek(ratio * duration)
  }

  return (
    <div
      ref={containerRef}
      className="waveform"
      onPointerDown={handlePointer}
      role="img"
      aria-label="音量波形。クリックでシーク"
    >
      <canvas ref={canvasRef} />
    </div>
  )
}
