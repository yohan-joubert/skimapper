import { LEVEL_EMOJI, type SkiLevel } from '../../core/model/model'

/**
 * A slope colour as one icon wide. Double black is two smaller dots overlapping, so it fits the same
 * slot as the other colours (lists and step rows reserve one emoji's width).
 */
export function LevelIcon({ level }: { level: SkiLevel }) {
  if (level !== 'DOUBLE_BLACK') return <>{LEVEL_EMOJI[level]}</>
  return (
    <span className="inline-flex items-center justify-center whitespace-nowrap align-middle text-[0.6em] leading-none tracking-[-0.25em]" title="Double black">
      ⚫⚫
    </span>
  )
}
