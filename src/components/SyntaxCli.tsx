import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  RotateCcw,
  Search,
  Terminal,
} from 'lucide-react';
import { GeneratedConfig } from '../types/network';

interface SyntaxCliProps {
  generated: GeneratedConfig;
  manualOverride: string | null;
  onManualChange: (value: string | null) => void;
  onCopy: (text: string) => void;
  onDownload: () => void;
  onOpenConsolePush: () => void;
  copied: boolean;
}

const HUAWEI_KEYWORDS = new Set([
  'system-view', 'sysname', 'interface', 'ip', 'address', 'description',
  'quit', 'return', 'save', 'dhcp', 'enable', 'pool', 'gateway-list',
  'network', 'mask', 'excluded-ip-address', 'dns-list', 'lease', 'day',
  'hour', 'minute', 'vlan', 'batch', 'acl', 'number', 'rule', 'permit',
  'source', 'apn', 'profile', 'apn-profile', 'dialer-rule', 'dialer-group',
  'dialer', 'enable-circular', 'timer', 'autodial', 'link-protocol', 'ppp',
  'nat', 'outbound', 'server', 'tunnel-protocol', 'gre', 'key', 'destination',
  'keepalive', 'period', 'retry-times', 'mtu', 'tcp', 'adjust-mss', 'ipsec',
  'ike', 'proposal', 'peer', 'pre-shared-key', 'cipher', 'remote-address',
  'dpd', 'route-static', 'preference', 'track', 'nqa', 'test-instance',
  'ospf', 'area', 'router-id', 'import-route', 'aaa', 'local-user',
  'stelnet', 'ssh', 'user', 'user-interface', 'vty', 'con', 'snmp-agent',
  'info-center', 'clock', 'timezone', 'dns', 'proxy', 'ntp-service',
  'header', 'undo', 'shutdown', 'mode', 'lte', 'pin', 'verify', 'dot1q',
  'termination', 'arp', 'broadcast', 'traffic', 'classifier', 'behavior',
  'policy', 'traffic-policy', 'car', 'cir', 'pir', 'cbs', 'pbs',
  'modem', 'auto-recovery', 'wlan', 'wmm-profile', 'traffic-profile',
  'security-profile', 'service-set', 'radio-profile', 'ssid', 'fib',
]);

const FORTI_KEYWORDS = new Set([
  'config', 'edit', 'set', 'unset', 'next', 'end', 'append',
  'system', 'interface', 'global', 'dns', 'ntp', 'ntpserver', 'admin',
  'dhcp', 'server', 'ip-range', 'lte-modem', 'link-monitor', 'gre-tunnel',
  'vpn', 'ipsec', 'phase1-interface', 'phase2-interface', 'router', 'static',
  'ospf', 'area', 'network', 'redistribute', 'firewall', 'policy', 'vip',
  'shaping-policy', 'shaper', 'traffic-shaper', 'hosts',
  'snmp', 'sysinfo', 'community', 'log', 'syslogd', 'setting', 'replacemsg',
]);

