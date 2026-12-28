import React from 'react';
import { getModelById } from '../data/models';
import { RouterConfig } from '../types/network';

interface TopologyPreviewProps {
  config: RouterConfig;
}

export const TopologyPreview: React.FC<TopologyPreviewProps> = ({ config }) => {
  const model = getModelById(config.model);
  const activeGre = config.greTunnels.filter((t) => t.enabled);
  const activeWan = config.wan.enabled;
  const activeSim1 = config.sim.enabled && config.sim.sim1.enabled;
  const activeSim2 = config.sim.enabled && config.sim.sim2.enabled;

  const uplinks: Array<{
    key: string;
    label: string;
    iface: string;
    ip: string;
    role: string;
    color: string;
  }> = [];

  if (activeWan) {
    uplinks.push({
      key: 'wan',
      label: 'WAN Filaire',
      iface: config.wan.interfaceName,
      ip:
        config.wan.mode === 'static'
          ? `${config.wan.ipAddress || '?'}/${config.wan.cidr}`
          : config.wan.mode.toUpperCase(),
      role: `Dist ${config.wan.defaultRouteMetric}`,
      color: '#3B82F6',
    });
  }
  if (activeSim1) {
    uplinks.push({
      key: 'sim1',
      label: 'SIM 1',
      iface: config.sim.sim1.interfaceName,
      ip:
        config.sim.sim1.ipMode === 'static' && config.sim.sim1.staticIp
          ? `${config.sim.sim1.staticIp}/${config.sim.sim1.cidr}`
          : config.sim.sim1.apn || 'DHCP/APN',
      role: `Dist ${config.sim.sim1.routeMetric}`,
      color: '#10B981',
    });
  }
  if (activeSim2) {
    uplinks.push({
      key: 'sim2',
      label: 'SIM 2',
      iface: config.sim.sim2.interfaceName,
      ip:
        config.sim.sim2.ipMode === 'static' && config.sim.sim2.staticIp
          ? `${config.sim.sim2.staticIp}/${config.sim.sim2.cidr}`
          : config.sim.sim2.apn || 'Backup',
      role: `Dist ${config.sim.sim2.routeMetric}`,
      color: '#F59E0B',
    });
  }

  const maxRows = Math.max(2, uplinks.length, activeGre.length);
  const svgHeight = Math.max(300, 96 + maxRows * 92);
  const centerY = svgHeight / 2;

  const vendorStroke = config.vendor === 'huawei' ? '#E11D48' : '#D97706';

  return (
    <div className="bg-white dark:bg-[#0D121C] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Schéma logique en direct
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {config.siteName} · {model?.name || config.model} ·{' '}
            {config.vendor === 'huawei' ? 'Huawei VRP' : 'Fortinet FortiOS'}
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-blue-500 inline-block" />
            Liaison physique
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-emerald-500 inline-block" />
            Tunnel GRE
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-amber-500 inline-block" />
            GRE + IPsec
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto bg-slate-50 dark:bg-[#090D14] border border-slate-200/80 dark:border-[#1A2332] rounded-lg">
        <svg
          viewBox={`0 0 920 ${svgHeight}`}
          className="w-full min-w-[680px] h-auto block"
          role="img"
          aria-label="Topologie réseau dynamique"
        >
          <defs>
            <pattern id="nfGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="currentColor"
                className="text-slate-200/70 dark:text-slate-800/60"
                strokeWidth="0.7"
              />
            </pattern>
          </defs>
          <rect width="920" height={svgHeight} fill="url(#nfGrid)" />

          {/* Column labels */}
          <text x="115" y="28" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-medium">
            LAN Site
          </text>
          <text x="345" y="28" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-medium">
            Routeur
          </text>
          <text x="580" y="28" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-medium">
            Uplinks (WAN / SIM)
          </text>
          <text x="805" y="28" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-medium">
            Tunnels GRE & Peers
          </text>

          {/* Line LAN -> Router */}
          {config.lan.enabled && (
            <line
              x1="190"
              y1={centerY}
              x2="265"
              y2={centerY}
              stroke="#64748B"
              strokeWidth="2.5"
            />
          )}

          {/* LAN Node */}
          <g transform={`translate(35, ${centerY - 46})`}>
            <rect
              width="155"
              height="92"
              rx="10"
              className="fill-white dark:fill-[#111827] stroke-slate-300 dark:stroke-slate-700"
              strokeWidth="1.5"
            />
            <text x="14" y="24" className="fill-slate-900 dark:fill-slate-100 text-[12px] font-semibold">
              {config.lan.enabled ? 'Réseau LAN' : 'LAN désactivé'}
            </text>
            <text x="14" y="44" className="fill-blue-600 dark:fill-blue-400 text-[12px] font-mono font-medium">
              {config.lan.enabled ? `${config.lan.ipAddress}/${config.lan.cidr}` : '—'}
            </text>
            <text x="14" y="62" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono">
              {config.lan.vlanId ? `VLAN ${config.lan.vlanId}` : config.lan.interfaceName}
            </text>
            <text x="14" y="79" className="fill-slate-500 dark:fill-slate-400 text-[10px]">
              {config.lan.dhcpEnabled
                ? `DHCP : ${config.lan.dhcpStart.split('.')[3]}–${config.lan.dhcpEnd.split('.')[3]}`
                : 'DHCP inactif'}
            </text>
          </g>

          {/* Router Core Node */}
          <g transform={`translate(265, ${centerY - 62})`}>
            <rect
              width="160"
              height="124"
              rx="12"
              className="fill-white dark:fill-[#131C2B]"
              stroke={vendorStroke}
              strokeWidth="2"
            />
            <rect
              x="0"
              y="0"
              width="160"
              height="26"
              rx="10"
              fill={vendorStroke}
              fillOpacity="0.14"
            />
            <text x="80" y="17" textAnchor="middle" fill={vendorStroke} className="text-[11px] font-semibold">
              {config.vendor === 'huawei' ? 'HUAWEI VRP' : 'FORTINET FORTIOS'}
            </text>
            <text x="80" y="50" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-bold font-mono">
              {(config.system.hostname || 'ROUTER').slice(0, 16)}
            </text>
            <text x="80" y="70" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px]">
              {(model?.name || config.model).replace(/^(Huawei|FortiGate)\s+/i, '')}
            </text>
            <line x1="18" y1="84" x2="142" y2="84" className="stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
            <text x="80" y="101" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10px]">
              {config.sim.failoverEnabled && uplinks.length >= 2
                ? 'Failover NQA/Monitor actif'
                : config.ospf.enabled
                ? `OSPF Area ${config.ospf.areaId}`
                : `${config.staticRoutes.filter((r) => r.enabled).length} route(s) statique(s)`}
            </text>
            <text x="80" y="115" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10px]">
              {config.ipsec.enabled ? `IPsec IKE${config.ipsec.ikeVersion}` : 'GRE clair (sans IPsec)'}
            </text>
          </g>

          {/* Uplinks */}
          {uplinks.length === 0 ? (
            <g transform={`translate(495, ${centerY - 30})`}>
              <rect
                width="170"
                height="60"
                rx="8"
                className="fill-slate-100 dark:fill-slate-800/60 stroke-slate-300 dark:stroke-slate-700"
                strokeDasharray="4 4"
              />
              <text x="85" y="34" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px]">
                Aucun uplink actif
              </text>
            </g>
          ) : (
            uplinks.map((u, idx) => {
              const spacing = 86;
              const startY = centerY - ((uplinks.length - 1) * spacing) / 2;
              const y = startY + idx * spacing;
              return (
                <g key={u.key}>
                  <path
                    d={`M 425 ${centerY} C 460 ${centerY}, 460 ${y}, 495 ${y}`}
                    fill="none"
                    stroke={u.color}
                    strokeWidth="2.2"
                  />
                  <g transform={`translate(495, ${y - 34})`}>
                    <rect
                      width="170"
                      height="68"
                      rx="9"
                      className="fill-white dark:fill-[#111827] stroke-slate-300 dark:stroke-slate-700"
                      strokeWidth="1.2"
                    />
                    <text x="12" y="20" className="fill-slate-900 dark:fill-slate-100 text-[12px] font-semibold">
                      {u.label}
                    </text>
                    <text x="158" y="20" textAnchor="end" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono">
                      {u.role}
                    </text>
                    <text x="12" y="39" className="fill-slate-600 dark:fill-slate-300 text-[11px] font-mono">
                      {u.iface}
                    </text>
                    <text x="12" y="56" fill={u.color} className="text-[11px] font-mono font-medium">
                      {u.ip.slice(0, 22)}
                    </text>
                  </g>
                </g>
              );
            })
          )}

          {/* GRE Tunnels & Peers */}
          {activeGre.length === 0 ? (
            <g transform={`translate(715, ${centerY - 30})`}>
              <rect
                width="175"
                height="60"
                rx="8"
                className="fill-slate-100 dark:fill-slate-800/60 stroke-slate-300 dark:stroke-slate-700"
                strokeDasharray="4 4"
              />
              <text x="87" y="34" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px]">
                Aucun tunnel GRE
              </text>
            </g>
          ) : (
            activeGre.map((t, idx) => {
              const spacing = 86;
              const startY = centerY - ((activeGre.length - 1) * spacing) / 2;
              const y = startY + idx * spacing;
              const useIpsec = config.ipsec.enabled && t.protectWithIpsec;
              const lineColor = useIpsec ? '#F59E0B' : '#10B981';

              // Match uplink y position for clean routing line
              const srcIdx = uplinks.findIndex((u) => u.key === t.sourceType);
              const uplinkStartY =
                uplinks.length > 0 ? centerY - ((uplinks.length - 1) * spacing) / 2 : centerY;
              const srcY = srcIdx >= 0 ? uplinkStartY + srcIdx * spacing : centerY;

              return (
                <g key={t.id}>
                  <path
                    d={`M 665 ${srcY} C 690 ${srcY}, 690 ${y}, 715 ${y}`}
                    fill="none"
                    stroke={lineColor}
                    strokeWidth="2"
                    strokeDasharray="5 4"
                  />
                  <g transform={`translate(715, ${y - 36})`}>
                    <rect
                      width="175"
                      height="72"
                      rx="9"
                      className="fill-white dark:fill-[#111827]"
                      stroke={lineColor}
                      strokeWidth="1.4"
                    />
                    <text x="12" y="19" className="fill-slate-900 dark:fill-slate-100 text-[11px] font-semibold font-mono">
                      {config.vendor === 'huawei' ? `Tunnel0/0/${t.index}` : (t.name || `gre-${t.index}`).slice(0, 14)}
                    </text>
                    <text x="163" y="19" textAnchor="end" fill={lineColor} className="text-[10px] font-semibold">
                      {useIpsec ? 'IPsec' : 'GRE'}
                    </text>
                    <text x="12" y="36" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono">
                      Peer: {t.destinationIp || '—'}
                    </text>
                    <text x="12" y="51" className="fill-emerald-700 dark:fill-emerald-400 text-[10px] font-mono font-medium">
                      {t.tunnelIp}/{t.tunnelCidr} ↔ {t.peerTunnelIp}
                    </text>
                    <text x="12" y="64" className="fill-slate-400 dark:fill-slate-500 text-[9.5px] font-mono">
                      MTU {t.mtu} · MSS {t.tcpMss}{t.greKey ? ` · Key ${t.greKey}` : ''}
                    </text>
                  </g>
                </g>
              );
            })
          )}
        </svg>
      </div>
    </div>
  );
};
