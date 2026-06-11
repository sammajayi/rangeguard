'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Wallet03Icon,
  WalletDone01Icon as ShieldDoneIcon,
  AlertCircleIcon,
  MoneySend01Icon as Send01Icon,
  Loading02Icon,
  FlowConnectionIcon as Dataflow03Icon,
  ConnectIcon as Connection01Icon,
  LockIcon,
  CodeIcon,
  SignatureIcon,
  Time01Icon as TimeIcon,
  MonitorDotIcon as Monitor01Icon,
  ExternalLinkIcon as SquareArrowExternal02Icon,
} from '@hugeicons/core-free-icons';

type LogEntry = {
  ts: number;
  step: string;
  message: string;
};

type StateData = {
  roundEnded: boolean;
  winner: string;
  amount: string;
};

const DMK_STEPS = [
  { id: 'DMK:INIT', label: 'INIT', icon: Dataflow03Icon },
  { id: 'DMK:SESSION', label: 'SESSION', icon: Connection01Icon },
  { id: 'DMK:DEVICE_STATE', label: 'DEVICE_STATE', icon: LockIcon },
  { id: 'DMK:APP_OPEN', label: 'APP_OPEN', icon: CodeIcon },
  { id: 'DMK:SIGN', label: 'SIGN', icon: SignatureIcon },
];

function stepStatus(step: string, logs: LogEntry[]) {
  for (const log of logs) {
    if (log.step === step && step.startsWith('DMK:')) {
      return 'complete';
    }
  }
  return 'pending';
}

function isAnyStepActive(logs: LogEntry[]) {
  return logs.some(
    (l) => l.step.startsWith('DMK:') && l.step !== 'DMK:INIT',
  );
}

function formatTs(ts: number) {
  return new Date(ts).toLocaleTimeString('en-US', { hour12: false });
}

