// specs/004-qna-community/contracts/community-api.md
import { handlers } from '../backend/lib/app.js';

export function PUT(request) {
  return handlers.helpful(request);
}

export function DELETE(request) {
  return handlers.helpful(request);
}
