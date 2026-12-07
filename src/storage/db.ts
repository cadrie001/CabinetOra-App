import {
  DEFAULT_PG_BISON_COLORS,
  createInitialProject,
  normalizeProjectDoorSizing,
} from '../data/pgBisonColors';
import { DisplayUnit, MelamineColor, Project } from '../types';

const DB_NAME = 'builtin_designer_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_SETTINGS = 'settings';

const LS_PROJECTS_KEY = 'bid_projects_v1';
const LS_ACTIVE_ID_KEY = 'bid_active_project_v1';
const LS_COLORS_KEY = 'bid_pgbison_colors_v1';
const LS_THEME_KEY = 'bid_theme_v1';
const LS_UNIT_KEY = 'bid_display_unit_v1';

function openIDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadAllProjects(): Promise<Project[]> {
  try {
    const db = await openIDB();
    if (db) {
      const projects = await new Promise<Project[]>((resolve) => {
        const tx = db.transaction(STORE_PROJECTS, 'readonly');
        const store = tx.objectStore(STORE_PROJECTS);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as Project[]) || []);
        req.onerror = () => resolve([]);
      });
      if (projects.length > 0) {
        const normalized = projects.map(normalizeProjectDoorSizing);
        localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(normalized));
        return normalized.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      }
    }
  } catch {
    // fallback to localStorage
  }

  try {
    const raw = localStorage.getItem(LS_PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Project[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(normalizeProjectDoorSizing);
      }
    }
  } catch {
    // ignore parse failure
  }

  const initial = createInitialProject();
  await saveProject(initial);
  return [initial];
}

export async function saveProject(project: Project): Promise<void> {
  const updated: Project = { ...project, updatedAt: new Date().toISOString() };

  // Update localStorage synchronously for instant cold start
  try {
    const raw = localStorage.getItem(LS_PROJECTS_KEY);
    const list: Project[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex((p) => p.id === updated.id);
    if (idx >= 0) list[idx] = updated;
    else list.unshift(updated);
    localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(list));
  } catch {
    // ignore quota issues
  }

  try {
    const db = await openIDB();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_PROJECTS, 'readwrite');
        tx.objectStore(STORE_PROJECTS).put(updated);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // ignore
  }
}

export async function deleteProjectById(id: string): Promise<void> {
  try {
    const raw = localStorage.getItem(LS_PROJECTS_KEY);
    if (raw) {
      const list = (JSON.parse(raw) as Project[]).filter((p) => p.id !== id);
      localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore
  }

  try {
    const db = await openIDB();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_PROJECTS, 'readwrite');
        tx.objectStore(STORE_PROJECTS).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // ignore
  }
}

export function getActiveProjectId(): string | null {
  try {
    return localStorage.getItem(LS_ACTIVE_ID_KEY);
  } catch {
    return null;
  }
}

export function setActiveProjectId(id: string): void {
  try {
    localStorage.setItem(LS_ACTIVE_ID_KEY, id);
  } catch {
    // ignore
  }
}

export function loadColorLibrary(): MelamineColor[] {
  try {
    const raw = localStorage.getItem(LS_COLORS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MelamineColor[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const hasFullPgBison = parsed.some((c) => c.id.startsWith('pgb-'));
        if (hasFullPgBison) return parsed;
        const customSwatches = parsed.filter(
          (c) => c.id.startsWith('pg-custom-') || (!c.id.startsWith('pg-') && !c.id.startsWith('pgb-')),
        );
        const upgraded = [...customSwatches, ...DEFAULT_PG_BISON_COLORS];
        saveColorLibrary(upgraded);
        return upgraded;
      }
    }
  } catch {
    // ignore
  }
  saveColorLibrary(DEFAULT_PG_BISON_COLORS);
  return [...DEFAULT_PG_BISON_COLORS];
}

export function saveColorLibrary(colors: MelamineColor[]): void {
  try {
    localStorage.setItem(LS_COLORS_KEY, JSON.stringify(colors));
  } catch {
    // ignore
  }
}

export function loadThemePreference(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(LS_THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export function saveThemePreference(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(LS_THEME_KEY, theme);
  } catch {
    // ignore
  }
}

export function loadUnitPreference(): DisplayUnit {
  try {
    const saved = localStorage.getItem(LS_UNIT_KEY);
    if (saved === 'mm' || saved === 'm') return saved;
  } catch {
    // ignore
  }
  return 'mm';
}

export function saveUnitPreference(unit: DisplayUnit): void {
  try {
    localStorage.setItem(LS_UNIT_KEY, unit);
  } catch {
    // ignore
  }
}

