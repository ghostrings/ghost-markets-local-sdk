import http from 'node:http';
import {readFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {previewHtml} from './build-preview.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
export function makeServer(){
 const html=Buffer.from(previewHtml());
 const assets=new Map([
  ['/', ['text/html',html]],
  ['/preview.css',['text/css',readFileSync(join(root,'preview/preview.css'))]],
  ['/preview.js',['text/javascript',readFileSync(join(root,'preview/preview.js'))]],
  ['/local.css',['text/css',readFileSync(join(root,'ember-local/local.css'))]]
 ]);
 return http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
  if(req.headers.host!==`127.0.0.1:${res.socket.localPort}`){res.writeHead(403);res.end('Loopback host required');return;}
  if(req.method!=='GET'){res.writeHead(405,{'Allow':'GET'});res.end('Preview is read-only');return;}
  const asset=assets.get(req.url);
  if(!asset){res.writeHead(404);res.end('Not found');return;}
  res.writeHead(200,{'Content-Type':asset[0]+'; charset=utf-8'});res.end(asset[1]);
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.env.PORT??4173);
 if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid PORT');
 const server=makeServer();server.listen(port,'127.0.0.1',()=>console.log(`GHOST offline preview: http://127.0.0.1:${server.address().port}/ (no wallet or transactions)`));
}
