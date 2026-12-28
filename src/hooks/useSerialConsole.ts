import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ConnectionMode,
  ConsoleLineType,
  ConsoleLogEntry,
  PushProgress,
  SerialSettings,
  Vendor,
} from '../types/network';

interface SerialPortLike {
  open: (options: {
    baudRate: number;
    dataBits?: number;
    stopBits?: number;
    parity?: string;
    flowControl?: string;
  }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
}

interface WebSerialApi {
  requestPort: () => Promise<SerialPortLike>;
}

function getWebSerial(): WebSerialApi | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as unknown as { serial?: WebSerialApi }).serial;
}

const CLI_ERROR_PATTERNS = [
  /error:/i,
  /unrecognized command/i,
  /incomplete command/i,
  /wrong parameter/i,
  /unknown action/i,
  /command fail/i,
  /node_check_object fail/i,
  /invalid input/i,
  /value parse error/i,
];

// Interactive prompts that DO NOT end with \n (critical for Huawei VRP!)
// Require closing ] or ) so split USB-serial packets like "[Y/N" wait for "]:" before firing!
const CONFIRM_YN_REGEX =
  /(?:\[Y\/N\]|\(y\/n\)|\[y\/n\]|confirm\?\s*\[y\/n\]|continue\?\s*\[y\/n\])\s*:?\s*$/i;

const FILENAME_ENTER_REGEX =
  /(please input the file name[^:\r\n]*:|press enter to continue|press any key to continue)/i;

const MORE_PAGER_REGEX = /(-+\s*more\s*-+)/i;

