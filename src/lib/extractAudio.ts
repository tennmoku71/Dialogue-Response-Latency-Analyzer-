import { FFmpeg } from '@ffmpeg/ffmpeg'
import { fetchFile, toBlobURL } from '@ffmpeg/util'

let ffmpegInstance: FFmpeg | null = null
let loadPromise: Promise<FFmpeg> | null = null

async function getFFmpeg(onProgress?: (msg: string) => void): Promise<FFmpeg> {
  if (ffmpegInstance?.loaded) return ffmpegInstance
  if (loadPromise) return loadPromise

  loadPromise = (async () => {
    const ffmpeg = new FFmpeg()
    ffmpeg.on('log', ({ message }) => {
      if (message.includes('time=')) onProgress?.(`変換中… ${message.split('time=')[1]?.slice(0, 11) ?? ''}`)
    })

    onProgress?.('FFmpeg を読み込み中…')
    const baseURL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm'
    await ffmpeg.load({
      coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
    })
    ffmpegInstance = ffmpeg
    return ffmpeg
  })()

  try {
    return await loadPromise
  } catch (err) {
    loadPromise = null
    throw err
  }
}

/** Try native decode first; fall back to ffmpeg for containers like MKV. */
export async function decodeAudioFromFile(
  file: File | Blob,
  fileName: string,
  onProgress?: (msg: string) => void,
): Promise<AudioBuffer> {
  const arrayBuffer = await file.arrayBuffer()
  const audioCtx = new AudioContext()

  try {
    onProgress?.('ブラウザで音声をデコード中…')
    const buffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0))
    await audioCtx.close()
    return buffer
  } catch {
    // Native decode failed — extract WAV via ffmpeg (MKV etc.)
  }

  onProgress?.('コンテナから音声トラックを抽出中…')
  const ffmpeg = await getFFmpeg(onProgress)
  const inputName = fileName.replace(/[^\w.-]/g, '_') || 'input.bin'
  const outputName = 'output.wav'

  await ffmpeg.writeFile(inputName, await fetchFile(file))
  onProgress?.('WAV に変換中…')
  await ffmpeg.exec([
    '-i',
    inputName,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-f',
    'wav',
    outputName,
  ])

  const data = await ffmpeg.readFile(outputName)
  await ffmpeg.deleteFile(inputName)
  await ffmpeg.deleteFile(outputName)

  const wavBytes =
    data instanceof Uint8Array
      ? data
      : new TextEncoder().encode(String(data))
  const wavBuffer = new ArrayBuffer(wavBytes.byteLength)
  new Uint8Array(wavBuffer).set(wavBytes)

  onProgress?.('WAV をデコード中…')
  const buffer = await audioCtx.decodeAudioData(wavBuffer)
  await audioCtx.close()
  return buffer
}
