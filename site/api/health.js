import { handlers } from '../backend/lib/app.js';

export function GET() {
  return handlers.health();
}
