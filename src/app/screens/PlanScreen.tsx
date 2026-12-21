import { Alert, Button, Card, Chip, Label, Spinner, Switch, ToggleButton, ToggleButtonGroup } from '@heroui/react'
import { MY_LOCATION_ID } from '../../core/graph/location'
import { LEVEL_EMOJI, LEVEL_LABEL, SCALE_LEVELS, type ResortGraph, type SkiLevel } from '../../core/model/model'
import { MODE_LABEL, type RouteOption } from '../../core/routing/router'
import { PlaceField } from '../components/PlaceField'
import { formatDistance, formatDuration, stepColour } from '../format'
import { navigate } from '../router'
import { actions, levelShown, scaleOf, useUi, type PlaceSlot, type UiState } from '../store'

function LiftStatusCard({ ui }: { ui: UiState }) {
  const s = ui.liftStatus
  if (!s.available) return null
  return (
    <Card className="lift-status p-3">
      <div className="lift-status-head flex items-center justify-between gap-2">
        <div className="text-sm">
          {s.raw ? (
            <>
              <strong>
                {s.openCount}/{s.total}
              </strong>{' '}
              lifts open{s.raw.updatedAt ? ` · updated ${s.raw.updatedAt}` : ''}
            </>
          ) : s.error ? (
            <span className="text-danger">Lift status unavailable: {s.error}</span>
          ) : (
            'Loading lift status…'
          )}
        </div>
        {s.loading ? (
          <Spinner size="sm" />
        ) : (
          <Button size="sm" variant="ghost" onPress={() => void actions.refreshLiftStatus()}>
            Refresh
          </Button>
        )}
      </div>
      {s.raw && (
        <Switch className="mt-2" isSelected={ui.includeClosedLifts} onChange={actions.setIncludeClosedLifts}>
          {/* The control goes inside Content (the <label>): outside it, tapping the switch did nothing. */}
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label className="text-sm">Include closed lifts in routes</Label>
          </Switch.Content>
        </Switch>
      )}
    </Card>
  )
}

/** Under a field: where "My location" is, that the GPS is searching, or why it failed. */
function LocationHint({ ui, slot }: { ui: UiState; slot: PlaceSlot }) {
  const p = ui[slot]
  if (ui.location.locating === slot)
    return (
      <div className="flex items-center gap-2 text-xs text-muted">
        <Spinner size="sm" /> Finding your position…
      </div>
    )
  if (ui.location.error?.slot === slot) return <div className="text-xs text-danger">{ui.location.error.text}</div>
  if (p?.id !== MY_LOCATION_ID || !p.position) return null
  const { nearName, offsetM, accuracyM } = p.position
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      <span className="flex-1">
        {nearName ? `${offsetM < 40 ? 'At' : 'Near'} ${nearName}` : 'On the slopes'}
        {offsetM >= 40 && ` · ${formatDistance(offsetM)} away`} · GPS ±{formatDistance(accuracyM)}
      </span>
      <Button size="sm" variant="ghost" className="h-6 min-h-0 px-2 text-xs" onPress={() => void actions.useMyLocation(slot)}>
        Update
      </Button>
    </div>
  )
}

function RouteCard({ option, index, closed, graph, snowboard }: { option: RouteOption; index: number; closed: ReadonlySet<number>; graph: ResortGraph; snowboard: boolean }) {
  const usesClosed = option.edges.some((ei) => closed.has(graph.edges[ei].way))
  const total = option.steps.reduce((t, s) => t + s.durationS, 0) || 1
  return (
    <button type="button" className="route-option" onClick={() => navigate(`route/${index}`)}>
      <Card className="p-4">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-sm font-medium text-accent">{option.modes.map((m) => MODE_LABEL[m]).join(' · ')}</div>
          <div className="text-xl font-semibold">{formatDuration(option.totalTimeS)}</div>
        </div>
        <div className="route-strip" aria-hidden>
          {option.steps.map((s, i) => (
            <span key={i} style={{ flexGrow: Math.max(s.durationS / total, 0.03), background: stepColour(s.kind, s.difficulty) }} />
          ))}
        </div>
        {(usesClosed || option.longestFlatM > 0) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {usesClosed && (
              <Chip size="sm" variant="soft" color="danger">
                Uses a closed lift
              </Chip>
            )}
            {option.longestFlatM > 0 && (
              <Chip size="sm" variant="soft" color={snowboard ? 'warning' : 'default'}>
                Flat {formatDistance(option.flatM)}
              </Chip>
            )}
          </div>
        )}
        <div className="mt-2 text-sm text-muted">
          {option.liftCount} {option.liftCount === 1 ? 'lift' : 'lifts'}
          {option.hardest && ` · hardest ${LEVEL_EMOJI[option.hardest]} ${LEVEL_LABEL[option.hardest].toLowerCase()}`}
        </div>
        <div className="mt-1 line-clamp-2 text-sm">{option.steps.filter((s) => s.kind !== 'CONNECTOR').map((s) => s.name).join(' → ')}</div>
      </Card>
    </button>
  )
}

