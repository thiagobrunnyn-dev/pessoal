'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Upload,X} from 'lucide-react';
import {DOCUMENT_BATCH_LIMIT,DOCUMENT_FILE_LIMIT,PROPERTY_DOCUMENT_CATEGORIES,propertyDocumentForm,suggestPropertyDocument,uploadPropertyDocument,type PropertyDocumentCategory} from '../../lib/property-documental';

type Row={id:string;file:File;title:string;category:PropertyDocumentCategory;review:boolean;state:'pending'|'sending'|'saved'|'failed'|'uncertain';message?:string;request?:FormData};
const statuses={pending:'Pendente de revisão',sending:'Sincronizando…',saved:'Sincronizado',failed:'Erro no envio',uncertain:'Pendente de confirmação'};

export default function PropertyDocumentBatch({propertyId,destination,onClose,onFinished}:{propertyId:string;destination:string;onClose:(saved:number)=>void;onFinished:(saved:number)=>Promise<void>}){
 const [rows,setRows]=useState<Row[]>([]),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false),alive=useRef(true),input=useRef<HTMLInputElement>(null),heading=useRef<HTMLHeadingElement>(null);
 const saved=rows.filter(r=>r.state==='saved').length,uncertain=rows.some(r=>r.state==='uncertain'),remaining=rows.some(r=>r.state!=='saved');
 useEffect(()=>{alive.current=true;heading.current?.focus();heading.current?.scrollIntoView({block:'start'});return()=>{alive.current=false;};},[]);
 useEffect(()=>{if(!busy&&!uncertain&&!rows.some(r=>r.state!=='saved'))return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[rows,busy,uncertain]);

 function add(files:FileList|null){
  if(!files||lock.current||uncertain)return;
  const accepted:Row[]=[],rejected:string[]=[];
  for(const f of Array.from(files)){
   if(rows.length+accepted.length>=DOCUMENT_BATCH_LIMIT){rejected.push('Limite de '+DOCUMENT_BATCH_LIMIT+' PDFs por envio.');break;}
   if(!/\.pdf$/i.test(f.name)||(f.type&&f.type!=='application/pdf')||!f.size||f.size>DOCUMENT_FILE_LIMIT){rejected.push(f.name+': escolha um PDF de até 12 MB.');continue;}
   if([...rows,...accepted].some(r=>r.file.name===f.name&&r.file.size===f.size&&r.file.lastModified===f.lastModified)){rejected.push(f.name+': já está na lista.');continue;}
   accepted.push({id:crypto.randomUUID(),file:f,...suggestPropertyDocument(f.name),state:'pending'});
  }
  setMessage(rejected.join(' '));if(accepted.length){setRows(old=>[...old,...accepted]);setConfirmed(false);}
 }
 function edit(row:Row,change:Partial<Pick<Row,'title'|'category'|'review'>>){
  setRows(old=>old.map(r=>r.id===row.id?{...r,...change,state:'pending',message:undefined,request:undefined}:r));setConfirmed(false);
 }
 function update(row:Row,change:Partial<Row>){if(alive.current)setRows(old=>old.map(r=>r.id===row.id?{...r,...change}:r));}
 async function submit(e:FormEvent){
  e.preventDefault();if(lock.current||!confirmed||!remaining)return;
  const targets=rows.filter(r=>uncertain?r.state==='uncertain':r.state!=='saved');
  if(targets.some(r=>!r.title.trim())){setMessage('Confira os títulos dos PDFs antes de enviar.');return;}
  lock.current=true;setBusy(true);setMessage('');
  let total=saved;
  try{
   for(const row of targets){
    if(!alive.current)break;
    const request=row.request||propertyDocumentForm(propertyId,row);
    update(row,{state:'sending',message:undefined,request});
    const outcome=await uploadPropertyDocument(request);
    if(outcome.state==='saved')total++;
    update(row,{...outcome,request:outcome.state==='uncertain'?request:undefined});
   }
   if(!alive.current)return;
   if(total===rows.length)await onFinished(total);
   else setMessage(total+' de '+rows.length+' PDF(s) anexado(s). Confira os arquivos restantes abaixo.');
  }finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 return <section className="panel mural-form mural-batch">
  <div className="mural-list-heading"><h2 ref={heading} tabIndex={-1}>Anexar documentos</h2><button type="button" className="button secondary" aria-label="Fechar envio de documentos" disabled={busy||uncertain} onClick={()=>{if(!remaining||window.confirm('Fechar sem enviar os PDFs restantes? Os já anexados serão mantidos.'))onClose(saved);}}><X size={18}/></button></div>
  <p className="mural-context"><strong>Destino:</strong> {destination}</p>
  <form onSubmit={submit}>
   <div className="mural-file"><input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden onChange={e=>{add(e.currentTarget.files);e.currentTarget.value='';}}/><button type="button" className="button secondary" disabled={busy||uncertain||rows.length>=DOCUMENT_BATCH_LIMIT} onClick={()=>input.current?.click()}><Upload size={17}/>{rows.length?'Escolher mais PDFs':'Escolher PDFs'}</button><p>Até {DOCUMENT_BATCH_LIMIT} PDFs por envio, de até 12 MB e 80 páginas cada. O título e o tipo são sugeridos pelo nome do arquivo, não pelo conteúdo.</p></div>
   {message&&<p role="status">{message}</p>}
   <ol className="mural-batch-list">{rows.map((row,i)=><li key={row.id} className="mural-card">
    <div className="mural-batch-file"><strong>{row.file.name}</strong><span className="pill neutral" role="status">{statuses[row.state]}</span></div>
    {row.review&&row.state==='pending'&&<p className="mural-meta">Não deu para sugerir um tipo com segurança. Confira se é “Outros” ou selecione o tipo.</p>}
    <fieldset disabled={busy||uncertain||row.state==='saved'}><div className="two-col">
     <label className="field"><span>Título do PDF {i+1}</span><input required maxLength={160} value={row.title} onChange={e=>edit(row,{title:e.target.value})}/></label>
     <label className="field"><span>Tipo do PDF {i+1}</span><select value={row.category} onChange={e=>edit(row,{category:e.target.value as PropertyDocumentCategory,review:false})}>{PROPERTY_DOCUMENT_CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></label>
    </div></fieldset>
    {row.message&&<p className="mural-meta">{row.message}</p>}
    {row.state!=='saved'&&<button type="button" className="text-button" disabled={busy||uncertain} onClick={()=>{setRows(old=>old.filter(r=>r.id!==row.id));setConfirmed(false);setMessage('');}}>Remover da seleção</button>}
   </li>)}</ol>
   {rows.length>0&&<><label className="mural-confirm"><input type="checkbox" checked={confirmed} disabled={busy||uncertain} onChange={e=>setConfirmed(e.target.checked)}/><span>Conferi os arquivos, os tipos e o imóvel de destino.</span></label><button className="button" type="submit" disabled={!confirmed||busy||!remaining}>{busy?'Enviando PDFs…':uncertain?'Conferir envios':saved?'Enviar PDFs restantes':'Anexar PDFs'}</button></>}
  </form>
 </section>;
}
