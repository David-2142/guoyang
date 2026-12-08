// 자유게시판: posts, comments, likes and reports in one function (Vercel Hobby allows at most 12 functions).
// specs/005-free-board/plan.md — ?action=post (default) | comment | like | report
import { handlers } from '../backend/lib/app.js';

export const GET = (request) => handlers.board(request);
export const POST = (request) => handlers.board(request);
export const PATCH = (request) => handlers.board(request);
export const PUT = (request) => handlers.board(request);
export const DELETE = (request) => handlers.board(request);