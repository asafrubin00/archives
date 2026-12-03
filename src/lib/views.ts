import { useCallback } from 'react';
import { DEFAULT_COLS, type Filter, type SortKey } from './columns';
import { useStore } from './store';

export interface ViewConfig {
  cols: string[];
  widths: Record<string, number>;
  sort: SortKey[];
  filters: Filter[];
  mode: 'list' | 'grid';
}

export interface SavedView { id: string; name: string; base: string; config: ViewConfig }

export const defaultView = (): ViewConfig => ({ cols: [...DEFAULT_COLS], widths: {}, sort: [{ key: 'title', dir: 1 }], filters: [], mode: 'list' });

/** Columns, widths, sort, filters and list/grid, remembered separately for each place (the Library, each list, each tag). */
export function useViewConfig(scope: string, base?: Partial<ViewConfig>): [ViewConfig, (patch: Partial<ViewConfig>) => void] {
  const { setting, saveSetting } = useStore();
  const cfg = { ...defaultView(), ...base, ...setting<Partial<ViewConfig>>(`view:${scope}`, {}) };
  const update = useCallback((patch: Partial<ViewConfig>) => {
    saveSetting(`view:${scope}`, { ...cfg, ...patch });
  }, [scope, saveSetting, cfg]);
  return [cfg, update];
}

export function useSavedViews(): [SavedView[], (v: SavedView[]) => void] {
  const { setting, saveSetting } = useStore();
  return [setting<SavedView[]>('savedViews', []), (v) => saveSetting('savedViews', v)];
}
