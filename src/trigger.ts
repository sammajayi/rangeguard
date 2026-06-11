import 'dotenv/config';
import { writeFileSync } from 'fs';
import { join } from 'path';

const STATE_PATH = process.env.STATE_PATH || join(import.meta.dirname, '..', 'state.json');

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

const winner =
  parseArg('--winner') ||
  process.env.DEFAULT_WINNER ||
  '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const amount = parseArg('--amount') || process.env.DEFAULT_AMOUNT || '0.01';

writeFileSync(
  STATE_PATH,
  JSON.stringify({ roundEnded: true, winner, amount }, null, 2),
);

console.log(`[RangeGuard] Trigger set. Agent will pick this up within 10 seconds.`);
console.log(`  Winner: ${winner}`);
console.log(`  Amount: ${amount} ETH`);
