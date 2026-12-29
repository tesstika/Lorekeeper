import type {Provider} from '../src/domain/capabilities.ts'

// Only expose the provider's error fields, never request headers or the full response.
function detail(value:unknown,depth=0):string{
 if(!value||depth>7)return ''
 if(typeof value==='string'){
 const text=value.trim()
 if(text.startsWith('{')){
 try{return detail(JSON.parse(text),depth+1)}catch{return ''}
 }
 return text.startsWith('<')?'':text
 }
 if(typeof value!=='object')return ''
 const error=value as {error?:unknown;message?:unknown;metadata?:{raw?:unknown}}
 const message=detail(error.error??error.message,depth+1)
 const raw=detail(error.metadata?.raw,depth+1)
 return [...new Set([raw,message].filter(Boolean))].join(' · ')
}

export class UpstreamError extends Error{
 status:number
 constructor(provider:Provider,status:number,body:unknown,key=''){
 const text=detail(body)||'Request rejected'
 const safe=(key?text.replaceAll(key,'[redacted]'):text)
 .replace(/(https?:\/\/[^\s"'<>?]+)\?[^\s"'<>]*/gi,'$1')
 .replace(/\bBearer\s+\S+|\bsk-[\w-]+/gi,'[redacted]').replace(/\s+/g,' ').slice(0,320)
 super(provider+(status?' HTTP '+status:'')+' · '+safe)
 this.status=status
 }
}
