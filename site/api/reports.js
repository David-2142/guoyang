import { handlers } from '../backend/lib/app.js';
import { methodNotAllowed } from '../backend/lib/http.js';

export function POST(request) {
  return handlers.reports(request);
}

export function GET() {
  return methodNotAllowed();
}
