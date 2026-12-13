export interface UndoEntry {
  id: string;
  label: string;
  timestamp: number;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export interface FormUndoBridge {
  canUndo: () => boolean;
  canRedo: () => boolean;
  getUndoCount: () => number;
  getRedoCount: () => number;
  getUndoLabel: () => string;
  getRedoLabel: () => string;
  undo: () => void;
  redo: () => void;
}

export interface UndoUiState {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undoLabel: string;
  redoLabel: string;
  mode: 'form' | 'db' | 'none';
  busy: boolean;
}

const MAX_DB_UNDO_ENTRIES = 30;

let dbUndoStack: UndoEntry[] = [];
let dbRedoStack: UndoEntry[] = [];
let activeFormBridge: FormUndoBridge | null = null;
let undoSuspendDepth = 0;
let isBusy = false;

const listeners = new Set<() => void>();

export function notifyUndoStateChanged(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeUndoState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isUndoSuspended(): boolean {
  return undoSuspendDepth > 0;
}

export async function withUndoSuspended<T>(fn: () => Promise<T>): Promise<T> {
  undoSuspendDepth += 1;
  try {
    return await fn();
  } finally {
    undoSuspendDepth = Math.max(0, undoSuspendDepth - 1);
  }
}

export function pushDbUndoEntry(entry: Omit<UndoEntry, 'id' | 'timestamp'>): void {
  if (isUndoSuspended()) return;
  const fullEntry: UndoEntry = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: Date.now(),
  };
  dbUndoStack = [...dbUndoStack.slice(-(MAX_DB_UNDO_ENTRIES - 1)), fullEntry];
  dbRedoStack = [];
  notifyUndoStateChanged();
}

export function registerFormUndoBridge(bridge: FormUndoBridge | null): () => void {
  activeFormBridge = bridge;
  notifyUndoStateChanged();
  return () => {
    if (activeFormBridge === bridge) {
      activeFormBridge = null;
      notifyUndoStateChanged();
    }
  };
}

export function getUndoUiState(): UndoUiState {
  if (activeFormBridge) {
    const formUndoCount = activeFormBridge.getUndoCount();
    const formRedoCount = activeFormBridge.getRedoCount();
    if (formUndoCount > 0 || formRedoCount > 0) {
      return {
        canUndo: activeFormBridge.canUndo(),
        canRedo: activeFormBridge.canRedo(),
        undoCount: formUndoCount,
        redoCount: formRedoCount,
        undoLabel: activeFormBridge.getUndoLabel(),
        redoLabel: activeFormBridge.getRedoLabel(),
        mode: 'form',
        busy: isBusy,
      };
    }
  }

  const topUndo = dbUndoStack[dbUndoStack.length - 1];
  const topRedo = dbRedoStack[dbRedoStack.length - 1];
  return {
    canUndo: dbUndoStack.length > 0,
    canRedo: dbRedoStack.length > 0,
    undoCount: dbUndoStack.length,
    redoCount: dbRedoStack.length,
    undoLabel: topUndo ? topUndo.label : '',
    redoLabel: topRedo ? topRedo.label : '',
    mode: dbUndoStack.length > 0 || dbRedoStack.length > 0 ? 'db' : 'none',
    busy: isBusy,
  };
}

export async function performUndo(): Promise<{
  performed: boolean;
  kind: 'form' | 'db' | 'none';
  label: string;
}> {
  if (isBusy) return { performed: false, kind: 'none', label: '' };

  if (activeFormBridge && activeFormBridge.canUndo()) {
    const label = activeFormBridge.getUndoLabel() || 'تعديل داخل النموذج';
    activeFormBridge.undo();
    notifyUndoStateChanged();
    return { performed: true, kind: 'form', label };
  }

  const entry = dbUndoStack[dbUndoStack.length - 1];
  if (!entry) {
    return { performed: false, kind: 'none', label: '' };
  }

  isBusy = true;
  notifyUndoStateChanged();
  try {
    dbUndoStack = dbUndoStack.slice(0, -1);
    await withUndoSuspended(entry.undo);
    dbRedoStack = [...dbRedoStack.slice(-(MAX_DB_UNDO_ENTRIES - 1)), entry];
    return { performed: true, kind: 'db', label: entry.label };
  } finally {
    isBusy = false;
    notifyUndoStateChanged();
  }
}

export async function performRedo(): Promise<{
  performed: boolean;
  kind: 'form' | 'db' | 'none';
  label: string;
}> {
  if (isBusy) return { performed: false, kind: 'none', label: '' };

  if (activeFormBridge && activeFormBridge.canRedo()) {
    const label = activeFormBridge.getRedoLabel() || 'إعادة تعديل النموذج';
    activeFormBridge.redo();
    notifyUndoStateChanged();
    return { performed: true, kind: 'form', label };
  }

  const entry = dbRedoStack[dbRedoStack.length - 1];
  if (!entry) {
    return { performed: false, kind: 'none', label: '' };
  }

  isBusy = true;
  notifyUndoStateChanged();
  try {
    dbRedoStack = dbRedoStack.slice(0, -1);
    await withUndoSuspended(entry.redo);
    dbUndoStack = [...dbUndoStack.slice(-(MAX_DB_UNDO_ENTRIES - 1)), entry];
    return { performed: true, kind: 'db', label: entry.label };
  } finally {
    isBusy = false;
    notifyUndoStateChanged();
  }
}
