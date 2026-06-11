import {
  DeviceManagementKitBuilder,
  DeviceActionStatus,
  DeviceStatus,
} from '@ledgerhq/device-management-kit';
import { speculosTransportFactory } from '@ledgerhq/device-transport-kit-speculos';
import { SignerEthBuilder } from '@ledgerhq/device-signer-kit-ethereum';
import { firstValueFrom, filter, take, tap, timeout, type Observable } from 'rxjs';
import { ethers } from 'ethers';
import { emitLog } from './agent.js';
import { pressBoth, pressRight } from './speculos.js';

const SEPOLIA_CHAIN_ID = Number(process.env.CHAIN_ID) || 11155111;

const BUTTON_DELAY_MS = Number(process.env.BUTTON_DELAY_MS) || 600;
const SCROLL_PAGES = Number(process.env.SCROLL_PAGES) || 6;
const SIGNING_TIMEOUT_MS = 60_000;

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

let _dmk: ReturnType<DeviceManagementKitBuilder['build']> | null = null;

function buildDmk() {
  const endpoint = process.env.SPECULOS_API_URL || 'http://localhost:5000';
  emitLog('DMK:INIT', `Initialising DeviceManagementKit — endpoint ${endpoint}`);
  return new DeviceManagementKitBuilder()
    .addTransport(speculosTransportFactory(endpoint))
    .build();
}

function getDmk() {
  if (!_dmk) {
    _dmk = buildDmk();
  }
  return _dmk;
}

function resetDmk() {
  if (_dmk) {
    try {
      emitLog('DMK:RESET', 'Closing DMK and cleaning up…');
      _dmk.close();
    } catch (e) {
      emitLog('DMK:RESET', `Close error: ${safeStringify(e)}`);
    }
    _dmk = null;
  }
  _sessionId = null;
  _sessionPromise = null;
}

const DISCOVERY_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 10_000;

async function getSessionId(): Promise<string> {
  let dmk: ReturnType<typeof getDmk>;
  try {
    dmk = getDmk();
  } catch (e) {
    emitLog('DMK:ERROR', `Failed to initialise DMK: ${safeStringify(e)}`);
    throw e;
  }

  try {
    emitLog('DMK:DISCOVERY', 'Discovering Speculos device…');
    const device = await Promise.race([
      firstValueFrom(
        dmk.startDiscovering({ transport: 'SPECULOS_HTTP_TRANSPORT' }),
      ),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Discovery timeout after 10s')), DISCOVERY_TIMEOUT_MS),
      ),
    ]);
    emitLog('DMK:DISCOVERY', `Discovered device: ${device.id}`);

    emitLog('DMK:CONNECT', 'Connecting to device…');
    const sessionId = await Promise.race([
      dmk.connect({ device }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Connect timeout after 10s')), CONNECT_TIMEOUT_MS),
      ),
    ]);
    emitLog('DMK:CONNECT', `Session started: ${sessionId}`);

    // Step 3 — Device State: verify device is ready before proceeding
    emitLog('DMK:DEVICE_STATE', 'Checking device state…');
    const state = await firstValueFrom(dmk.getDeviceSessionState({ sessionId }).pipe(take(1)));
    if (state.deviceStatus === DeviceStatus.LOCKED) {
      throw new Error('Device is locked — user must enter PIN');
    }
    if (state.deviceStatus === DeviceStatus.BUSY) {
      throw new Error('Device is busy — try again');
    }
    if (state.deviceStatus === DeviceStatus.NOT_CONNECTED) {
      throw new Error('Device disconnected');
    }
    emitLog('DMK:DEVICE_STATE', `Device ready (status: ${state.deviceStatus})`);

    return sessionId;
  } catch (e) {
    emitLog('DMK:ERROR', `Session setup failed — resetting DMK: ${safeStringify(e)}`);
    resetDmk();
    throw e;
  }
}

let _sessionId: string | null = null;
let _sessionPromise: Promise<string> | null = null;

async function getOrCreateSession(): Promise<string> {
  if (_sessionId) {
    emitLog('DMK:SESSION', 'Reusing existing session');
    return _sessionId;
  }
  if (_sessionPromise) {
    emitLog('DMK:SESSION', 'Waiting for concurrent session connect…');
    return _sessionPromise;
  }
  _sessionPromise = getSessionId().then(
    (id) => {
      _sessionId = id;
      _sessionPromise = null;
      return id;
    },
    (err) => {
      _sessionPromise = null;
      throw err;
    },
  );
  return _sessionPromise;
}

