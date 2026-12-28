import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Download,
  Eye,
  EyeOff,
  Lock,
  Pause,
  Play,
  Send,
  Square,
  Terminal,
  Trash2,
  Unplug,
} from 'lucide-react';
import {
  BaudRate,
  ConnectionMode,
  ConsoleLogEntry,
  PushProgress,
  SerialSettings,
  Vendor,
} from '../types/network';
import { downloadTextFile } from '../utils/storage';

interface ConsoleViewProps {
  vendor: Vendor;
  hostname: string;
  scriptToPush: string;
  scriptFileName: string;
  errorCount: number;
  serial: {
    settings: SerialSettings;
    setSettings: React.Dispatch<React.SetStateAction<SerialSettings>>;
    mode: ConnectionMode;
    portLabel: string;
    logs: ConsoleLogEntry[];
    liveLine: string;
    isPasswordPrompt: boolean;
    progress: PushProgress;
    isWebSerialSupported: boolean;
    connectSerial: () => Promise<boolean>;
    connectSimulation: () => void;
    disconnect: () => Promise<void>;
    sendRawLine: (line: string) => Promise<boolean>;
    sendRawInput: (data: string) => Promise<void>;
    sendControlByte: (byte: number, label: string) => Promise<void>;
    pushConfigScript: (text: string) => Promise<void>;
    respondToPrompt: (answer: string) => Promise<void>;
    pausePush: () => void;
    resumePush: () => void;
    stopPush: () => void;
    clearLogs: () => void;
  };
}

const BAUD_RATES: BaudRate[] = [9600, 19200, 38400, 57600, 115200];

const HUAWEI_SHORTCUTS = [
  'screen-length 0 temporary',
  'display current-configuration',
  'display ip interface brief',
  'display cellular 0/0/0 status',
  'display ip routing-table',
  'save',
];

const FORTINET_SHORTCUTS = [
  'get system status',
  'get system interface physical',
  'get router info routing-table all',
  'diagnose vpn tunnel list',
  'execute ping 8.8.8.8',
];

