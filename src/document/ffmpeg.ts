import { type ChildProcess, execFile } from 'node:child_process'
import { once } from 'node:events'
import { access, constants, lstat, statfs } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'

/** Kept free on the disk, whatever is made. */
export const RESERVE = 500e6
export const freeSpace = async (folder: string) => {
  const s = await statfs(folder)
  return s.bavail * s.bsize
}
export const lacking = (free: number, need: number) => new Error(`not enough disk space: ${(free / 1e9).toFixed(1)} GB free, ${(need / 1e9).toFixed(1)} GB wanted`)
/** An app that was opened from the Finder gets a short PATH, so the folders that installers use are looked at as well. */
export async function findFfmpeg(path = process.env.PATH ?? '', others = ['/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local/bin')], name = 'ffmpeg'): Promise<string | null> {
  for (const folder of [...path.split(':').filter(Boolean), ...others]) {
    const file = join(folder, name)
    if (await access(file, constants.X_OK).then(() => true, () => false)) return file
  }
  return null
}
export const needFfmpeg = async (name?: 'ffprobe') => {
  const found = await findFfmpeg(undefined, undefined, name)
  if (!found) throw new Error(`${name ?? 'ffmpeg'} is not on this Mac, and videos are made and read with it. Install it with: brew install ffmpeg`)
  return found
}
export const running = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}
export async function stop(p: ChildProcess): Promise<void> {
  if (p.exitCode !== null || p.signalCode !== null || p.pid === undefined) return
  const gone = once(p, 'exit')
  p.kill('SIGKILL')
  await gone
}

/** What ffmpeg may open: files only, and no kind that can name other files. */
export const SAFE = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,wav,mp3']
export const SOUNDS = ['.wav', '.mp3', '.m4a']
/** The length of a sound. Refuses what cannot be used, with a reason. */
export async function probeSound(file: string): Promise<{ seconds: number; channels: number }> {
  const info = await lstat(file).catch(() => null)
  if (!info) throw new Error(`no file at ${file}`)
  if (!info.isFile() || !SOUNDS.includes(extname(file).toLowerCase())) throw new Error(`a sound is a ${SOUNDS.join(', ')} file`)
  if (info.size > 200e6) throw new Error('the sound is larger than 200 MB')
  const ask = promisify(execFile)(await needFfmpeg('ffprobe'), ['-v', 'error', ...SAFE, '-select_streams', 'a:0', '-show_entries', 'stream=channels,duration:format=duration', '-of', 'json', file], { timeout: 30_000 })
  const { streams: [s], format } = JSON.parse((await ask.catch(() => { throw new Error('the sound cannot be read') })).stdout) as { streams: { channels: number; duration?: string }[]; format: { duration?: string } }
  const seconds = Number(s?.duration ?? format.duration ?? 0)
  if (!s || !(seconds > 0)) throw new Error('there is no sound in this file')
  return { seconds, channels: s.channels }
}
