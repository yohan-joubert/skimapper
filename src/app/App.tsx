import { Spinner, Toast, toast } from '@heroui/react'
import { useEffect } from 'react'
import { useRoute } from './router'
import { PlanScreen } from './screens/PlanScreen'
import { ResortPicker } from './screens/ResortPicker'
import { RouteDetail } from './screens/RouteDetail'
import { actions, useUi } from './store'

export function App() {
  const ui = useUi()
  const route = useRoute()

  useEffect(() => {
    if (!ui.message) return
    toast.danger(ui.message)
    actions.clearMessage()
  }, [ui.message])

  let screen
  if (route.name === 'resorts' || (!ui.resort && !ui.loadingResort)) screen = <ResortPicker />
  else if (!ui.resort)
    screen = (
      <div className="screen items-center justify-center">
        <Spinner />
      </div>
    )
  else if (route.name === 'route') screen = <RouteDetail index={route.index} />
  else screen = <PlanScreen />

  return (
    <>
      <main className="app">{screen}</main>
      <Toast.Provider placement="bottom" />
    </>
  )
}
