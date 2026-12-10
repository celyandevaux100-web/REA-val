import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {validateStrategy} from './public/strategy.js';

const root = fileURLToPath(new URL('./public/',import.meta.url));
const data = process.env.REA_VAL_DATA || fileURLToPath(new URL('./.data/',import.meta.url));
const mime = {html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json',webp:'image/webp'};
const files = new Set(['index.html','style.css','editor.js','board.js','strategy.js','rooms.js','catalog.json','portraits.webp','spells.webp']);
const sizeLimit = 5_000_000;
const listeners = new Map();
const updates = new Map();
await mkdir(data,{recursive:true});

function json(res,status,body) {
  res.writeHead(status,{'Content-Type':mime.json,'Cache-Control':'no-store'});
  res.end(JSON.stringify(body));
}
async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > sizeLimit) throw new Error('Données trop volumineuses.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const loadRoom = async id => JSON.parse(await readFile(join(data,id+'.json'),'utf8'));
async function saveRoom(id,room) {
  const path = join(data,id+'.json');
  await writeFile(path+'.tmp',JSON.stringify(room),{mode:0o600});
  await rename(path+'.tmp',path);
}
function enqueue(id, action) {
  const latest = (updates.get(id) ?? Promise.resolve()).catch(() => {}).then(action);
  updates.set(id,latest);
  return latest.finally(() => {
    if (updates.get(id) === latest) updates.delete(id);
  });
}
async function route(req,res) {
  const pathname = new URL(req.url,'http://localhost').pathname;
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  if (pathname === '/api/rooms' && req.method === 'POST') {
    const id = randomBytes(9).toString('base64url');
    const room = {revision:0,strategy:validateStrategy(await readJson(req))};
    await saveRoom(id,room);
    return json(res,201,{id,...room});
  }
  const routeMatch = pathname.match(/^\/api\/rooms\/([a-z0-9_-]{12})(\/events)?$/i);
  if (routeMatch) {
    const [,id,events] = routeMatch;
    if (req.method === 'GET' && events) {
      return enqueue(id,async () => {
        const room = await loadRoom(id);
        const subscribers = listeners.get(id) ?? new Set();
        listeners.set(id,subscribers);
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
        res.write('data: '+JSON.stringify(room)+'\n\n');
        subscribers.add(res);
        const heartbeat = setInterval(() => res.write(': heartbeat\n\n'),20000);
        res.on('close',() => {
          clearInterval(heartbeat);
          subscribers.delete(res);
          if (!subscribers.size) listeners.delete(id);
        });
      });
    }
    if (req.method === 'GET') return json(res,200,await loadRoom(id));
    if (req.method === 'PUT' && !events) {
      const body = await readJson(req);
      const strategy = validateStrategy(body.strategy);
      return enqueue(id,async () => {
        const current = await loadRoom(id);
        if (body.revision !== current.revision) return json(res,409,current);
        const room = {revision:current.revision+1,strategy};
        await saveRoom(id,room);
        for (const subscriber of listeners.get(id) ?? []) {
          if (!subscriber.write('data: '+JSON.stringify(room)+'\n\n')) subscriber.end();
        }
        return json(res,200,room);
      });
    }
  }
  const name = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (!['GET','HEAD'].includes(req.method) || !files.has(name)) return json(res,404,{error:'Page introuvable.'});
  const body = await readFile(join(root,name));
  res.writeHead(200,{'Content-Type':mime[name.split('.').at(-1)],'Content-Length':body.length});
  res.end(req.method === 'HEAD' ? undefined : body);
}

const port = process.env.PORT || 3000;
http.createServer((req,res) => {
  route(req,res).catch(error => {
    if (res.headersSent) return res.end();
    if (error.code === 'ENOENT') return json(res,404,{error:'Salon introuvable.'});
    if (error.code) {
      console.error(error);
      return json(res,500,{error:'Écriture impossible.'});
    }
    return json(res,400,{error:error.message});
  });
}).listen(port,() => console.log('REA-val disponible sur le port '+port));
