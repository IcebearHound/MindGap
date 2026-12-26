import { copyFileSync,mkdirSync } from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
mkdirSync('studio/public/ort',{recursive:true});
for(const suffix of ['mjs','wasm']){
 const name='ort-wasm-simd-threaded.'+suffix;
 copyFileSync('node_modules/onnxruntime-web/dist/'+name,'studio/public/ort/'+name);
}
