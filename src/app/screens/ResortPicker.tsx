import { Alert, Button, Card, Chip, ComboBox, Input, Label, ListBox, Spinner } from '@heroui/react'
import { useMemo, useState } from 'react'
import type { Key } from 'react-aria-components'
import { KNOWN_RESORTS, type KnownResort } from '../../core/graph/knownResorts'
import { suggestResorts, type ResortSuggestion } from '../../core/graph/resortSearch'
import type { SkiAreaSummary } from '../../core/skidata/skidata'
import { skiAreaIndex } from '../data/repository'
import { goBack, navigate } from '../router'
import { actions, useUi, type UiState } from '../store'

/** Opens a verified resort: from the device if saved there, otherwise downloads it first. */
async function openKnown(known: KnownResort, ui: UiState) {
  if (ui.resort?.id === known.id) return navigate('')
  const ok = ui.cached.some((c) => c.id === known.id) ? await actions.openResort(known.id) : await actions.download({ known })
  if (ok) navigate('')
}

async function downloadArea(area: SkiAreaSummary) {
  if (await actions.download({ area })) navigate('')
}

/**
 * Search box with suggestions as you type: verified resorts, then every OpenSkiData ski area
 * (skiareas/index.json, ~0.7 MB, loaded on first focus). The text is not controlled, like PlaceField.
 */
function ResortSearch() {
  const ui = useUi()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<SkiAreaSummary[] | null>(null)
  const [indexError, setIndexError] = useState<string | null>(null)
  const load = () => {
    if (index) return
    skiAreaIndex().then(
      (i) => {
        setIndex(i)
        setIndexError(null)
      },
      (e: unknown) => setIndexError(e instanceof Error ? e.message : String(e)),
    )
  }
  const items = useMemo(() => suggestResorts(index, query), [index, query])
  const pick = (s: ResortSuggestion) => void (s.kind === 'known' ? openKnown(s.known, ui) : downloadArea(s.area))
  const empty = !index && !indexError ? 'Loading the ski area list…' : indexError ?? 'No ski area with that name'

  return (
    <ComboBox
      fullWidth
      items={items}
      selectedKey={null}
      onInputChange={(q) => {
        setQuery(q)
        load()
      }}
      onFocus={load}
      onSelectionChange={(key: Key | null) => {
        const s = items.find((i) => i.id === key)
        if (s) pick(s)
      }}
      defaultFilter={() => true}
      menuTrigger="input"
      allowsEmptyCollection={query.trim() !== ''}
      isDisabled={ui.downloading !== null}
      className="resort-search"
    >
      <Label>Find a ski area</Label>
      <ComboBox.InputGroup>
        <Input
          placeholder="Resort or village, e.g. Zermatt"
          className="w-full"
          onKeyDown={(e) => {
            // Enter with no suggestion highlighted picks the first one.
            if (e.key !== 'Enter' || e.currentTarget.getAttribute('aria-activedescendant') || items.length === 0) return
            e.preventDefault()
            pick(items[0])
          }}
        />
      </ComboBox.InputGroup>
      <ComboBox.Popover>
        <ListBox<ResortSuggestion> items={items} renderEmptyState={() => <div className="p-3 text-sm text-muted">{empty}</div>}>
          {(s) => (
            <ListBox.Item id={s.id} textValue={s.name}>
              <span aria-hidden className="w-6 text-center">{s.kind === 'known' ? '✓' : '⛷'}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{s.name}</span>
                <span className="truncate text-xs text-muted">{s.detail}</span>
              </span>
            </ListBox.Item>
          )}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  )
}

