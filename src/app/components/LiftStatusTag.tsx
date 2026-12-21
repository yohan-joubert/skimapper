import { Chip } from '@heroui/react'
import type { LiftState } from '../../core/status/liftStatus'

const LABEL: Record<LiftState, string> = { OPEN: 'Open', EXPECTED: 'Opening', CLOSED: 'Closed' }
const COLOR = { OPEN: 'success', EXPECTED: 'warning', CLOSED: 'danger' } as const

export function LiftStatusTag({ state, className }: { state: LiftState; className?: string }) {
  return (
    <Chip size="sm" variant="soft" color={COLOR[state]} className={className}>
      {LABEL[state]}
    </Chip>
  )
}
