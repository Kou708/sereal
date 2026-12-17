import { store, exportAll, importAll, getStats, type Highlight, type Stats } from '../../lib/store';
import { listHighlights, removeHighlight } from '../../lib/highlights';

export { exportAll, importAll, getStats, listHighlights, removeHighlight };
export type { Highlight, Stats };

/** 読了記録の削除（store.removeFinished。未提供の版では使えない） */
interface FinishedApi {
  removeFinished?: (id: string) => void;
}
export const canRemoveFinished = () => typeof (store as unknown as FinishedApi).removeFinished === 'function';
export const removeFinished = (id: string) => (store as unknown as FinishedApi).removeFinished?.(id);
