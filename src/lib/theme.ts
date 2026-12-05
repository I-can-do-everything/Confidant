import { useSyncExternalStore } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';
export type Mode = 'light' | 'dark';

const KEY = 'confidant:theme';
const EVENT = 'confidant:theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function getPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

/** Same logic as public/theme.js, which applies the saved choice before first paint. */
export function applyPref(p: ThemePref) {
  const root = document.documentElement;
  root.setAttribute('data-theme-pref', p);
  if (p === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', p);
}

export function setPref(p: ThemePref) {
  try {
    if (p === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    /* storage blocked: the choice lasts for this page view only */
  }
  applyPref(p);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const m = media();
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      applyPref(getPref());
      cb();
    }
  };
  m.addEventListener('change', cb);
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => {
    m.removeEventListener('change', cb);
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', onStorage);
  };
}

const snapshot = () => {
  const pref = getPref();
  const mode: Mode = pref === 'system' ? (media().matches ? 'dark' : 'light') : pref;
  return `${pref}:${mode}`;
};

export function useTheme(): { pref: ThemePref; mode: Mode; setPref: (p: ThemePref) => void } {
  const s = useSyncExternalStore(subscribe, snapshot, () => 'system:light');
  const [pref, mode] = s.split(':') as [ThemePref, Mode];
  return { pref, mode, setPref };
}
