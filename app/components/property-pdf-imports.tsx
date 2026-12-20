'use client';
import {useEffect,useRef,useState} from 'react';
import type {PdfTechnicalPreview} from '../../lib/inspection-pdf-import-model';
import './property-pdf-imports.css';
type Row=Record<string,any>;
async function api(propertyId:string,form?:FormData,signal?:AbortSignal){const r=await fetch('/api/inspection-pdf-imports?'+new URLSearchParams({property_id:propertyId}),{method:form?'POST':'GET',credentials:'same-origin',cache:'no-store',body:form,signal});const d=await r.json() as Row;if(!r.ok)throw new Error(d.error||'Não foi possível consultar os PDFs.');return d;}
function useImports(propertyId:string){const [data,setData]=useState<Row|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);const generation=useRef(0);async function load(){const n=++generation.current;setLoading(true);setError('');try{const d=await api(propertyId);if(n===generation.current)setData(d);}catch(e){if(n===generation.current)setError((e as Error).message);}finally{if(n===generation.current)setLoading(false);}}useEffect(()=>{void load();const refresh=(e:Event)=>{if((e as CustomEvent).detail===propertyId)void load();};window.addEventListener('inspection-pdf-imported',refresh);return()=>{generation.current++;window.removeEventListener('inspection-pdf-imported',refresh);};},[propertyId]);return {data,error,loading,load};}
const original=(id:string)=>'/api/inspection-pdf-imports?file='+encodeURIComponent(id);
type PendingFile={revision:number;scope:number;file:File;requestId:string;state:'pending'|'saved'|'failed';message:string};
export default function PropertyPdfImports({propertyId}:{propertyId:string}){
 return <PdfList key={propertyId} propertyId={propertyId}/>;
}
function PdfList({propertyId}:{propertyId:string}){
 const {data,error,loading,load}=useImports(propertyId),picker=useRef<HTMLInputElement>(null),alive=useRef(true),inFlight=useRef(false);
 const [busy,setBusy]=useState(false),[pending,setPending]=useState<PendingFile[]>([]),[notice,setNotice]=useState('');
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const unresolved=pending.some(row=>row.state!=='saved');
 useEffect(()=>{
  if(!unresolved)return;
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[unresolved]);
 async function attach(files:PendingFile[]){
  if(inFlight.current||!data||data.property.archived_at||data.property.id!==propertyId)return;
  inFlight.current=true;setBusy(true);setNotice('');
  const batch=files.map(row=>({...row}));
  try{
   for(const row of batch){
    if(!alive.current)break;
    if(row.state==='saved')continue;
    row.message='Sincronizando…';
    setPending(batch.map(r=>({...r})));
    try{
     const form=new FormData();
     form.set('file',row.file);form.set('property_id',propertyId);
     form.set('property_revision',String(row.revision));form.set('scope_version',String(row.scope));
     form.set('request_id',row.requestId);form.set('mode','attachment_only');form.set('confirmed','yes');
     const result=await api(propertyId,form);
     if(!result?.id)throw new TypeError();
     row.state='saved';row.message=result.alreadySaved?'Sincronizado. Já anexado, sem duplicar.':'Sincronizado.';
    }catch(e){
     row.state='failed';
     row.message=e instanceof TypeError||e instanceof SyntaxError?'Pendente de confirmação. Tente novamente com o mesmo arquivo.':'Erro no envio. '+(e as Error).message;
    }
    if(alive.current)setPending(batch.map(r=>({...r})));
   }
   if(alive.current){
    await load();
    if(alive.current)setNotice(batch.every(r=>r.state==='saved')?'PDFs anexados. Os arquivos originais foram preservados.':'Mantenha a tela aberta. Ao reconectar, tente novamente apenas os PDFs pendentes.');
   }
  }finally{inFlight.current=false;if(alive.current)setBusy(false);}
 }
 function choose(files:File[]){if(!files.length||!data||inFlight.current)return;
 if(unresolved&&!window.confirm('Há PDFs pendentes. Substituir a seleção e descartar as tentativas pendentes?'))return;if(files.length>10||files.some(f=>!f.name.toLowerCase().endsWith('.pdf')||f.type&&f.type!=='application/pdf'||!f.size||f.size>12*1024*1024)){setNotice('Selecione até 10 PDFs, com até 12 MB cada.');return;}const rows=files.map(file=>({file,revision:data.property.revision,scope:data.property.scope_version,requestId:crypto.randomUUID(),state:'pending' as const,message:'Pendente de envio.'}));setPending(rows);void attach(rows);}
 return <section className="panel pdf-imports" id="vistorias"><span id="pdfs-vistoria" aria-hidden="true"/><div className="pdf-import-heading"><div><h2>Vistorias do imóvel</h2><p>PDFs originais anexados, sem extrair dados ou alterar o conteúdo.</p></div><input ref={picker} type="file" accept="application/pdf,.pdf" multiple hidden disabled={busy||loading||!data||!!data?.property.archived_at} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';choose(files);}}/><button className="button" disabled={!data||loading||busy||!!data?.property.archived_at} onClick={()=>picker.current?.click()}>{busy?'Anexando PDFs…':'Anexar PDFs'}</button></div><p className="muted">No iPhone: Arquivos → Google Drive, se estiver habilitado no app Arquivos. Selecione até 10 PDFs por vez.</p>{data&&<p><strong>{data.property.name}</strong> · {data.property.address}</p>}{error&&<p className="error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{pending.length>0&&<ul aria-live="polite">{pending.map(r=><li key={r.requestId}>{r.file.name}: {r.message}</li>)}</ul>}{!busy&&pending.some(r=>r.state==='failed')&&<button className="button secondary" disabled={!data||loading} onClick={()=>void attach(pending)}>Tentar novamente os não concluídos</button>}{loading&&<p>Carregando PDFs…</p>}{!loading&&data&&!data.imports.length&&<p>Nenhum PDF anexado a este imóvel.</p>}{data?.imports.map((r:Row)=><article key={r.id} className="pdf-import-record"><h3>{r.technical.filename||[r.technical.fields?.type,r.technical.fields?.code].filter(Boolean).join(' · ')||'PDF de vistoria'}</h3><p>{r.pages} páginas · anexado em {new Date(r.created_at).toLocaleDateString('pt-BR',{timeZone:'America/Belem'})}</p><a className="button secondary" href={original(r.id)}>Abrir / baixar PDF original</a>{r.technical.mode!=='attachment_only'&&<details><summary>Dados históricos da importação anterior</summary><p>Dados antigos preservados; novos anexos não fazem leitura automática.</p><p>Data: {r.technical.fields?.date||'Não informada'} · Unidade: {r.technical.fields?.unit||'Não informada'}</p><p>Endereço: {r.technical.fields?.address||'Não informado'}</p>{r.association_note&&<p>{r.association_note}</p>}{(r.technical.warnings||[]).map((w:string,i:number)=><p key={i}>{w}</p>)}<ul>{(r.technical.items||[]).map((it:PdfTechnicalPreview['items'][number],i:number)=><li key={i}>{it.environment||'Sem ambiente'} · {it.name} · quantidade {it.quantity??'não informada'} · {it.condition||'condição não informada'} · página {it.page}{it.note?' · '+it.note:''}</li>)}</ul></details>}</article>)}</section>;
}
export type PdfProposal={sourceId:string;sourceCode:string;item:PdfTechnicalPreview['items'][number]};
export function PdfInventoryProposals({propertyId,disabled,onReview}:{propertyId:string;disabled:boolean;onReview:(items:PdfProposal[])=>void}){const {data,error,loading,load}=useImports(propertyId),[selected,setSelected]=useState<string[]>([]);const proposals:PdfProposal[]=(data?.imports||[]).flatMap((r:Row)=>r.technical.items.map((item:PdfProposal['item'])=>({sourceId:r.id,sourceCode:r.technical.fields.code||'PDF',item})));return <details className="pdf-inventory-proposals"><summary>Sugestões dos PDFs de vistoria ({proposals.length})</summary><p>Selecione apenas móveis/equipamentos conferidos. A revisão abre um rascunho aditivo, sem substituir itens existentes. Nada é salvo sem a confirmação do inventário.</p>{error&&<p className="error">{error}</p>}{loading&&<p>Carregando sugestões…</p>}<button type="button" className="button secondary" disabled={loading||disabled} onClick={()=>void load()}>Atualizar PDFs</button>{!loading&&!proposals.length&&<p>Nenhuma sugestão de mobília extraída. PDFs sem texto ficam disponíveis em PDFs de vistoria importados.</p>}{proposals.map((p,i)=>{const key=p.sourceId+':'+i;return <label className="confirm" key={key}><input type="checkbox" disabled={disabled} checked={selected.includes(key)} onChange={e=>setSelected(s=>e.target.checked?[...s,key]:s.filter(x=>x!==key))}/><span>{p.item.environment||'Sem ambiente'} · {p.item.name} · quantidade {p.item.quantity??'não informada'} · página {p.item.page} · {p.sourceCode}</span></label>;})}<button type="button" className="button" disabled={disabled||!selected.length} onClick={()=>{onReview(proposals.filter((p,i)=>selected.includes(p.sourceId+':'+i)));setSelected([]);}}>Revisar selecionados no inventário</button></details>;}
