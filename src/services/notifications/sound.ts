import type { SoundName } from '../../types/models'

const tones: Record<'chime' | 'bell' | 'pop', number[]> = {
  chime: [659, 880],
  bell: [988, 988, 988],
  pop: [440],
}

let context: AudioContext | undefined

/** Returns false when the browser will not allow audio yet, so the system sound can be used instead. */
export async function playSound(sound: SoundName): Promise<boolean> {
  if (sound === 'default' || sound === 'none' || !('AudioContext' in window)) return false
  context ??= new AudioContext()
  if (context.state !== 'running') {
    // resume() can stay unresolved until the user interacts with the page.
    await Promise.race([context.resume().catch(() => {}), new Promise((resolve) => window.setTimeout(resolve, 300))])
    if ((context.state as AudioContextState) !== 'running') return false
  }
  tones[sound].forEach((frequency, index) => {
    const start = context!.currentTime + index * 0.18
    const oscillator = context!.createOscillator()
    const gain = context!.createGain()
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.2, start)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.3)
    oscillator.connect(gain).connect(context!.destination)
    oscillator.start(start)
    oscillator.stop(start + 0.3)
  })
  return true
}