// Real CLI ready prompt at the end of buffer (Huawei <Host> / [Host] or FortiGate Host #)
const HUAWEI_PROMPT_REGEX = /(?:<[^<>\r\n]{1,48}>|\[[^\[\]\r\n]{1,48}\])\s*$/;
const FORTINET_PROMPT_REGEX = /[^\r\n]{1,48}\s[#$]\s*$/;

// Interactive password prompt (for auto-masking input & logs, never echoed in clear!)
export const PASSWORD_PROMPT_REGEX =
  /(?:^|\s)(?:new\s+|old\s+|confirm\s+|current\s+|login\s+)?(?:password|passphrase|secret|mot de passe)\s*[:>]\s*$/i;

// Strip VT100/ANSI escape sequences (CSI, OSC, simple ESC) while keeping incomplete tails across chunks
const ANSI_COMPLETE_RE = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;
const ANSI_INCOMPLETE_RE = /\x1b(?:\[[0-9;?]*[ -/]*|\][^\x07\x1b]*)?$/;

function nowTime(): string {
  const d = new Date();
  return d.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const DEFAULT_SERIAL_SETTINGS: SerialSettings = {
  baudRate: 9600,
  dataBits: 8,
  stopBits: 1,
  parity: 'none',
  flowControl: 'none',
  lineDelayMs: 60,
  stopOnError: true,
  waitForPrompt: true,
  promptTimeoutMs: 6000,
  confirmMode: 'auto_y',
  autoHandleMoreAndEnter: true,
  sendPreCommands: true,
  sendSaveCommand: true,
  echoTx: true,
};

export function useSerialConsole(vendor: Vendor, hostname: string) {
  const [settings, setSettings] = useState<SerialSettings>(DEFAULT_SERIAL_SETTINGS);
  const [mode, setMode] = useState<ConnectionMode>('disconnected');
  const [portLabel, setPortLabel] = useState<string>('');
  const [logs, setLogs] = useState<ConsoleLogEntry[]>([]);
  const [progress, setProgress] = useState<PushProgress>({
    state: 'idle',
    currentLine: 0,
    totalLines: 0,
    currentCommand: '',
    startedAt: null,
    errorCount: 0,
    lastError: null,
    pendingPrompt: null,
  });

  const [liveLine, setLiveLine] = useState<string>('');

  const logSeqRef = useRef(0);
  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  const keepReadingRef = useRef(false);

  // Full line + cursor column buffer (true VT100 overwrite so Huawei ---- More ---- \x1b[42D erases cleanly!)
  const rxBufferRef = useRef('');
  const cursorColRef = useRef(0);
  const ansiTailRef = useRef('');
  const lastHandledPromptRef = useRef('');
  const lastSeenPromptRef = useRef('');
  const awaitingPasswordRef = useRef(false);
  const pushPwdInputRef = useRef('');

  // Simulation state machine
  const simPromptRef = useRef<'user' | 'sys' | 'sub'>('user');
  const simHostnameRef = useRef(hostname);
  const simVendorRef = useRef(vendor);
  const simInConfigBlockRef = useRef(false);
  const simAwaitStepRef = useRef<'none' | 'save_yn' | 'save_file' | 'warn_yn'>('none');
  const simInputLineRef = useRef('');

  // Push queue synchronization refs
  const pushCancelRef = useRef(false);
  const pushPausedRef = useRef(false);
  const pushActiveRef = useRef(false);
  const errorDetectedRef = useRef<string | null>(null);
  const modeRef = useRef<ConnectionMode>('disconnected');
  const settingsRef = useRef<SerialSettings>(settings);

  // Resolvers woken up when router emits CLI prompt or when user clicks Y/N
  const promptReadyResolverRef = useRef<(() => void) | null>(null);
  const promptTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const promptTimeoutMsRef = useRef<number>(6000);
  const userConfirmResolverRef = useRef<((answer: string) => void) | null>(null);

  simHostnameRef.current = hostname || (vendor === 'huawei' ? 'Huawei' : 'FortiGate');
  simVendorRef.current = vendor;
  modeRef.current = mode;
  settingsRef.current = settings;

  const isWebSerialSupported = Boolean(getWebSerial());

  const appendLog = useCallback((type: ConsoleLineType, text: string) => {
    logSeqRef.current += 1;
    const entry: ConsoleLogEntry = {
      id: logSeqRef.current,
      timestamp: nowTime(),
      type,
      text,
    };
    setLogs((prev) => {
      const next = [...prev, entry];
      return next.length > 2500 ? next.slice(next.length - 2500) : next;
    });
  }, []);

  const clearLogs = useCallback(() => {
    setLogs([]);
  }, []);

  const getSimPrompt = useCallback(() => {
    const h = simHostnameRef.current;
    if (simVendorRef.current === 'huawei') {
      if (simPromptRef.current === 'user') return `<${h}>`;
      if (simPromptRef.current === 'sys') return `[${h}]`;
      return `[${h}-config]`;
    }
    if (simInConfigBlockRef.current) return `${h} (cfg) # `;
    return `${h} # `;
  }, []);

  const writeRawBytes = useCallback(async (text: string) => {
    if (modeRef.current === 'serial' && writerRef.current) {
      const encoder = new TextEncoder();
      await writerRef.current.write(encoder.encode(text));
    }
  }, []);

  const clearPromptTimer = useCallback(() => {
    if (promptTimerRef.current !== null) {
      clearTimeout(promptTimerRef.current);
      promptTimerRef.current = null;
    }
  }, []);

  const signalPromptReady = useCallback(() => {
    clearPromptTimer();
    if (promptReadyResolverRef.current) {
      const resolve = promptReadyResolverRef.current;
      promptReadyResolverRef.current = null;
      resolve();
    }
  }, [clearPromptTimer]);

  const armPromptTimer = useCallback((ms?: number) => {
    clearPromptTimer();
    const duration = ms ?? promptTimeoutMsRef.current;
    if (!promptReadyResolverRef.current) return;
    promptTimerRef.current = setTimeout(() => {
      promptTimerRef.current = null;
      if (promptReadyResolverRef.current) {
        const resolve = promptReadyResolverRef.current;
        promptReadyResolverRef.current = null;
        resolve();
      }
    }, duration);
  }, [clearPromptTimer]);

  const waitForConfirmChoice = useCallback(
    (promptText: string): Promise<string> => {
      return new Promise((resolve) => {
        userConfirmResolverRef.current = resolve;
        clearPromptTimer();
        setProgress((p) => ({
          ...p,
          state: 'awaiting_confirm',
          pendingPrompt: promptText,
        }));
        appendLog('warn', `Action requise : le routeur attend une validation → "${promptText}"`);
      });
    },
    [appendLog, clearPromptTimer]
  );

  const commitLine = useCallback(
    (rawLine: string) => {
      let clean = rawLine.trimEnd();
      // Safety net if a router leaves a leading ---- More ---- pager marker on the line
      if (/^\s*-+\s*more\s*-+\s*$/i.test(clean)) {
        lastHandledPromptRef.current = '';
        return;
      }
      clean = clean.replace(/^\s*-+\s*more\s*-+\s{4,}/i, '');
      lastHandledPromptRef.current = '';
      if (clean.length === 0) return;
      appendLog('rx', clean);
      for (const pat of CLI_ERROR_PATTERNS) {
        if (pat.test(clean)) {
          errorDetectedRef.current = clean;
          break;
        }
      }
    },
    [appendLog]
  );

  // Processes raw serial chunks with real VT100 cursor positioning (CSI D/C/G/K, CR, LF, BS) so Huawei ---- More ---- erases cleanly
  const processIncomingText = useCallback(
    async (chunk: string) => {
      let raw = ansiTailRef.current + chunk;
      ansiTailRef.current = '';
      const incMatch = raw.match(ANSI_INCOMPLETE_RE);
      if (incMatch && incMatch.index !== undefined) {
        ansiTailRef.current = incMatch[0];
        raw = raw.slice(0, incMatch.index);
      }

      const writeChar = (ch: string) => {
        const line = rxBufferRef.current;
        const col = cursorColRef.current;
        if (col < line.length) {
          rxBufferRef.current = line.slice(0, col) + ch + line.slice(col + 1);
        } else if (col > line.length) {
          rxBufferRef.current = line + ' '.repeat(col - line.length) + ch;
        } else {
          rxBufferRef.current = line + ch;
        }
        cursorColRef.current = col + 1;
      };

      // Walk chunk while interpreting ANSI/VT100 cursor/erase sequences
      ANSI_COMPLETE_RE.lastIndex = 0;
      let cursor = 0;
      const processPlainText = (segment: string) => {
        for (let i = 0; i < segment.length; i += 1) {
          const ch = segment[i];
          const code = ch.charCodeAt(0);
          if (ch === '\r') {
            cursorColRef.current = 0;
          } else if (ch === '\n') {
            commitLine(rxBufferRef.current);
            rxBufferRef.current = '';
            cursorColRef.current = 0;
          } else if (ch === '\x08') {
            cursorColRef.current = Math.max(0, cursorColRef.current - 1);
          } else if (ch === '\x7f') {
            if (cursorColRef.current > 0) {
              const col = cursorColRef.current;
              rxBufferRef.current =
                rxBufferRef.current.slice(0, col - 1) + rxBufferRef.current.slice(col);
              cursorColRef.current = col - 1;
            }
          } else if (code === 0x07) {
            // BEL: ignore
          } else if (ch === '\t') {
            const spaces = 4 - (cursorColRef.current % 4);
            for (let s = 0; s < spaces; s += 1) writeChar(' ');
          } else if (code >= 0x20) {
            writeChar(ch);
          }
        }
      };

      let match: RegExpExecArray | null;
      while ((match = ANSI_COMPLETE_RE.exec(raw)) !== null) {
        if (match.index > cursor) {
          processPlainText(raw.slice(cursor, match.index));
        }
        const seq = match[0];
        if (seq.startsWith('\x1b[')) {
          const final = seq[seq.length - 1];
          const param = seq.slice(2, -1);
          const n = parseInt(param, 10);
          const count = Number.isFinite(n) && n > 0 ? n : 1;

          if (final === 'D') {
            // Cursor Backward (Huawei sends \x1b[42D to erase ---- More ----!)
            cursorColRef.current = Math.max(0, cursorColRef.current - count);
          } else if (final === 'C') {
            // Cursor Forward
            cursorColRef.current += count;
          } else if (final === 'G') {
            // Cursor Horizontal Absolute (1-based)
            cursorColRef.current = Math.max(0, count - 1);
          } else if (final === 'K') {
            // Erase in Line
            const mode = param === '' ? 0 : parseInt(param, 10);
            if (mode === 2) {
              rxBufferRef.current = '';
              cursorColRef.current = 0;
            } else if (mode === 1) {
              const col = cursorColRef.current;
              rxBufferRef.current = ' '.repeat(Math.min(col, rxBufferRef.current.length)) + rxBufferRef.current.slice(col);
            } else {
              rxBufferRef.current = rxBufferRef.current.slice(0, cursorColRef.current);
            }
          }
        }
        cursor = match.index + seq.length;
      }
      if (cursor < raw.length) {
        processPlainText(raw.slice(cursor));
      }

      // Immediately update liveLine (trim only trailing spaces so live prompts keep trailing space like " # ")
      const displayLine = rxBufferRef.current.replace(/\s{6,}$/, '');
      setLiveLine(displayLine);

      const trimmedTail = rxBufferRef.current.trim();
      if (!trimmedTail) return;

      // 1. Pager ---- More ----
      if (settingsRef.current.autoHandleMoreAndEnter && MORE_PAGER_REGEX.test(trimmedTail)) {
        if (lastHandledPromptRef.current !== trimmedTail) {
          lastHandledPromptRef.current = trimmedTail;
          if (pushActiveRef.current) {
            appendLog('rx', trimmedTail);
            rxBufferRef.current = '';
            cursorColRef.current = 0;
            setLiveLine('');
            appendLog('sys', 'Pagination détectée → envoi automatique Espace.');
          }
          await writeRawBytes(' ');
        }
        return;
      }

      // 2. Filename / Press Enter prompt
      if (
        pushActiveRef.current &&
        settingsRef.current.autoHandleMoreAndEnter &&
        FILENAME_ENTER_REGEX.test(trimmedTail)
      ) {
        if (lastHandledPromptRef.current === trimmedTail) return;
        lastHandledPromptRef.current = trimmedTail;
        appendLog('rx', trimmedTail);
        rxBufferRef.current = '';
        cursorColRef.current = 0;
        setLiveLine('');
        appendLog('ok', 'Invite de fichier / Entrée détectée → envoi automatique [Entrée].');
        if (modeRef.current === 'simulation') {
          await sleep(80);
          if (modeRef.current !== 'simulation' || (pushActiveRef.current && pushCancelRef.current)) return;
          if (simAwaitStepRef.current === 'save_file') {
            simAwaitStepRef.current = 'none';
            appendLog('rx', 'Now saving the current configuration to the slot 0...');
            appendLog('rx', 'Save the configuration successfully.');
            lastHandledPromptRef.current = '';
            armPromptTimer();
            await processIncomingText(getSimPrompt());
          }
        } else {
          lastHandledPromptRef.current = '';
          armPromptTimer();
          await writeRawBytes('\r');
        }
        return;
      }

      // 3. Interactive [Y/N] confirmation prompt (Huawei VRP & FortiOS)
      if (CONFIRM_YN_REGEX.test(trimmedTail)) {
        if (pushActiveRef.current) {
          if (lastHandledPromptRef.current === trimmedTail) return;
          lastHandledPromptRef.current = trimmedTail;
          appendLog('rx', trimmedTail);
          rxBufferRef.current = '';
          cursorColRef.current = 0;
          setLiveLine('');

          let reply: string | null = null;
          if (settingsRef.current.confirmMode === 'auto_y') {
            reply = 'y';
            appendLog('ok', `Auto-confirmation [Y/N] → envoi automatique de "y".`);
          } else if (settingsRef.current.confirmMode === 'auto_n') {
            reply = 'n';
            appendLog('warn', `Auto-confirmation [Y/N] → envoi automatique de "n".`);
          } else {
            reply = await waitForConfirmChoice(trimmedTail);
          }

          if (reply !== null) {
            lastHandledPromptRef.current = '';
            const cleanReply = reply.trim();
            armPromptTimer();

            if (modeRef.current === 'simulation') {
              appendLog('tx', cleanReply || '↵ (Enter)');
              setTimeout(() => {
                if (modeRef.current !== 'simulation' || (pushActiveRef.current && pushCancelRef.current)) return;
                if (simAwaitStepRef.current === 'save_yn') {
                  if (cleanReply.toLowerCase() === 'y') {
                    simAwaitStepRef.current = 'save_file';
                    void processIncomingText('Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]: ');
                  } else {
                    simAwaitStepRef.current = 'none';
                    appendLog('rx', 'Info: Save canceled.');
                    void processIncomingText(getSimPrompt());
                  }
                } else if (simAwaitStepRef.current === 'warn_yn') {
                  simAwaitStepRef.current = 'none';
                  if (cleanReply.toLowerCase() === 'y') {
                    appendLog('rx', 'Info: Accepted.');
                  } else {
                    appendLog('rx', 'Info: Operation canceled by user.');
                  }
                  void processIncomingText(getSimPrompt());
                } else {
                  void processIncomingText(getSimPrompt());
                }
              }, 60);
            } else {
              appendLog('tx', cleanReply || '↵ (Enter)');
              await writeRawBytes(`${cleanReply}\r`);
            }
          }
          return;
        }

        // Manual interactive session: keep [Y/N]: visible LIVE on liveLine AND show quick-action banner
        setProgress((p) =>
          p.state === 'awaiting_confirm' && p.pendingPrompt === trimmedTail
            ? p
            : { ...p, state: 'awaiting_confirm', pendingPrompt: trimmedTail }
        );
        return;
      }

      // 3b. Interactive password prompt DURING push (e.g. Huawei "Please enter old password:")
      if (pushActiveRef.current && PASSWORD_PROMPT_REGEX.test(trimmedTail)) {
        if (lastHandledPromptRef.current === trimmedTail) return;
        lastHandledPromptRef.current = trimmedTail;
        appendLog('rx', trimmedTail);
        rxBufferRef.current = '';
        cursorColRef.current = 0;
        setLiveLine('');

        awaitingPasswordRef.current = true;
        pushPwdInputRef.current = '';
        const pwd = await waitForConfirmChoice(trimmedTail);
        awaitingPasswordRef.current = false;
        pushPwdInputRef.current = '';
        lastHandledPromptRef.current = '';
        armPromptTimer();

        appendLog('tx', pwd.length > 0 ? '••••••••' : '↵ (Enter)');
        if (modeRef.current === 'simulation') {
          setTimeout(() => {
            if (modeRef.current !== 'simulation' || (pushActiveRef.current && pushCancelRef.current)) return;
            void processIncomingText(getSimPrompt());
          }, 60);
        } else {
          await writeRawBytes(`${pwd}\r`);
        }
        return;
      }

      // 4. Normal CLI Prompt ready (Huawei <H> / [H] or FortiGate H #)
      const isPrompt =
        simVendorRef.current === 'huawei'
          ? HUAWEI_PROMPT_REGEX.test(trimmedTail)
          : FORTINET_PROMPT_REGEX.test(trimmedTail);

      if (isPrompt) {
        lastHandledPromptRef.current = '';
        lastSeenPromptRef.current = trimmedTail;
        if (pushActiveRef.current) {
          appendLog('rx', trimmedTail);
          rxBufferRef.current = '';
          cursorColRef.current = 0;
          setLiveLine('');
          signalPromptReady();
        } else {
          // Interactive PuTTY/MobaXterm mode: keep <Host> / [Host] right on liveLine!
          setProgress((p) =>
            p.state === 'awaiting_confirm' ? { ...p, state: 'idle', pendingPrompt: null } : p
          );
          signalPromptReady();
        }
      }
    },
    [appendLog, armPromptTimer, commitLine, getSimPrompt, signalPromptReady, waitForConfirmChoice, writeRawBytes]
  );

  const disconnect = useCallback(async () => {
    pushCancelRef.current = true;
    pushPausedRef.current = false;
    pushActiveRef.current = false;
    keepReadingRef.current = false;
    rxBufferRef.current = '';
    cursorColRef.current = 0;
    ansiTailRef.current = '';
    simInputLineRef.current = '';
    setLiveLine('');
    lastHandledPromptRef.current = '';

    if (userConfirmResolverRef.current) {
      userConfirmResolverRef.current('n');
      userConfirmResolverRef.current = null;
    }
    signalPromptReady();

    try {
      if (readerRef.current) {
        await readerRef.current.cancel();
        readerRef.current.releaseLock();
        readerRef.current = null;
      }
    } catch {
      // Ignore close race
    }
    try {
      if (writerRef.current) {
        writerRef.current.releaseLock();
        writerRef.current = null;
      }
    } catch {
      // Ignore
    }
    try {
      if (portRef.current) {
        await portRef.current.close();
        portRef.current = null;
      }
    } catch {
      // Ignore
    }

    setMode('disconnected');
    setPortLabel('');
    setProgress((p) => ({
      ...p,
      state:
        p.state === 'running' || p.state === 'paused' || p.state === 'awaiting_confirm'
          ? 'stopped'
          : p.state,
      pendingPrompt: null,
    }));
    appendLog('sys', 'Session console fermée.');
  }, [appendLog, signalPromptReady]);

  useEffect(() => {
    return () => {
      keepReadingRef.current = false;
      pushCancelRef.current = true;
      clearPromptTimer();
    };
  }, [clearPromptTimer]);

  const startReadLoop = useCallback(
    async (port: SerialPortLike) => {
      if (!port.readable) return;
      const decoder = new TextDecoder();
      keepReadingRef.current = true;
      const reader = port.readable.getReader();
      readerRef.current = reader;

      try {
        while (keepReadingRef.current) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value) continue;
          const chunk = decoder.decode(value, { stream: true });
          await processIncomingText(chunk);
        }
      } catch (err) {
        if (keepReadingRef.current) {
          const msg = err instanceof Error ? err.message : String(err);
          appendLog('err', `Lecture série interrompue : ${msg}`);
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // Ignore
        }
        readerRef.current = null;
      }
    },
    [appendLog, processIncomingText]
  );

  const connectSerial = useCallback(async () => {
    const serialApi = getWebSerial();
    if (!serialApi) {
      appendLog(
        'err',
        'Web Serial API non disponible sur ce navigateur. Utilise Google Chrome, Microsoft Edge ou Opera (HTTPS/localhost).'
      );
      return false;
    }

    try {
      const port = await serialApi.requestPort();
      await port.open({
        baudRate: settings.baudRate,
        dataBits: settings.dataBits,
        stopBits: settings.stopBits,
        parity: settings.parity,
        flowControl: settings.flowControl,
      });

      portRef.current = port;
      if (port.writable) {
        writerRef.current = port.writable.getWriter();
      }
      const info = port.getInfo?.();
      const label =
        info?.usbVendorId && info?.usbProductId
          ? `USB-Série ${info.usbVendorId.toString(16).toUpperCase()}:${info.usbProductId.toString(16).toUpperCase()} (${settings.baudRate} bps)`
          : `Port série (${settings.baudRate} bps)`;

      setPortLabel(label);
      setMode('serial');
      rxBufferRef.current = '';
      cursorColRef.current = 0;
      ansiTailRef.current = '';
      setLiveLine('');
      lastHandledPromptRef.current = '';
      appendLog('ok', `Connecté au câble console : ${label}`);
      appendLog(
        'sys',
        `Paramètres : ${settings.baudRate} / ${settings.dataBits}${settings.parity[0].toUpperCase()}${settings.stopBits} · Flux: ${settings.flowControl} · Prompt-sync: ${settings.waitForPrompt ? 'ON' : 'OFF'}`
      );
      void startReadLoop(port);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('no port selected')) {
        appendLog('warn', 'Sélection de port annulée par l’utilisateur.');
      } else if (
        msg.toLowerCase().includes('permissions policy') ||
        msg.toLowerCase().includes('disallowed')
      ) {
        appendLog(
          'err',
          'Accès série bloqué par le contexte d’intégration (iframe). Ouvre l’application dans un nouvel onglet HTTPS ou utilise le Mode Simulation pour tester.'
        );
      } else {
        appendLog('err', `Échec ouverture port série : ${msg}`);
      }
      return false;
    }
  }, [appendLog, settings, startReadLoop]);

  const connectSimulation = useCallback(() => {
    simPromptRef.current = 'user';
    simInConfigBlockRef.current = false;
    simAwaitStepRef.current = 'none';
    simInputLineRef.current = '';
    rxBufferRef.current = '';
    cursorColRef.current = 0;
    ansiTailRef.current = '';
    setLiveLine('');
    lastHandledPromptRef.current = '';
    setMode('simulation');
    setPortLabel(`Simulateur ${vendor === 'huawei' ? 'Huawei VRP' : 'FortiOS'} (${settings.baudRate} bps)`);
    appendLog('ok', `Session de simulation ${vendor === 'huawei' ? 'Huawei VRP' : 'Fortinet FortiOS'} active.`);
    if (vendor === 'huawei') {
      appendLog('rx', `Info: Huawei Versatile Routing Platform Software`);
      appendLog('rx', `Info: Simule un routeur ${hostname || 'AR6120'} (avec gestion réelle des prompts [Y/N]).`);
      void processIncomingText(getSimPrompt());
    } else {
      appendLog('rx', `FortiGate-Console ready (${hostname || 'FGT-60F'})`);
      void processIncomingText(getSimPrompt());
    }
  }, [appendLog, getSimPrompt, hostname, processIncomingText, settings.baudRate, vendor]);

  const simulateCommandResponse = useCallback(
    async (rawCmd: string) => {
      const cmd = rawCmd.trim();
      const v = simVendorRef.current;

      if (!cmd) {
        await processIncomingText(getSimPrompt());
        return;
      }

      if (v === 'huawei') {
        if (simAwaitStepRef.current === 'save_yn' || simAwaitStepRef.current === 'warn_yn') {
          if (cmd.toLowerCase() === 'y' || cmd.toLowerCase() === 'n') {
            if (simAwaitStepRef.current === 'save_yn') {
              if (cmd.toLowerCase() === 'y') {
                simAwaitStepRef.current = 'save_file';
                await processIncomingText('Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]: ');
              } else {
                simAwaitStepRef.current = 'none';
                appendLog('rx', 'Info: Save canceled.');
                await processIncomingText(getSimPrompt());
              }
            } else {
              simAwaitStepRef.current = 'none';
              appendLog('rx', cmd.toLowerCase() === 'y' ? 'Info: Accepted.' : 'Info: Canceled.');
              await processIncomingText(getSimPrompt());
            }
          } else {
            appendLog('rx', 'Error: Please choose [Y/N]!');
            await processIncomingText('Are you sure to continue?[Y/N]: ');
          }
          return;
        }
        if (simAwaitStepRef.current === 'save_file') {
          simAwaitStepRef.current = 'none';
          appendLog('rx', 'Save the configuration successfully.');
          await processIncomingText(getSimPrompt());
          return;
        }

        if (cmd === 'system-view') {
          simPromptRef.current = 'sys';
          appendLog('rx', 'Enter system view, return user view with Ctrl+Z.');
          await processIncomingText(getSimPrompt());
          return;
        }
        if (cmd === 'return') {
          simPromptRef.current = 'user';
          await processIncomingText(getSimPrompt());
          return;
        }
        if (cmd === 'quit') {
          simPromptRef.current = simPromptRef.current === 'sub' ? 'sys' : 'user';
          await processIncomingText(getSimPrompt());
          return;
        }
        if (cmd.startsWith('sysname ')) {
          const newHost = cmd.slice(8).trim();
          if (newHost) simHostnameRef.current = newHost;
          await processIncomingText(getSimPrompt());
          return;
        }
        if (
          cmd.startsWith('interface ') ||
          cmd.startsWith('ip pool ') ||
          cmd.startsWith('apn profile ') ||
          cmd.startsWith('aaa') ||
          cmd.startsWith('acl ') ||
          cmd.startsWith('ike ') ||
          cmd.startsWith('ipsec ') ||
          cmd.startsWith('ospf ') ||
          cmd.startsWith('nqa ') ||
          cmd.startsWith('traffic ') ||
          cmd.startsWith('wlan') ||
          cmd.startsWith('dialer-rule')
        ) {
          simPromptRef.current = 'sub';
          await processIncomingText(getSimPrompt());
          return;
        }
        // Simulate real Huawei interactive confirmation warning on local-user / password / save!
        if (cmd.startsWith('local-user ') && cmd.includes('password ')) {
          simAwaitStepRef.current = 'warn_yn';
          await processIncomingText(
            'Warning: The password policy recommends updating credentials regularly. Continue? [Y/N]: '
          );
          return;
        }
        if (cmd === 'save') {
          simAwaitStepRef.current = 'save_yn';
          appendLog('rx', 'The current configuration will be written to the device.');
          await processIncomingText('Are you sure to continue?[Y/N]: ');
          return;
        }
        if (cmd === 'screen-length 0 temporary') {
          appendLog('rx', 'Info: The configuration takes effect on the current user terminal interface only.');
          await processIncomingText(getSimPrompt());
          return;
        }
        if (cmd === 'display ip interface brief') {
          appendLog('rx', 'Interface                         IP Address/Mask      Physical   Protocol');
          appendLog('rx', 'Cellular0/0/0                     10.120.14.2/30       up         up');
          appendLog('rx', 'Tunnel0/0/1                       10.150.65.166/30     up         up');
          appendLog('rx', 'Vlanif1                           192.168.1.1/24       up         up');
          await processIncomingText(getSimPrompt());
          return;
        }
        await processIncomingText(getSimPrompt());
        return;
      }

      // Fortinet simulation
      if (cmd.startsWith('config ')) {
        simInConfigBlockRef.current = true;
        await processIncomingText(getSimPrompt());
        return;
      }
      if (cmd === 'end') {
        simInConfigBlockRef.current = false;
        await processIncomingText(getSimPrompt());
        return;
      }
      if (cmd.startsWith('set hostname ')) {
        simHostnameRef.current = cmd.slice(13).replace(/"/g, '').trim();
        await processIncomingText(getSimPrompt());
        return;
      }
      if (cmd === 'get system status') {
        appendLog('rx', 'Version: FortiGate-40F v7.4.3 (GA)');
        appendLog('rx', `Hostname: ${simHostnameRef.current}`);
        await processIncomingText(getSimPrompt());
        return;
      }
      await processIncomingText(getSimPrompt());
    },
    [appendLog, getSimPrompt, processIncomingText]
  );

  const sendRawLine = useCallback(
    async (line: string, appendNewline = true) => {
      if (modeRef.current === 'disconnected') {
        appendLog('warn', 'Aucune connexion console active. Connecte le câble ou active la simulation.');
        return false;
      }

      // If the push loop is currently waiting for a [Y/N] decision, route manual input directly to it!
      if (pushActiveRef.current && userConfirmResolverRef.current) {
        const resolve = userConfirmResolverRef.current;
        userConfirmResolverRef.current = null;
        pushPausedRef.current = false;
        setProgress((p) => ({
          ...p,
          state: 'running',
          pendingPrompt: null,
        }));
        resolve(line);
        return true;
      }

      const currentLive = rxBufferRef.current;
      const isPwd = PASSWORD_PROMPT_REGEX.test(currentLive.trim());

      // Commit the live prompt cleanly before sending so transcripts match PuTTY/MobaXterm
      if (!pushActiveRef.current && currentLive.trim().length > 0) {
        appendLog('rx', currentLive);
        rxBufferRef.current = '';
        cursorColRef.current = 0;
        setLiveLine('');
        if (progress.state === 'awaiting_confirm') {
          setProgress((p) => ({ ...p, state: 'idle', pendingPrompt: null }));
        }
      }

      if (settingsRef.current.echoTx) {
        if (isPwd) {
          appendLog('tx', line.length > 0 ? '••••••••' : '↵ (Enter)');
        } else {
          appendLog('tx', line || '↵ (Enter)');
        }
      }

      if (modeRef.current === 'simulation') {
        simInputLineRef.current = '';
        // Trigger asynchronously so simulation behaves identically to real Web Serial hardware
        setTimeout(() => {
          if (modeRef.current !== 'simulation') return;
          void simulateCommandResponse(line);
        }, 12);
        return true;
      }

      if (!writerRef.current) {
        appendLog('err', 'Canal d’écriture série indisponible.');
        return false;
      }

      // Single CR (\r) matches PuTTY/MobaXterm and prevents double-Enter on Huawei Password/Username prompts
      const payload = appendNewline ? `${line}\r` : line;
      await writeRawBytes(payload);
      return true;
    },
    [appendLog, progress.state, simulateCommandResponse, writeRawBytes]
  );

  // Direct PuTTY/MobaXterm key-by-key input (no TX › spam, router echoes live onto liveLine and hides passwords)
  const sendRawInput = useCallback(
    async (data: string) => {
      if (modeRef.current === 'disconnected') return;

      // If pushing and waiting for [Y/N] OR password (e.g. "Please enter old password:")
      if (pushActiveRef.current && userConfirmResolverRef.current) {
        if (awaitingPasswordRef.current) {
          for (let i = 0; i < data.length; i += 1) {
            const ch = data[i];
            if (ch === '\r' || ch === '\n') {
              const pwd = pushPwdInputRef.current;
              pushPwdInputRef.current = '';
              const resolve = userConfirmResolverRef.current;
              userConfirmResolverRef.current = null;
              pushPausedRef.current = false;
              setProgress((p) => ({ ...p, state: 'running', pendingPrompt: null }));
              resolve(pwd);
              return;
            }
            if (ch === '\x08' || ch === '\x7f') {
              pushPwdInputRef.current = pushPwdInputRef.current.slice(0, -1);
            } else if (ch.charCodeAt(0) >= 0x20) {
              pushPwdInputRef.current += ch;
            }
          }
          return;
        }
        if (data === '\r' || data === '\n') {
          const resolve = userConfirmResolverRef.current;
          userConfirmResolverRef.current = null;
          pushPausedRef.current = false;
          setProgress((p) => ({ ...p, state: 'running', pendingPrompt: null }));
          resolve('');
        } else if (/^[ynYN]$/.test(data)) {
          const resolve = userConfirmResolverRef.current;
          userConfirmResolverRef.current = null;
          pushPausedRef.current = false;
          setProgress((p) => ({ ...p, state: 'running', pendingPrompt: null }));
          resolve(data.toLowerCase());
        }
        return;
      }

      if (modeRef.current === 'simulation') {
        const isPwd = PASSWORD_PROMPT_REGEX.test(rxBufferRef.current.trim());
        for (let i = 0; i < data.length; i += 1) {
          const ch = data[i];
          if (ch === '\x03') {
            appendLog('rx', `${rxBufferRef.current}^C`);
            rxBufferRef.current = '';
            cursorColRef.current = 0;
            simInputLineRef.current = '';
            setLiveLine('');
            await processIncomingText(getSimPrompt());
          } else if (ch === '\x1a') {
            appendLog('rx', `${rxBufferRef.current}^Z`);
            rxBufferRef.current = '';
            cursorColRef.current = 0;
            simInputLineRef.current = '';
            setLiveLine('');
            if (simVendorRef.current === 'huawei') {
              simPromptRef.current = 'user';
              simAwaitStepRef.current = 'none';
            }
            await processIncomingText(getSimPrompt());
          } else if (ch === '\r' || ch === '\n') {
            const typed = simInputLineRef.current;
            simInputLineRef.current = '';
            appendLog('rx', rxBufferRef.current);
            rxBufferRef.current = '';
            cursorColRef.current = 0;
            setLiveLine('');
            setProgress((p) =>
              p.state === 'awaiting_confirm' ? { ...p, state: 'idle', pendingPrompt: null } : p
            );
            setTimeout(() => {
              if (modeRef.current !== 'simulation') return;
              void simulateCommandResponse(typed);
            }, 12);
          } else if (ch === '\x08' || ch === '\x7f') {
            if (simInputLineRef.current.length > 0) {
              simInputLineRef.current = simInputLineRef.current.slice(0, -1);
              if (!isPwd) {
                rxBufferRef.current = rxBufferRef.current.slice(0, -1);
                cursorColRef.current = rxBufferRef.current.length;
                setLiveLine(rxBufferRef.current);
              }
            }
          } else if (ch.charCodeAt(0) >= 0x20) {
            simInputLineRef.current += ch;
            if (!isPwd) {
              rxBufferRef.current += ch;
              cursorColRef.current = rxBufferRef.current.length;
              setLiveLine(rxBufferRef.current);
            }
          }
        }
        return;
      }

      if (!writerRef.current) return;
      if (data === '\r' || data === '\n') {
        setProgress((p) =>
          p.state === 'awaiting_confirm' ? { ...p, state: 'idle', pendingPrompt: null } : p
        );
      }
      await writeRawBytes(data);
    },
    [appendLog, getSimPrompt, processIncomingText, simulateCommandResponse, writeRawBytes]
  );

  const respondToPrompt = useCallback(
    async (answer: string) => {
      setProgress((p) => ({
        ...p,
        state: pushActiveRef.current ? 'running' : 'idle',
        pendingPrompt: null,
      }));
      if (userConfirmResolverRef.current) {
        const resolve = userConfirmResolverRef.current;
        userConfirmResolverRef.current = null;
        if (pushActiveRef.current) {
          pushPausedRef.current = false;
          resolve(answer);
          return;
        }
      }
      // If called during manual session (not during push)
      await sendRawLine(answer, true);
    },
    [sendRawLine]
  );

  const sendControlByte = useCallback(
    async (byte: number, label: string) => {
      if (modeRef.current === 'disconnected') return;
      if (modeRef.current === 'simulation') {
        appendLog('rx', `${rxBufferRef.current}${label}`);
        rxBufferRef.current = '';
        cursorColRef.current = 0;
        simInputLineRef.current = '';
        setLiveLine('');
        if (byte === 0x1a && simVendorRef.current === 'huawei') {
          simPromptRef.current = 'user';
          simAwaitStepRef.current = 'none';
        }
        await processIncomingText(getSimPrompt());
        return;
      }
      if (!writerRef.current) return;
      await writerRef.current.write(new Uint8Array([byte]));
    },
    [appendLog, getSimPrompt, processIncomingText]
  );

  const waitForPromptReady = useCallback(
    (timeoutMs: number): Promise<boolean> => {
      promptTimeoutMsRef.current = timeoutMs;
      return new Promise((resolve) => {
        let done = false;
        let timedOut = false;

        clearPromptTimer();
        promptTimerRef.current = setTimeout(() => {
          if (done) return;
          timedOut = true;
          done = true;
          promptTimerRef.current = null;
          promptReadyResolverRef.current = null;
          resolve(false);
        }, timeoutMs);

        promptReadyResolverRef.current = () => {
          if (done || timedOut) return;
          done = true;
          clearPromptTimer();
          promptReadyResolverRef.current = null;
          resolve(true);
        };
      });
    },
    [clearPromptTimer]
  );

  const pushConfigScript = useCallback(
    async (scriptText: string) => {
      if (modeRef.current === 'disconnected') {
        appendLog('warn', 'Connecte d’abord un port série ou active le mode simulation.');
        return;
      }

      const rawLines = scriptText
        .split(/\r?\n/)
        .map((l) => l.replace(/\t/g, '  ').trimEnd())
        .filter((l) => {
          const trimmed = l.trim();
          return trimmed.length > 0 && !trimmed.startsWith('#');
        });

      const queue: string[] = [];
      if (vendor === 'huawei') {
        const activePrompt = rxBufferRef.current.trim() || lastSeenPromptRef.current;
        const inSysOrSubView = /^\[.+\]$/.test(activePrompt);
        const firstRaw = rawLines[0]?.trim().toLowerCase() ?? '';
        const needsUserViewFirst =
          settingsRef.current.sendPreCommands ||
          firstRaw === 'system-view' ||
          firstRaw.startsWith('clock timezone');
        // Ensure we start in User View (<Host>) so screen-length, clock timezone, and system-view all succeed!
        if (inSysOrSubView && needsUserViewFirst) {
          queue.push('return');
        }
      }
      if (settingsRef.current.sendPreCommands && vendor === 'huawei') {
        queue.push('screen-length 0 temporary');
      }
      queue.push(...rawLines);
      if (settingsRef.current.sendSaveCommand && vendor === 'huawei') {
        const last = queue[queue.length - 1]?.trim().toLowerCase();
        if (last !== 'save') {
          queue.push('return');
          queue.push('save');
        }
        // NOTE: We intentionally DO NOT append blind 'y' here anymore!
        // The stream parser watches for [Y/N]: and file name prompts and answers at the exact right moment.
      }

      if (queue.length === 0) {
        appendLog('warn', 'Aucune commande exploitable à envoyer.');
        return;
      }

      pushCancelRef.current = false;
      pushPausedRef.current = false;
      pushActiveRef.current = true;
      errorDetectedRef.current = null;
      lastHandledPromptRef.current = '';

      setProgress({
        state: 'running',
        currentLine: 0,
        totalLines: queue.length,
        currentCommand: queue[0],
        startedAt: Date.now(),
        errorCount: 0,
        lastError: null,
        pendingPrompt: null,
      });

      const confirmLabel =
        settingsRef.current.confirmMode === 'auto_y'
          ? 'Auto-Y'
          : settingsRef.current.confirmMode === 'auto_n'
          ? 'Auto-N'
          : 'Demander';
      appendLog(
        'sys',
        `Début du push intelligent : ${queue.length} cmd · Prompt-sync ${settingsRef.current.waitForPrompt ? 'ON' : 'OFF'} · Confirmation [Y/N]: ${confirmLabel}.`
      );

      let errCount = 0;

      for (let i = 0; i < queue.length; i++) {
        if (pushCancelRef.current) {
          pushActiveRef.current = false;
          setProgress((p) => ({ ...p, state: 'stopped', pendingPrompt: null }));
          appendLog('warn', `Push interrompu à la ligne ${i}/${queue.length}.`);
          return;
        }

        while (pushPausedRef.current) {
          await sleep(120);
          if (pushCancelRef.current) {
            pushActiveRef.current = false;
            setProgress((p) => ({ ...p, state: 'stopped', pendingPrompt: null }));
            appendLog('warn', `Push interrompu à la ligne ${i}/${queue.length}.`);
            return;
          }
        }

        const cmd = queue[i];
        errorDetectedRef.current = null;

        setProgress((p) => ({
          ...p,
          state: 'running',
          currentLine: i + 1,
          currentCommand: cmd,
          pendingPrompt: null,
        }));

        if (settingsRef.current.waitForPrompt) {
          const isSaveCmd = cmd.trim().toLowerCase() === 'save';
          const cmdTimeout = isSaveCmd
            ? Math.max(settingsRef.current.promptTimeoutMs || 6000, 30000)
            : settingsRef.current.promptTimeoutMs || 6000;
          const waitPromise = waitForPromptReady(cmdTimeout);
          await sendRawLine(cmd, true);
          const gotPrompt = await waitPromise;
          if (!gotPrompt && modeRef.current === 'serial') {
            appendLog(
              'warn',
              `Timeout prompt (${cmdTimeout} ms) après "${cmd}" — passage à la ligne suivante.`
            );
          }
          if (settingsRef.current.lineDelayMs > 0) {
            await sleep(modeRef.current === 'simulation' ? 35 : settingsRef.current.lineDelayMs);
          }
        } else {
          await sendRawLine(cmd, true);
          const delay = Math.max(20, settingsRef.current.lineDelayMs + (cmd === 'save' ? 220 : 0));
          await sleep(modeRef.current === 'simulation' ? Math.min(delay, 60) : delay);
        }

        if (errorDetectedRef.current) {
          errCount += 1;
          const errMsg = errorDetectedRef.current;
          setProgress((p) => ({
            ...p,
            errorCount: errCount,
            lastError: errMsg,
          }));
          if (settingsRef.current.stopOnError) {
            pushPausedRef.current = true;
            setProgress((p) => ({ ...p, state: 'paused' }));
            appendLog('err', `Pause auto sur erreur CLI (ligne ${i + 1}) : ${errMsg}`);
          }
        }
      }

      pushActiveRef.current = false;
      setProgress((p) => ({
        ...p,
        state: 'completed',
        currentLine: queue.length,
        currentCommand: '',
        pendingPrompt: null,
      }));
      appendLog(
        errCount > 0 ? 'warn' : 'ok',
        errCount > 0
          ? `Push terminé avec ${errCount} erreur(s) détectée(s). Vérifie le journal ci-dessus.`
          : `Push terminé avec succès (${queue.length} commandes synchronisées).`
      );
    },
    [appendLog, sendRawLine, vendor, waitForPromptReady]
  );

  const pausePush = useCallback(() => {
    if (pushActiveRef.current && userConfirmResolverRef.current) {
      appendLog('sys', 'Push déjà en attente de ta réponse [Y/N] pour reprendre.');
      return;
    }
    if (pushPausedRef.current) return;
    pushPausedRef.current = true;
    setProgress((p) => (p.state === 'running' ? { ...p, state: 'paused' } : p));
    appendLog('warn', 'Push mis en pause.');
  }, [appendLog]);

  const resumePush = useCallback(() => {
    pushPausedRef.current = false;
    setProgress((p) => (p.state === 'paused' ? { ...p, state: 'running' } : p));
    appendLog('sys', 'Reprise du push...');
  }, [appendLog]);

  const stopPush = useCallback(() => {
    pushCancelRef.current = true;
    pushPausedRef.current = false;
    awaitingPasswordRef.current = false;
    pushPwdInputRef.current = '';
    if (userConfirmResolverRef.current) {
      userConfirmResolverRef.current('n');
      userConfirmResolverRef.current = null;
    }
    signalPromptReady();
  }, [signalPromptReady]);

  const isPasswordPrompt =
    PASSWORD_PROMPT_REGEX.test(liveLine.trim()) ||
    (progress.state === 'awaiting_confirm' &&
      Boolean(progress.pendingPrompt) &&
      PASSWORD_PROMPT_REGEX.test(progress.pendingPrompt || ''));

  return {
    settings,
    setSettings,
    mode,
    portLabel,
    logs,
    liveLine,
    isPasswordPrompt,
    progress,
    isWebSerialSupported,
    connectSerial,
    connectSimulation,
    disconnect,
    sendRawLine,
    sendRawInput,
    sendControlByte,
    pushConfigScript,
    respondToPrompt,
    pausePush,
    resumePush,
    stopPush,
    clearLogs,
  };
}
