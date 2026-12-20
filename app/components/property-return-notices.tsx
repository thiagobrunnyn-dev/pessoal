'use client';
import {ChevronRight,NotebookText} from 'lucide-react';
import {useCallback,useEffect,useId,useRef,useState,type FormEvent} from 'react';

const route='/api/property-return-notices';
type Notice={id:string;planned_on:string;responsible:string;received_by:string|null;received_on:string|null;received_time:string|null;recorded_at:string|null;status:string;noticeUrl:string|null;receiptUrl:string|null};
type View={property:{name:string;address:string;archived:boolean;revision:number;scopeVersion:number};today:string;notices:Notice[];more:boolean};
const fmt=(s:string|null)=>s?s.split('-').reverse().join('/'):'';
async function payload<T=unknown>(r:Response):Promise<T>{const d=await r.json().catch(()=>null);if(!r.ok||!d)throw new Error(d&&typeof d==='object'&&'error' in d&&typeof d.error==='string'?d.error:'Não foi possível carregar os avisos.');return d as T;}
export default function PropertyReturnNotices({propertyId}:{propertyId:string}){
 const [expanded,setExpanded]=useState(false);
 const [data,setData]=useState<View|null>(null),[problem,setProblem]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[mode,setMode]=useState<'plan'|'manual'|'receipt'|null>(null),[file,setFile]=useState<File|null>(null);
 const posting=useRef(false),opId=useRef(''),camera=useRef<HTMLInputElement>(null),picker=useRef<HTMLInputElement>(null),heading=useRef<HTMLHeadingElement>(null);
 const formLabel=useId(),title=useId(),fileHelp=useId();
 const load=useCallback(async(signal?:AbortSignal)=>{const d=await payload<View>(await fetch(route+'?property_id='+encodeURIComponent(propertyId),{cache:'no-store',signal}));
 if(!signal?.aborted){setData(d);setProblem('');}},[propertyId]);
 useEffect(()=>{const controller=new AbortController();void load(controller.signal).catch(e=>{if(!controller.signal.aborted)setProblem(e.message);});return ()=>controller.abort();},[load]);
 useEffect(()=>{
  const openFromLink=()=>{if(window.location.hash==='#avisos-imovel')setExpanded(true);};
  openFromLink();window.addEventListener('hashchange',openFromLink);return ()=>window.removeEventListener('hashchange',openFromLink);
 },[]);
 useEffect(()=>{if(mode)heading.current?.focus();},[mode]);
 const latest=data?.notices[0],active=latest&&!latest.recorded_at?latest:null;
 const publishedNotice=active?.noticeUrl&&!data?.property.archived?active:null;
 const intro=active?active.status:latest?.status??'Nenhuma devolução registrada';
 const toggle=(m:'plan'|'manual'|'receipt'|null)=>{if(posting.current)return;setMode(m);setFile(null);setProblem('');setMessage('');opId.current='';};
 const pick=(selected:File|null)=>{if(!selected)return;if(selected.size>4*1024*1024){setProblem('Escolha um arquivo de até 4 MB.');setFile(null);return;}setFile(selected);setProblem('');};
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(posting.current||!data||!mode||data.property.archived)return;
  if(mode!=='manual'&&(!file||(mode==='receipt'&&!active))){setProblem(mode==='plan'?'Anexe o aviso original para salvar.':'Anexe o recibo de entrega para salvar.');return;}
  const f=new FormData(e.currentTarget),base={property_id:propertyId,revision:data.property.revision,scope_version:data.property.scopeVersion};
  if(!opId.current)opId.current=crypto.randomUUID();
  posting.current=true;setBusy(true);setProblem('');setMessage('');
  try{
   if(mode==='manual'){
    await payload(await fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...base,id:opId.current,planned_on:f.get('planned_on'),responsible:f.get('responsible')})}));
   }else if(mode==='plan'&&file){
    for(const [k,v] of Object.entries(base))f.set(k,String(v));
    f.set('id',opId.current);f.set('notice',file);
    await payload(await fetch(route,{method:'POST',body:f}));
   }else if(active&&file){
    for(const [k,v] of Object.entries(base))f.set(k,String(v));
    f.set('id',active.id);f.set('request_id',opId.current);f.set('receipt',file);
    await payload(await fetch(route,{method:'POST',body:f}));
   }
   setMode(null);setFile(null);opId.current='';
   setMessage(mode==='receipt'?'Entrega das chaves registrada. Vistoria e cobrança não foram alteradas.':mode==='manual'?'Previsão registrada sem aviso original. Nenhum aviso externo foi enviado.':'Aviso anexado e previsão registrada. Nenhum aviso externo foi enviado.');
   try{await load();}catch{setData(null);setProblem('O registro foi salvo. Recarregue os avisos para ver o novo status.');}
  }catch(e){setProblem(e instanceof Error?e.message:'Não foi possível confirmar o registro.');}
  finally{posting.current=false;setBusy(false);}
 }
 return <div id="avisos-imovel" className="property-notices-widget no-print">
  <button className="property-overview-notices" type="button" aria-expanded={expanded} aria-controls="avisos-imovel-detalhes" onClick={()=>setExpanded(v=>!v)}>
   <NotebookText aria-hidden="true"/>Avisos e devoluções<ChevronRight className="property-overview-chevron" aria-hidden="true"/>
  </button>
  {publishedNotice&&<button className="property-overview-notice-alert" type="button" aria-expanded={expanded} aria-controls="avisos-imovel-detalhes" onClick={()=>setExpanded(v=>!v)}>
   <strong>Aviso de devolução</strong>
   <span>Previsão: {fmt(publishedNotice.planned_on)} · Responsável: {publishedNotice.responsible}</span>
  </button>}
  <section id="avisos-imovel-detalhes" hidden={!expanded} className="property-return" aria-labelledby={title}>
  <div className="return-top"><div><p className="return-eyebrow">FICHA DO IMÓVEL</p><h2 id={title}>Avisos de devolução</h2><p className="return-muted">Acompanhe a previsão e registre a entrega das chaves aqui mesmo.</p></div></div>
  {!data&&!problem&&<p className="return-muted" role="status">Carregando avisos…</p>}
  {message&&<p className="return-note" role="status">{message}</p>}
  {problem&&<div className="return-error"><p role="alert">{problem}</p>{!busy&&<button type="button" className="return-secondary" onClick={()=>{toggle(null);void load().catch(e=>setProblem(e.message));}}>Atualizar avisos</button>}</div>}
  {data&&<>
   <div className="return-card">
    <span className={'return-badge'+(!active&&latest?' return-done':'')}>{active?'DEVOLUÇÃO PREVISTA':latest?'ENTREGA REGISTRADA':'SEM PREVISÃO EM ABERTO'}</span>
    <h3>{intro}</h3>
    <p className="return-muted">{active?'Confirme a entrega e anexe o recibo na ficha deste imóvel.':latest?'O comprovante da última entrega está nesta ficha.':'Anexe o aviso original e informe a data prevista e o responsável.'}</p>
    {data.property.address&&<p className="return-address">{data.property.address}</p>}
    {latest&&<dl className="return-summary"><div><dt>Data prevista</dt><dd>{fmt(latest.planned_on)}</dd></div><div><dt>Responsável</dt><dd>{latest.responsible}</dd></div>{latest.recorded_at&&<div><dt>Recebido por</dt><dd>{latest.received_by} · {fmt(latest.received_on)} às {latest.received_time}</dd></div>}</dl>}
    <div className="return-actions">
     {!data.property.archived&&!mode&&<button className="return-primary" type="button" onClick={()=>toggle(active?'receipt':'plan')}>{active?'Registrar entrega':'Anexar aviso de devolução'}</button>}
     {!data.property.archived&&!mode&&!active&&<button className="return-secondary" type="button" onClick={()=>toggle('manual')}>Cadastrar previsão sem anexo</button>}
     {!!latest?.noticeUrl&&<a className="return-secondary" href={latest.noticeUrl}>Baixar aviso original</a>}
     {!!latest?.receiptUrl&&<a className="return-secondary" href={latest.receiptUrl}>Baixar recibo</a>}
    </div>
    {latest&&!latest.noticeUrl&&<p className="return-muted">Aviso original não anexado.</p>}
    {data.property.archived&&<p className="return-muted">Imóvel arquivado. Os registros anteriores permanecem para consulta.</p>}
   </div>
   {mode&&<form className="return-form" onSubmit={submit} aria-labelledby={formLabel}>
     <h3 id={formLabel} ref={heading} tabIndex={-1}>{mode==='plan'?'Anexar aviso de devolução':mode==='manual'?'Cadastrar previsão sem anexo':'Registrar entrega'}</h3>
     <p className="return-muted">{data.property.name}{data.property.address?' · '+data.property.address:''}</p>
     {mode!=='receipt'?<div className="return-fields">
      <label>Data prevista<input type="date" name="planned_on" required/></label>
      <label>Responsável<input name="responsible" maxLength={120} required placeholder="Nome ou função"/></label>
     </div>:<>
      <label>Quem recebeu as chaves?<input name="received_by" required maxLength={120} placeholder="Nome do recebedor"/></label>
      <div className="return-fields">
       <label>Data da entrega<input type="date" name="received_on" max={data.today} required/></label>
       <label>Hora da entrega<input type="time" name="received_time" required/></label>
      </div>
     </>}
     {mode!=='manual'&&<>
      <span className="return-file-label">{mode==='plan'?'Aviso original':'Recibo de entrega'}</span>
      <div className="return-actions">
       <input ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={e=>{pick(e.target.files?.[0]??null);e.target.value='';}}/>
       <input ref={picker} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={e=>{pick(e.target.files?.[0]??null);e.target.value='';}}/>
       <button type="button" className="return-secondary" disabled={busy} aria-describedby={fileHelp} onClick={()=>camera.current?.click()}>Tirar foto</button>
       <button type="button" className="return-secondary" disabled={busy} aria-describedby={fileHelp} onClick={()=>picker.current?.click()}>Anexar arquivo</button>
      </div>
      <p id={fileHelp} aria-live="polite" className="return-muted">{file?file.name:mode==='plan'?'Aviso obrigatório. PDF, JPG, PNG ou WebP de até 4 MB.':'Recibo obrigatório. PDF, JPG, PNG ou WebP de até 4 MB.'}</p>
     </>}
     <div className="return-actions">
      <button className="return-primary" disabled={busy} type="submit">{busy?'Salvando…':mode==='plan'?'Salvar aviso e previsão':mode==='manual'?'Salvar previsão sem anexo':'Salvar entrega'}</button>
      <button className="return-secondary" type="button" disabled={busy} onClick={()=>toggle(null)}>Cancelar</button>
     </div>
   </form>}
   <h3 className="return-tracking-title">Acompanhamento da devolução</h3>
   <div className="return-tracking">
    <div><strong>Chaves</strong><span>{active?(active.status==='Entrega não confirmada'?active.status:'A confirmar'):latest?'Entregues':'Sem registro'}</span></div>
    <div><strong>Vistoria</strong><a href="#vistorias-imovel">Consultar vistorias</a></div>
    <div><strong>Cobrança</strong><span>Controle separado</span></div>
   </div>
   {data.notices.length>1&&<details className="return-history"><summary>Registros anteriores{data.more?' · últimos 15 na ficha':''}</summary><ul>{data.notices.slice(1).map(r=><li key={r.id}><span>{fmt(r.planned_on)} · {r.status}</span>{r.noticeUrl&&<a href={r.noticeUrl}>Baixar aviso original</a>}{!r.noticeUrl&&<span>Aviso original não anexado</span>}{r.receiptUrl&&<a href={r.receiptUrl}>Baixar recibo</a>}</li>)}</ul></details>}
  </>}
  </section>
 </div>;
}
