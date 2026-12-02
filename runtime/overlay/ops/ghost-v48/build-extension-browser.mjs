/** Bundle only the reviewed browser adapter with already installed packages. */
import path from 'node:path';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),app=fs.realpathSync(path.join(import.meta.dirname,'../..'));
if(process.argv.length!==3||!path.isAbsolute(process.argv[2]))throw Error('Private output file required');
const outfile=process.argv[2];if(fs.existsSync(outfile))throw Error('Refusing to overwrite browser bundle');
const {build}=await import(require.resolve('esbuild'));
await build({entryPoints:[path.join(app,'web/src/native-v4/v48-extension-entry.ts')],outfile,bundle:true,platform:'browser',format:'esm',target:'es2022',sourcemap:false,minify:false,legalComments:'none',logLevel:'warning',define:{'process.env.NODE_ENV':'"production"'}});
const s=fs.statSync(outfile);if(!s.isFile()||s.size<=0||s.size>16*1024*1024)throw Error('Unexpected browser bundle');fs.chmodSync(outfile,0o600);console.log('GHOST_V48_EXTENSION_BUNDLE_BUILT_LOCAL_ONLY');
