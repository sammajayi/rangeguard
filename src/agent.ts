import 'dotenv/config';
import { readFileSync, writeFileSync, appendFileSync } from 'fs';
import { join } from 'path';
import { ethers } from 'ethers';
import { signTransaction } from './ledger.js';

function safeStringify(obj: unknown): string {
  if (obj instanceof Error) return obj.message;
  if (obj === null) return 'null';
  if (obj === undefined) return 'undefined';
  if (typeof obj !== 'object') return String(obj);
  const o = obj as Record<string, unknown>;
  const tag = o._tag ?? '';
  const code = o.errorCode ?? (o as any).originalError?.errorCode ?? '';
  const msg = o.message ?? '';
  if (tag || code) return `${tag}${code ? ` (code: ${code})` : ''}${msg ? `: ${msg}` : ''}`;
  const seen = new WeakSet();
  try {
    return JSON.stringify(obj, (_, value) => {
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
      }
      return value;
    });
  } catch {
    return `[${tag || 'UnknownError'}]`;
  }
}

const STATE_PATH = process.env.STATE_PATH || join(import.meta.dirname, '..', 'state.json');
const LOGS_PATH = process.env.LOGS_PATH || join(import.meta.dirname, '..', 'logs.jsonl');
const POLL_INTERVAL = Number(process.env.POLL_INTERVAL) || 10_000;
const RPC_URL = process.env.RPC_URL;
const SHOULD_BROADCAST = process.env.BROADCAST === 'true';
const MAX_RETRIES = Number(process.env.MAX_RETRIES) || 3;
const BACKOFF_BASE_MS = Number(process.env.BACKOFF_BASE_MS) || 15_000;
const AUTO_TRIGGER = process.env.AUTO_TRIGGER === 'true';
const AUTO_TRIGGER_DELAY_MS = Number(process.env.AUTO_TRIGGER_DELAY_MS) || 5_000;

export function emitLog(step: string, message: string): void {
  const entry = JSON.stringify({ ts: Date.now(), step, message }) + '\n';
  appendFileSync(LOGS_PATH, entry);
}

function readState(): Record<string, unknown> {
  return JSON.parse(readFileSync(STATE_PATH, 'utf-8'));
}

function writeState(state: Record<string, unknown>): void {
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

async function broadcastTx(signedHex: string): Promise<string | null> {
  if (!SHOULD_BROADCAST) {
    // emitLog('AGENT', 'BROADCAST disabled — set BROADCAST=true to publish to Ethereum Sepolia');
    return null;
  }
  try {
    const provider = new ethers.JsonRpcProvider(RPC_URL);
    const txHash = await provider.broadcastTransaction(signedHex);
    emitLog('AGENT', `Transaction broadcast: ${txHash.hash}`);
    return txHash.hash;
  } catch (err) {
    emitLog('AGENT', `Broadcast failed: ${safeStringify(err)}`);
    return null;
  }
}

let _retryCount = 0;
let _busy = false;

async function tick(): Promise<void> {
  if (_busy) return;
  try {
    const state = readState();
    if (state.roundEnded !== true) return;

    _busy = true;
    const winner = state.winner as string;
    const amount = state.amount as string;

    emitLog('AGENT', 'Round ended — starting payout sequence');
    emitLog('AGENT', `Recipient: ${winner}, Amount: ${amount} ETH`);

    const signedHex = await signTransaction(winner, amount);

    emitLog('AGENT', `Signed transaction hex: ${signedHex}`);

    const txHash = await broadcastTx(signedHex);
    if (txHash) {
      emitLog('AGENT', `Explorer: https://sepolia.etherscan.io/tx/${txHash}`);
    }

    _retryCount = 0;
    writeState({ roundEnded: false, winner: '', amount: '' });
    emitLog('AGENT', 'Payout complete — state reset');

    if (AUTO_TRIGGER) {
      emitLog('AGENT', `Auto-triggering next round in ${AUTO_TRIGGER_DELAY_MS / 1000}s…`);
      await new Promise((r) => setTimeout(r, AUTO_TRIGGER_DELAY_MS));
      writeState({ roundEnded: true, winner, amount });
      emitLog('AGENT', 'Auto-triggered next round');
    }
  } catch (err) {
    _retryCount++;
    const backoffMs = Math.min(BACKOFF_BASE_MS * _retryCount, 60_000);
    emitLog('AGENT', `Error (attempt ${_retryCount}/${MAX_RETRIES}): ${safeStringify(err)}`);

    if (_retryCount >= MAX_RETRIES) {
      emitLog('AGENT', `Max retries reached — giving up. Resetting state.`);
      _retryCount = 0;
      writeState({ roundEnded: false, winner: '', amount: '' });
    } else {
      emitLog('AGENT', `Retrying in ${backoffMs / 1000}s…`);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  } finally {
    _busy = false;
  }
}

function main(): void {
  emitLog('AGENT', 'RangeGuard agent started — polling state.json every 10s');
  tick();
  setInterval(tick, POLL_INTERVAL);
}

main();
