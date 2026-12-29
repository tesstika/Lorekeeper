import type {State,Catalog,Turn} from './domain/state'
import type {Provider} from './domain/capabilities'
type Snapshot={state:State;revision:number;catalog:Catalog;version?:string;keys:Provider[]}
export class ProviderError extends Error{}
function apiError(data:unknown){
 if(data&&typeof data==='object'&&'detail' in data&&typeof data.detail==='string')return new ProviderError(data.detail)
 return Error(typeof data==='string'?data:'providerError')
}
export async function request(path:string,body?:unknown,signal?:AbortSignal,method?:string){
 const file=body instanceof Blob
 const r=await fetch('/api/'+path,{method:method??(!body?'GET':path==='state'?'PUT':'POST'),headers:{'X-Lorekeeper':'1','Content-Type':file?'application/octet-stream':'application/json'},body:file?body:body===undefined?undefined:JSON.stringify(body),signal})
 if(!r.ok)throw apiError((await r.json()).error)
 return r
}
export async function api(path:string,body?:unknown){return (await request(path,body)).json()}
let revision=0
let queue=Promise.resolve()
export async function load(){
 const result:Snapshot=await api('state')
 revision=result.revision
 return result
}
export function persist(state:State){
 queue=queue.then(async()=>{revision=(await api('state',{revision,state})).revision})
 return queue
}
export async function patchMessage(chatId:string,msgId:string,body:{text?:string;thought?:string;truncateAfter?:boolean}){
 await queue
 const res=await (await request(`chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(msgId)}`,{...body,revision},undefined,'PATCH')).json() as {revision:number;messages:Turn[]}
 revision=res.revision
 return res.messages
}
export async function stream(path:string,body:object,handler:(event:string,data:any)=>void,signal?:AbortSignal){
 await queue
 const r=await request(path,{...body,revision},signal)
 const reader=r.body!.pipeThrough(new TextDecoderStream()).getReader()
 let pending=''
 const dispatch=(line:string)=>{
 if(!line.startsWith('data: '))return
 const {event,data}=JSON.parse(line.slice(6))
 if(event==='error')throw apiError(data)
 handler(event,data)
 }
 for(;;){
 const {done,value}=await reader.read()
 if(done)break
 const lines=(pending+value).split(/\r?\n/)
 pending=lines.pop()!
 for(const line of lines)dispatch(line)
 }
 if(pending)dispatch(pending)
}
export async function flush(){await queue}
