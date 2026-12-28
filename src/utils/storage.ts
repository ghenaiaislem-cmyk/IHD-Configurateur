import { PRESET_SITES } from '../data/models';
import { RouterConfig, SavedSite } from '../types/network';

const SITES_KEY = 'netforge_saved_sites_v2';
const DRAFT_KEY = 'netforge_active_draft_v2';
const THEME_KEY = 'netforge_theme';

export function normalizeRouterConfig(raw: Partial<RouterConfig>): RouterConfig {
  const fallback = PRESET_SITES[0].config;
  return {
    ...fallback,
    ...raw,
    system: {
      ...fallback.system,
      ...(raw.system || {}),
      opsUser: raw.system?.opsUser ?? '',
      opsPassword: raw.system?.opsPassword ?? '',
      dnsProxyEnable: raw.system?.dnsProxyEnable ?? true,
    },
    lan: { ...fallback.lan, ...(raw.lan || {}) },
    wan: { ...fallback.wan, ...(raw.wan || {}) },
    sim: {
      ...fallback.sim,
      ...(raw.sim || {}),
      sim1: { ...fallback.sim.sim1, ...(raw.sim?.sim1 || {}) },
      sim2: { ...fallback.sim.sim2, ...(raw.sim?.sim2 || {}) },
    },
    ipsec: { ...fallback.ipsec, ...(raw.ipsec || {}) },
    qos: {
      enabled: raw.qos?.enabled ?? false,
      policyName: raw.qos?.policyName ?? (raw.vendor === 'fortinet' ? 'LIMIT' : 'LIMITATION'),
      cirKbps: raw.qos?.cirKbps ?? 1024,
      pirKbps: raw.qos?.pirKbps ?? 2048,
      applyLimitOnPorts: raw.qos?.applyLimitOnPorts ?? 4,
    },
    wlan: {
      enabled: raw.wlan?.enabled ?? false,
      ssid: raw.wlan?.ssid ?? '',
      wifiPsk: raw.wlan?.wifiPsk ?? '',
    },
    ospf: { ...fallback.ospf, ...(raw.ospf || {}) },
    greTunnels: Array.isArray(raw.greTunnels) ? raw.greTunnels : fallback.greTunnels,
    staticRoutes: Array.isArray(raw.staticRoutes) ? raw.staticRoutes : fallback.staticRoutes,
    portForwards: Array.isArray(raw.portForwards) ? raw.portForwards : fallback.portForwards,
    security: {
      ...fallback.security,
      ...(raw.security || {}),
      snmpDescription: raw.security?.snmpDescription ?? '',
      snmpCommunities: Array.isArray(raw.security?.snmpCommunities)
        ? raw.security.snmpCommunities
        : fallback.security.snmpCommunities,
    },
  };
}

export function loadSavedSites(): SavedSite[] {
  try {
    const raw = localStorage.getItem(SITES_KEY);
    if (!raw) {
      return PRESET_SITES;
    }
    const parsed = JSON.parse(raw) as SavedSite[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return PRESET_SITES;
    }
    return parsed.map((s) => ({
      ...s,
      config: normalizeRouterConfig(s.config),
    }));
  } catch {
    return PRESET_SITES;
  }
}

export function saveSavedSites(sites: SavedSite[]): void {
  try {
    localStorage.setItem(SITES_KEY, JSON.stringify(sites));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function loadDraftConfig(): RouterConfig | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return normalizeRouterConfig(JSON.parse(raw) as Partial<RouterConfig>);
  } catch {
    return null;
  }
}

export function saveDraftConfig(config: RouterConfig): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function loadThemePreference(): 'dark' | 'light' {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveThemePreference(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}

export function downloadTextFile(fileName: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
