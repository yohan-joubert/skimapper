import { Button, Card } from '@heroui/react'
import { LevelIcon } from '../components/LevelIcon'
import { MODE_LABEL } from '../../core/routing/router'
import type { Step } from '../../core/routing/summarizer'
import { LiftStatusTag } from '../components/LiftStatusTag'
import { RouteMap } from '../components/RouteMap'
import { formatDistance, formatDuration, stepColour } from '../format'
import { LiftIcon } from '../components/LiftIcon'
import { goBack } from '../router'
import { useUi } from '../store'

function instruction(s: Step): string {
  if (s.kind === 'LIFT') return `Take ${s.name}`
  if (s.kind === 'CONNECTOR') return 'Short traverse'
  return `Ski ${s.name}`
}

const icon = (s: Step) => (s.kind === 'LIFT' ? <LiftIcon type={s.liftType} /> : s.kind === 'CONNECTOR' ? '🚶' : <LevelIcon level={s.difficulty ?? 'RED'} />)

export function RouteDetail({ index }: { index: number }) {
  const ui = useUi()
  const option = ui.plan?.type === 'found' ? ui.plan.options[index] : undefined
  if (!ui.resort || !option) {
    return (
      <div className="screen">
        <Button variant="ghost" onPress={goBack}>
          ← Back
        </Button>
        <p className="text-muted">This route is no longer available.</p>
      </div>
    )
  }
  return (
    <div className="screen">
      <header className="flex items-center gap-2">
        <Button isIconOnly variant="ghost" aria-label="Back" onPress={goBack}>
          ←
        </Button>
        <div>
          <h1 className="text-xl font-semibold">{formatDuration(option.totalTimeS)}</h1>
          <div className="text-sm text-muted">
            {option.modes.map((m) => MODE_LABEL[m]).join(' · ')} · {ui.from?.name} → {ui.to?.name}
          </div>
        </div>
      </header>
      <RouteMap graph={ui.resort} steps={option.steps} from={ui.from?.position} to={ui.to?.position} />
      <Card className="p-2">
        <ol className="steps">
          {option.steps.map((s, i) => {
            const way = ui.resort!.edges[s.edges[0]].way
            const status = s.kind === 'LIFT' ? ui.liftStatus.matched?.byWay.get(way) : undefined
            return (
              <li key={i} className="step">
                <span className="step-bar" style={{ background: stepColour(s.kind, s.difficulty) }} />
                <span className="step-icon" aria-hidden>
                  {icon(s)}
                </span>
                <div className="flex-1">
                  <div className="font-medium">{instruction(s)}</div>
                  <div className="text-sm text-muted">
                    {formatDuration(s.durationS)} · {formatDistance(s.lengthM)}
                  </div>
                  {s.longestFlatM > 0 && (
                    <div className={`text-sm ${ui.snowboard ? 'text-warning' : 'text-muted'}`}>
                      ↔ Flat for {formatDistance(s.longestFlatM)}
                      {s.flatM > s.longestFlatM + 1 ? ` (${formatDistance(s.flatM)} in all)` : ''}
                      {ui.snowboard ? ': you may have to push' : ': keep your speed'}
                    </div>
                  )}
                </div>
                {status && <LiftStatusTag state={status.state} />}
              </li>
            )
          })}
          {ui.plan?.type === 'found' && (
            <li className="step">
              <span className="step-bar" style={{ background: 'transparent' }} />
              <span className="step-icon" aria-hidden>
                🏁
              </span>
              <div className="font-medium">{ui.plan.destination.name}</div>
            </li>
          )}
        </ol>
      </Card>
    </div>
  )
}
