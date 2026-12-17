import { useSyncExternalStore } from 'react';
import { store, type StoreData } from '../lib/store';

export function useStore<T>(select: (d: StoreData) => T): T {
  return useSyncExternalStore(
    (fn) => store.subscribe(fn),
    () => select(store.data),
    () => select(store.data),
  );
}
