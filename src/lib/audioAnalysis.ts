export type SilenceSegment = {
  id: number
  start: number
  end: number
  duration: number
}

export type EnvelopePoint = {
  time: number
  /** linear RMS 0..1 */
  rms: number
  /** dBFS, typically -100..0 */
  db: number
}

export type AnalysisResult = {
  duration: number
  sampleRate: number
  envelope: EnvelopePoint[]
  peaks: Float32Array
  silences: SilenceSegment[]
}

export function rmsToDb(rms: number): number {
  if (rms <= 1e-10) return -100
  return 20 * Math.log10(rms)
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20)
}

/** Downsampled peak envelope for waveform drawing (min/max per bucket). */
export function computePeaks(
  channelData: Float32Array,
  bucketCount: number,
): Float32Array {
  const peaks = new Float32Array(bucketCount * 2)
  const samplesPerBucket = Math.max(1, channelData.length / bucketCount)

  for (let i = 0; i < bucketCount; i++) {
    const start = Math.floor(i * samplesPerBucket)
    const end = Math.min(channelData.length, Math.floor((i + 1) * samplesPerBucket))
    let min = 0
    let max = 0
    for (let j = start; j < end; j++) {
      const v = channelData[j]
      if (v < min) min = v
      if (v > max) max = v
    }
    peaks[i * 2] = min
    peaks[i * 2 + 1] = max
  }
  return peaks
}

/** RMS envelope at fixed hop (seconds). */
export function computeRmsEnvelope(
  channelData: Float32Array,
  sampleRate: number,
  windowSec = 0.05,
): EnvelopePoint[] {
  const windowSize = Math.max(1, Math.floor(sampleRate * windowSec))
  const hop = windowSize
  const points: EnvelopePoint[] = []

  for (let i = 0; i + windowSize <= channelData.length; i += hop) {
    let sum = 0
    for (let j = 0; j < windowSize; j++) {
      const s = channelData[i + j]
      sum += s * s
    }
    const rms = Math.sqrt(sum / windowSize)
    points.push({
      time: i / sampleRate,
      rms,
      db: rmsToDb(rms),
    })
  }
  return points
}

export function detectSilence(
  envelope: EnvelopePoint[],
  options: {
    thresholdDb: number
    minDurationSec: number
    totalDuration: number
  },
): SilenceSegment[] {
  const { thresholdDb, minDurationSec, totalDuration } = options
  const hop =
    envelope.length >= 2 ? envelope[1].time - envelope[0].time : 0.05

  const silences: SilenceSegment[] = []
  let silentStart: number | null = null
  let id = 1

  const flush = (endTime: number) => {
    if (silentStart === null) return
    const duration = endTime - silentStart
    if (duration >= minDurationSec) {
      silences.push({
        id: id++,
        start: silentStart,
        end: endTime,
        duration,
      })
    }
    silentStart = null
  }

  for (const point of envelope) {
    const isSilent = point.db <= thresholdDb
    if (isSilent) {
      if (silentStart === null) silentStart = point.time
    } else {
      flush(point.time)
    }
  }

  if (silentStart !== null) {
    flush(Math.max(totalDuration, silentStart + hop))
  }

  return silences
}

export function analyzeAudioBuffer(
  buffer: AudioBuffer,
  options: {
    thresholdDb: number
    minDurationSec: number
    peakBuckets?: number
  },
): AnalysisResult {
  const channel = buffer.getChannelData(0)
  const envelope = computeRmsEnvelope(channel, buffer.sampleRate, 0.05)
  const peaks = computePeaks(channel, options.peakBuckets ?? 2000)
  const silences = detectSilence(envelope, {
    thresholdDb: options.thresholdDb,
    minDurationSec: options.minDurationSec,
    totalDuration: buffer.duration,
  })

  return {
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    envelope,
    peaks,
    silences,
  }
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.00'
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${s.toFixed(2).padStart(5, '0')}`
}

export function formatDuration(seconds: number): string {
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`
  return `${seconds.toFixed(2)} s`
}

/** Population mean & variance (÷ n) for a numeric sample. */
export function populationStats(values: number[]): {
  n: number
  mean: number
  variance: number
} | null {
  if (values.length === 0) return null
  const n = values.length
  const mean = values.reduce((a, b) => a + b, 0) / n
  const variance =
    values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n
  return { n, mean, variance }
}
