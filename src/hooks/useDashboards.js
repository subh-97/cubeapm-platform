import { useSyncExternalStore } from 'react'
import { dashboardsStore } from '@/utils/dashboards/store'

/**
 * The dashboards, read through one store so an edit made in the builder is
 * there when the list or the dashboard mounts: `{ dashboards, actions, byId }`.
 */
export function useDashboards() {
  const store = dashboardsStore()
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  return { dashboards: state.dashboards, actions: store.actions, byId: store.byId }
}
