import { handlers } from '../backend/lib/app.js';
import { methodNotAllowed } from '../backend/lib/http.js';

export function GET() {
  return handlers.content();
}

export function POST() {
  return methodNotAllowed();
}