function isDeviceRejection(error: unknown): boolean {
  const tag = (error as any)?._tag ?? '';
  const code =
    (error as any)?.errorCode ??
    (error as any)?.originalError?.errorCode ??
    '';
  return (
    tag === 'RefusedByUserDAError' ||
    code === '5501' ||
    code === '6985' ||
    code === '6982'
  );
}

function classifyDeviceError(error: unknown): string {
  const tag = (error as any)?._tag ?? '';
  const errorCode = (error as any)?.errorCode ?? '';

  if (errorCode === '5515') return 'Device locked. Enter your PIN.';
  if (errorCode === '6807') return 'App not installed. Install it via Ledger Wallet.';
  if (errorCode === '6a80') return 'Blind signing not enabled. Enable it in the app settings on device.';
  if (errorCode === '6e00') return 'Wrong app open. The correct app will open automatically.';
  if (tag === 'DeviceDisconnectedWhileSendingError') return 'Device disconnected. Reconnect and retry.';
  if (tag === 'SendApduTimeoutError') return 'Communication timed out. Check your connection.';
  if (tag === 'NoAccessibleDeviceError') return 'No device found or access denied.';
  return (error as Error)?.message ?? 'Unexpected error.';
}

async function signWithButtons<T>(
  signerCall: () => { observable: Observable<any>; cancel: () => void },
): Promise<T> {
  return new Promise((resolve, reject) => {
    let callResult: { observable: Observable<any>; cancel: () => void };
    try {
      callResult = signerCall();
    } catch (e: any) {
      const detail = safeStringify(e);
      emitLog('DMK:ERROR', `signerCall threw synchronously: ${detail}`);
      reject(new Error(detail));
      return;
    }
    const sub = callResult.observable
      .pipe(
        timeout({ each: SIGNING_TIMEOUT_MS }),
        tap((state: any) => {
          emitLog('DMK:SIGN_STATE', `status=${state.status} userAction=${JSON.stringify(state.userAction)}`);
        }),
        filter(
          (s: any) =>
            s.status === DeviceActionStatus.Completed ||
            s.status === DeviceActionStatus.Error ||
            s.status === DeviceActionStatus.Stopped,
        ),
        take(1),
      )
      .subscribe({
        next: (state: any) => {
          cleanup();
          if (state.status === DeviceActionStatus.Completed) {
            resolve(state.output as T);
          } else if (state.status === DeviceActionStatus.Error) {
            const err = state.error;
            if (isDeviceRejection(err)) {
              emitLog('DMK:REJECTED', 'User rejected the transaction on device');
              reject(new Error('Action cancelled on device.'));
            } else {
              const msg = classifyDeviceError(err);
              emitLog('DMK:ERROR', `Device action error: ${safeStringify(err)}`);
              reject(new Error(msg));
            }
          } else {
            reject(new Error('Device action stopped'));
          }
        },
        error: (e: any) => {
          cleanup();
          callResult.cancel();
          const detail = safeStringify(e);
          emitLog('DMK:ERROR', `Observable error: ${detail}`);
          const msg = e.name === 'TimeoutError'
            ? 'Signing timed out after 60s — user did not respond'
            : detail;
          reject(new Error(msg));
        },
      });

    // Drive button interaction separately — fire once, not on every Pending emission
    let interactionStarted = false;
    let interactionAborted = false;
    const btnSub = callResult.observable
      .pipe(filter((s: any) => s.status === DeviceActionStatus.Pending))
      .subscribe({
        next: () => {
          if (interactionStarted) return;
          interactionStarted = true;
          (async () => {
            try {
              emitLog('DMK:BUTTON', 'Scrolling through tx details…');
              for (let i = 0; i < SCROLL_PAGES; i++) {
                if (interactionAborted) return;
                await new Promise((r) => setTimeout(r, BUTTON_DELAY_MS));
                await pressRight();
              }
              if (interactionAborted) return;
              await new Promise((r) => setTimeout(r, BUTTON_DELAY_MS));
              emitLog('DMK:BUTTON', 'Approving transaction on device…');
              await pressBoth();
            } catch (e) {
              emitLog('DMK:BUTTON', `Button press failed (device may have changed state): ${safeStringify(e)}`);
            }
          })();
        },
      });

    // Clean up both subscriptions when signing resolves or rejects
    const cleanup = () => {
      interactionAborted = true;
      sub.unsubscribe();
      btnSub.unsubscribe();
    };
  });
}

