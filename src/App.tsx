import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Moon,
  Save,
  Sun,
  Terminal,
} from 'lucide-react';
import { ConfigForm } from './components/ConfigForm';
import { ConsoleView } from './components/ConsoleView';
import { SitesView } from './components/SitesView';
import { SyntaxCli } from './components/SyntaxCli';
import { ToolsView } from './components/ToolsView';
import { TopologyPreview } from './components/TopologyPreview';
import { createEmptyConfig, getModelsByVendor, PRESET_SITES } from './data/models';
import { useSerialConsole } from './hooks/useSerialConsole';
import { ActiveTab, RouterConfig, SavedSite, Vendor } from './types/network';
import { generateRouterConfig } from './utils/generators';
import {
  downloadTextFile,
  loadDraftConfig,
  loadSavedSites,
  loadThemePreference,
  saveDraftConfig,
  saveSavedSites,
  saveThemePreference,
} from './utils/storage';
import { validateRouterConfig } from './utils/validators';

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadThemePreference());
  const [activeTab, setActiveTab] = useState<ActiveTab>('configurator');
  const [rightPanelMode, setRightPanelMode] = useState<'cli' | 'topology'>('cli');
  const [sites, setSites] = useState<SavedSite[]>(() => loadSavedSites());
  const [config, setConfig] = useState<RouterConfig>(() => {
    const draft = loadDraftConfig();
    if (draft) return draft;
    return PRESET_SITES[0].config;
  });
  const [manualOverride, setManualOverride] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const serial = useSerialConsole(config.vendor, config.system.hostname);

  const generated = useMemo(() => generateRouterConfig(config), [config]);
  const issues = useMemo(() => validateRouterConfig(config), [config]);
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const activeScript = manualOverride !== null ? manualOverride : generated.fullText;

  // Apply theme to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  // Persist active draft automatically
  useEffect(() => {
    saveDraftConfig(config);
  }, [config]);

  // Persist saved sites automatically
  useEffect(() => {
    saveSavedSites(sites);
  }, [sites]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  };

  const handleVendorSwitch = (nextVendor: Vendor) => {
    if (nextVendor === config.vendor) return;
    const defaultModel = getModelsByVendor(nextVendor)[0];
    setManualOverride(null);
    setConfig((prev) => ({
      ...prev,
      vendor: nextVendor,
      model: defaultModel.id,
      lan: {
        ...prev.lan,
        interfaceName: defaultModel.lanInterface,
      },
      wan: {
        ...prev.wan,
        interfaceName: defaultModel.wanInterface,
      },
      sim: {
        ...prev.sim,
        sim1: { ...prev.sim.sim1, interfaceName: defaultModel.sim1Interface },
        sim2: { ...prev.sim.sim2, interfaceName: defaultModel.sim2Interface },
      },
    }));
    showToast(
      `Basculé vers ${nextVendor === 'huawei' ? 'Huawei (VRP)' : 'Fortinet (FortiOS)'} — interfaces adaptées.`
    );
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast('Configuration copiée dans le presse-papiers.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('Copie refusée par le navigateur.');
    }
  };

  const handleDownload = () => {
    downloadTextFile(generated.fileName, activeScript);
    showToast(`Fichier ${generated.fileName} téléchargé.`);
  };

  const handleSaveSite = () => {
    const existingIdx = sites.findIndex(
      (s) => s.config.siteCode === config.siteCode && s.config.siteName === config.siteName
    );
    const now = new Date().toISOString();
    if (existingIdx >= 0) {
      const updated = [...sites];
      updated[existingIdx] = { ...updated[existingIdx], updatedAt: now, config };
      setSites(updated);
      showToast(`Site « ${config.siteName} » mis à jour.`);
    } else {
      const newSite: SavedSite = {
        id: `site-${Date.now()}`,
        updatedAt: now,
        config,
      };
      setSites((prev) => [newSite, ...prev]);
      showToast(`Site « ${config.siteName} » enregistré.`);
    }
  };

  const handleLoadSite = (site: SavedSite) => {
    setManualOverride(null);
    setConfig(JSON.parse(JSON.stringify(site.config)) as RouterConfig);
    setActiveTab('configurator');
    showToast(`Profil « ${site.config.siteName} » chargé.`);
  };

  const handleDuplicateSite = (site: SavedSite) => {
    const cloned = JSON.parse(JSON.stringify(site.config)) as RouterConfig;
    cloned.siteName = `${cloned.siteName} (copie)`;
    cloned.siteCode = `${cloned.siteCode}-COPY`;
    setSites((prev) => [
      { id: `site-${Date.now()}`, updatedAt: new Date().toISOString(), config: cloned },
      ...prev,
    ]);
    showToast('Profil dupliqué.');
  };

  const handleDeleteSite = (id: string) => {
    setSites((prev) => prev.filter((s) => s.id !== id));
    showToast('Profil supprimé.');
  };

  const handleImportSites = (imported: SavedSite[]) => {
    setSites((prev) => [...imported, ...prev]);
    showToast(`${imported.length} profil(s) importé(s).`);
  };

  const handleNewEmpty = () => {
    setManualOverride(null);
    setConfig(createEmptyConfig(config.vendor));
    setActiveTab('configurator');
    showToast('Nouvelle configuration vierge créée.');
  };

  const handleApplyTunnelPair = (hubIp: string, spokeIp: string) => {
    if (config.greTunnels.length === 0) {
      const base = createEmptyConfig(config.vendor).greTunnels[0];
      setConfig((prev) => ({
        ...prev,
        greTunnels: [{ ...base, peerTunnelIp: hubIp, tunnelIp: spokeIp, tunnelCidr: 30 }],
      }));
    } else {
      setConfig((prev) => ({
        ...prev,
        greTunnels: prev.greTunnels.map((t, i) =>
          i === 0 ? { ...t, peerTunnelIp: hubIp, tunnelIp: spokeIp, tunnelCidr: 30 } : t
        ),
      }));
    }
    setActiveTab('configurator');
    showToast(`Paire /30 appliquée au premier tunnel GRE (${spokeIp} ↔ ${hubIp}).`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Top Bar — clean 3-zone layout */}
      <header className="sticky top-0 z-30 h-14 px-4 lg:px-6 flex items-center justify-between gap-6 border-b border-slate-200 dark:border-[#1E293B] bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur">
        {/* Zone 1: Single wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('configurator')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          NetForge
        </button>

        {/* Zone 2: Concise single-line nav links */}
        <nav className="flex items-center gap-5 overflow-x-auto">
          {(
            [
              ['configurator', 'Configurateur'],
              ['console', 'Console série'],
              ['sites', 'Sites'],
              ['tools', 'Outils IP'],
            ] as const
          ).map(([id, label]) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action + compact theme switch */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
            className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('console')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>
              {serial.mode === 'serial'
                ? 'Console active'
                : serial.mode === 'simulation'
                ? 'Simulation'
                : 'Push console'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 lg:px-6 py-5">
        {activeTab === 'configurator' && (
          <div className="space-y-4">
            {/* Compact Workspace Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {config.siteName}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{config.system.hostname}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {config.vendor === 'huawei' ? 'Huawei VRP' : 'Fortinet FortiOS'}
                </span>
                <span aria-hidden="true">·</span>
                {errorCount > 0 ? (
                  <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {errorCount} erreur{errorCount > 1 ? 's' : ''}
                  </span>
                ) : warningCount > 0 ? (
                  <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {warningCount} alerte{warningCount > 1 ? 's' : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Configuration valide
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleNewEmpty}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  Nouveau
                </button>
                <button
                  type="button"
                  onClick={handleSaveSite}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  Enregistrer le site
                </button>
                <div className="inline-flex items-center p-0.5 bg-slate-200/70 dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setRightPanelMode('cli')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      rightPanelMode === 'cli'
                        ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Script CLI
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelMode('topology')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      rightPanelMode === 'topology'
                        ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Topologie
                  </button>
                </div>
              </div>
            </div>

            {/* Main Split Pane */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <div className="xl:col-span-6">
                <ConfigForm
                  config={config}
                  issues={issues}
                  onChange={(next) => {
                    setManualOverride(null);
                    setConfig(next);
                  }}
                  onVendorSwitch={handleVendorSwitch}
                />
              </div>

              <div className="xl:col-span-6 xl:sticky xl:top-20 flex flex-col gap-4 max-h-[calc(100vh-6rem)]">
                {rightPanelMode === 'cli' ? (
                  <SyntaxCli
                    generated={generated}
                    manualOverride={manualOverride}
                    onManualChange={setManualOverride}
                    onCopy={handleCopy}
                    onDownload={handleDownload}
                    onOpenConsolePush={() => setActiveTab('console')}
                    copied={copied}
                  />
                ) : (
                  <>
                    <TopologyPreview config={config} />
                    <div className="h-[340px]">
                      <SyntaxCli
                        generated={generated}
                        manualOverride={manualOverride}
                        onManualChange={setManualOverride}
                        onCopy={handleCopy}
                        onDownload={handleDownload}
                        onOpenConsolePush={() => setActiveTab('console')}
                        copied={copied}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'console' && (
          <ConsoleView
            vendor={config.vendor}
            hostname={config.system.hostname}
            scriptToPush={activeScript}
            scriptFileName={generated.fileName}
            errorCount={errorCount}
            serial={serial}
          />
        )}

        {activeTab === 'sites' && (
          <SitesView
            sites={sites}
            onLoadSite={handleLoadSite}
            onDuplicateSite={handleDuplicateSite}
            onDeleteSite={handleDeleteSite}
            onSaveCurrentAsNew={handleSaveSite}
            onImportSites={handleImportSites}
          />
        )}

        {activeTab === 'tools' && <ToolsView onApplyTunnelPair={handleApplyTunnelPair} />}
      </main>

      {/* Non-intrusive Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg border border-slate-700 dark:border-slate-300"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