function renderHighlightedLine(line: string, vendor: 'huawei' | 'fortinet', query: string) {
  const trimmed = line.trim();
  if (!trimmed) return <span>&nbsp;</span>;

  if (trimmed.startsWith('#')) {
    return <span className="text-slate-400 dark:text-slate-500 italic">{line}</span>;
  }

  const kwSet = vendor === 'huawei' ? HUAWEI_KEYWORDS : FORTI_KEYWORDS;
  const tokens = line.split(/(\s+|"[^"]*")/g);

  return tokens.map((tok, idx) => {
    if (!tok) return null;
    if (query && tok.toLowerCase().includes(query.toLowerCase())) {
      return (
        <mark
          key={idx}
          className="bg-amber-300/60 dark:bg-amber-500/35 text-slate-900 dark:text-amber-100 rounded px-0.5"
        >
          {tok}
        </mark>
      );
    }
    if (tok.startsWith('"') && tok.endsWith('"')) {
      return (
        <span key={idx} className="text-emerald-700 dark:text-emerald-400">
          {tok}
        </span>
      );
    }
    if (/^\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?$/.test(tok)) {
      return (
        <span key={idx} className="text-amber-700 dark:text-amber-300 font-medium">
          {tok}
        </span>
      );
    }
    if (/^(Tunnel|Cellular|GigabitEthernet|Vlanif|Dialer|wan|lan|wwan|internal|port)\S*/i.test(tok)) {
      return (
        <span key={idx} className="text-sky-700 dark:text-sky-300">
          {tok}
        </span>
      );
    }
    if (kwSet.has(tok.toLowerCase())) {
      return (
        <span key={idx} className="text-blue-700 dark:text-blue-400 font-medium">
          {tok}
        </span>
      );
    }
    return (
      <span key={idx} className="text-slate-800 dark:text-slate-200">
        {tok}
      </span>
    );
  });
}

export const SyntaxCli: React.FC<SyntaxCliProps> = ({
  generated,
  manualOverride,
  onManualChange,
  onCopy,
  onDownload,
  onOpenConsolePush,
  copied,
}) => {
  const [selectedSection, setSelectedSection] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [isEditing, setIsEditing] = useState(false);

  const activeText = manualOverride !== null ? manualOverride : generated.fullText;

  const displayedLines = useMemo(() => {
    if (manualOverride !== null || selectedSection === 'all') {
      return activeText.split('\n');
    }
    const sec = generated.sections.find((s) => s.id === selectedSection);
    return sec ? sec.lines : activeText.split('\n');
  }, [activeText, generated.sections, manualOverride, selectedSection]);

  const matchCount = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return 0;
    return displayedLines.filter((l) => l.toLowerCase().includes(q)).length;
  }, [displayedLines, search]);

  const handleToggleEdit = () => {
    if (!isEditing) {
      if (manualOverride === null) {
        onManualChange(generated.fullText);
      }
      setIsEditing(true);
    } else {
      setIsEditing(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-[480px] bg-white dark:bg-[#0D121C] border border-slate-200 dark:border-[#1E293B] rounded-xl overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#111827]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {generated.fileName}
          </span>
          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            {generated.commandCount} cmd
          </span>
          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            {activeText.split('\n').length} lignes
          </span>
          {manualOverride !== null && (
            <>
              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
              <span className="text-xs font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap shrink-0">
                Édité manuellement
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {manualOverride !== null && (
            <button
              type="button"
              onClick={() => {
                onManualChange(null);
                setIsEditing(false);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-md transition-colors whitespace-nowrap shrink-0"
              title="Revenir au script généré automatiquement"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Auto
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleEdit}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              isEditing
                ? 'bg-blue-600 text-white border-blue-600'
                : 'text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            {isEditing ? 'Aperçu' : 'Éditer'}
          </button>
          <button
            type="button"
            onClick={() => onCopy(activeText)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copié' : 'Copier'}
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Exporter
          </button>
          <button
            type="button"
            onClick={onOpenConsolePush}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Terminal className="w-3.5 h-3.5" />
            Push console
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      {!isEditing && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0D121C]">
          <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5">
            <button
              type="button"
              onClick={() => setSelectedSection('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selectedSection === 'all'
                  ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Complet
            </button>
            {manualOverride === null &&
              generated.sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedSection(sec.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedSection === sec.id
                      ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {sec.title}
                </button>
              ))}
          </div>

          <div className="relative flex items-center min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Chercher IP, tunnel..."
              className="w-full pl-8 pr-12 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111827] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            />
            {search.trim() && (
              <span className="text-[11px] font-mono text-slate-400 absolute right-2 tabular-nums">
                {matchCount}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Body: Editor or Syntax-highlighted Viewer */}
      <div className="flex-1 overflow-auto bg-slate-50 dark:bg-[#090D14]">
        {isEditing ? (
          <textarea
            value={activeText}
            onChange={(e) => onManualChange(e.target.value)}
            spellCheck={false}
            className="w-full h-full min-h-[420px] p-4 font-mono text-xs leading-6 bg-slate-50 dark:bg-[#090D14] text-slate-900 dark:text-slate-100 focus:outline-none resize-none"
          />
        ) : (
          <pre className="p-4 font-mono text-xs leading-6 m-0 min-w-max">
            {displayedLines.map((line, i) => (
              <div
                key={i}
                className="flex hover:bg-slate-200/50 dark:hover:bg-slate-800/40 rounded-sm px-1 -mx-1"
              >
                <span className="w-9 pr-3 text-right select-none text-slate-400 dark:text-slate-600 tabular-nums shrink-0">
                  {i + 1}
                </span>
                <code className="whitespace-pre">
                  {renderHighlightedLine(line, generated.vendor, search.trim())}
                </code>
              </div>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
};
