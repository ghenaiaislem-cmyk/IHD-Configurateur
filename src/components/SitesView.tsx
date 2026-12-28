import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FolderOpen,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { SavedSite, Vendor } from '../types/network';
import { downloadTextFile } from '../utils/storage';

interface SitesViewProps {
  sites: SavedSite[];
  onLoadSite: (site: SavedSite) => void;
  onDuplicateSite: (site: SavedSite) => void;
  onDeleteSite: (id: string) => void;
  onSaveCurrentAsNew: () => void;
  onImportSites: (imported: SavedSite[]) => void;
}

export const SitesView: React.FC<SitesViewProps> = ({
  sites,
  onLoadSite,
  onDuplicateSite,
  onDeleteSite,
  onSaveCurrentAsNew,
  onImportSites,
}) => {
  const [query, setQuery] = useState('');
  const [vendorFilter, setVendorFilter] = useState<'all' | Vendor>('all');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sites.filter((s) => {
      if (vendorFilter !== 'all' && s.config.vendor !== vendorFilter) return false;
      if (!q) return true;
      return (
        s.config.siteName.toLowerCase().includes(q) ||
        s.config.siteCode.toLowerCase().includes(q) ||
        s.config.system.hostname.toLowerCase().includes(q) ||
        s.config.model.toLowerCase().includes(q)
      );
    });
  }, [query, sites, vendorFilter]);

  const handleExportAll = () => {
    downloadTextFile(
      `netforge_sites_backup_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(sites, null, 2),
      'application/json'
    );
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const list = Array.isArray(parsed) ? parsed : [parsed];
        const valid = list.filter((item) => item && item.config && item.config.vendor);
        if (valid.length === 0) {
          setImportError('Fichier JSON invalide : aucun profil NetForge trouvé.');
          return;
        }
        onImportSites(
          valid.map((item, i) => ({
            id: item.id || `imp-${Date.now()}-${i}`,
            updatedAt: item.updatedAt || new Date().toISOString(),
            config: item.config,
          }))
        );
      } catch {
        setImportError('Impossible de lire le JSON. Vérifie la syntaxe du fichier.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-display font-semibold text-slate-900 dark:text-slate-100">
            Sites sauvegardés & modèles
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Stockage local hors-ligne dans le navigateur · Exporte ou importe tes fichiers de sauvegarde JSON.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Importer JSON
          </button>
          <button
            type="button"
            onClick={handleExportAll}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Sauvegarder tout
          </button>
          <button
            type="button"
            onClick={onSaveCurrentAsNew}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Enregistrer le site actif
          </button>
        </div>
      </div>

      {importError && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {importError}
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher par nom, code site, hostname ou modèle..."
            className="nf-input pl-9 py-2"
          />
        </div>
        <div className="inline-flex items-center p-1 bg-slate-200/70 dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-lg">
          {(['all', 'huawei', 'fortinet'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVendorFilter(v)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                vendorFilter === v
                  ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {v === 'all' ? 'Tous' : v === 'huawei' ? 'Huawei' : 'Fortinet'}
            </button>
          ))}
        </div>
      </div>

      {/* Table / List */}
      <div className="bg-white dark:bg-[#0D121C] border border-slate-200 dark:border-[#1E293B] rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Aucun site ne correspond à la recherche.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#111827] text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Site / Hostname</th>
                  <th className="py-3 px-4">Constructeur</th>
                  <th className="py-3 px-4">LAN</th>
                  <th className="py-3 px-4">Uplinks & GRE</th>
                  <th className="py-3 px-4">Modifié le</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B] text-sm">
                {filtered.map((site) => {
                  const activeGre = site.config.greTunnels.filter((t) => t.enabled).length;
                  const activeSims = [site.config.sim.sim1, site.config.sim.sim2].filter(
                    (x) => site.config.sim.enabled && x.enabled
                  ).length;
                  const isHuawei = site.config.vendor === 'huawei';
                  return (
                    <tr
                      key={site.id}
                      className="hover:bg-slate-50 dark:hover:bg-[#111827]/70 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {site.config.siteName}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          {site.config.siteCode} · {site.config.system.hostname}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-semibold ${
                            isHuawei
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {isHuawei ? 'Huawei' : 'Fortinet'}
                        </span>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {site.config.model.toUpperCase()}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                        {site.config.lan.enabled
                          ? `${site.config.lan.ipAddress}/${site.config.lan.cidr}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                        {site.config.wan.enabled ? 'WAN · ' : ''}
                        {activeSims} SIM · {activeGre} GRE
                        {site.config.ipsec.enabled ? ' · IPsec' : ''}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                        {new Date(site.updatedAt).toLocaleDateString('fr-FR')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onLoadSite(site)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            Charger
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateSite(site)}
                            className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
                            title="Dupliquer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSite(site.id)}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
