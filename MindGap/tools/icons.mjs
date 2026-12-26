import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const svg = readFileSync('studio/public/logo.svg','utf8')
const png = (size,source=svg)=>new Resvg(source,{fitTo:{mode:'width',value:size}}).render().asPng()
const sizes=[16,20,24,32,40,48,64,128,256]
const icons=sizes.map(n=>png(n))
const header=Buffer.alloc(6+16*sizes.length)
header.writeUInt16LE(1,2)
header.writeUInt16LE(icons.length,4)
let offset=header.length
icons.forEach((bytes,i)=>{
 const pos=6+i*16
 header[pos]=header[pos+1]=sizes[i]%256
 header.writeUInt16LE(1,pos+4);header.writeUInt16LE(32,pos+6)
 header.writeUInt32LE(bytes.length,pos+8);header.writeUInt32LE(offset,pos+12)
 offset+=bytes.length
})
mkdirSync('native/windows',{recursive:true})
writeFileSync('native/windows/MindGap.ico',Buffer.concat([header,...icons]))
const fg=svg.replace(/<rect [^>]+\/>/,'').replace('viewBox="0 0 128 128"','viewBox="-38 -38 204 204"')
for(const [bucket,n] of Object.entries({mdpi:1,hdpi:1.5,xhdpi:2,xxhdpi:3,xxxhdpi:4})){
 const dir='native/android/app/src/main/res/mipmap-'+bucket
 mkdirSync(dir,{recursive:true})
 writeFileSync(dir+'/ic_launcher.png',png(48*n))
 writeFileSync(dir+'/ic_mark.png',png(108*n,fg))
}
writeFileSync('studio/public/touch.png',png(192))
