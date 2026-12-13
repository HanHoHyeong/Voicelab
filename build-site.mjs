import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';

const dist = new URL('./dist/',import.meta.url);
const contentTypes = {
  '.html':'text/html; charset=utf-8',
  '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml',
  '.webp':'image/webp',
  '.png':'image/png',
  '.jpg':'image/jpeg',
  '.txt':'text/plain; charset=utf-8',
  '.webmanifest':'application/manifest+json; charset=utf-8',
};

async function collect(directory,prefix) {
  const files = await readdir(directory,{withFileTypes:true}).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const entries = [];
  for (const file of files) {
    const type = contentTypes[extname(file.name)];
    if (!file.isFile() || !type) continue;
    const bytes = await readFile(new URL(encodeURIComponent(file.name),directory));
    entries.push([prefix+file.name,[type,bytes.toString('base64')]]);
  }
  return entries;
}

const assets = Object.fromEntries([
  ...await collect(dist,'/'),
  ...await collect(new URL('assets/',dist),'/assets/'),
  ...await collect(new URL('sing/',dist),'/sing/'),
  ...await collect(new URL('sing/assets/',dist),'/sing/assets/'),
]);
for (const path of ['/index.html','/app.js','/manifest.webmanifest','/assets/vocal-studio.jpg']) {
  if (!Object.hasOwn(assets,path)) throw new Error('Missing public asset: '+path);
}
if (!Object.hasOwn(assets,'/sing/index.html')) {
  throw new Error('Missing /sing/index.html: run "npm run build:sing" first (once: "npm --prefix sing ci")');
}

const worker = new URL('server/',dist);
const manifest = new URL('.openai/',dist);
const migrations = new URL('drizzle/',dist);
await Promise.all([worker,manifest,migrations].map(directory=>mkdir(directory,{recursive:true})));
const authSource = await readFile(new URL('./auth.mjs',import.meta.url),'utf8');
const siteManifest = await readFile(new URL('./.openai/hosting.json',import.meta.url));
const migrationFiles = (await readdir(new URL('./drizzle/',import.meta.url))).filter(file=>file.endsWith('.sql'));
const source = authSource + '\nconst assets = '+JSON.stringify(assets)+';\n'+
  'export default {\n'+
  '  async fetch(request, env) {\n'+
  '    const {pathname} = new URL(request.url);\n'+
  '    if (pathname.startsWith("/auth/")) return createAuthHandler(env)(request,request.headers.get("CF-Connecting-IP"));\n'+
  '    if (!["GET","HEAD"].includes(request.method)) return new Response(null,{status:405,headers:{Allow:"GET, HEAD"}});\n'+
  '    const path = pathname.endsWith("/") ? pathname+"index.html" : pathname;\n'+
  '    if (!Object.hasOwn(assets,path)) return new Response(null,{status:404});\n'+
  '    const [type, data] = assets[path];\n'+
  '    const body = request.method === "HEAD" ? null : Uint8Array.from(atob(data),character=>character.charCodeAt(0));\n'+
  '    return new Response(body,{headers:{"Content-Type":type,"Cache-Control":"no-store"}});\n'+
  '  }\n};\n';
await Promise.all([
  writeFile(new URL('index.js',worker),source),
  writeFile(new URL('hosting.json',manifest),siteManifest),
  ...migrationFiles.map(async file => {
    const migration=await readFile(new URL('./drizzle/'+file,import.meta.url));
    return writeFile(new URL(file,migrations),migration);
  }),
]);
