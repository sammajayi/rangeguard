const SPECULOS_API = process.env.SPECULOS_API_URL || 'http://localhost:5000';

export async function pressLeft(): Promise<void> {
  await fetch(`${SPECULOS_API}/button/left`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'press-and-release' }),
  });
}

export async function pressRight() {
  await fetch(`${SPECULOS_API}/button/right`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'press-and-release' }),
  });
}



export async function pressBoth(): Promise<void> {
  await fetch(`${SPECULOS_API}/button/both`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'press-and-release' }),
  });
}

export async function approveTransaction(delayMs = Number(process.env.BUTTON_DELAY_MS) || 2000): Promise<void> {
  await new Promise((r) => setTimeout(r, delayMs));
  await pressBoth();
}
