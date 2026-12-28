import React, { useMemo, useState } from 'react';
import { Cable, Calculator, Copy, Check, ArrowRight } from 'lucide-react';
import { calculateSubnet, generatePointToPointPairs, parseCidrString } from '../utils/ipUtils';

interface ToolsViewProps {
  onApplyTunnelPair: (hubIp: string, spokeIp: string) => void;
}

export const ToolsView: React.FC<ToolsViewProps> = ({ onApplyTunnelPair }) => {
  const [cidrInput, setCidrInput] = useState('192.168.10.1/24');
  const [ptpBase, setPtpBase] = useState('10.255.0.0/24');
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const subnetInfo = useMemo(() => {
    const parsed = parseCidrString(cidrInput);
    if (!parsed) return null;
    return calculateSubnet(parsed.ip, parsed.cidr);
  }, [cidrInput]);

  const ptpPairs = useMemo(() => {
    const parsed = parseCidrString(ptpBase);
    if (!parsed) return [];
    return generatePointToPointPairs(parsed.ip, parsed.cidr, 12);
  }, [ptpBase]);

  const handleCopy = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedText(val);
      setTimeout(() => setCopiedText(null), 1500);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-display font-semibold text-slate-900 dark:text-slate-100">
          Outils réseau & guide console
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Calculatrice CIDR IPv4, générateur de paires /30 pour tunnels GRE et aide au câblage série.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* IPv4 CIDR Calculator */}
        <div className="bg-white dark:bg-[#0D121C] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Calculatrice de sous-réseau IPv4
            </h2>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">
              Adresse / CIDR (ex. 192.168.14.1/24 ou 10.255.1.2/30)
            </label>
            <input
              type="text"
              value={cidrInput}
              onChange={(e) => setCidrInput(e.target.value)}
              className="nf-input nf-input-mono"
            />
          </div>

          {!subnetInfo ? (
            <div className="text-xs text-rose-600 dark:text-rose-400">
              Format invalide. Saisis une adresse IPv4 valide avec son masque CIDR (ex. 192.168.10.0/24).
            </div>
          ) : (
            <dl className="divide-y divide-slate-200 dark:divide-[#1E293B] text-xs">
              {[
                ['Réseau', `${subnetInfo.network}/${subnetInfo.cidr}`],
                ['Masque décimal', subnetInfo.mask],
                ['Wildcard (ACL / OSPF)', subnetInfo.wildcard],
                ['Adresse de broadcast', subnetInfo.broadcast],
                ['Plage hôtes utilisables', `${subnetInfo.firstHost} – ${subnetInfo.lastHost}`],
                ['Nombre d’hôtes utiles', String(subnetInfo.usableHosts)],
                ['Classe / Portée', `Classe ${subnetInfo.ipClass} · ${subnetInfo.isPrivate ? 'Privée (RFC 1918)' : 'Publique'}`],
              ].map(([k, v]) => (
                <div key={k} className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">{k}</dt>
                  <dd className="font-mono font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2 tabular-nums">
                    {v}
                    <button
                      type="button"
                      onClick={() => handleCopy(v)}
                      className="text-slate-400 hover:text-blue-500"
                      title="Copier"
                    >
                      {copiedText === v ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {/* /30 GRE Pair Generator */}
        <div className="bg-white dark:bg-[#0D121C] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Générateur de paires /30 (Tunnels GRE)
            </h2>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">
              Plage mère (ex. 10.255.0.0/24)
            </label>
            <input
              type="text"
              value={ptpBase}
              onChange={(e) => setPtpBase(e.target.value)}
              className="nf-input nf-input-mono"
            />
          </div>

          <div className="max-h-[290px] overflow-y-auto border border-slate-200 dark:border-[#1E293B] rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#111827] border-b border-slate-200 dark:border-[#1E293B] text-slate-500 dark:text-slate-400">
                  <th className="py-2 px-3">Bloc /30</th>
                  <th className="py-2 px-3">Hub (.1)</th>
                  <th className="py-2 px-3">Site (.2)</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1A2332] font-mono tabular-nums">
                {ptpPairs.map((pair) => (
                  <tr key={pair.subnet} className="hover:bg-slate-50 dark:hover:bg-[#111827]/70">
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{pair.subnet}</td>
                    <td className="py-2 px-3 text-amber-700 dark:text-amber-300">{pair.hubIp}</td>
                    <td className="py-2 px-3 text-emerald-700 dark:text-emerald-400">{pair.spokeIp}</td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onApplyTunnelPair(pair.hubIp, pair.spokeIp)}
                        className="inline-flex items-center gap-1 font-sans text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Appliquer
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Console Cabling & Tips */}
      <div className="bg-white dark:bg-[#0D121C] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Cable className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Aide-mémoire câblage console Huawei & Fortinet
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs leading-relaxed">
          <div className="space-y-1.5">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Paramètres série par défaut
            </h3>
            <p className="text-slate-600 dark:text-slate-400">
              Huawei AR / NetEngine et Fortinet FortiGate utilisent tous deux <span className="font-mono text-slate-800 dark:text-slate-200">9600 bps, 8 bits, aucune parité, 1 bit de stop (8N1)</span> et aucun contrôle de flux.
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              Les adaptateurs USB-vers-RJ45 FTDI (puce FT232R) ou Prolific sont nativement reconnus par Web Serial sous Windows, Linux et macOS.
            </p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Bonnes pratiques avant le push
            </h3>
            <p className="text-slate-600 dark:text-slate-400">
              Sur Huawei, connecte-toi d’abord, tape Entrée pour vérifier l’invite <span className="font-mono">&lt;Huawei&gt;</span> et active <span className="font-mono">screen-length 0 temporary</span> pour éviter la pagination.
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              Sur FortiGate, connecte-toi avec <span className="font-mono">admin</span> avant d’envoyer le script. Un délai de <span className="font-mono">80–120 ms/ligne</span> évite de saturer le buffer console.
            </p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Prérequis navigateur Web Serial
            </h3>
            <p className="text-slate-600 dark:text-slate-400">
              L’accès direct au câble console nécessite <span className="font-medium text-slate-800 dark:text-slate-200">Google Chrome, Microsoft Edge ou Opera</span> (sur Desktop) en HTTPS ou localhost.
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              Si l’application est ouverte dans un cadre intégré (iframe) restreint, ouvre l’URL dans un onglet dédié pour autoriser la boîte de sélection de port COM/USB.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
