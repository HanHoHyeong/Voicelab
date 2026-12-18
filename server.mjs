import { createServer } from 'node:http';
import { webcrypto } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createAuthHandler } from './auth.mjs';
import { createKioskApi } from './kiosk-api.mjs';

const root = fileURLToPath(new URL('./dist/', import.meta.url));
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
globalThis.crypto ??= webcrypto;
const authOrigin = new URL(process.env.AUTH_ORIGIN || 'http://127.0.0.1:'+port);
let DB;
if (process.env.AUTH_DB_PATH) {
  const {DatabaseSync} = await import('node:sqlite');
  const sqlite=new DatabaseSync(process.env.AUTH_DB_PATH);
  sqlite.exec(await readFile(new URL('./drizzle/0000_auth_accounts.sql',import.meta.url),'utf8'));
  DB={
    prepare(sql) {
      const statement=sqlite.prepare(sql);
      return {bind:(...args)=>({first:()=>statement.get(...args),run:()=>statement.run(...args)})};
    },
  };
}
const handleAuth = createAuthHandler({...process.env,AUTH_ORIGIN:authOrigin.origin,DB});
// 노래방 키오스크 API. 예약·점수·꿀팁을 SQLite 파일 하나에 둔다(기본 kiosk.sqlite, git이 무시한다)
const {DatabaseSync:KioskDatabase} = await import('node:sqlite');
const handleKiosk = createKioskApi({db:new KioskDatabase(process.env.KIOSK_DB_PATH || fileURLToPath(new URL('./kiosk.sqlite',import.meta.url)))});
const types = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8', '.svg':'image/svg+xml',
  '.webp':'image/webp', '.jpg':'image/jpeg', '.png':'image/png', '.webmanifest':'application/manifest+json; charset=utf-8',
  '.txt':'text/plain; charset=utf-8'
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/auth/')) {
      const origin = req.headers.host===authOrigin.host ? authOrigin.origin : 'http://'+req.headers.host;
      const init = {method:req.method,headers:req.headers};
      if(req.method==='POST' && pathname.startsWith('/auth/account/')) {
        init.body=Readable.toWeb(req);
        init.duplex='half';
      }
      const request = new Request(origin+url.pathname+url.search,init);
      const response = await handleAuth(request,req.socket.remoteAddress);
      const headers = Object.fromEntries(response.headers);
      if (headers['set-cookie']) {
        headers['set-cookie'] = response.headers.getSetCookie?.() ?? headers['set-cookie'].split(', ');
      }
      res.writeHead(response.status,headers).end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    if (pathname.startsWith('/api/')) {
      await handleKiosk(req,res,url);
      return;
    }
    if (!['GET','HEAD'].includes(req.method)) {
      res.writeHead(405, {Allow:'GET, HEAD'}).end();
      return;
    }
    const file = resolve(root, '.' + (pathname.endsWith('/') ? pathname+'index.html' : pathname));
    if (!file.startsWith(resolve(root)+sep) || pathname.includes('\\')) {
      res.writeHead(403).end();
      return;
    }
    const info = await stat(file);
    if (!info.isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, {'Content-Type':types[extname(file)]??'application/octet-stream','Content-Length':info.size,'Cache-Control':'no-store'});
    if (req.method==='HEAD') res.end();
    else createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'}).end('페이지를 찾을 수 없어요.');
  }
});
server.listen(port,host,()=>console.log('보이스랩 http://'+(host==='0.0.0.0'?'127.0.0.1':host)+':'+port));
