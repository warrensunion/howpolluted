// Vercel entry; the handler is server/handlers/explain.js (tested in Node).
import handler from '../server/handlers/explain.js';
import { toNode } from '../server/http.js';

export default toNode(handler);