function Results({ ui }: { ui: UiState }) {
  const plan = ui.plan
  if (!plan) return null
  if (plan.type === 'alreadyThere')
    return (
      <Alert status="success">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>You're already there</Alert.Title>
        </Alert.Content>
      </Alert>
    )
  if (plan.type === 'noRoute')
    return (
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>No route at {LEVEL_LABEL[levelShown(ui)].toLowerCase()} level</Alert.Title>
          <Alert.Description>
            {plan.withClosedLifts
              ? 'Closed lifts block every route right now.'
              : plan.levelThatWorks
                ? `There is one at ${LEVEL_LABEL[plan.levelThatWorks].toLowerCase()} level.`
                : 'These places are not connected in the map data.'}
          </Alert.Description>
          <div className="mt-2 flex flex-wrap gap-2">
            {plan.withClosedLifts && (
              <Button size="sm" variant="tertiary" onPress={() => actions.setIncludeClosedLifts(true)}>
                Include closed lifts
              </Button>
            )}
            {plan.levelThatWorks && (
              <Button size="sm" variant="tertiary" onPress={() => actions.setLevel(plan.levelThatWorks!)}>
                Show {LEVEL_LABEL[plan.levelThatWorks].toLowerCase()} routes
              </Button>
            )}
          </div>
        </Alert.Content>
      </Alert>
    )
  const closed = ui.includeClosedLifts ? ui.liftStatus.closed : new Set<number>()
  return (
    <section className="flex flex-col gap-3">
      {plan.options.map((o, i) => (
        <RouteCard key={i} option={o} index={i} closed={closed} graph={ui.resort!} snowboard={ui.snowboard} />
      ))}
    </section>
  )
}

export function PlanScreen() {
  const ui = useUi()
  if (!ui.resort || !ui.places) {
    return (
      <div className="screen items-center justify-center">
        <Spinner />
      </div>
    )
  }
  return (
    <div className="screen">
      <header>
        <Button variant="ghost" className="resort-name -ml-3 text-xl font-semibold" onPress={() => navigate('resorts')}>
          {ui.resort.name} ▾
        </Button>
      </header>

      <Card className="plan-form gap-3 p-4">
        <div className="flex items-end gap-2">
          <div className="flex flex-1 flex-col gap-3">
            {(['from', 'to'] as const).map((slot) => (
              <div key={slot} className="flex flex-col gap-1">
                <PlaceField
                  key={`${slot}-${ui.resort!.id}-${ui[slot]?.id ?? ''}-${ui.location.locating === slot}`}
                  label={slot === 'from' ? 'From' : 'To'}
                  placeholder={ui.location.locating === slot ? 'Finding your position…' : 'Slope, lift or my location'}
                  places={ui.places!}
                  value={ui[slot]}
                  onChange={slot === 'from' ? actions.setFrom : actions.setTo}
                  status={ui.liftStatus.matched}
                  onLocate={() => void actions.useMyLocation(slot)}
                />
                <LocationHint ui={ui} slot={slot} />
              </div>
            ))}
          </div>
          <Button isIconOnly variant="secondary" aria-label="Swap From and To" className="mb-8" onPress={actions.swap}>
            ⇅
          </Button>
        </div>
        <ToggleButtonGroup
          aria-label="Your level"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[levelShown(ui)]}
          onSelectionChange={(keys) => {
            const [k] = [...keys]
            if (k) actions.setLevel(k as SkiLevel)
          }}
          className="level-picker"
        >
          {SCALE_LEVELS[scaleOf(ui)].map((l, i) => (
            <ToggleButton key={l} id={l} className="flex-1" aria-label={LEVEL_LABEL[l]}>
              {i > 0 && <ToggleButtonGroup.Separator />}
              {LEVEL_EMOJI[l]} {l === 'DOUBLE_BLACK' ? 'Double' : LEVEL_LABEL[l]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <ToggleButton size="sm" variant="ghost" className="self-start" isSelected={ui.snowboard} onChange={actions.setSnowboard} aria-label="Snowboard: avoid flat stretches">
          🏂 Snowboard{ui.snowboard ? ' · avoiding flats' : ''}
        </ToggleButton>
      </Card>

      <LiftStatusCard ui={ui} />
      <Results ui={ui} />
    </div>
  )
}