export const ConsoleView: React.FC<ConsoleViewProps> = ({
  vendor,
  hostname,
  scriptToPush,
  scriptFileName,
  errorCount,
  serial,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [autoScroll, setAutoScroll] = useState(true);
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [termMode, setTermMode] = useState<'direct' | 'line'>('direct');
  const [termFocused, setTermFocused] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isConnected = serial.mode !== 'disconnected';
  const isPushing =
    serial.progress.state === 'running' ||
    serial.progress.state === 'paused' ||
    serial.progress.state === 'awaiting_confirm';
  const pct =
    serial.progress.totalLines > 0
      ? Math.round((serial.progress.currentLine / serial.progress.totalLines) * 100)
      : 0;

  const commandLinesCount = scriptToPush
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith('#')).length;

  useEffect(() => {
    if (autoScroll && termRef.current) {
      termRef.current.scrollTop = termRef.current.scrollHeight;
    }
  }, [serial.logs, serial.liveLine, autoScroll]);

  useEffect(() => {
    if (!serial.isPasswordPrompt) {
      setShowPassword(false);
    }
  }, [serial.isPasswordPrompt]);

  useEffect(() => {
    if (isConnected && termMode === 'direct') {
      termRef.current?.focus({ preventScroll: true });
    } else if (isConnected && termMode === 'line') {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [isConnected, termMode]);

  const handleSendCmd = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cmd = commandInput;
    if (!isConnected) return;
    const wasPassword = serial.isPasswordPrompt;
    await serial.sendRawLine(cmd);
    if (cmd.trim() && !wasPassword) {
      setHistory((prev) => [cmd, ...prev.filter((x) => x !== cmd)].slice(0, 40));
    }
    setCommandInput('');
    setHistIdx(-1);
  };

  const handleTerminalKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isConnected || termMode !== 'direct') return;

    // Allow browser copy when user has highlighted text
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      const selected = window.getSelection()?.toString();
      if (selected && selected.length > 0) return;
      e.preventDefault();
      void serial.sendRawInput('\x03');
      return;
    }

    // Allow browser paste (handled by onPaste)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;

    // Common terminal control keys
    if (e.ctrlKey && !e.metaKey && !e.altKey) {
      const lower = e.key.toLowerCase();
      if (lower === 'z') {
        e.preventDefault();
        void serial.sendRawInput('\x1a');
        return;
      }
      if (lower === 'd') {
        e.preventDefault();
        void serial.sendRawInput('\x04');
        return;
      }
      if (lower === 'l') {
        e.preventDefault();
        void serial.sendRawInput('\x0c');
        return;
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      void serial.sendRawInput('\r');
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      void serial.sendRawInput('\x08');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      void serial.sendRawInput('\t');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      void serial.sendRawInput('\x1b');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      void serial.sendRawInput('\x1b[A');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      void serial.sendRawInput('\x1b[B');
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      void serial.sendRawInput('\x1b[C');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      void serial.sendRawInput('\x1b[D');
    } else if (e.key === 'Home') {
      e.preventDefault();
      void serial.sendRawInput('\x1b[H');
    } else if (e.key === 'End') {
      e.preventDefault();
      void serial.sendRawInput('\x1b[F');
    } else if (e.key === 'Delete') {
      e.preventDefault();
      void serial.sendRawInput('\x1b[3~');
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      void serial.sendRawInput(e.key);
    }
  };

  const handleTerminalPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (!isConnected || termMode !== 'direct') return;
    e.preventDefault();
    const text = e.clipboardData.getData('text');
    if (!text) return;
    const normalized = text.replace(/\r\n/g, '\r').replace(/\n/g, '\r');
    void serial.sendRawInput(normalized);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const next = Math.min(histIdx + 1, history.length - 1);
      setHistIdx(next);
      setCommandInput(history[next]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx <= 0) {
        setHistIdx(-1);
        setCommandInput('');
        return;
      }
      const next = histIdx - 1;
      setHistIdx(next);
      setCommandInput(history[next]);
    }
  };

  const handleExportLog = () => {
    const content = serial.logs
      .map((l) => `[${l.timestamp}] [${l.type.toUpperCase()}] ${l.text}`)
      .join('\n');
    downloadTextFile(`console_${hostname}_${Date.now()}.log`, content);
  };

  const shortcuts = vendor === 'huawei' ? HUAWEI_SHORTCUTS : FORTINET_SHORTCUTS;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Left Panel: Connection & Push Parameters */}
      <div className="xl:col-span-4 space-y-4">
        <div className="bg-white dark:bg-[#0D121C] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Connexion câble console
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Web Serial API (USB-Série / RJ45 Console)
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                serial.mode === 'serial'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : serial.mode === 'simulation'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {serial.mode !== 'disconnected' && (
                <span
                  className={`w-2 h-2 rounded-full ${
                    serial.mode === 'serial' ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
              )}
              {serial.mode === 'serial'
                ? 'Connecté'
                : serial.mode === 'simulation'
                ? 'Simulation'
                : 'Déconnecté'}
            </span>
          </div>

          {!serial.isWebSerialSupported && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Web Serial n’est pas supporté par ce navigateur. Utilise Chrome ou Edge pour un câble réel, ou lance le Mode Simulation ci-dessous.
              </span>
            </div>
          )}

          {/* Connection Buttons */}
          {!isConnected ? (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={serial.connectSerial}
                disabled={!serial.isWebSerialSupported}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                <Cable className="w-4 h-4" />
                Connecter le port série (USB / COM)
              </button>
              <button
                type="button"
                onClick={serial.connectSimulation}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Terminal className="w-3.5 h-3.5" />
                Tester en mode simulation {vendor === 'huawei' ? 'Huawei' : 'Fortinet'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#111827] px-3 py-2 rounded-lg border border-slate-200 dark:border-[#1E293B]">
                {serial.portLabel}
              </div>
              <button
                type="button"
                onClick={serial.disconnect}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/70 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors"
              >
                <Unplug className="w-3.5 h-3.5" />
                Déconnecter
              </button>
            </div>
          )}

          {/* Serial Settings */}
          <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] space-y-3">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Paramètres série
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
                  Vitesse (Baud)
                </label>
                <select
                  value={serial.settings.baudRate}
                  disabled={isConnected}
                  onChange={(e) =>
                    serial.setSettings((s) => ({ ...s, baudRate: Number(e.target.value) as BaudRate }))
                  }
                  className="nf-input nf-input-mono py-1.5"
                >
                  {BAUD_RATES.map((b) => (
                    <option key={b} value={b}>
                      {b} bps
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
                  Parité / Bits
                </label>
                <select
                  value={serial.settings.parity}
                  disabled={isConnected}
                  onChange={(e) =>
                    serial.setSettings((s) => ({
                      ...s,
                      parity: e.target.value as SerialSettings['parity'],
                    }))
                  }
                  className="nf-input py-1.5"
                >
                  <option value="none">8N1 (Standard)</option>
                  <option value="even">8E1</option>
                  <option value="odd">8O1</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
                  Délai / ligne (ms)
                </label>
                <input
                  type="number"
                  min={15}
                  max={1000}
                  step={10}
                  value={serial.settings.lineDelayMs}
                  onChange={(e) =>
                    serial.setSettings((s) => ({
                      ...s,
                      lineDelayMs: Math.max(15, Number(e.target.value) || 80),
                    }))
                  }
                  className="nf-input nf-input-mono py-1.5"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
                  Contrôle de flux
                </label>
                <select
                  value={serial.settings.flowControl}
                  disabled={isConnected}
                  onChange={(e) =>
                    serial.setSettings((s) => ({
                      ...s,
                      flowControl: e.target.value as 'none' | 'hardware',
                    }))
                  }
                  className="nf-input py-1.5"
                >
                  <option value="none">Aucun</option>
                  <option value="hardware">Matériel (RTS/CTS)</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-[#1A2332]">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Anti-blocage Huawei / Prompts [Y/N]
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={serial.settings.waitForPrompt}
                  onChange={(e) =>
                    serial.setSettings((s) => ({ ...s, waitForPrompt: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-blue-600"
                />
                Attendre l’invite CLI avant la ligne suivante (Prompt-sync)
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
                    Validation [Y/N]
                  </label>
                  <select
                    value={serial.settings.confirmMode}
                    onChange={(e) =>
                      serial.setSettings((s) => ({
                        ...s,
                        confirmMode: e.target.value as SerialSettings['confirmMode'],
                      }))
                    }
                    className="nf-input py-1.5 text-xs"
                  >
                    <option value="auto_y">Auto-répondre Y (Oui)</option>
                    <option value="ask">Me demander (Pause)</option>
                    <option value="auto_n">Auto-répondre N (Non)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
                    Timeout invite (ms)
                  </label>
                  <input
                    type="number"
                    min={1000}
                    max={30000}
                    step={500}
                    value={serial.settings.promptTimeoutMs}
                    disabled={!serial.settings.waitForPrompt}
                    onChange={(e) =>
                      serial.setSettings((s) => ({
                        ...s,
                        promptTimeoutMs: Math.max(1000, Number(e.target.value) || 6000),
                      }))
                    }
                    className="nf-input nf-input-mono py-1.5 text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={serial.settings.autoHandleMoreAndEnter}
                  onChange={(e) =>
                    serial.setSettings((s) => ({ ...s, autoHandleMoreAndEnter: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-blue-600"
                />
                Gérer auto `---- More ----` (Espace) et fichier `save` (Entrée)
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={serial.settings.stopOnError}
                  onChange={(e) =>
                    serial.setSettings((s) => ({ ...s, stopOnError: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-blue-600"
                />
                Pause auto si le routeur renvoie une erreur CLI
              </label>

              {vendor === 'huawei' && (
                <>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={serial.settings.sendPreCommands}
                      onChange={(e) =>
                        serial.setSettings((s) => ({ ...s, sendPreCommands: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Envoyer `screen-length 0 temporary` avant push
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={serial.settings.sendSaveCommand}
                      onChange={(e) =>
                        serial.setSettings((s) => ({ ...s, sendSaveCommand: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Lancer `save` en fin de push (validation [Y/N] synchronisée)
                  </label>
                </>
              )}
            </div>
          </div>

          {/* Push Action Box */}
          <div className="pt-4 border-t border-slate-200 dark:border-[#1E293B] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-mono truncate max-w-[180px]">
                {scriptFileName}
              </span>
              <span className="text-slate-700 dark:text-slate-300 font-medium tabular-nums">
                {commandLinesCount} commandes
              </span>
            </div>

            {errorCount > 0 && (
              <div className="text-xs text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {errorCount} erreur(s) de validation dans le formulaire.
              </div>
            )}

            {!isPushing ? (
              <button
                type="button"
                disabled={!isConnected || commandLinesCount === 0}
                onClick={() => serial.pushConfigScript(scriptToPush)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                <Play className="w-4 h-4" />
                Envoyer la configuration
              </button>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-700 dark:text-slate-200 tabular-nums">
                    {serial.progress.currentLine} / {serial.progress.totalLines} ({pct}%)
                  </span>
                  <span className="text-slate-500">
                    {serial.progress.state === 'awaiting_confirm'
                      ? 'Attente [Y/N]'
                      : serial.progress.state === 'paused'
                      ? 'En pause'
                      : 'Envoi en cours'}
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      serial.progress.state === 'paused' ||
                      serial.progress.state === 'awaiting_confirm'
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {serial.progress.currentCommand && (
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {serial.progress.currentCommand}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {serial.progress.state === 'paused' ? (
                    <button
                      type="button"
                      onClick={serial.resumePush}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Reprendre
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={serial.progress.state === 'awaiting_confirm'}
                      onClick={serial.pausePush}
                      title={
                        serial.progress.state === 'awaiting_confirm'
                          ? 'Réponds d’abord à la demande [Y/N] ci-contre'
                          : 'Mettre le push en pause'
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-amber-400 hover:bg-amber-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={serial.stopPush}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Arrêter
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Quick Vendor Commands */}
        <div className="bg-white dark:bg-[#0D121C] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Commandes rapides ({vendor === 'huawei' ? 'Huawei' : 'FortiOS'})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!isConnected}
                onClick={() => serial.sendControlByte(0x03, '^C')}
                className="px-2 py-0.5 text-[11px] font-mono border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
              >
                Ctrl+C
              </button>
              <button
                type="button"
                disabled={!isConnected}
                onClick={() => serial.sendControlByte(0x1a, '^Z')}
                className="px-2 py-0.5 text-[11px] font-mono border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
              >
                Ctrl+Z
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {shortcuts.map((cmd) => (
              <button
                key={cmd}
                type="button"
                disabled={!isConnected}
                onClick={() => serial.sendRawLine(cmd)}
                className="px-2.5 py-1 text-[11px] font-mono text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-[#131C2B] hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-700 dark:hover:text-blue-300 border border-slate-200 dark:border-[#1E293B] rounded transition-colors disabled:opacity-45"
              >
                {cmd}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Panel: Live Terminal */}
      <div className="xl:col-span-8 flex flex-col h-[640px] bg-[#090D14] border border-slate-800 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#0F1623] border-b border-slate-800">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
            <Terminal className="w-3.5 h-3.5 text-blue-400" />
            <span>Terminal Console · {hostname}</span>
            <span className="text-slate-600">|</span>
            <span className="text-slate-400 tabular-nums">{serial.logs.length} lignes</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
            <div className="inline-flex items-center rounded-md border border-slate-700 overflow-hidden text-[11px]">
              <button
                type="button"
                onClick={() => setTermMode('direct')}
                title="Tape directement dans le terminal comme dans PuTTY ou MobaXterm"
                className={`px-2 py-0.5 transition-colors ${
                  termMode === 'direct'
                    ? 'bg-blue-600 text-white font-medium'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                Direct (PuTTY)
              </button>
              <button
                type="button"
                onClick={() => setTermMode('line')}
                title="Saisir la commande complète dans la barre du bas avant d’envoyer"
                className={`px-2 py-0.5 transition-colors ${
                  termMode === 'line'
                    ? 'bg-blue-600 text-white font-medium'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                Ligne
              </button>
            </div>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showTimestamps}
                onChange={(e) => setShowTimestamps(e.target.checked)}
                className="rounded border-slate-600 bg-slate-800 text-blue-500"
              />
              Heure
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
                className="rounded border-slate-600 bg-slate-800 text-blue-500"
              />
              Auto-scroll
            </label>
            <button
              type="button"
              onClick={handleExportLog}
              disabled={serial.logs.length === 0}
              className="inline-flex items-center gap-1 hover:text-slate-100 disabled:opacity-40"
              title="Télécharger le log console"
            >
              <Download className="w-3.5 h-3.5" />
              Log
            </button>
            <button
              type="button"
              onClick={serial.clearLogs}
              className="inline-flex items-center gap-1 hover:text-rose-400"
              title="Effacer le terminal"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Effacer
            </button>
          </div>
        </div>

        {/* Interactive [Y/N] or Password Confirmation Banner */}
        {serial.progress.state === 'awaiting_confirm' && serial.progress.pendingPrompt && (
          <div className="px-4 py-3 bg-amber-950/70 border-b border-amber-700/70 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-amber-200 flex items-center gap-1.5">
                {serial.isPasswordPrompt ? (
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                )}
                {serial.isPasswordPrompt
                  ? 'Le routeur demande un mot de passe avant de continuer'
                  : 'Le routeur attend une confirmation avant de continuer'}
              </div>
              <div className="text-[11px] font-mono text-amber-100/90 mt-0.5 truncate">
                {serial.progress.pendingPrompt}
              </div>
            </div>
            {serial.isPasswordPrompt ? (
              <div className="text-[11px] text-amber-200/90 shrink-0">
                Saisis le mot de passe dans la barre masquée en bas puis Entrée
              </div>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => serial.respondToPrompt('y')}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md whitespace-nowrap"
                >
                  Oui (Y)
                </button>
                <button
                  type="button"
                  onClick={() => serial.respondToPrompt('n')}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md whitespace-nowrap"
                >
                  Non (N)
                </button>
                <button
                  type="button"
                  onClick={() => serial.respondToPrompt('')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-100 bg-slate-700 hover:bg-slate-600 rounded-md whitespace-nowrap"
                >
                  Entrée
                </button>
              </div>
            )}
          </div>
        )}

        {/* Terminal Output (Interactive PuTTY / MobaXterm Viewport) */}
        <div
          ref={termRef}
          tabIndex={0}
          onKeyDown={handleTerminalKeyDown}
          onPaste={handleTerminalPaste}
          onFocus={() => setTermFocused(true)}
          onBlur={() => setTermFocused(false)}
          onClick={() => {
            if (isConnected && termMode === 'direct') {
              const selected = window.getSelection()?.toString();
              if (!selected) termRef.current?.focus({ preventScroll: true });
            }
          }}
          className={`flex-1 overflow-y-auto p-4 font-mono text-[13px] leading-[1.45] space-y-0.5 focus:outline-none ${
            isConnected && termMode === 'direct' ? 'cursor-text' : ''
          }`}
        >
          {serial.logs.length === 0 && !serial.liveLine ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 px-6">
              <Cable className="w-8 h-8 mb-3 opacity-50" />
              <p className="text-sm font-sans font-medium text-slate-300">
                {isConnected ? 'Session console ouverte' : 'Prêt pour la session console'}
              </p>
              <p className="text-xs font-sans text-slate-500 mt-1 max-w-md">
                {isConnected
                  ? 'Clique ici et appuie sur Entrée pour réveiller le routeur (mode direct type PuTTY / MobaXterm).'
                  : 'Branche ton câble console RJ45/USB, clique sur « Connecter le port série » ou lance le mode simulation pour tester l’envoi ligne par ligne.'}
              </p>
            </div>
          ) : (
            <>
              {serial.logs.map((entry) => {
                const color =
                  entry.type === 'tx'
                    ? 'text-sky-400'
                    : entry.type === 'err'
                    ? 'text-rose-400'
                    : entry.type === 'warn'
                    ? 'text-amber-300'
                    : entry.type === 'ok'
                    ? 'text-emerald-400'
                    : entry.type === 'sys'
                    ? 'text-slate-400 italic'
                    : 'text-slate-100';

                const prefix =
                  entry.type === 'tx' ? 'TX › ' : entry.type === 'rx' ? '' : `[${entry.type.toUpperCase()}] `;

                return (
                  <div key={entry.id} className="flex gap-2.5 break-all whitespace-pre-wrap">
                    {showTimestamps && (
                      <span className="text-slate-600 select-none shrink-0 tabular-nums text-xs leading-[1.6]">
                        {entry.timestamp}
                      </span>
                    )}
                    <span className={color}>
                      {prefix}
                      {entry.text}
                    </span>
                  </div>
                );
              })}

              {/* Live unfinished line from router (Username:, Password:, Confirm password:, <Host>, key echo) */}
              {isConnected && (
                <div className="flex gap-2.5 break-all whitespace-pre-wrap min-h-[1.45em]">
                  {showTimestamps && (
                    <span className="text-slate-700 select-none shrink-0 tabular-nums text-xs leading-[1.6]">
                      --:--:--
                    </span>
                  )}
                  <span className="text-slate-100">
                    {serial.liveLine}
                    {termMode === 'direct' && (
                      <span
                        aria-hidden="true"
                        className={`inline-block align-text-bottom w-[0.55em] h-[1.15em] ml-[1px] ${
                          termFocused
                            ? 'bg-emerald-400'
                            : 'border border-emerald-500/70 bg-transparent'
                        }`}
                      />
                    )}
                  </span>
                </div>
              )}
            </>
          )}
          <div ref={logEndRef} />
        </div>

        {/* Manual Command / Masked Password Input Bar */}
        <form
          onSubmit={handleSendCmd}
          className={`flex items-center gap-2 px-3 py-2.5 border-t transition-colors ${
            serial.isPasswordPrompt
              ? 'bg-amber-950/35 border-amber-700/60'
              : 'bg-[#0F1623] border-slate-800'
          }`}
        >
          <span
            className={`font-mono text-xs select-none pl-1 inline-flex items-center gap-1 shrink-0 ${
              serial.isPasswordPrompt ? 'text-amber-300' : 'text-blue-400'
            }`}
          >
            {serial.isPasswordPrompt ? (
              <>
                <Lock className="w-3.5 h-3.5" />
                <span>Mot de passe :</span>
              </>
            ) : (
              <span>{vendor === 'huawei' ? '>' : '#'}</span>
            )}
          </span>
          <input
            ref={inputRef}
            type={serial.isPasswordPrompt && !showPassword ? 'password' : 'text'}
            autoComplete="off"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!isConnected}
            placeholder={
              !isConnected
                ? 'Connecte le câble console ou active la simulation...'
                : serial.isPasswordPrompt
                ? 'Saisis le mot de passe puis Entrée (masqué, jamais enregistré en clair)...'
                : serial.progress.state === 'awaiting_confirm'
                ? 'Tape y ou n (ou clique sur Oui / Non ci-dessus) pour reprendre...'
                : termMode === 'direct'
                ? 'Tape directement dans le terminal (PuTTY) ou colle une commande ici...'
                : 'Saisir une commande CLI (Entrée pour envoyer, ↑/↓ historique)...'
            }
            className="flex-1 bg-transparent font-mono text-xs text-slate-100 placeholder-slate-500 focus:outline-none disabled:cursor-not-allowed"
          />
          {serial.isPasswordPrompt && (
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              title={showPassword ? 'Masquer' : 'Afficher temporairement'}
              className="p-1.5 text-slate-400 hover:text-slate-100 rounded transition-colors"
            >
              {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="submit"
            disabled={!isConnected}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            Envoyer
          </button>
        </form>
      </div>
    </div>
  );
};
