import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Waveform } from './components/Waveform'
import {
  analyzeAudioBuffer,
  detectSilence,
  formatDuration,
  formatTime,
  populationStats,
  type AnalysisResult,
  type SilenceSegment,
} from './lib/audioAnalysis'
import { AudioBufferPlayer } from './lib/audioPlayer'
import { decodeAudioFromFile } from './lib/extractAudio'
import './App.css'

const SAMPLE_URL = `${import.meta.env.BASE_URL}samples/sample.mkv`
const SAMPLE_NAME = 'sample.mkv'

type Status = 'idle' | 'loading' | 'ready' | 'error'

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const playerRef = useRef(new AudioBufferPlayer())
  const rafRef = useRef<number | null>(null)
  const playingRef = useRef(false)
  const videoPlayableRef = useRef(false)

  const [status, setStatus] = useState<Status>('idle')
  const [progressMsg, setProgressMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [fileName, setFileName] = useState('')
  const [videoUrl, setVideoUrl] = useState<string | null>(null)
  const [videoPlayable, setVideoPlayable] = useState(false)
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null)
  const [thresholdDb, setThresholdDb] = useState(-40)
  const [minDurationSec, setMinDurationSec] = useState(0.3)
  const [currentTime, setCurrentTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set())

  videoPlayableRef.current = videoPlayable

  const silences = useMemo(() => {
    if (!analysis) return [] as SilenceSegment[]
    return detectSilence(analysis.envelope, {
      thresholdDb,
      minDurationSec,
      totalDuration: analysis.duration,
    })
  }, [analysis, thresholdDb, minDurationSec])

  useEffect(() => {
    const valid = new Set(silences.map((s) => s.id))
    setSelectedIds((prev) => {
      let changed = false
      const next = new Set<number>()
      for (const id of prev) {
        if (valid.has(id)) next.add(id)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [silences])

  const selectedStats = useMemo(() => {
    const durations = silences
      .filter((s) => selectedIds.has(s.id))
      .map((s) => s.duration)
    return populationStats(durations)
  }, [silences, selectedIds])

  const toggleSelected = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllSilences = () => {
    setSelectedIds(new Set(silences.map((s) => s.id)))
  }

  const clearSelection = () => {
    setSelectedIds(new Set())
  }

  const displayAnalysis = useMemo(() => {
    if (!analysis) return null
    return { ...analysis, silences }
  }, [analysis, silences])

  const totalSilence = useMemo(
    () => silences.reduce((acc, s) => acc + s.duration, 0),
    [silences],
  )

  const revokeUrl = useCallback((url: string | null) => {
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
  }, [])

  const stopClock = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const syncVideo = useCallback((time: number) => {
    const video = videoRef.current
    if (!video || !videoPlayableRef.current) return
    if (Math.abs(video.currentTime - time) > 0.35) {
      try {
        video.currentTime = time
      } catch {
        /* ignore seek errors on unsupported codecs */
      }
    }
  }, [])

  const startClock = useCallback(() => {
    stopClock()
    const tick = () => {
      if (!playingRef.current) {
        rafRef.current = null
        return
      }
      const player = playerRef.current
      const t = player.currentTime()
      setCurrentTime(t)
      syncVideo(t)
      if (t >= player.duration && player.duration > 0) {
        playingRef.current = false
        setPlaying(false)
        rafRef.current = null
        return
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [stopClock, syncVideo])

  useEffect(() => {
    const player = playerRef.current
    player.setOnEnded(() => {
      playingRef.current = false
      stopClock()
      setPlaying(false)
      setCurrentTime(player.duration)
      videoRef.current?.pause()
    })
  }, [stopClock])

  useEffect(() => {
    const player = playerRef.current
    return () => {
      stopClock()
      player.dispose()
    }
  }, [stopClock])

  useEffect(() => {
    return () => revokeUrl(videoUrl)
  }, [videoUrl, revokeUrl])

  const runAnalysis = useCallback(
    async (blob: Blob, name: string, objectUrl: string) => {
      const player = playerRef.current
      playingRef.current = false
      player.stop()
      stopClock()
      setPlaying(false)
      setSelectedIds(new Set())
      setStatus('loading')
      setErrorMsg('')
      setProgressMsg('ファイルを読み込み中…')
      setFileName(name)
      setCurrentTime(0)
      setVideoPlayable(false)

      try {
        const buffer = await decodeAudioFromFile(blob, name, setProgressMsg)
        setProgressMsg('波形と無音区間を計算中…')
        const result = analyzeAudioBuffer(buffer, {
          thresholdDb,
          minDurationSec,
          peakBuckets: 2400,
        })
        player.setBuffer(buffer)
        setAnalysis(result)
        setVideoUrl((prev) => {
          revokeUrl(prev)
          return objectUrl
        })
        setStatus('ready')
        setProgressMsg('')
      } catch (err) {
        revokeUrl(objectUrl)
        console.error(err)
        setStatus('error')
        setErrorMsg(
          err instanceof Error
            ? err.message
            : '音声の解析に失敗しました。別の形式を試してください。',
        )
        setProgressMsg('')
      }
    },
    [thresholdDb, minDurationSec, revokeUrl, stopClock],
  )

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    await runAnalysis(file, file.name, url)
    e.target.value = ''
  }

  const loadSample = async () => {
    setStatus('loading')
    setProgressMsg('サンプル動画を取得中…')
    try {
      const res = await fetch(SAMPLE_URL)
      if (!res.ok) throw new Error('サンプル動画の読み込みに失敗しました')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      await runAnalysis(blob, SAMPLE_NAME, url)
    } catch (err) {
      setStatus('error')
      setErrorMsg(err instanceof Error ? err.message : '読み込みエラー')
      setProgressMsg('')
    }
  }

  const onVideoReady = () => {
    const video = videoRef.current
    if (!video) return
    video.muted = true
    setVideoPlayable(true)
  }

  const seekTo = async (time: number) => {
    const player = playerRef.current
    const resume = playingRef.current
    const started = await player.seek(time, resume)
    setCurrentTime(player.currentTime())
    syncVideo(time)
    if (started) {
      playingRef.current = true
      setPlaying(true)
      startClock()
      void videoRef.current?.play().catch(() => undefined)
    } else {
      playingRef.current = false
      setPlaying(false)
      videoRef.current?.pause()
    }
  }

  const togglePlay = async () => {
    const player = playerRef.current
    if (!displayAnalysis || !player.hasBuffer) return

    if (playingRef.current || player.playing) {
      const t = player.pause()
      playingRef.current = false
      stopClock()
      setPlaying(false)
      setCurrentTime(t)
      videoRef.current?.pause()
      return
    }

    const from =
      player.currentTime() >= player.duration - 0.05 ? 0 : player.currentTime()
    const started = await player.play(from)
    if (!started) return

    playingRef.current = true
    setPlaying(true)
    startClock()
    const video = videoRef.current
    if (video && videoPlayableRef.current) {
      try {
        video.currentTime = player.currentTime()
      } catch {
        /* ignore */
      }
      void video.play().catch(() => undefined)
    }
  }

  const skipBy = (delta: number) => {
    void seekTo(
      Math.min(
        displayAnalysis?.duration ?? 0,
        Math.max(0, currentTime + delta),
      ),
    )
  }

  const exportCsv = () => {
    if (!silences.length) return
    const rows = [
      'id,start_sec,end_sec,duration_sec',
      ...silences.map(
        (s) =>
          `${s.id},${s.start.toFixed(3)},${s.end.toFixed(3)},${s.duration.toFixed(3)}`,
      ),
    ]
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${fileName.replace(/\.[^.]+$/, '') || 'silence'}-silences.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="app">
      <header className="hero">
        <div className="hero-copy">
          <p className="brand">Dialogue Response Latency Analyzer</p>
          <h1>対話動画から AI 応答待ち時間を解析</h1>
          <p className="lede">
            動画の音量波形を描画し、しきい値以下が続く区間を無音（応答待ち）として一覧・統計します。MKV
            などブラウザ非対応の音声も FFmpeg.wasm で抽出します。
          </p>
          <div className="cta-row">
            <label className="btn primary">
              動画を選択
              <input
                type="file"
                accept="video/*,audio/*,.mkv,.webm,.mp4,.mov,.avi,.wav,.mp3,.m4a,.ogg"
                onChange={onFileChange}
                hidden
              />
            </label>
            <button
              type="button"
              className="btn ghost"
              onClick={loadSample}
              disabled={status === 'loading'}
            >
              サンプルを解析
            </button>
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <div className="scope-ring" />
          <div className="scope-wave" />
        </div>
      </header>

      {(status === 'loading' || status === 'error') && (
        <section className="status-bar" data-state={status}>
          {status === 'loading' && <p>{progressMsg || '処理中…'}</p>}
          {status === 'error' && <p>{errorMsg}</p>}
        </section>
      )}

      {displayAnalysis && status === 'ready' && (
        <>
          <section className="viewer">
            <div className="video-frame">
              {videoUrl ? (
                <video
                  ref={videoRef}
                  src={videoUrl}
                  playsInline
                  muted
                  preload="auto"
                  onLoadedData={onVideoReady}
                  onError={() => setVideoPlayable(false)}
                />
              ) : null}
              {!videoPlayable && (
                <div className="video-fallback">
                  <p>
                    映像プレビュー非対応のため音声のみ再生します。波形と同期して聴けます。
                  </p>
                </div>
              )}
            </div>

            <div className="playback-bar">
              <button
                type="button"
                className="btn play-btn"
                onClick={() => void togglePlay()}
                aria-label={playing ? '一時停止' : '再生'}
              >
                {playing ? (
                  <span className="play-icon pause" aria-hidden="true" />
                ) : (
                  <span className="play-icon play" aria-hidden="true" />
                )}
                {playing ? '一時停止' : '再生'}
              </button>
              <button
                type="button"
                className="btn ghost compact"
                onClick={() => skipBy(-5)}
              >
                −5秒
              </button>
              <button
                type="button"
                className="btn ghost compact"
                onClick={() => skipBy(5)}
              >
                +5秒
              </button>
              <span className="time mono">
                {formatTime(currentTime)} / {formatTime(displayAnalysis.duration)}
              </span>
              <input
                className="scrubber"
                type="range"
                min={0}
                max={displayAnalysis.duration}
                step={0.01}
                value={Math.min(currentTime, displayAnalysis.duration)}
                onChange={(e) => seekTo(Number(e.target.value))}
                aria-label="再生位置"
              />
              <span className="file-tag">{fileName}</span>
            </div>

            <Waveform
              peaks={displayAnalysis.peaks}
              duration={displayAnalysis.duration}
              silences={silences}
              thresholdDb={thresholdDb}
              currentTime={currentTime}
              onSeek={seekTo}
            />
            <p className="wave-hint">
              オレンジ帯が無音区間。点線はしきい値。波形クリックでシーク。
            </p>
          </section>

          <section className="workspace">
            <aside className="stats-col">
              <h2>解析サマリー</h2>
              <dl className="stat-grid">
                <div>
                  <dt>長さ</dt>
                  <dd className="mono">{formatTime(displayAnalysis.duration)}</dd>
                </div>
                <div>
                  <dt>無音区間</dt>
                  <dd className="mono">{silences.length}</dd>
                </div>
                <div>
                  <dt>無音合計</dt>
                  <dd className="mono">{formatDuration(totalSilence)}</dd>
                </div>
                <div>
                  <dt>無音比率</dt>
                  <dd className="mono">
                    {displayAnalysis.duration > 0
                      ? `${((totalSilence / displayAnalysis.duration) * 100).toFixed(1)}%`
                      : '—'}
                  </dd>
                </div>
              </dl>
            </aside>

            <div className="controls stacked">
              <label className="control">
                <span>
                  無音しきい値{' '}
                  <strong className="mono">{thresholdDb} dBFS</strong>
                </span>
                <input
                  type="range"
                  min={-80}
                  max={-10}
                  step={1}
                  value={thresholdDb}
                  onChange={(e) => setThresholdDb(Number(e.target.value))}
                />
              </label>
              <label className="control">
                <span>
                  最短無音長{' '}
                  <strong className="mono">{minDurationSec.toFixed(2)} s</strong>
                </span>
                <input
                  type="range"
                  min={0.05}
                  max={2}
                  step={0.05}
                  value={minDurationSec}
                  onChange={(e) => setMinDurationSec(Number(e.target.value))}
                />
              </label>
              <button
                type="button"
                className="btn ghost compact"
                onClick={exportCsv}
                disabled={!silences.length}
              >
                CSV 書き出し
              </button>
            </div>
          </section>

          <section className="silence-section">
            <div className="section-head">
              <h2>無音区間一覧</h2>
              <p>
                行をクリックでシーク。右側のチェックで母集団に含め、長さの平均・分散を計算します。
              </p>
            </div>
            {silences.length === 0 ? (
              <p className="empty-note">
                現在の設定では無音区間は検出されませんでした。しきい値を上げるか、最短無音長を短くしてみてください。
              </p>
            ) : (
              <div className="silence-layout">
                <div className="table-wrap">
                  <div className="table-actions">
                    <button
                      type="button"
                      className="btn ghost compact"
                      onClick={selectAllSilences}
                    >
                      すべて選択
                    </button>
                    <button
                      type="button"
                      className="btn ghost compact"
                      onClick={clearSelection}
                      disabled={selectedIds.size === 0}
                    >
                      選択解除
                    </button>
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>開始</th>
                        <th>終了</th>
                        <th>長さ</th>
                        <th className="col-check">母集団</th>
                      </tr>
                    </thead>
                    <tbody>
                      {silences.map((s) => (
                        <tr
                          key={s.id}
                          onClick={() => void seekTo(s.start)}
                          data-active={
                            currentTime >= s.start && currentTime <= s.end
                              ? 'true'
                              : undefined
                          }
                          data-selected={
                            selectedIds.has(s.id) ? 'true' : undefined
                          }
                        >
                          <td className="mono">{s.id}</td>
                          <td className="mono">{formatTime(s.start)}</td>
                          <td className="mono">{formatTime(s.end)}</td>
                          <td className="mono">{formatDuration(s.duration)}</td>
                          <td
                            className="col-check"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={selectedIds.has(s.id)}
                              onChange={() => toggleSelected(s.id)}
                              aria-label={`区間 ${s.id} を母集団に含める`}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <aside className="population-panel">
                  <h3>選択区間の統計</h3>
                  <p className="panel-note">
                    チェックした無音の長さ（秒）を母集団として、平均と分散（÷n）を算出します。
                  </p>
                  {selectedStats ? (
                    <dl className="stat-grid compact">
                      <div>
                        <dt>件数 n</dt>
                        <dd className="mono">{selectedStats.n}</dd>
                      </div>
                      <div>
                        <dt>平均</dt>
                        <dd className="mono">
                          {selectedStats.mean.toFixed(4)} s
                        </dd>
                      </div>
                      <div>
                        <dt>分散</dt>
                        <dd className="mono">
                          {selectedStats.variance.toFixed(6)}
                        </dd>
                      </div>
                      <div>
                        <dt>標準偏差</dt>
                        <dd className="mono">
                          {Math.sqrt(selectedStats.variance).toFixed(4)} s
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="empty-note">
                      右側のチェックボックスで区間を選んでください。
                    </p>
                  )}
                </aside>
              </div>
            )}
          </section>
        </>
      )}

      {status === 'idle' && (
        <section className="idle-hint">
          <p>
            「サンプルを解析」で同梱の MKV（{SAMPLE_NAME}）を読み込むか、任意の動画・音声ファイルを選択してください。
          </p>
        </section>
      )}
    </div>
  )
}
