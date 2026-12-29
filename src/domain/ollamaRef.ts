export function ggufQuant(filename:string){
 const file=filename.split('/').at(-1)??''
 if(!/\.gguf$/i.test(file))return
 const quant=/(?:^|[^a-z0-9])((?:I?Q[1-8]|TQ[12])(?:_K)?(?:_\d|_X{0,3}[SML])?|BF16|F16|F32)(?=[.-]|$)/i
 return file.match(quant)?.[1].toUpperCase()
}

export function parseOllamaReference(input:string){
 const unquote=(value:string)=>value.trim().replace(/^["'\x60]|["'\x60]$/g,'').trim()
 const tag=unquote(unquote(input).replace(/^ollama\s+(?:run|pull)\s+/i,''))
 const link=tag.match(/^(?:https?:\/\/)?(?:www\.)?(ollama\.com|huggingface\.co|hf\.co)\/([^?#]*)/i)
 if(!link)return /^https?:\/\//i.test(tag)?'':tag
 let path:string
 try{path=decodeURIComponent(link[2])}catch{return ''}
 const [owner,repo,action,...rest]=path.split('/')
 if(!owner||!repo)return ''
 if(link[1].toLowerCase()==='ollama.com')return owner==='library'?repo:owner+'/'+repo
 const quant=action==='blob'||action==='resolve'?ggufQuant(rest.at(-1)??''):undefined
 return 'hf.co/'+owner+'/'+repo+(quant?':'+quant:'')
}
