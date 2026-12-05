// specs/004-qna-community/contracts/community-api.md
import { handlers } from '../backend/lib/app.js';

export function GET(request) {
  return handlers.questions(request);
}

export function POST(request) {
  return handlers.questions(request);
}

export function PATCH(request) {
  return handlers.questions(request);
}

export function DELETE(request) {
  return handlers.questions(request);
}
