import { NextRequest, NextResponse } from 'next/server';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

const STATE_PATH = join(process.cwd(), '..', 'state.json');

export async function GET() {
  const data = JSON.parse(readFileSync(STATE_PATH, 'utf-8'));
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  writeFileSync(STATE_PATH, JSON.stringify(body, null, 2));
  return NextResponse.json({ ok: true });
}
