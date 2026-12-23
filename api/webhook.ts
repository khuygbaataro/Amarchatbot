// Meta webhook. GET = холбох үеийн шалгалт, POST = ирсэн зурвас. Логик src/webhook.ts-д.
import { waitUntil } from '@vercel/functions';
import { configLoader } from '../src/liveConfig';
import { memory, receive, verify } from '../src/webhook';

const live = configLoader(process.env);
const mem = memory();

export function GET(request: Request): Response {
  return verify(request, process.env);
}

export function POST(request: Request): Promise<Response> {
  return receive(request, { env: process.env, live, memory: mem, background: waitUntil });
}