function SpeculosFrame() {
  const speculosVncUrl = process.env.NEXT_PUBLIC_SPECULOS_VNC_URL || 'http://localhost:41000';
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex items-center gap-2 mb-3 text-zinc-400 text-xs">
          <HugeiconsIcon icon={Monitor01Icon} size={16} />
          <span>Live device screen — transaction appears here for confirmation</span>
        </div>
      <div className="mx-auto max-w-[320px] rounded-2xl border-2 border-zinc-700 bg-black p-2 shadow-2xl">
        <iframe
          src={speculosVncUrl}
          className="h-[280px] w-full rounded-xl bg-zinc-900"
          title="Speculos Device Screen"
        />
      </div>
      <p className="mt-2 text-[11px] text-zinc-600 text-center">
        Connect VNC viewer to {speculosVncUrl.replace(/^https?:\/\//, '')} if iframe is blocked by browser
      </p>
    </div>
  );
}

export default function Page() {
  const [state, setState] = useState<StateData | null>(null);
  const [connected, setConnected] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [winnerInput, setWinnerInput] = useState(
    '0x6136C315631F8BF6c0DdC2C948e4908a63B26F55',
  );
  const [amountInput, setAmountInput] = useState('0.01');
  const logEndRef = useRef<HTMLDivElement>(null);

  // ── Poll state ──
  useEffect(() => {
    const fn = async () => {
      try {
        const res = await fetch('/api/state');
        const data: StateData = await res.json();
        setState(data);
        if (data.roundEnded) setPayoutBusy(true);
      } catch {
        // backend not ready
      }
    };
    fn();
    const id = setInterval(fn, 3000);
    return () => clearInterval(id);
  }, []);

  // ── SSE logs ──
  useEffect(() => {
    const evt = new EventSource('/api/logs');
    evt.onmessage = (e) => {
      try {
        const entry: LogEntry = JSON.parse(e.data);
        setLogs((prev) => [...prev, entry]);
      } catch {
  
        
      }
    };
    return () => evt.close();
  }, []);

  // ── Auto-scroll ──
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

 
  const speculosApiUrl = process.env.NEXT_PUBLIC_SPECULOS_API_URL || 'http://localhost:5000';
  useEffect(() => {
    const check = async () => {
      try {
        const res = await fetch(`${speculosApiUrl}/`, {
          mode: 'no-cors',
        });
        setConnected(true);
      } catch {
        setConnected(false);
      }
    };
    check();
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, []);

  // ── Reset payout busy when round ends ──
  useEffect(() => {
    if (state && !state.roundEnded) setPayoutBusy(false);
  }, [state]);

  const triggerPayout = useCallback(async () => {
    setPayoutBusy(true);
    try {
      await fetch('/api/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ winner: winnerInput, amount: amountInput }),
      });
    } catch {
      // handled by agent logs
    }
  }, [winnerInput, amountInput]);

  const stepLogs = logs.filter((l) => l.step.startsWith('DMK:'));
  const lastSignLog = [...logs].reverse().find((l) => l.step === 'AGENT' && l.message.includes('Signed transaction'));

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-6">

      {/* ── Header ── */}
      <header className="flex items-center justify-between border-b border-zinc-800 pb-4">
        <div className="flex items-center gap-3">
          <HugeiconsIcon icon={ShieldDoneIcon} size={28} className="text-emerald-400" />
          <h1 className="text-lg font-semibold tracking-tight">RangeGuard</h1>
          <span className="text-[11px] text-zinc-600">/hardware-enforced-treasury-payout-agent</span>
        </div>
      </header>

      {/* ── 1. Status Bar ── */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 flex items-center gap-3">
          {state?.roundEnded ? (
            <HugeiconsIcon icon={AlertCircleIcon} size={20} className="text-amber-400 animate-pulse" />
          ) : (
            <HugeiconsIcon icon={Wallet03Icon} size={20} className="text-emerald-400" />
          )}
          <div>
            <div className="text-[11px] text-zinc-500 uppercase tracking-wider">Round</div>
            <div className="text-sm font-medium">
              {state?.roundEnded ? 'Payout Pending' : 'Round Active'}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 flex items-center gap-3">
          <HugeiconsIcon
            icon={connected ? ShieldDoneIcon : AlertCircleIcon}
            size={14}
            className={connected ? 'text-emerald-400' : 'text-red-500'}
          />
          <div>
            <div className="text-[11px] text-zinc-500 uppercase tracking-wider">
              Speculos
            </div>
            <div className="text-sm font-medium">
              {connected ? 'Connected' : 'Disconnected'}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 flex items-center gap-3">
          <HugeiconsIcon icon={Send01Icon} size={20} className="text-zinc-400" />
          <div>
            <div className="text-[11px] text-zinc-500 uppercase tracking-wider">Payout</div>
            <div className="text-sm font-medium truncate">
              {state?.roundEnded
                ? `${state.amount} ETH → ${state.winner.slice(0, 10)}…`
                : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* ── 2. Trigger Panel ── */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
        <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">
          Trigger Payout
        </h2>
        <div className="flex flex-col sm:flex-row gap-3 items-end">
          <div className="flex-1 w-full">
            <label className="text-[11px] text-zinc-500 mb-1 block">Winner Address</label>
            <input
              value={winnerInput}
              onChange={(e) => setWinnerInput(e.target.value)}
              placeholder="0x…"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/60 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition font-mono"
            />
          </div>
          <div className="w-full sm:w-32">
            <label className="text-[11px] text-zinc-500 mb-1 block">Amount (ETH)</label>
            <input
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0.01"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800/60 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition"
            />
          </div>
          <button
            onClick={triggerPayout}
            disabled={payoutBusy}
            className="flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-medium text-black hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed transition w-full sm:w-auto justify-center"
          >
            {payoutBusy ? (
              <>
                <HugeiconsIcon icon={Loading02Icon} size={16} className="animate-spin" />
                Processing…
              </>
            ) : (
              <>
                <HugeiconsIcon icon={Send01Icon} size={16} />
                Trigger Payout
              </>
            )}
          </button>
        </div>
      </section>

      {/* ── 3. DMK Step Pipeline + Logs ── */}
      <section className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Pipeline */}
        <div className="lg:col-span-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
          <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">
            DMK Pipeline
          </h2>
          <div className="space-y-2">
            {DMK_STEPS.map((step, i) => {
              const status = stepStatus(step.id, stepLogs);
              const isActive = status === 'complete' && i > 0 && stepLogs.filter((l) => l.step === step.id).length === 0;
              // Highlight the current step: the first incomplete after the last complete
              const lastCompleteIdx = DMK_STEPS.reduce((acc, s, idx) => {
                return stepStatus(s.id, stepLogs) === 'complete' ? idx : acc;
              }, -1);
              const isCurrent = i === lastCompleteIdx + 1 && isAnyStepActive(logs);
              const Icon = step.icon;

              return (
                <div
                  key={step.id}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 transition ${
                    status === 'complete'
                      ? 'bg-emerald-900/20 text-emerald-300'
                      : isCurrent
                        ? 'bg-amber-900/20 text-amber-300 animate-pulse'
                        : 'bg-zinc-800/30 text-zinc-600'
                  }`}
                >
                  <HugeiconsIcon icon={Icon} size={18} />
                  <span className="text-xs font-medium tracking-wide">{step.label}</span>
                  {status === 'complete' && (
                    <span className="ml-auto text-emerald-400 text-[10px]">✓</span>
                  )}
                  {isCurrent && (
                    <span className="ml-auto text-amber-400 text-[10px]">◆</span>
                  )}
                </div>
              );
            })}
          </div>

          {lastSignLog && (
            <div className="mt-3 rounded-lg border border-zinc-700/50 bg-zinc-800/30 p-2.5 text-xs">
              <div className="text-zinc-500 mb-1">Signed tx hash</div>
              <a
                href={`https://sepolia.etherscan.io/tx/${lastSignLog.message.split(': ')[1]}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-400 hover:text-emerald-300 break-all flex items-center gap-1"
              >
                {lastSignLog.message.split(': ')[1] || lastSignLog.message}
                <HugeiconsIcon icon={SquareArrowExternal02Icon} size={12} />
              </a>
            </div>
          )}
        </div>

        {/* Log feed */}
        <div className="lg:col-span-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 max-h-[420px] overflow-y-auto">
          <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3 flex items-center gap-2">
            <HugeiconsIcon icon={TimeIcon} size={14} />
            Live Log Feed
          </h2>
          <div className="space-y-1.5">
            {logs.length === 0 && (
              <p className="text-xs text-zinc-600 italic">Waiting for logs…</p>
            )}
            {logs.map((entry, i) => (
              <div
                key={i}
                className={`flex items-start gap-2 rounded px-2 py-1 text-xs leading-relaxed ${
                  entry.message.includes('Error')
                    ? 'bg-red-900/15 text-red-300'
                    : entry.step.startsWith('DMK:')
                      ? entry.step === 'DMK:SIGN'
                        ? 'bg-emerald-900/10 text-emerald-200'
                        : 'bg-zinc-800/30 text-zinc-200'
                      : 'text-zinc-400'
                }`}
              >
                <span className="text-zinc-600 shrink-0 w-14">{formatTs(entry.ts)}</span>
                <span className="text-zinc-500 shrink-0 w-20 truncate">{entry.step}</span>
                <span className="break-words">{entry.message}</span>
              </div>
            ))}
            <div ref={logEndRef} />
          </div>
        </div>
      </section>

      {/* ── 4. Speculos Device Screen ── */}
      <SpeculosFrame />
    </main>
  );
}