export async function signTransaction(to: string, amount: string): Promise<string> {
  const derivationPath = process.env.DERIVATION_PATH || "44'/60'/0'/0/0";

  // Steps 2-3: Session + Device State (both inside getOrCreateSession)
  const sessionId = await getOrCreateSession();
  const dmk = getDmk();

  // Step 4: App management — signer handles app open automatically

  // Step 5: Sign with SignerEth
  try {
    emitLog('DMK:SIGN', 'Building SignerEth…');
    const signerEth = new SignerEthBuilder({ dmk, sessionId }).build();

    // Derive sender address from device
    emitLog('DMK:SIGN', `Deriving address for path ${derivationPath}…`);
    const addressResult = await firstValueFrom(
      signerEth.getAddress(derivationPath, { checkOnDevice: false }).observable.pipe(
        filter((s: any) =>
          s.status === DeviceActionStatus.Completed ||
          s.status === DeviceActionStatus.Error
        ),
        take(1),
      ),
    );
    if (addressResult.status === DeviceActionStatus.Error) {
      throw addressResult.error;
    }
    const senderAddress = addressResult.output.address;
    emitLog('DMK:SIGN', `Sender address: ${senderAddress}`);

    // Fetch fee data and nonce from network
    const provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
    const feeData = await provider.getFeeData();
    if (!feeData.maxFeePerGas || !feeData.maxPriorityFeePerGas) {
      emitLog('DMK:SIGN', 'Warning: RPC returned null fee data, using fallback values');
    }
    const maxFeePerGas = feeData.maxFeePerGas ?? ethers.parseUnits('10', 'gwei');
    const maxPriorityFeePerGas = feeData.maxPriorityFeePerGas! > 0n
      ? feeData.maxPriorityFeePerGas!
      : ethers.parseUnits('2', 'gwei');

    const nonce = await provider.getTransactionCount(senderAddress);

    emitLog('DMK:SIGN', `Fees: maxFee=${ethers.formatUnits(maxFeePerGas, 'gwei')} gwei, tip=${ethers.formatUnits(maxPriorityFeePerGas, 'gwei')} gwei, nonce=${nonce}`);

    const tx = ethers.Transaction.from({
      type: 2,
      to,
      value: ethers.parseEther(amount),
      gasLimit: BigInt(process.env.GAS_LIMIT || 21000),
      maxFeePerGas,
      maxPriorityFeePerGas,
      nonce,
      chainId: SEPOLIA_CHAIN_ID,
    });

    // Verify EIP-1559 fields are set
    if (!tx.maxFeePerGas || !tx.maxPriorityFeePerGas) {
      throw new Error(`EIP-1559 fields missing: maxFee=${tx.maxFeePerGas}, tip=${tx.maxPriorityFeePerGas}`);
    }
    emitLog('DMK:SIGN', `TX verified: type=${tx.type}, maxFee=${ethers.formatUnits(tx.maxFeePerGas, 'gwei')} gwei, tip=${ethers.formatUnits(tx.maxPriorityFeePerGas, 'gwei')} gwei`);

    const unsignedRlp = ethers.getBytes(tx.unsignedSerialized);

    emitLog('DMK:SIGN', 'Sending transaction to device for signing…');
    const output = await signWithButtons<{ r: string; s: string; v: number }>(() =>
      signerEth.signTransaction(derivationPath, unsignedRlp),
    );
    emitLog('DMK:SIGN', 'Transaction signed on device');

    const signedTx = ethers.Transaction.from({
      type: 2,
      to: tx.to,
      value: tx.value,
      gasLimit: tx.gasLimit,
      maxFeePerGas: tx.maxFeePerGas,
      maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
      nonce: tx.nonce,
      chainId: tx.chainId,
      signature: { r: output.r, s: output.s, v: output.v },
    });
    return signedTx.serialized;
  } catch (e) {
    emitLog('DMK:CLEANUP', `Signing failed — resetting DMK: ${safeStringify(e)}`);
    resetDmk();
    throw e;
  }
}
