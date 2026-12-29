import type {Provider} from '../src/domain/capabilities.ts'
import {UpstreamError} from './upstream.ts'
export type Emit=(type:string,data:any)=>void
// Keep only a suffix that can still become a tag. Hidden text stays hidden on EOF.
export class ThinkSplit{
 private pending=''
 private depth=0
 private emit:Emit
 constructor(emit:Emit){this.emit=emit}
 push(value:string,final=false){
 this.pending+=value
 const write=(text:string)=>{if(text)this.emit(this.depth?'thought_delta':'delta',text)}
 while(this.pending){
 const match=/<(\/?)think>/i.exec(this.pending)
 if(!match)break
 write(this.pending.slice(0,match.index))
 this.depth=Math.max(0,this.depth+(match[1]?-1:1))
 this.pending=this.pending.slice(match.index+match[0].length)
 }
 const i=this.pending.lastIndexOf('<')
 const partial=i>=0&&['<think>','</think>'].some(t=>t.startsWith(this.pending.slice(i).toLowerCase()))
 write(partial?this.pending.slice(0,i):this.pending)
 this.pending=partial&&!final?this.pending.slice(i):''
 }
}
export async function* frames(response:Response){
 if(!response.ok||!response.body)throw Error('http '+response.status)
 let pending=''
 const decoder=new TextDecoder()
 for await(const part of response.body as any){
 pending+=decoder.decode(part,{stream:true})
 const lines=pending.split(/\r?\n/);pending=lines.pop()!
 for(const line of lines){
 const data=line.replace(/^data:\s*/,'').trim()
 if(data==='[DONE]')return
 if(data.startsWith('{'))yield JSON.parse(data)
 }
 }
 pending=(pending+decoder.decode()).replace(/^data:\s*/,'').trim()
 if(pending.startsWith('{'))yield JSON.parse(pending)
}
export async function consume(response:Response,emit:Emit,provider:Provider='Ollama',key=''){
 const split=new ThinkSplit(emit)
 for await(const frame of frames(response)){
 if(frame.error)throw new UpstreamError(provider,Number(frame.error.code)||0,frame.error,key)
 const d=frame.message??frame.choices?.[0]?.delta??{}
 const details=Array.isArray(d.reasoning_details)?d.reasoning_details.map((r:any)=>r.text??r.summary??'').join(''):''
 const thought=d.thinking||d.reasoning||d.reasoning_content||details
 if(thought)emit('thought_delta',thought)
 if(d.content)split.push(d.content)
 const promptTokens=frame.prompt_eval_count??frame.usage?.prompt_tokens
 if(promptTokens)emit('usage',{promptTokens})
 }
 split.push('',true)
}
