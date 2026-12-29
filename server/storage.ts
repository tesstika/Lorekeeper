import {DatabaseSync} from 'node:sqlite'
import {createCipheriv,createDecipheriv,randomBytes,createHmac} from 'node:crypto'
import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import sharp from 'sharp'
import {seed,starter} from './seed.ts'
import {loreFields} from '../src/domain/state.ts'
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
export async function chatImage(bytes:Buffer){
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>8*1024*1024)throw Error('invalid')
 const image=sharp(bytes,{limitInputPixels:24000000})
 if(!['png','jpeg','gif','webp'].includes((await image.metadata()).format))throw Error('invalid')
 return image.rotate().resize({width:1024,height:1024,fit:'inside',withoutEnlargement:true}).webp({quality:79}).toBuffer()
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
 this.db.exec(`
 CREATE TABLE IF NOT EXISTS lobbies(
 id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, title TEXT NOT NULL, scenario TEXT NOT NULL,
 maxParticipants INTEGER NOT NULL CHECK(maxParticipants BETWEEN 3 AND 5), turnMode TEXT NOT NULL,
 autoReply INTEGER DEFAULT 0, locked INTEGER DEFAULT 0, status TEXT DEFAULT 'active', hostMemberId TEXT NOT NULL,
 createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS lobby_members(
 id TEXT PRIMARY KEY, lobbyId TEXT NOT NULL REFERENCES lobbies(id),kind TEXT NOT NULL,role TEXT NOT NULL,
 name TEXT NOT NULL,title TEXT,pronouns TEXT,appearance TEXT,avatar TEXT,characterId TEXT,provider TEXT,
 model TEXT,thinkingMode TEXT,budget INTEGER,note TEXT,card TEXT,tokenHash TEXT,seatOrder INTEGER,joinedAt INTEGER,
 UNIQUE(lobbyId,seatOrder)
 );
 CREATE TABLE IF NOT EXISTS lobby_messages(
 id TEXT PRIMARY KEY,lobbyId TEXT NOT NULL REFERENCES lobbies(id),memberId TEXT NOT NULL,senderName TEXT,
 senderKind TEXT,senderAvatar TEXT,text TEXT,thought TEXT,model TEXT,reasoningHidden INTEGER,createdAt INTEGER,editedAt INTEGER
 );
 CREATE TABLE IF NOT EXISTS lobby_media(
 file TEXT PRIMARY KEY, lobbyId TEXT NOT NULL REFERENCES lobbies(id) ON DELETE CASCADE,
 memberId TEXT NOT NULL, bytes BLOB NOT NULL, createdAt INTEGER NOT NULL
 );
 CREATE INDEX IF NOT EXISTS messages_by_room ON lobby_messages(lobbyId,createdAt);
 `)
 if(!this.db.prepare('PRAGMA table_info(lobbies)').all().some(c=>c.name==='cover'))this.db.exec('ALTER TABLE lobbies ADD COLUMN cover TEXT')
 if(!this.db.prepare('PRAGMA table_info(lobbies)').all().some(c=>c.name==='temperature'))this.db.exec('ALTER TABLE lobbies ADD COLUMN temperature REAL DEFAULT 0.85')
 if(!this.db.prepare('PRAGMA table_info(lobby_messages)').all().some(c=>c.name==='images'))this.db.exec("ALTER TABLE lobby_messages ADD COLUMN images TEXT DEFAULT '[]'")
 const memberColumns=new Set(this.db.prepare('PRAGMA table_info(lobby_members)').all().map(c=>c.name))
 for(const field of loreFields)if(!memberColumns.has(field))this.db.exec(`ALTER TABLE lobby_members ADD COLUMN ${field} TEXT NOT NULL DEFAULT ''`)
 this.migrateRooms()
 if(!this.db.prepare('select 1 from records limit 1').get())this.put('studio',seed())
 }
 private migrateRooms(){
  this.db.exec('BEGIN IMMEDIATE')
  try {
   this.db.exec(`
    CREATE TABLE IF NOT EXISTS lobby_rooms(
     id TEXT PRIMARY KEY, lobbyId TEXT NOT NULL REFERENCES lobbies(id) ON DELETE CASCADE,
     name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', isDefault INTEGER NOT NULL DEFAULT 0,
     dormant INTEGER NOT NULL DEFAULT 1, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS default_room ON lobby_rooms(lobbyId) WHERE isDefault=1;
    INSERT INTO lobby_rooms(id,lobbyId,name,isDefault,dormant,createdAt,updatedAt)
     SELECT lower(hex(randomblob(16))),id,'Main hall',1,0,createdAt,updatedAt FROM lobbies l
     WHERE NOT EXISTS(SELECT 1 FROM lobby_rooms WHERE lobbyId=l.id AND isDefault=1);
   `)
   for (const table of ['lobby_members','lobby_messages']) {
    const cols=new Set(this.db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name))
    if(!cols.has('roomId'))this.db.exec('ALTER TABLE '+table+' ADD COLUMN roomId TEXT REFERENCES lobby_rooms(id)')
    this.db.exec(`UPDATE ${table} SET roomId=(SELECT id FROM lobby_rooms WHERE lobbyId=${table}.lobbyId AND isDefault=1) WHERE roomId IS NULL`)
    if(table==='lobby_messages'){
     if(!cols.has('systemKind'))this.db.exec('ALTER TABLE lobby_messages ADD COLUMN systemKind TEXT')
     if(!cols.has('rolls'))this.db.exec("ALTER TABLE lobby_messages ADD COLUMN rolls TEXT NOT NULL DEFAULT '[]'")
    }
   }
   if(!this.db.prepare('PRAGMA table_info(lobby_rooms)').all().some(c=>c.name==='pendingResumeBy')){
    // Keep only the last separator in each run generated by the old entry-on-move behavior.
    this.db.exec(`ALTER TABLE lobby_rooms ADD COLUMN pendingResumeBy TEXT;
     DELETE FROM lobby_messages WHERE rowid IN (
      SELECT seq FROM (
       SELECT rowid AS seq,systemKind,lead(systemKind) OVER (PARTITION BY roomId ORDER BY createdAt,rowid) AS nextKind
       FROM lobby_messages
      ) WHERE systemKind='scene_resumed' AND nextKind='scene_resumed'
     )`)
   }
   this.db.exec('CREATE INDEX IF NOT EXISTS room_history ON lobby_messages(roomId,createdAt); COMMIT')
  }catch(e){this.db.exec('ROLLBACK');throw e}
 }
 ownerSession(){return createHmac('sha256',this.master).update('studio-owner-v1').digest('hex')}
 get(k:string){const row=this.db.prepare('SELECT v FROM records WHERE k=?').get(k);return row?JSON.parse(String(row.v)):undefined}
 put(k:string,v:unknown){this.db.prepare('INSERT INTO records(k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,rev=rev+1').run(k,JSON.stringify(v))}
 snapshot(){const row=this.db.prepare("SELECT v,rev FROM records WHERE k='studio'").get()!;return {state:JSON.parse(String(row.v)) as State,revision:Number(row.rev)}}
 save(state:State,revision:number){return !!this.db.prepare("UPDATE records SET v=?, rev=rev+1 WHERE k='studio' AND rev=?").run(JSON.stringify(state),revision).changes}
 catalog():Catalog{return {OpenRouter:this.get('OpenRouter')??[starter],UnoRouter:this.get('UnoRouter')??[],Ollama:this.get('Ollama')??[]}}
 key(p:Provider){const v=this.get('key/'+p);return v?open(this.master,v):''}
 setKey(p:Provider,value:string){this.put('key/'+p,value?seal(this.master,value):'')}
 async uploadCover(bytes:Buffer){
 if(!Buffer.isBuffer(bytes)||!bytes.length)throw Error('invalid')
 const full=await sharp(bytes,{limitInputPixels:24000000}).rotate().resize({width:1600,height:1000,fit:'inside',withoutEnlargement:true}).webp({quality:86}).toBuffer()
 const banner=await sharp(full).resize({width:480,height:480,fit:'inside',withoutEnlargement:true}).webp({quality:75}).toBuffer()
 const id=randomBytes(16).toString('hex')
 writeFileSync(join(this.media,id+'.webp'),full)
 writeFileSync(join(this.media,id+'-banner.webp'),banner)
 return id
 }
 cover(id:string,banner=false){
 if(!/^[a-f0-9]{32}$/.test(id))throw Error('invalid')
 return readFileSync(join(this.media,id+(banner?'-banner':'')+'.webp'))
 }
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
