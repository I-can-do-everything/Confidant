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

/*
  Chart colours, validated with the dataviz skill's validate_palette.js against
  the real card surfaces (light #ffffff, dark #151d19):
    light: band, chroma, adjacent CVD (worst 8.1) and normal-vision (worst 19.5) PASS, all >= 3:1
    dark:  band, chroma, adjacent CVD (worst 9.4) and normal-vision (worst 18.3) PASS, all >= 3:1
  The first three slots also pass --pairs all in light mode.
  Slots are assigned in fixed order and follow the entity (income is always slot 1).
*/
export const SERIES: Record<Mode, string[]> = {
  light: ['#16805a', '#b8790f', '#3d6fc4', '#c2552d', '#8a4fa6', '#5d8a1c'],
  dark: ['#2fa07f', '#c8902e', '#6b9be8', '#e07a52', '#b886d6', '#7fa53a'],
};

export const CHART: Record<Mode, { surface: string; grid: string; axis: string; ink2: string; cursor: string }> = {
  light: { surface: '#ffffff', grid: '#ece7dc', axis: '#c9c2b2', ink2: '#474e49', cursor: 'rgba(27,31,28,0.05)' },
  dark: { surface: '#151d19', grid: '#24302a', axis: '#4a5750', ink2: '#b4bdb6', cursor: 'rgba(232,236,231,0.06)' },
};

export function useChartColors() {
  const { mode } = useTheme();
  return { series: SERIES[mode], ...CHART[mode], mode };
}
