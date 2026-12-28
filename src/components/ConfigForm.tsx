import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Copy,
  Gauge,
  Globe,
  Lock,
  Network,
  Plus,
  Route,
  Server,
  Shield,
  Signal,
  Trash2,
  Wand2,
} from 'lucide-react';
import { getModelById, getModelsByVendor } from '../data/models';
import {
  ConfigSectionId,
  GreTunnel,
  PortForward,
  RouterConfig,
  StaticRoute,
  ValidationIssue,
  Vendor,
} from '../types/network';
import {
  calculateHuaweiBurstValues,
  calculateSubnet,
  computeRecommendedMtu,
  deducePeerIp,
  intToIp,
  isValidIpv4,
} from '../utils/ipUtils';

interface ConfigFormProps {
  config: RouterConfig;
  issues: ValidationIssue[];
  onChange: (next: RouterConfig) => void;
  onVendorSwitch: (vendor: Vendor) => void;
}

const SECTIONS: Array<{
  id: ConfigSectionId;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'system', label: 'Système', icon: Server },
  { id: 'lan', label: 'LAN & DHCP', icon: Network },
  { id: 'sim', label: 'SIM / 4G', icon: Signal },
  { id: 'wan', label: 'WAN Filaire', icon: Globe },
  { id: 'gre', label: 'Tunnels GRE', icon: Route },
  { id: 'ipsec', label: 'IPsec', icon: Lock },
  { id: 'qos', label: 'QoS & Wi-Fi', icon: Gauge },
  { id: 'routing', label: 'Routage', icon: Route },
  { id: 'security', label: 'Sécurité', icon: Shield },
];

