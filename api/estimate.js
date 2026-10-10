// Vercel entry; the handler is server/handlers/estimate.js (tested in Node).
import handler from '../server/handlers/estimate.js';
import { toNode } from '../server/http.js';

export default toNode(handler);
