import { NextRequest } from 'next/server';
import { createReadStream, statSync, openSync, watch } from 'fs';
import { join } from 'path';

export const dynamic = 'force-dynamic';

const LOGS_PATH = join(process.cwd(), '..', 'logs.jsonl');

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let pos = 0;

      try {
        pos = statSync(LOGS_PATH).size;
      } catch {
        // file doesn't exist yet
      }

      // Poll for new lines every 500ms
      const timer = setInterval(() => {
        try {
          const stats = statSync(LOGS_PATH);
          if (stats.size > pos) {
            const fd = openSync(LOGS_PATH, 'r');
            const buf = Buffer.alloc(stats.size - pos);
            // TODO: use readSync for production; for demo this works
            const data = createReadStream(LOGS_PATH, {
              start: pos,
              end: stats.size,
            });
            data.on('data', (chunk: string | Buffer) => {
              const str = typeof chunk === 'string' ? chunk : chunk.toString();
              const lines = str.split('\n').filter(Boolean);
              for (const line of lines) {
                controller.enqueue(encoder.encode(`data: ${line}\n\n`));
              }
            });
            data.on('end', () => {
              pos = stats.size;
            });
          }
        } catch {
          // file rotated or deleted
        }
      }, 500);

      req.signal.addEventListener('abort', () => {
        clearInterval(timer);
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