/** A mountain on the resort's sky gradient. */
function Mountain({ sky, id }: { sky: [string, string]; id: string }) {
  return (
    <svg viewBox="0 0 320 120" className="resort-art" aria-hidden preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`sky-${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={sky[0]} />
          <stop offset="1" stopColor={sky[1]} />
        </linearGradient>
      </defs>
      <rect width="320" height="120" fill={`url(#sky-${id})`} />
      <path d="M0 120 L70 50 L110 80 L170 20 L240 85 L280 60 L320 90 L320 120 Z" fill="#eef3fb" />
      <path d="M170 20 L150 40 L162 38 L170 48 L180 36 L190 42 Z M70 50 L58 62 L72 60 L80 66 Z" fill="#ffffff" />
      <path d="M0 120 L50 96 L120 110 L200 92 L320 112 L320 120 Z" fill="#c9d8ee" />
    </svg>
  )
}

function ResortTile({ known }: { known: KnownResort }) {
  const ui = useUi()
  const onDevice = ui.cached.some((c) => c.id === known.id)
  const isOpen = ui.resort?.id === known.id
  const busy = ui.downloading === known.name
  return (
    <button type="button" className="resort-tile" onClick={() => void openKnown(known, ui)} disabled={ui.downloading !== null}>
      <Card className="overflow-hidden p-0">
        <Mountain sky={known.tileSky} id={known.id} />
        <Card.Header className="px-4 pt-3">
          <div className="flex items-center justify-between gap-2">
            <Card.Title className="text-lg">{known.name}</Card.Title>
            <Chip size="sm" variant={isOpen ? 'primary' : 'soft'} color={isOpen ? 'accent' : onDevice ? 'success' : 'default'}>
              {busy ? 'Downloading…' : isOpen ? 'Open' : onDevice ? 'On device' : 'Download'}
            </Chip>
          </div>
          <Card.Description>{known.villages.join(' · ')}</Card.Description>
        </Card.Header>
        <Card.Content className="flex flex-wrap items-center gap-2 px-4 pb-4 text-sm text-muted">
          <span>
            {known.officialSlopes} slopes · {known.officialLifts} lifts
          </span>
          <Chip size="sm" variant="soft" color="success">
            ✓ Checked against the official map
          </Chip>
        </Card.Content>
      </Card>
    </button>
  )
}

export function ResortPicker() {
  const ui = useUi()
  const others = ui.cached.filter((c) => !c.verified)

  return (
    <div className="screen">
      <header className="flex items-center gap-2">
        {ui.resort && (
          <Button isIconOnly variant="ghost" aria-label="Back" onPress={goBack}>
            ←
          </Button>
        )}
        <h1 className="text-2xl font-semibold">Choose a resort</h1>
      </header>

      <ResortSearch />

      {ui.downloading && (
        <Alert status="accent">
          <Alert.Indicator>
            <Spinner size="sm" color="current" />
          </Alert.Indicator>
          <Alert.Content>
            <Alert.Title>Downloading {ui.downloading}</Alert.Title>
            <Alert.Description>Slopes and lifts from OpenSkiData. This takes a few seconds.</Alert.Description>
          </Alert.Content>
        </Alert>
      )}

      <section className="resort-grid">
        {KNOWN_RESORTS.map((k) => (
          <ResortTile key={k.id} known={k} />
        ))}
      </section>

      {others.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">On this device</h2>
          {others.map((c) => (
            <Card key={c.id} className="flex-row items-center gap-2 p-3">
              <button type="button" className="flex-1 text-left" onClick={() => void actions.openResort(c.id).then((ok) => ok && navigate(''))}>
                <div className="font-medium">{c.name}</div>
                <div className="text-sm text-muted">
                  {c.slopeCount} slopes · {c.liftCount} lifts · {new Date(c.downloadedAtEpochMs).toLocaleDateString()}
                </div>
              </button>
              <Button isIconOnly size="sm" variant="ghost" aria-label={`Update ${c.name}`} isDisabled={ui.downloading !== null} onPress={() => void actions.download({ area: { id: c.id, name: c.name, bounds: c.bounds, places: [], country: null, runs: 0, lifts: 0 } })}>
                ⟳
              </Button>
              <Button isIconOnly size="sm" variant="danger-soft" aria-label={`Delete ${c.name}`} onPress={() => void actions.deleteResort(c.id)}>
                🗑
              </Button>
            </Card>
          ))}
        </section>
      )}
    </div>
  )
}
