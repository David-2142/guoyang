// 강남대역 버스 도착 정보 — GET /api/bus?stop=<key> (backend/lib/bus.js)
import { handlers } from '../backend/lib/app.js';

export function GET(request) {
  return handlers.busArrivals(request);
}
