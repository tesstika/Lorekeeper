import {memo} from 'react'
import {Marked} from 'marked'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import json from 'highlight.js/lib/languages/json'
hljs.registerLanguage('javascript',javascript)
hljs.registerLanguage('python',python)
hljs.registerLanguage('json',json)
const markdown=new Marked({breaks:true,renderer:{
 image:({text})=>text,
 html:()=>'',code:({text,lang})=>'<pre><code>'+ (lang&&hljs.getLanguage(lang)?hljs.highlight(text,{language:lang}).value:hljs.highlightAuto(text).value)+'</code></pre>'
}})
export const Prose=memo(function Prose({text}:{text:string}){
 const html=markdown.parse(text.replace(/^([“"«][^\n]+)$/gm,'> $1'),{async:false})
 return <div className="prose" dangerouslySetInnerHTML={{__html:DOMPurify.sanitize(html,{USE_PROFILES:{html:true},FORBID_TAGS:['img','style','video','audio','iframe','form','input'],FORBID_ATTR:['style']})}}/>
})
