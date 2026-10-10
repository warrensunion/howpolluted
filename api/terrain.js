// Vercel entry; the handler is server/handlers/terrain.js (tested in Node).
import handler from '../server/handlers/terrain.js';
import { toNode } from '../server/http.js';

export default toNode(handler);
