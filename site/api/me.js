// specs/004-qna-community/contracts/community-api.md
import { handlers } from '../backend/lib/app.js';

export function GET(request) {
  return handlers.me(request);
}

export function DELETE(request) {
  return handlers.me(request);
}
