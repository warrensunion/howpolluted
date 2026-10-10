// Vercel entry; the handler is server/handlers/light.js (tested in Node).
import handler from '../server/handlers/light.js';
import { toNode } from '../server/http.js';

export default toNode(handler);
