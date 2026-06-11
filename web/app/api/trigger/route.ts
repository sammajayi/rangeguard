import { NextRequest, NextResponse } from 'next/server';
import { writeFileSync } from 'fs';
import { join } from 'path';

const STATE_PATH = join(process.cwd(), '..', 'state.json');

export async function POST(req: NextRequest) {
  const { winner, amount } = await req.json();
  writeFileSync(
    STATE_PATH,
    JSON.stringify({ roundEnded: true, winner, amount }, null, 2),
  );
  return NextResponse.json({ ok: true, roundEnded: true, winner, amount });
}
