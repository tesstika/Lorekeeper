import {DatabaseSync} from 'node:sqlite'
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import sharp from 'sharp'
import {seed,starter} from './seed.ts'
import type {State,Catalog} from '../src/domain/state.ts'
import type {Provider} from '../src/domain/capabilities.ts'
export function seal(key:Buffer,text:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
 const data=Buffer.concat([cipher.update(text,'utf8'),cipher.final()])
 return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64')
}
export function open(key:Buffer,value:string){
 const data=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
 cipher.setAuthTag(data.subarray(12,28))
 return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString()
}
export class Storage {
 db:DatabaseSync
 private master:Buffer
 media:string
 constructor(dir=process.env.LOREKEEPER_DATA||'data'){
 this.media=resolve(dir,'media')
 mkdirSync(this.media,{recursive:true})
 const file=join(dir,'.master.key')
 if(!existsSync(file))writeFileSync(file,randomBytes(32),{mode:0o600,flag:'wx'})
 this.master=readFileSync(file)
 this.db=new DatabaseSync(join(dir,'lorekeeper.sqlite'))
 this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records(k TEXT PRIMARY KEY, v TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0)')
 if(!this.db.prepare('select 1 from records limit 1').get())this.put('studio',seed())
 }
 get(k:string){const row=this.db.prepare('SELECT v FROM records WHERE k=?').get(k);return row?JSON.parse(String(row.v)):undefined}
 put(k:string,v:unknown){this.db.prepare('INSERT INTO records(k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,rev=rev+1').run(k,JSON.stringify(v))}
 snapshot(){const row=this.db.prepare("SELECT v,rev FROM records WHERE k='studio'").get()!;return {state:JSON.parse(String(row.v)) as State,revision:Number(row.rev)}}
 save(state:State,revision:number){return !!this.db.prepare("UPDATE records SET v=?, rev=rev+1 WHERE k='studio' AND rev=?").run(JSON.stringify(state),revision).changes}
 catalog():Catalog{return {OpenRouter:this.get('OpenRouter')??[starter],UnoRouter:this.get('UnoRouter')??[],Ollama:this.get('Ollama')??[]}}
 key(p:Provider){const v=this.get('key/'+p);return v?open(this.master,v):''}
 setKey(p:Provider,value:string){this.put('key/'+p,value?seal(this.master,value):'')}
 async upload(bytes:Buffer){
 const png=await sharp(bytes,{limitInputPixels:24000000}).rotate().png().toBuffer()
 const id=randomBytes(16).toString('hex')+'.png'
 writeFileSync(join(this.media,id),png)
 return '/media/'+id
 }
 image(src:string){
 if(/^\/media\/[a-f0-9]{32}\.png$/.test(src))return readFileSync(join(this.media,src.slice(7)))
 if(/^\/[012]\.webp$/.test(src))return readFileSync(join('public',src.slice(1)))
 throw Error('invalid')
 }
}
