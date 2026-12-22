import { ComboBox, Input, Label, ListBox } from '@heroui/react'
import { useMemo, useState } from 'react'
import type { Key } from 'react-aria-components'
import { MY_LOCATION_ID, MY_LOCATION_NAME } from '../../core/graph/location'
import type { Place, PlaceIndex } from '../../core/graph/places'
import { fold } from '../../core/model/names'
import type { MatchedLiftStatus } from '../../core/status/liftStatus'
import { LevelIcon } from './LevelIcon'
import { LiftIcon } from './LiftIcon'
import { LiftStatusTag } from './LiftStatusTag'

export const placeIcon = (p: Place) => (p.id === MY_LOCATION_ID ? '📍' : p.kind === 'LIFT' ? <LiftIcon type={p.liftType} /> : <LevelIcon level={p.difficulty ?? 'RED'} />)

interface Props {
  label: string
  placeholder: string
  places: PlaceIndex
  value: Place | null
  onChange: (p: Place | null) => void
  status: MatchedLiftStatus | null
  /** Asks the GPS for "My location". */
  onLocate: () => void
}

/** The "My location" choice in the list; the place itself comes from the GPS (core/graph/location.ts). */
const MY_LOCATION_OPTION: Place = { id: MY_LOCATION_ID, key: MY_LOCATION_ID, name: MY_LOCATION_NAME, kind: 'CONNECTOR', difficulty: null, liftType: null, ways: [], starts: [], ends: [] }
const LOCATION_WORDS = ['my location', 'location', 'position', 'gps', 'here']
const asksForLocation = (query: string) => {
  const q = fold(query)
  return q === '' || LOCATION_WORDS.some((w) => w.startsWith(q))
}

/**
 * A slope or lift picker. The input text is NOT controlled (no inputValue): React Aria would reopen
 * the list after a choice when the text's case changes ("claret" → "Claret").
 */
export function PlaceField({ label, placeholder, places, value, onChange, status, onLocate }: Props) {
  const [query, setQuery] = useState(value?.name ?? '')
  // While the field shows the chosen place, offer every place (the chosen one included).
  const showsChoice = value !== null && query === value.name
  const items = useMemo(() => {
    const found = places.search(showsChoice ? '' : query, showsChoice ? 400 : 30)
    const withChoice = value && value.id !== MY_LOCATION_ID && showsChoice && !found.some((p) => p.id === value.id) ? [value, ...found] : found
    // "My location" first, while the field is empty, shows a choice, or the text asks for it.
    return showsChoice || asksForLocation(query) ? [MY_LOCATION_OPTION, ...withChoice] : withChoice
  }, [places, query, value, showsChoice])
  const choose = (place: Place) => {
    if (place.id === MY_LOCATION_ID) {
      if (value?.id !== MY_LOCATION_ID) onLocate()
      return
    }
    setQuery(place.name)
    onChange(place)
  }
  const chosenStatus = value && status?.byPlace.get(value.id)

  return (
    <ComboBox
      fullWidth
      items={items}
      selectedKey={value?.id ?? null}
      defaultInputValue={value?.name ?? ''}
      onInputChange={setQuery}
      onSelectionChange={(key: Key | null) => {
        if (key === MY_LOCATION_ID) return choose(MY_LOCATION_OPTION)
        // A null key comes from erasing the text: keep the place while the user types (clearing it here
        // remounted the field and dropped the focus); an empty field is cleared on blur.
        const place = key === null ? null : (places.byId(String(key)) ?? null)
        if (place) choose(place)
      }}
      defaultFilter={() => true}
      menuTrigger="focus"
      className="place-field"
    >
      <Label>{label}</Label>
      <ComboBox.InputGroup className="relative">
        {value && showsChoice && <span className="pointer-events-none absolute left-3 z-10 text-base" aria-hidden>{placeIcon(value)}</span>}
        <Input
          placeholder={placeholder}
          onBlur={(e) => {
            if (value && e.currentTarget.value.trim() === '') onChange(null)
          }}
          onKeyDown={(e) => {
            // Enter with no suggestion highlighted picks the first one (React Aria handles a highlighted one).
            if (e.key !== 'Enter' || e.currentTarget.getAttribute('aria-activedescendant') || showsChoice || items.length === 0) return
            e.preventDefault()
            choose(items[0])
          }}
          className={`w-full ${value && showsChoice ? 'pl-9' : ''} ${chosenStatus && showsChoice ? 'pr-24' : ''}`} />
        {chosenStatus && showsChoice && <LiftStatusTag state={chosenStatus.state} className="pointer-events-none absolute right-8 z-10" />}
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      <ComboBox.Popover>
        <ListBox<Place> items={items} renderEmptyState={() => <div className="p-3 text-sm text-muted">No slope or lift with that name</div>}>
          {(p) => {
            const s = status?.byPlace.get(p.id)
            return (
              <ListBox.Item id={p.id} textValue={p.name}>
                <span aria-hidden className="w-6 text-center">{placeIcon(p)}</span>
                <span className="flex-1 truncate">{p.name}</span>
                {p.id === MY_LOCATION_ID && <span className="text-xs text-muted">GPS</span>}
                {s && <LiftStatusTag state={s.state} />}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            )
          }}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  )
}
