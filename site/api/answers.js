// specs/004-qna-community/contracts/community-api.md
import { handlers } from '../backend/lib/app.js';

export function POST(request) {
  return handlers.answers(request);
}

export function PATCH(request) {
  return handlers.answers(request);
}
