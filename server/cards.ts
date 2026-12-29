import {crc32} from 'node:zlib'
import {createId,type Character} from '../src/domain/state.ts'
const magic=Buffer.from('89504e470d0a1a0a','hex')
function* chunks(png:Buffer){
 if(!png.subarray(0,8).equals(magic))throw Error('invalid')
 for(let pos=8;pos+12<=png.length;){
 const length=png.readUInt32BE(pos),end=pos+12+length
 if(end>png.length||png.readUInt32BE(end-4)!==crc32(png.subarray(pos+4,end-4)))throw Error('invalid')
 const type=png.toString('ascii',pos+4,pos+8),data=png.subarray(pos+8,end-4)
 const key=type==='tEXt'?data.toString('ascii',0,data.indexOf(0)):''
 yield {raw:png.subarray(pos,end),type,key,data}
 if(type==='IEND')return
 pos=end
 }
 throw Error('invalid')
}
export function readCard(buf:Buffer):Character{
 let raw
 if(buf.subarray(0,8).equals(magic)){
 const parts=[...chunks(buf)]
 const entry=parts.find(c=>c.key==='ccv3')??parts.find(c=>c.key==='chara')
 if(!entry)throw Error('invalid')
 raw=JSON.parse(Buffer.from(entry.data.toString('ascii',entry.key.length+1),'base64').toString())
 }else raw=JSON.parse(buf.toString().replace(/^\uFEFF/,''))
 const d=raw.data??raw
 if(typeof d.name!=='string'||!d.name.trim())throw Error('invalid')
 return {id:createId(),name:d.name,description:d.description??'',original:raw,...Object.fromEntries(fields.filter(k=>d[k]!==undefined).map(k=>[k,d[k]]))}
}
const fields=['name','description','personality','behavior','scenario','mes_example','first_mes','alternate_greetings','system_prompt','post_history_instructions','tags'] as const
export function card(c:Character,v?:number){
 const raw=structuredClone(c.original??{spec:'chara_card_v3',spec_version:'3.0',data:{creator_notes:'',tags:[],creator:'',character_version:'',extensions:{},assets:[]}})
 const data=raw.data??raw
 for(const k of fields)if(c[k]!==undefined&&(data[k]!==undefined||c[k]||!c.original))data[k]=c[k]
 if(!c.original)for(const k of fields)data[k]??=k==='alternate_greetings'||k==='tags'?[]:''
 if(!v)return raw
 if(v===1)return data
 const {data:_,...extra}=raw.data?raw:{}
 return {...extra,spec:'chara_card_v'+v,spec_version:v+'.0',data}
}
function chunk(key:string,json:string){
 const content=Buffer.from('tEXt'+key+'\0'+Buffer.from(json).toString('base64'))
 const size=Buffer.alloc(4),crc=Buffer.alloc(4)
 size.writeUInt32BE(content.length-4);crc.writeUInt32BE(crc32(content))
 return Buffer.concat([size,content,crc])
}
export function embedCard(png:Buffer,raw:Record<string,unknown>){
 const out:Buffer[]=[magic]
 for(const part of chunks(png)){
 if(['chara','ccv3'].includes(part.key))continue
 if(part.type==='IEND'){
 out.push(chunk('chara',JSON.stringify(raw)))
 if(raw.spec==='chara_card_v3')out.push(chunk('ccv3',JSON.stringify(raw)))
 }
 out.push(part.raw)
 }
 return Buffer.concat(out)
}