function FieldLabel({
  label,
  hint,
  htmlFor,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2 mb-1">
      <label
        htmlFor={htmlFor}
        className="text-xs font-medium text-slate-700 dark:text-slate-300"
      >
        {label}
      </label>
      {hint && (
        <span className="text-[11px] text-slate-400 dark:text-slate-500">{hint}</span>
      )}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (val: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-4 py-2 cursor-pointer select-none">
      <div>
        <div className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</div>
        {description && (
          <div className="text-xs text-slate-500 dark:text-slate-400">{description}</div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
          checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </label>
  );
}

export const ConfigForm: React.FC<ConfigFormProps> = ({
  config,
  issues,
  onChange,
  onVendorSwitch,
}) => {
  const [activeSection, setActiveSection] = useState<ConfigSectionId>('system');
  const models = getModelsByVendor(config.vendor);
  const currentModel = getModelById(config.model);

  const countIssues = (sec: ConfigSectionId) => {
    const list = issues.filter((i) => i.section === sec);
    return {
      errors: list.filter((i) => i.severity === 'error').length,
      warnings: list.filter((i) => i.severity === 'warning').length,
    };
  };

  const sectionIssues = issues.filter((i) => i.section === activeSection);

  const updateSystem = (patch: Partial<RouterConfig['system']>) =>
    onChange({ ...config, system: { ...config.system, ...patch } });
  const updateLan = (patch: Partial<RouterConfig['lan']>) =>
    onChange({ ...config, lan: { ...config.lan, ...patch } });
  const updateWan = (patch: Partial<RouterConfig['wan']>) =>
    onChange({ ...config, wan: { ...config.wan, ...patch } });
  const updateSim = (patch: Partial<RouterConfig['sim']>) =>
    onChange({ ...config, sim: { ...config.sim, ...patch } });
  const updateIpsec = (patch: Partial<RouterConfig['ipsec']>) =>
    onChange({ ...config, ipsec: { ...config.ipsec, ...patch } });
  const updateQos = (patch: Partial<RouterConfig['qos']>) =>
    onChange({ ...config, qos: { ...config.qos, ...patch } });
  const updateWlan = (patch: Partial<RouterConfig['wlan']>) =>
    onChange({ ...config, wlan: { ...config.wlan, ...patch } });
  const updateOspf = (patch: Partial<RouterConfig['ospf']>) =>
    onChange({ ...config, ospf: { ...config.ospf, ...patch } });
  const updateSecurity = (patch: Partial<RouterConfig['security']>) =>
    onChange({ ...config, security: { ...config.security, ...patch } });

  const handleModelChange = (modelId: string) => {
    const m = getModelById(modelId);
    if (!m) {
      onChange({ ...config, model: modelId });
      return;
    }
    onChange({
      ...config,
      model: modelId,
      lan: { ...config.lan, interfaceName: m.lanInterface },
      wan: { ...config.wan, interfaceName: m.wanInterface },
      sim: {
        ...config.sim,
        sim1: { ...config.sim.sim1, interfaceName: m.sim1Interface },
        sim2: { ...config.sim.sim2, interfaceName: m.sim2Interface },
      },
    });
  };

  const autoFillDhcpRange = () => {
    if (!isValidIpv4(config.lan.ipAddress)) return;
    const sub = calculateSubnet(config.lan.ipAddress, config.lan.cidr);
    if (!sub || sub.usableHosts < 4) return;
    const startInt = Math.min(sub.networkInt + 10, sub.broadcastInt - 2);
    const endInt = Math.max(startInt + 1, sub.broadcastInt - 10);
    updateLan({
      dhcpStart: intToIp(startInt >>> 0),
      dhcpEnd: intToIp(endInt >>> 0),
      dhcpDnsPrimary: config.system.dnsPrimary || '8.8.8.8',
      dhcpDnsSecondary: config.system.dnsSecondary || '1.1.1.1',
    });
  };

  const addGreTunnel = () => {
    const nextIdx =
      config.greTunnels.length > 0
        ? Math.max(...config.greTunnels.map((t) => t.index)) + 1
        : 1;
    const mtuRec = computeRecommendedMtu(config.ipsec.enabled, config.ipsec.mode);
    const nextTunnel: GreTunnel = {
      id: `gre-${Date.now()}`,
      enabled: true,
      index: nextIdx,
      name: `gre-hub-${nextIdx}`,
      description: `Tunnel GRE #${nextIdx}`,
      sourceType: config.sim.enabled ? 'sim1' : 'wan',
      sourceInterface: config.sim.enabled
        ? config.sim.sim1.interfaceName
        : config.wan.interfaceName,
      sourceIp: '',
      destinationIp: '',
      tunnelIp: `10.255.${nextIdx}.2`,
      tunnelCidr: 30,
      peerTunnelIp: `10.255.${nextIdx}.1`,
      greKey: `${1000 + nextIdx}`,
      mtu: mtuRec.mtu,
      tcpMss: mtuRec.tcpMss,
      keepaliveEnabled: true,
      keepaliveInterval: 5,
      keepaliveRetry: 3,
      protectWithIpsec: config.ipsec.enabled,
    };
    onChange({ ...config, greTunnels: [...config.greTunnels, nextTunnel] });
  };

  const updateGre = (id: string, patch: Partial<GreTunnel>) => {
    onChange({
      ...config,
      greTunnels: config.greTunnels.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  };

  const duplicateGre = (t: GreTunnel) => {
    const nextIdx = Math.max(...config.greTunnels.map((x) => x.index)) + 1;
    const copy: GreTunnel = {
      ...t,
      id: `gre-${Date.now()}`,
      index: nextIdx,
      name: `${t.name.slice(0, 11)}-${nextIdx}`,
      description: `${t.description} (copie)`,
    };
    onChange({ ...config, greTunnels: [...config.greTunnels, copy] });
  };

  const removeGre = (id: string) => {
    onChange({
      ...config,
      greTunnels: config.greTunnels.filter((t) => t.id !== id),
    });
  };

  const addStaticRoute = () => {
    const firstGre = config.greTunnels.find((t) => t.enabled);
    const rt: StaticRoute = {
      id: `rt-${Date.now()}`,
      enabled: true,
      destination: '10.0.0.0',
      cidr: 8,
      nextHop: firstGre?.peerTunnelIp || '',
      outInterface: firstGre
        ? config.vendor === 'huawei'
          ? `Tunnel0/0/${firstGre.index}`
          : firstGre.name
        : '',
      metric: config.vendor === 'huawei' ? 60 : 10,
      description: 'Route distante',
    };
    onChange({ ...config, staticRoutes: [...config.staticRoutes, rt] });
  };

  const updateRoute = (id: string, patch: Partial<StaticRoute>) => {
    onChange({
      ...config,
      staticRoutes: config.staticRoutes.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  };

  const removeRoute = (id: string) => {
    onChange({
      ...config,
      staticRoutes: config.staticRoutes.filter((r) => r.id !== id),
    });
  };

  const addPortForward = () => {
    const pf: PortForward = {
      id: `pf-${Date.now()}`,
      enabled: true,
      name: `VIP-${config.portForwards.length + 1}`,
      protocol: 'tcp',
      inInterface: config.wan.enabled ? config.wan.interfaceName : config.sim.sim1.interfaceName,
      externalPort: 8443,
      internalIp: '192.168.10.10',
      internalPort: 443,
    };
    onChange({ ...config, portForwards: [...config.portForwards, pf] });
  };

  return (
    <div className="flex flex-col bg-white dark:bg-[#0D121C] border border-slate-200 dark:border-[#1E293B] rounded-xl overflow-hidden">
      {/* Vendor & Model Strip */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#111827] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Segmented Vendor Toggle */}
          <div className="inline-flex items-center p-1 bg-slate-200/70 dark:bg-[#0B0F17] rounded-lg border border-slate-200 dark:border-[#1E293B]">
            <button
              type="button"
              onClick={() => onVendorSwitch('huawei')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                config.vendor === 'huawei'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Huawei (VRP)
            </button>
            <button
              type="button"
              onClick={() => onVendorSwitch('fortinet')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                config.vendor === 'fortinet'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Fortinet (FortiOS)
            </button>
          </div>

          <div className="flex items-center gap-2 min-w-[200px] flex-1 max-w-xs">
            <select
              value={config.model}
              onChange={(e) => handleModelChange(e.target.value)}
              className="nf-input py-1.5 text-xs font-medium"
              aria-label="Modèle de routeur"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <FieldLabel label="Nom du site" htmlFor="site-name" />
            <input
              id="site-name"
              type="text"
              value={config.siteName}
              onChange={(e) => onChange({ ...config, siteName: e.target.value })}
              className="nf-input py-1.5"
              placeholder="ex. Agence Alger Centre"
            />
          </div>
          <div>
            <FieldLabel label="Code site" htmlFor="site-code" />
            <input
              id="site-code"
              type="text"
              value={config.siteCode}
              onChange={(e) => onChange({ ...config, siteCode: e.target.value })}
              className="nf-input nf-input-mono py-1.5"
              placeholder="ALG-001"
            />
          </div>
        </div>
        {currentModel?.notes && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {currentModel.series} · Console {currentModel.consoleBaud} bps · {currentModel.notes}
          </p>
        )}
      </div>

      {/* Section Tabs */}
      <div className="flex items-center gap-1 px-3 py-2 border-b border-slate-200 dark:border-[#1E293B] overflow-x-auto bg-white dark:bg-[#0D121C]">
        {SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const cnt = countIssues(sec.id);
          const isActive = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{sec.label}</span>
              {cnt.errors > 0 && (
                <span className="text-[10px] font-mono font-semibold text-rose-600 dark:text-rose-400">
                  {cnt.errors}!
                </span>
              )}
              {cnt.errors === 0 && cnt.warnings > 0 && (
                <span className="text-[10px] font-mono font-semibold text-amber-600 dark:text-amber-400">
                  {cnt.warnings}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Validation Alert Strip for Active Section */}
      {sectionIssues.length > 0 && (
        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-[#1E293B] bg-amber-50/60 dark:bg-amber-950/20 flex flex-col gap-1">
          {sectionIssues.map((iss) => (
            <div key={iss.id} className="flex items-start gap-2 text-xs">
              {iss.severity === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              )}
              <span
                className={
                  iss.severity === 'error'
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-amber-800 dark:text-amber-300'
                }
              >
                {iss.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Active Section Content */}
      <div className="p-5 space-y-5">
        {/* SYSTEM */}
        {activeSection === 'system' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FieldLabel label="Nom d’hôte (Hostname)" htmlFor="sys-host" />
                <input
                  id="sys-host"
                  type="text"
                  value={config.system.hostname}
                  onChange={(e) => updateSystem({ hostname: e.target.value })}
                  className="nf-input nf-input-mono"
                  placeholder="AR6120-SITE-01"
                />
              </div>
              <div>
                <FieldLabel label="Nom de domaine" htmlFor="sys-domain" />
                <input
                  id="sys-domain"
                  type="text"
                  value={config.system.domainName}
                  onChange={(e) => updateSystem({ domainName: e.target.value })}
                  className="nf-input"
                  placeholder="corp.local"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FieldLabel label="Fuseau horaire" htmlFor="sys-tz" />
                <input
                  id="sys-tz"
                  type="text"
                  value={config.system.timezone}
                  onChange={(e) => updateSystem({ timezone: e.target.value })}
                  className="nf-input"
                  placeholder="Algiers"
                />
              </div>
              <div>
                <FieldLabel label="Décalage UTC" htmlFor="sys-offset" hint="ex. +01:00" />
                <input
                  id="sys-offset"
                  type="text"
                  value={config.system.timezoneOffset}
                  onChange={(e) => updateSystem({ timezoneOffset: e.target.value })}
                  className="nf-input nf-input-mono"
                  placeholder="+01:00"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FieldLabel label="DNS primaire" htmlFor="sys-dns1" />
                <input
                  id="sys-dns1"
                  type="text"
                  value={config.system.dnsPrimary}
                  onChange={(e) => updateSystem({ dnsPrimary: e.target.value })}
                  className="nf-input nf-input-mono"
                  placeholder="8.8.8.8"
                />
              </div>
              <div>
                <FieldLabel label="DNS secondaire" htmlFor="sys-dns2" />
                <input
                  id="sys-dns2"
                  type="text"
                  value={config.system.dnsSecondary}
                  onChange={(e) => updateSystem({ dnsSecondary: e.target.value })}
                  className="nf-input nf-input-mono"
                  placeholder="1.1.1.1"
                />
              </div>
            </div>

            <div>
              <FieldLabel label="Serveurs NTP" htmlFor="sys-ntp" hint="Séparés par des virgules" />
              <input
                id="sys-ntp"
                type="text"
                value={config.system.ntpServers}
                onChange={(e) => updateSystem({ ntpServers: e.target.value })}
                className="nf-input nf-input-mono"
                placeholder="pool.ntp.org, 10.10.0.10"
              />
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FieldLabel label="Utilisateur administrateur" htmlFor="sys-user" />
                <input
                  id="sys-user"
                  type="text"
                  value={config.system.adminUser}
                  onChange={(e) => updateSystem({ adminUser: e.target.value })}
                  className="nf-input nf-input-mono"
                  placeholder="netadmin"
                />
              </div>
              <div>
                <FieldLabel label="Mot de passe admin" htmlFor="sys-pwd" hint="Chiffré en CLI" />
                <input
                  id="sys-pwd"
                  type="text"
                  value={config.system.adminPassword}
                  onChange={(e) => updateSystem({ adminPassword: e.target.value })}
                  className="nf-input nf-input-mono"
                  placeholder="Min. 8 caractères"
                />
              </div>
              <div>
                <FieldLabel label="Compte exploitation (Ops)" htmlFor="sys-ops-user" hint="Optionnel" />
                <input
                  id="sys-ops-user"
                  type="text"
                  value={config.system.opsUser}
                  onChange={(e) => updateSystem({ opsUser: e.target.value })}
                  className="nf-input nf-input-mono"
                  placeholder="netops"
                />
              </div>
              <div>
                <FieldLabel label="Mot de passe Ops" htmlFor="sys-ops-pwd" hint="Privilège 15" />
                <input
                  id="sys-ops-pwd"
                  type="text"
                  value={config.system.opsPassword}
                  onChange={(e) => updateSystem({ opsPassword: e.target.value })}
                  className="nf-input nf-input-mono"
                  placeholder="Optionnel"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-[#1E293B]">
              {config.vendor === 'huawei' && (
                <Toggle
                  checked={config.system.dnsProxyEnable}
                  onChange={(v) => updateSystem({ dnsProxyEnable: v })}
                  label="Activer DNS Proxy (Huawei)"
                />
              )}
              <Toggle
                checked={config.system.enableBanner}
                onChange={(v) => updateSystem({ enableBanner: v })}
                label="Bannière d’avertissement à la connexion"
              />
              {config.system.enableBanner && (
                <textarea
                  value={config.system.bannerText}
                  onChange={(e) => updateSystem({ bannerText: e.target.value })}
                  rows={2}
                  className="nf-input mt-1"
                  placeholder="Message légal affiché avant l’authentification..."
                />
              )}
            </div>
          </div>
        )}

        {/* LAN & DHCP */}
        {activeSection === 'lan' && (
          <div className="space-y-4">
            <Toggle
              checked={config.lan.enabled}
              onChange={(v) => updateLan({ enabled: v })}
              label="Activer l’interface LAN"
              description="Configure l’adresse IP passerelle locale et le serveur DHCP associé."
            />
            {config.lan.enabled && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <FieldLabel label="Interface LAN" htmlFor="lan-if" />
                    <input
                      id="lan-if"
                      type="text"
                      value={config.lan.interfaceName}
                      onChange={(e) => updateLan({ interfaceName: e.target.value })}
                      className="nf-input nf-input-mono"
                    />
                  </div>
                  <div>
                    <FieldLabel label="VLAN ID" htmlFor="lan-vlan" hint="Optionnel" />
                    <input
                      id="lan-vlan"
                      type="text"
                      value={config.lan.vlanId}
                      onChange={(e) => updateLan({ vlanId: e.target.value })}
                      className="nf-input nf-input-mono"
                      placeholder="10"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <FieldLabel label="Adresse IP passerelle LAN" htmlFor="lan-ip" />
                    <input
                      id="lan-ip"
                      type="text"
                      value={config.lan.ipAddress}
                      onChange={(e) => updateLan({ ipAddress: e.target.value })}
                      className="nf-input nf-input-mono"
                      placeholder="192.168.10.1"
                    />
                  </div>
                  <div>
                    <FieldLabel label="Masque CIDR" htmlFor="lan-cidr" />
                    <select
                      id="lan-cidr"
                      value={config.lan.cidr}
                      onChange={(e) => updateLan({ cidr: Number(e.target.value) })}
                      className="nf-input nf-input-mono"
                    >
                      {[20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30].map((c) => (
                        <option key={c} value={c}>
                          /{c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <FieldLabel label="Description" htmlFor="lan-desc" />
                  <input
                    id="lan-desc"
                    type="text"
                    value={config.lan.description}
                    onChange={(e) => updateLan({ description: e.target.value })}
                    className="nf-input"
                  />
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Toggle
                      checked={config.lan.dhcpEnabled}
                      onChange={(v) => updateLan({ dhcpEnabled: v })}
                      label="Serveur DHCP intégré"
                    />
                    {config.lan.dhcpEnabled && (
                      <button
                        type="button"
                        onClick={autoFillDhcpRange}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md whitespace-nowrap shrink-0"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        Calculer plage
                      </button>
                    )}
                  </div>

                  {config.lan.dhcpEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <FieldLabel label="Début plage DHCP" />
                        <input
                          type="text"
                          value={config.lan.dhcpStart}
                          onChange={(e) => updateLan({ dhcpStart: e.target.value })}
                          className="nf-input nf-input-mono"
                        />
                      </div>
                      <div>
                        <FieldLabel label="Fin plage DHCP" />
                        <input
                          type="text"
                          value={config.lan.dhcpEnd}
                          onChange={(e) => updateLan({ dhcpEnd: e.target.value })}
                          className="nf-input nf-input-mono"
                        />
                      </div>
                      <div>
                        <FieldLabel label="Bail (jours)" />
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={config.lan.dhcpLeaseDays}
                          onChange={(e) =>
                            updateLan({ dhcpLeaseDays: Math.max(1, Number(e.target.value) || 1) })
                          }
                          className="nf-input nf-input-mono"
                        />
                      </div>
                      <div>
                        <FieldLabel label="DNS DHCP 1" />
                        <input
                          type="text"
                          value={config.lan.dhcpDnsPrimary}
                          onChange={(e) => updateLan({ dhcpDnsPrimary: e.target.value })}
                          className="nf-input nf-input-mono"
                        />
                      </div>
                      <div>
                        <FieldLabel label="DNS DHCP 2" />
                        <input
                          type="text"
                          value={config.lan.dhcpDnsSecondary}
                          onChange={(e) => updateLan({ dhcpDnsSecondary: e.target.value })}
                          className="nf-input nf-input-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* SIM / CELLULAR */}
        {activeSection === 'sim' && (
          <div className="space-y-5">
            <Toggle
              checked={config.sim.enabled}
              onChange={(v) => updateSim({ enabled: v })}
              label="Activer les interfaces Cellulaires / 4G LTE"
              description="Configure APN, IP fixe ou dynamique, authentification PAP/CHAP et bascule SIM 1 / SIM 2."
            />

            {config.sim.enabled && (
              <>
                {(['sim1', 'sim2'] as const).map((slotKey) => {
                  const slot = config.sim[slotKey];
                  const patchSlot = (patch: Partial<typeof slot>) =>
                    updateSim({ [slotKey]: { ...slot, ...patch } });

                  return (
                    <div
                      key={slotKey}
                      className="pt-4 border-t border-slate-200 dark:border-[#1E293B] space-y-3"
                    >
                      <Toggle
                        checked={slot.enabled}
                        onChange={(v) => patchSlot({ enabled: v })}
                        label={slot.label}
                        description={slot.enabled ? `Interface ${slot.interfaceName}` : 'Désactivée'}
                      />

                      {slot.enabled && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <FieldLabel label="Interface" />
                              <input
                                type="text"
                                value={slot.interfaceName}
                                onChange={(e) => patchSlot({ interfaceName: e.target.value })}
                                className="nf-input nf-input-mono"
                              />
                            </div>
                            <div>
                              <FieldLabel label="Opérateur" />
                              <input
                                type="text"
                                value={slot.operator}
                                onChange={(e) => patchSlot({ operator: e.target.value })}
                                className="nf-input"
                                placeholder="ex. Mobilis, Orange..."
                              />
                            </div>
                            <div>
                              <FieldLabel label="APN" />
                              <input
                                type="text"
                                value={slot.apn}
                                onChange={(e) => patchSlot({ apn: e.target.value })}
                                className="nf-input nf-input-mono"
                                placeholder="vpn.operateur.net"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                            <div>
                              <FieldLabel label="Mode IP SIM" />
                              <select
                                value={slot.ipMode}
                                onChange={(e) =>
                                  patchSlot({ ipMode: e.target.value as 'dynamic' | 'static' })
                                }
                                className="nf-input"
                              >
                                <option value="dynamic">Dynamique / Négociée</option>
                                <option value="static">IP Statique</option>
                              </select>
                            </div>
                            {slot.ipMode === 'static' && (
                              <>
                                <div>
                                  <FieldLabel label="IP SIM" />
                                  <input
                                    type="text"
                                    value={slot.staticIp}
                                    onChange={(e) => patchSlot({ staticIp: e.target.value })}
                                    className="nf-input nf-input-mono"
                                    placeholder="10.120.14.2"
                                  />
                                </div>
                                <div>
                                  <FieldLabel label="CIDR" />
                                  <input
                                    type="number"
                                    min={8}
                                    max={32}
                                    value={slot.cidr}
                                    onChange={(e) =>
                                      patchSlot({ cidr: Number(e.target.value) || 30 })
                                    }
                                    className="nf-input nf-input-mono"
                                  />
                                </div>
                                <div>
                                  <FieldLabel label="Passerelle SIM" />
                                  <input
                                    type="text"
                                    value={slot.gateway}
                                    onChange={(e) => patchSlot({ gateway: e.target.value })}
                                    className="nf-input nf-input-mono"
                                    placeholder="10.120.14.1"
                                  />
                                </div>
                              </>
                            )}
                            {slot.ipMode === 'dynamic' && (
                              <>
                                <div>
                                  <FieldLabel label="Type réseau" />
                                  <select
                                    value={slot.networkType}
                                    onChange={(e) =>
                                      patchSlot({
                                        networkType: e.target.value as 'auto' | 'lte-only' | '3g-4g',
                                      })
                                    }
                                    className="nf-input"
                                  >
                                    <option value="lte-only">4G LTE uniquement</option>
                                    <option value="3g-4g">3G / 4G Auto</option>
                                    <option value="auto">Auto</option>
                                  </select>
                                </div>
                                <div>
                                  <FieldLabel label="Priorité route" hint="60 > 70" />
                                  <input
                                    type="number"
                                    min={1}
                                    max={255}
                                    value={slot.routeMetric}
                                    onChange={(e) =>
                                      patchSlot({ routeMetric: Number(e.target.value) || 60 })
                                    }
                                    className="nf-input nf-input-mono"
                                  />
                                </div>
                                <div>
                                  <FieldLabel label="Code PIN" hint="Optionnel" />
                                  <input
                                    type="text"
                                    value={slot.pinCode}
                                    onChange={(e) => patchSlot({ pinCode: e.target.value })}
                                    className="nf-input nf-input-mono"
                                    placeholder="0000"
                                  />
                                </div>
                              </>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                            <div>
                              <FieldLabel label="Auth APN" />
                              <select
                                value={slot.authMode}
                                onChange={(e) =>
                                  patchSlot({ authMode: e.target.value as 'none' | 'pap' | 'chap' })
                                }
                                className="nf-input"
                              >
                                <option value="none">Aucune</option>
                                <option value="pap">PAP</option>
                                <option value="chap">CHAP</option>
                              </select>
                            </div>
                            {slot.authMode !== 'none' && (
                              <>
                                <div>
                                  <FieldLabel label="Utilisateur APN" />
                                  <input
                                    type="text"
                                    value={slot.username}
                                    onChange={(e) => patchSlot({ username: e.target.value })}
                                    className="nf-input nf-input-mono"
                                  />
                                </div>
                                <div>
                                  <FieldLabel label="Mot de passe APN" />
                                  <input
                                    type="text"
                                    value={slot.password}
                                    onChange={(e) => patchSlot({ password: e.target.value })}
                                    className="nf-input nf-input-mono"
                                  />
                                </div>
                              </>
                            )}
                            {slot.ipMode === 'static' && (
                              <div>
                                <FieldLabel label="Priorité route" hint="60 > 70" />
                                <input
                                  type="number"
                                  min={1}
                                  max={255}
                                  value={slot.routeMetric}
                                  onChange={(e) =>
                                    patchSlot({ routeMetric: Number(e.target.value) || 60 })
                                  }
                                  className="nf-input nf-input-mono"
                                />
                              </div>
                            )}
                            <div className="flex items-end pb-1.5">
                              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={slot.natEnabled}
                                  onChange={(e) => patchSlot({ natEnabled: e.target.checked })}
                                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                />
                                NAT Outbound (ACL 2999)
                              </label>
                            </div>
                          </div>

                          {/* Options avancées Cellular / LTE */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-[#1A2332]">
                            {config.vendor === 'huawei' ? (
                              <>
                                <div>
                                  <FieldLabel label="TCP adjust-mss" hint="ex. 1200" />
                                  <input
                                    type="number"
                                    value={slot.tcpAdjustMss ?? 0}
                                    onChange={(e) =>
                                      patchSlot({ tcpAdjustMss: Number(e.target.value) || 0 })
                                    }
                                    className="nf-input nf-input-mono py-1.5"
                                  />
                                </div>
                                <div>
                                  <FieldLabel label="Timer autodial (s)" hint="ex. 10" />
                                  <input
                                    type="number"
                                    value={slot.autodialTimer ?? 10}
                                    onChange={(e) =>
                                      patchSlot({ autodialTimer: Number(e.target.value) || 10 })
                                    }
                                    className="nf-input nf-input-mono py-1.5"
                                  />
                                </div>
                                <div className="flex items-end pb-1.5">
                                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(slot.modemAutoRecovery)}
                                      onChange={(e) =>
                                        patchSlot({ modemAutoRecovery: e.target.checked })
                                      }
                                      className="rounded border-slate-300 text-blue-600"
                                    />
                                    Modem auto-recovery
                                  </label>
                                </div>
                              </>
                            ) : (
                              <div className="sm:col-span-3 flex items-center">
                                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(slot.dynamicGateway)}
                                    onChange={(e) =>
                                      patchSlot({ dynamicGateway: e.target.checked })
                                    }
                                    className="rounded border-slate-300 text-blue-600"
                                  />
                                  Route par défaut dynamique (set dynamic-gateway enable sur wwan)
                                </label>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="pt-4 border-t border-slate-200 dark:border-[#1E293B] space-y-3">
                  <Toggle
                    checked={config.sim.failoverEnabled}
                    onChange={(v) => updateSim({ failoverEnabled: v })}
                    label="Failover automatique (NQA / Link-Monitor)"
                    description="Surveille une IP de référence par ping et bascule automatiquement sur la liaison de secours."
                  />
                  {config.sim.failoverEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <FieldLabel label="IP cible de test (ICMP)" />
                        <input
                          type="text"
                          value={config.sim.nqaProbeTarget}
                          onChange={(e) => updateSim({ nqaProbeTarget: e.target.value })}
                          className="nf-input nf-input-mono"
                          placeholder="8.8.8.8"
                        />
                      </div>
                      <div>
                        <FieldLabel label="Intervalle (secondes)" />
                        <input
                          type="number"
                          min={2}
                          max={120}
                          value={config.sim.probeIntervalSec}
                          onChange={(e) =>
                            updateSim({ probeIntervalSec: Number(e.target.value) || 10 })
                          }
                          className="nf-input nf-input-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* WAN */}
        {activeSection === 'wan' && (
          <div className="space-y-4">
            <Toggle
              checked={config.wan.enabled}
              onChange={(v) => updateWan({ enabled: v })}
              label="Activer la liaison WAN filaire (Fibre / Ethernet / SFP)"
            />
            {config.wan.enabled && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <FieldLabel label="Interface WAN" />
                    <input
                      type="text"
                      value={config.wan.interfaceName}
                      onChange={(e) => updateWan({ interfaceName: e.target.value })}
                      className="nf-input nf-input-mono"
                    />
                  </div>
                  <div>
                    <FieldLabel label="Type de connexion" />
                    <select
                      value={config.wan.mode}
                      onChange={(e) =>
                        updateWan({ mode: e.target.value as 'static' | 'dhcp' | 'pppoe' })
                      }
                      className="nf-input"
                    >
                      <option value="static">IP Statique</option>
                      <option value="dhcp">DHCP</option>
                      <option value="pppoe">PPPoE</option>
                    </select>
                  </div>
                  <div>
                    <FieldLabel label="VLAN WAN" hint="Optionnel" />
                    <input
                      type="text"
                      value={config.wan.vlanId}
                      onChange={(e) => updateWan({ vlanId: e.target.value })}
                      className="nf-input nf-input-mono"
                    />
                  </div>
                </div>

                {config.wan.mode === 'static' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <FieldLabel label="IP WAN" />
                      <input
                        type="text"
                        value={config.wan.ipAddress}
                        onChange={(e) => updateWan({ ipAddress: e.target.value })}
                        className="nf-input nf-input-mono"
                      />
                    </div>
                    <div>
                      <FieldLabel label="CIDR" />
                      <input
                        type="number"
                        min={8}
                        max={32}
                        value={config.wan.cidr}
                        onChange={(e) => updateWan({ cidr: Number(e.target.value) || 30 })}
                        className="nf-input nf-input-mono"
                      />
                    </div>
                    <div>
                      <FieldLabel label="Passerelle WAN" />
                      <input
                        type="text"
                        value={config.wan.gateway}
                        onChange={(e) => updateWan({ gateway: e.target.value })}
                        className="nf-input nf-input-mono"
                      />
                    </div>
                  </div>
                )}

                {config.wan.mode === 'pppoe' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FieldLabel label="Utilisateur PPPoE" />
                      <input
                        type="text"
                        value={config.wan.pppoeUser}
                        onChange={(e) => updateWan({ pppoeUser: e.target.value })}
                        className="nf-input nf-input-mono"
                      />
                    </div>
                    <div>
                      <FieldLabel label="Mot de passe PPPoE" />
                      <input
                        type="text"
                        value={config.wan.pppoePassword}
                        onChange={(e) => updateWan({ pppoePassword: e.target.value })}
                        className="nf-input nf-input-mono"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <div>
                    <FieldLabel label="Distance / Préférence route par défaut" />
                    <input
                      type="number"
                      min={1}
                      max={255}
                      value={config.wan.defaultRouteMetric}
                      onChange={(e) =>
                        updateWan({ defaultRouteMetric: Number(e.target.value) || 10 })
                      }
                      className="nf-input nf-input-mono"
                    />
                  </div>
                  <div className="pt-5">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.wan.natEnabled}
                        onChange={(e) => updateWan({ natEnabled: e.target.checked })}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      Activer NAT / Masquerade sur WAN
                    </label>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* GRE TUNNELS */}
        {activeSection === 'gre' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Tunnels GRE ({config.greTunnels.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ajoute autant de tunnels GRE que nécessaire (SIM 1, SIM 2, WAN ou IP source personnalisée).
                </p>
              </div>
              <button
                type="button"
                onClick={addGreTunnel}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter un tunnel
              </button>
            </div>

            {config.greTunnels.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-500">
                Aucun tunnel GRE configuré. Clique sur « Ajouter un tunnel ».
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                {config.greTunnels.map((t) => {
                  const deducedPeer = deducePeerIp(t.tunnelIp, t.tunnelCidr);
                  return (
                    <div key={t.id} className="py-4 first:pt-2 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={t.enabled}
                            onChange={(e) => updateGre(t.id, { enabled: e.target.checked })}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            aria-label="Activer ce tunnel"
                          />
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {config.vendor === 'huawei'
                              ? `Tunnel0/0/${t.index}`
                              : t.name || `gre-hub-${t.index}`}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => duplicateGre(t)}
                            className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Dupliquer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeGre(t.id)}
                            className="p-1.5 text-rose-500 hover:text-rose-700 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                          <FieldLabel label="Index Huawei" />
                          <input
                            type="number"
                            min={0}
                            max={999}
                            value={t.index}
                            onChange={(e) => updateGre(t.id, { index: Number(e.target.value) || 0 })}
                            className="nf-input nf-input-mono"
                          />
                        </div>
                        <div>
                          <FieldLabel label="Nom FortiGate" hint="Max 15 car." />
                          <input
                            type="text"
                            value={t.name}
                            onChange={(e) => updateGre(t.id, { name: e.target.value })}
                            className="nf-input nf-input-mono"
                            placeholder="gre-hub-1"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <FieldLabel label="Description" />
                          <input
                            type="text"
                            value={t.description}
                            onChange={(e) => updateGre(t.id, { description: e.target.value })}
                            className="nf-input"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <FieldLabel label="Source du tunnel" />
                          <select
                            value={t.sourceType}
                            onChange={(e) =>
                              updateGre(t.id, {
                                sourceType: e.target.value as GreTunnel['sourceType'],
                              })
                            }
                            className="nf-input"
                          >
                            <option value="sim1">SIM 1 ({config.sim.sim1.interfaceName})</option>
                            <option value="sim2">SIM 2 ({config.sim.sim2.interfaceName})</option>
                            <option value="wan">WAN ({config.wan.interfaceName})</option>
                            <option value="custom">IP / Interface manuelle</option>
                          </select>
                        </div>
                        {t.sourceType === 'custom' && (
                          <div>
                            <FieldLabel label="IP source" />
                            <input
                              type="text"
                              value={t.sourceIp}
                              onChange={(e) => updateGre(t.id, { sourceIp: e.target.value })}
                              className="nf-input nf-input-mono"
                              placeholder="197.140.x.x"
                            />
                          </div>
                        )}
                        <div className={t.sourceType === 'custom' ? '' : 'sm:col-span-2'}>
                          <FieldLabel label="IP destination distante (Peer public / transport)" />
                          <input
                            type="text"
                            value={t.destinationIp}
                            onChange={(e) => updateGre(t.id, { destinationIp: e.target.value })}
                            className="nf-input nf-input-mono"
                            placeholder="197.140.1.10"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                        <div>
                          <FieldLabel label="IP locale tunnel" />
                          <input
                            type="text"
                            value={t.tunnelIp}
                            onChange={(e) => updateGre(t.id, { tunnelIp: e.target.value })}
                            className="nf-input nf-input-mono"
                            placeholder="10.255.1.2"
                          />
                        </div>
                        <div>
                          <FieldLabel label="CIDR" />
                          <select
                            value={t.tunnelCidr}
                            onChange={(e) =>
                              updateGre(t.id, { tunnelCidr: Number(e.target.value) })
                            }
                            className="nf-input nf-input-mono"
                          >
                            <option value={30}>/30 (Point-à-point)</option>
                            <option value={32}>/32 (FortiOS Tunnel)</option>
                            <option value={31}>/31 (RFC 3021)</option>
                            <option value={29}>/29</option>
                            <option value={24}>/24</option>
                          </select>
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              IP peer tunnel
                            </label>
                            {deducedPeer && deducedPeer !== t.peerTunnelIp && (
                              <button
                                type="button"
                                onClick={() => updateGre(t.id, { peerTunnelIp: deducedPeer })}
                                className="text-[10px] font-mono text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                → {deducedPeer}
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            value={t.peerTunnelIp}
                            onChange={(e) => updateGre(t.id, { peerTunnelIp: e.target.value })}
                            className="nf-input nf-input-mono"
                            placeholder="10.255.1.1"
                          />
                        </div>
                        <div>
                          <FieldLabel label="Clé GRE" hint="Optionnelle" />
                          <input
                            type="text"
                            value={t.greKey}
                            onChange={(e) => updateGre(t.id, { greKey: e.target.value })}
                            className="nf-input nf-input-mono"
                            placeholder="1001"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <FieldLabel label="MTU" />
                          <input
                            type="number"
                            value={t.mtu}
                            onChange={(e) => updateGre(t.id, { mtu: Number(e.target.value) || 1400 })}
                            className="nf-input nf-input-mono"
                          />
                        </div>
                        <div>
                          <FieldLabel label="TCP MSS" />
                          <input
                            type="number"
                            value={t.tcpMss}
                            onChange={(e) =>
                              updateGre(t.id, { tcpMss: Number(e.target.value) || 1360 })
                            }
                            className="nf-input nf-input-mono"
                          />
                        </div>
                        <div>
                          <FieldLabel label="Keepalive (sec)" />
                          <input
                            type="number"
                            value={t.keepaliveInterval}
                            onChange={(e) =>
                              updateGre(t.id, { keepaliveInterval: Number(e.target.value) || 5 })
                            }
                            className="nf-input nf-input-mono"
                            disabled={!t.keepaliveEnabled}
                          />
                        </div>
                        <div>
                          <FieldLabel label="Retries" />
                          <input
                            type="number"
                            value={t.keepaliveRetry}
                            onChange={(e) =>
                              updateGre(t.id, { keepaliveRetry: Number(e.target.value) || 3 })
                            }
                            className="nf-input nf-input-mono"
                            disabled={!t.keepaliveEnabled}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-5 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={t.keepaliveEnabled}
                            onChange={(e) =>
                              updateGre(t.id, { keepaliveEnabled: e.target.checked })
                            }
                            className="rounded border-slate-300 text-blue-600"
                          />
                          Keepalive GRE
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={t.protectWithIpsec}
                            onChange={(e) =>
                              updateGre(t.id, { protectWithIpsec: e.target.checked })
                            }
                            className="rounded border-slate-300 text-blue-600"
                          />
                          Protéger ce tunnel par IPsec
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* IPSEC */}
        {activeSection === 'ipsec' && (
          <div className="space-y-4">
            <Toggle
              checked={config.ipsec.enabled}
              onChange={(v) => updateIpsec({ enabled: v })}
              label="Activer le chiffrement IPsec pour les tunnels GRE"
              description="Génère automatiquement les propositions IKE, Phase 1/2 et profils IPsec sur les tunnels marqués."
            />
            {config.ipsec.enabled && (
              <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-[#1E293B]">
                <div>
                  <FieldLabel label="Clé pré-partagée (PSK)" />
                  <input
                    type="text"
                    value={config.ipsec.psk}
                    onChange={(e) => updateIpsec({ psk: e.target.value })}
                    className="nf-input nf-input-mono"
                    placeholder="CleComplexe@2026!"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <FieldLabel label="Version IKE" />
                    <select
                      value={config.ipsec.ikeVersion}
                      onChange={(e) =>
                        updateIpsec({ ikeVersion: e.target.value as 'v1' | 'v2' })
                      }
                      className="nf-input"
                    >
                      <option value="v2">IKEv2 (recommandé)</option>
                      <option value="v1">IKEv1</option>
                    </select>
                  </div>
                  <div>
                    <FieldLabel label="Chiffrement" />
                    <select
                      value={config.ipsec.encryption}
                      onChange={(e) =>
                        updateIpsec({ encryption: e.target.value as 'aes-256' | 'aes-128' })
                      }
                      className="nf-input"
                    >
                      <option value="aes-256">AES-256</option>
                      <option value="aes-128">AES-128</option>
                    </select>
                  </div>
                  <div>
                    <FieldLabel label="Intégrité (Hash)" />
                    <select
                      value={config.ipsec.hash}
                      onChange={(e) =>
                        updateIpsec({ hash: e.target.value as 'sha2-256' | 'sha2-512' | 'sha1' })
                      }
                      className="nf-input"
                    >
                      <option value="sha2-256">SHA-256</option>
                      <option value="sha2-512">SHA-512</option>
                      <option value="sha1">SHA-1</option>
                    </select>
                  </div>
                  <div>
                    <FieldLabel label="Groupe DH" />
                    <select
                      value={config.ipsec.dhGroup}
                      onChange={(e) =>
                        updateIpsec({ dhGroup: e.target.value as '14' | '19' | '20' | '5' })
                      }
                      className="nf-input"
                    >
                      <option value="14">Group 14 (2048-bit)</option>
                      <option value="19">Group 19 (ECP 256)</option>
                      <option value="20">Group 20 (ECP 384)</option>
                      <option value="5">Group 5 (legacy)</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div>
                    <FieldLabel label="Encapsulation IPsec" />
                    <select
                      value={config.ipsec.mode}
                      onChange={(e) =>
                        updateIpsec({ mode: e.target.value as 'transport' | 'tunnel' })
                      }
                      className="nf-input"
                    >
                      <option value="transport">Transport (idéal pour GRE)</option>
                      <option value="tunnel">Tunnel</option>
                    </select>
                  </div>
                  <div>
                    <FieldLabel label="Durée de vie SA (secondes)" />
                    <input
                      type="number"
                      value={config.ipsec.lifetimeSeconds}
                      onChange={(e) =>
                        updateIpsec({ lifetimeSeconds: Number(e.target.value) || 3600 })
                      }
                      className="nf-input nf-input-mono"
                    />
                  </div>
                </div>
                <Toggle
                  checked={config.ipsec.dpdEnabled}
                  onChange={(v) => updateIpsec({ dpdEnabled: v })}
                  label="Dead Peer Detection (DPD)"
                />
              </div>
            )}
          </div>
        )}

        {/* QoS & WI-FI */}
        {activeSection === 'qos' && (
          <div className="space-y-5">
            <div className="space-y-3">
              <Toggle
                checked={config.qos.enabled}
                onChange={(v) => updateQos({ enabled: v })}
                label="Limitation de bande passante (QoS CAR / Traffic Shaper)"
                description={
                  config.vendor === 'huawei'
                    ? 'Génère traffic classifier/behavior/policy avec calcul automatique CBS et PBS appliqué aux ports GigabitEthernet.'
                    : 'Génère un traffic-shaper LIMIT et une shaping-policy bidirectionnelle sur FortiGate.'
                }
              />

              {config.qos.enabled && (() => {
                const { cbs, pbs } = calculateHuaweiBurstValues(
                  config.qos.cirKbps,
                  config.qos.pirKbps
                );
                return (
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-[#1E293B]">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <FieldLabel label="Nom de la politique" />
                        <input
                          type="text"
                          value={config.qos.policyName}
                          onChange={(e) => updateQos({ policyName: e.target.value })}
                          className="nf-input nf-input-mono"
                          placeholder={config.vendor === 'huawei' ? 'LIMITATION' : 'LIMIT'}
                        />
                      </div>
                      <div>
                        <FieldLabel label="CIR garanti (kbps)" />
                        <input
                          type="number"
                          min={64}
                          step={64}
                          value={config.qos.cirKbps}
                          onChange={(e) =>
                            updateQos({ cirKbps: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="nf-input nf-input-mono"
                        />
                      </div>
                      <div>
                        <FieldLabel label="PIR maximum (kbps)" />
                        <input
                          type="number"
                          min={64}
                          step={64}
                          value={config.qos.pirKbps}
                          onChange={(e) =>
                            updateQos({ pirKbps: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="nf-input nf-input-mono"
                        />
                      </div>
                    </div>

                    {config.vendor === 'huawei' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                        <div>
                          <FieldLabel label="Ports GE limités (0 à 9)" hint="GE0/0/0..x" />
                          <input
                            type="number"
                            min={0}
                            max={9}
                            value={config.qos.applyLimitOnPorts}
                            onChange={(e) =>
                              updateQos({
                                applyLimitOnPorts: Math.max(0, Math.min(9, Number(e.target.value) || 0)),
                              })
                            }
                            className="nf-input nf-input-mono"
                          />
                        </div>
                        <div className="sm:col-span-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] text-xs font-mono text-slate-600 dark:text-slate-300 flex items-center justify-between">
                          <span>CBS calculé : <strong className="text-slate-900 dark:text-white">{cbs}</strong> B</span>
                          <span>PBS calculé : <strong className="text-slate-900 dark:text-white">{pbs}</strong> B</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {config.vendor === 'huawei' && (
              <div className="pt-4 border-t border-slate-200 dark:border-[#1E293B] space-y-3">
                <Toggle
                  checked={config.wlan.enabled}
                  onChange={(v) => updateWlan({ enabled: v })}
                  label="Wi-Fi intégré (WLAN WPA2-PSK)"
                  description="Configure Wlan-Bss0, traffic-profile, security-profile WPA2 CCMP et Wlan-Radio0/0/0."
                />
                {config.wlan.enabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <FieldLabel label="Nom du réseau Wi-Fi (SSID)" />
                      <input
                        type="text"
                        value={config.wlan.ssid}
                        onChange={(e) => updateWlan({ ssid: e.target.value })}
                        className="nf-input nf-input-mono"
                        placeholder="AGENCE_WIFI"
                      />
                    </div>
                    <div>
                      <FieldLabel label="Clé WPA2 PSK" hint="Min. 8 caractères" />
                      <input
                        type="text"
                        value={config.wlan.wifiPsk}
                        onChange={(e) => updateWlan({ wifiPsk: e.target.value })}
                        className="nf-input nf-input-mono"
                        placeholder="MotDePasseWifi2026"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ROUTING */}
        {activeSection === 'routing' && (
          <div className="space-y-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Routes statiques ({config.staticRoutes.length})
                </h3>
                <button
                  type="button"
                  onClick={addStaticRoute}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter route
                </button>
              </div>
              {config.staticRoutes.length === 0 ? (
                <p className="text-xs text-slate-500">Aucune route statique vers les réseaux distants.</p>
              ) : (
                <div className="space-y-2">
                  {config.staticRoutes.map((rt) => (
                    <div
                      key={rt.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center py-2 border-b border-slate-100 dark:border-[#1A2332]"
                    >
                      <div className="sm:col-span-3">
                        <input
                          type="text"
                          value={rt.destination}
                          onChange={(e) => updateRoute(rt.id, { destination: e.target.value })}
                          className="nf-input nf-input-mono py-1.5"
                          placeholder="10.10.0.0"
                        />
                      </div>
                      <div className="sm:col-span-1">
                        <input
                          type="number"
                          min={0}
                          max={32}
                          value={rt.cidr}
                          onChange={(e) => updateRoute(rt.id, { cidr: Number(e.target.value) || 24 })}
                          className="nf-input nf-input-mono py-1.5 px-2"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <input
                          type="text"
                          value={rt.nextHop}
                          onChange={(e) => updateRoute(rt.id, { nextHop: e.target.value })}
                          className="nf-input nf-input-mono py-1.5"
                          placeholder="Next-hop (10.255.1.1)"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          value={rt.outInterface}
                          onChange={(e) => updateRoute(rt.id, { outInterface: e.target.value })}
                          className="nf-input nf-input-mono py-1.5"
                          placeholder="Interface"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="number"
                          value={rt.metric}
                          onChange={(e) => updateRoute(rt.id, { metric: Number(e.target.value) || 60 })}
                          className="nf-input nf-input-mono py-1.5"
                          placeholder="Dist."
                        />
                      </div>
                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeRoute(rt.id)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-[#1E293B] space-y-3">
              <Toggle
                checked={config.ospf.enabled}
                onChange={(v) => updateOspf({ enabled: v })}
                label="Activer le routage dynamique OSPF"
              />
              {config.ospf.enabled && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <FieldLabel label="Process ID" />
                      <input
                        type="number"
                        value={config.ospf.processId}
                        onChange={(e) => updateOspf({ processId: Number(e.target.value) || 1 })}
                        className="nf-input nf-input-mono"
                      />
                    </div>
                    <div>
                      <FieldLabel label="Router-ID" />
                      <input
                        type="text"
                        value={config.ospf.routerId}
                        onChange={(e) => updateOspf({ routerId: e.target.value })}
                        className="nf-input nf-input-mono"
                      />
                    </div>
                    <div>
                      <FieldLabel label="Area" />
                      <input
                        type="text"
                        value={config.ospf.areaId}
                        onChange={(e) => updateOspf({ areaId: e.target.value })}
                        className="nf-input nf-input-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <FieldLabel label="Réseaux annoncés (un CIDR par ligne)" />
                    <textarea
                      rows={3}
                      value={config.ospf.networks}
                      onChange={(e) => updateOspf({ networks: e.target.value })}
                      className="nf-input nf-input-mono"
                      placeholder={'192.168.10.0/24\n10.255.1.0/30'}
                    />
                  </div>
                  <Toggle
                    checked={config.ospf.redistributeStatic}
                    onChange={(v) => updateOspf({ redistributeStatic: v })}
                    label="Redistribuer les routes statiques dans OSPF"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECURITY & ADMIN */}
        {activeSection === 'security' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Toggle
                  checked={config.security.sshEnabled}
                  onChange={(v) => updateSecurity({ sshEnabled: v })}
                  label="Accès SSH"
                />
                {config.security.sshEnabled && (
                  <div className="mt-2">
                    <FieldLabel label="Port SSH" />
                    <input
                      type="number"
                      value={config.security.sshPort}
                      onChange={(e) => updateSecurity({ sshPort: Number(e.target.value) || 22 })}
                      className="nf-input nf-input-mono"
                    />
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <Toggle
                  checked={config.security.httpsMgmtEnabled}
                  onChange={(v) => updateSecurity({ httpsMgmtEnabled: v })}
                  label="Interface Web HTTPS"
                />
                <Toggle
                  checked={config.security.allowPingOnWan}
                  onChange={(v) => updateSecurity({ allowPingOnWan: v })}
                  label="Autoriser Ping (ICMP) sur WAN/SIM"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] space-y-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Politiques de flux (FortiGate Firewall)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.security.allowLanToInternet}
                    onChange={(e) => updateSecurity({ allowLanToInternet: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  LAN → Internet (NAT)
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.security.allowLanToGre}
                    onChange={(e) => updateSecurity({ allowLanToGre: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  LAN → Tunnels GRE
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.security.allowGreToLan}
                    onChange={(e) => updateSecurity({ allowGreToLan: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Tunnels GRE → LAN
                </label>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Toggle
                  checked={config.security.snmpEnabled}
                  onChange={(v) => updateSecurity({ snmpEnabled: v })}
                  label="Supervision SNMP (Multi-communautés & ACL / Hosts)"
                  description="Restreint l’accès SNMP aux IP PRTG / Management déclarées."
                />
                {config.security.snmpEnabled && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSecurity({
                        snmpCommunities: [
                          ...config.security.snmpCommunities,
                          { id: `sn-${Date.now()}`, name: '', hosts: '' },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    Ajouter communauté
                  </button>
                )}
              </div>

              {config.security.snmpEnabled && (
                <div className="space-y-3">
                  <div>
                    <FieldLabel label="Description SNMP (sysinfo)" hint="FortiGate / Client" />
                    <input
                      type="text"
                      value={config.security.snmpDescription}
                      onChange={(e) => updateSecurity({ snmpDescription: e.target.value })}
                      className="nf-input"
                      placeholder="ex. IHD_Housing Bank"
                    />
                  </div>

                  <div className="space-y-2">
                    {config.security.snmpCommunities.map((com) => (
                      <div
                        key={com.id}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                      >
                        <div className="sm:col-span-4">
                          <input
                            type="text"
                            value={com.name}
                            onChange={(e) =>
                              updateSecurity({
                                snmpCommunities: config.security.snmpCommunities.map((c) =>
                                  c.id === com.id ? { ...c, name: e.target.value } : c
                                ),
                              })
                            }
                            className="nf-input nf-input-mono py-1.5"
                            placeholder="Communauté"
                          />
                        </div>
                        <div className="sm:col-span-7">
                          <input
                            type="text"
                            value={com.hosts}
                            onChange={(e) =>
                              updateSecurity({
                                snmpCommunities: config.security.snmpCommunities.map((c) =>
                                  c.id === com.id ? { ...c, hosts: e.target.value } : c
                                ),
                              })
                            }
                            className="nf-input nf-input-mono py-1.5"
                            placeholder="IPs autorisées (ex. 192.168.153.70, 10.1.9.214)"
                          />
                        </div>
                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              updateSecurity({
                                snmpCommunities: config.security.snmpCommunities.filter(
                                  (c) => c.id !== com.id
                                ),
                              })
                            }
                            className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 dark:border-[#1A2332] space-y-2">
                <Toggle
                  checked={config.security.syslogEnabled}
                  onChange={(v) => updateSecurity({ syslogEnabled: v })}
                  label="Syslog distant"
                />
                {config.security.syslogEnabled && (
                  <input
                    type="text"
                    value={config.security.syslogServer}
                    onChange={(e) => updateSecurity({ syslogServer: e.target.value })}
                    className="nf-input nf-input-mono"
                    placeholder="10.10.0.50"
                  />
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Redirections de ports (NAT Server / VIP)
                </span>
                <button
                  type="button"
                  onClick={addPortForward}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md"
                >
                  <Plus className="w-3 h-3" />
                  Ajouter VIP
                </button>
              </div>
              {config.portForwards.map((pf) => (
                <div
                  key={pf.id}
                  className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center"
                >
                  <input
                    type="text"
                    value={pf.name}
                    onChange={(e) =>
                      onChange({
                        ...config,
                        portForwards: config.portForwards.map((x) =>
                          x.id === pf.id ? { ...x, name: e.target.value } : x
                        ),
                      })
                    }
                    className="nf-input nf-input-mono py-1"
                    placeholder="Nom"
                  />
                  <select
                    value={pf.protocol}
                    onChange={(e) =>
                      onChange({
                        ...config,
                        portForwards: config.portForwards.map((x) =>
                          x.id === pf.id ? { ...x, protocol: e.target.value as 'tcp' | 'udp' } : x
                        ),
                      })
                    }
                    className="nf-input py-1"
                  >
                    <option value="tcp">TCP</option>
                    <option value="udp">UDP</option>
                  </select>
                  <input
                    type="number"
                    value={pf.externalPort}
                    onChange={(e) =>
                      onChange({
                        ...config,
                        portForwards: config.portForwards.map((x) =>
                          x.id === pf.id ? { ...x, externalPort: Number(e.target.value) } : x
                        ),
                      })
                    }
                    className="nf-input nf-input-mono py-1"
                    placeholder="Port ext."
                  />
                  <input
                    type="text"
                    value={pf.internalIp}
                    onChange={(e) =>
                      onChange({
                        ...config,
                        portForwards: config.portForwards.map((x) =>
                          x.id === pf.id ? { ...x, internalIp: e.target.value } : x
                        ),
                      })
                    }
                    className="nf-input nf-input-mono py-1"
                    placeholder="IP LAN"
                  />
                  <input
                    type="number"
                    value={pf.internalPort}
                    onChange={(e) =>
                      onChange({
                        ...config,
                        portForwards: config.portForwards.map((x) =>
                          x.id === pf.id ? { ...x, internalPort: Number(e.target.value) } : x
                        ),
                      })
                    }
                    className="nf-input nf-input-mono py-1"
                    placeholder="Port int."
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...config,
                          portForwards: config.portForwards.filter((x) => x.id !== pf.id),
                        })
                      }
                      className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {config.vendor === 'huawei' && (
              <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B]">
                <Toggle
                  checked={config.security.autoSaveHuawei}
                  onChange={(v) => updateSecurity({ autoSaveHuawei: v })}
                  label="Ajouter la commande `save` en fin de script Huawei"
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
