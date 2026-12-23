// Админ панелын «Туршиж үзэх». Логик src/preview.ts-д.
import { preflight, preview } from '../src/preview';
import { memory } from '../src/webhook';

const mem = memory();

export function OPTIONS(request: Request): Response {
  return preflight(request);
}

export function POST(request: Request): Promise<Response> {
  return preview(request, { env: process.env, memory: mem });
}
