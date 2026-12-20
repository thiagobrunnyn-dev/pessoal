'use client';
import {useEffect,useRef,useState} from 'react';
import {ArchiveRestore,ChevronDown,LockKeyhole,RefreshCw,Trash2} from 'lucide-react';
import './operational-test-trash.css';

type TestItem = {
  type:'maintenance'|'request_intake';
  id:string;
  label:string;
  detail:string;
  revision:number;
  deletedAt:string|null;
  canDelete:boolean;
};

const endpoint='/api/operational-test-trash';
const stamp=(value:string)=>new Date(value).toLocaleString('pt-BR',{timeZone:'America/Belem'});
const allowed=(item:TestItem)=>item.deletedAt!==null || item.canDelete===true;

export default function OperationalTestTrash(){
  const [items,setItems]=useState<TestItem[]|null>(null);
  const [selected,setSelected]=useState<TestItem|null>(null);
  const [busy,setBusy]=useState<'loading'|'saving'|null>(null);
  const [notice,setNotice]=useState(''),[error,setError]=useState('');
  const opened=useRef(false),saving=useRef(false),read=useRef<AbortController|null>(null);
  useEffect(()=>()=>{opened.current=false;read.current?.abort();},[]);

  async function load(){
    if(!opened.current||saving.current)return;
    read.current?.abort();
    const controller=new AbortController();
    read.current=controller;
    setBusy('loading');setError('');setSelected(null);setItems(null);
    try{
      const response=await fetch(endpoint,{cache:'no-store',signal:controller.signal});
      const result=await response.json() as {items?:TestItem[];error?:string};
      if(!response.ok||!Array.isArray(result.items))throw new Error(result.error||'Não foi possível consultar os testes.');
      if(!controller.signal.aborted)setItems(result.items);
    }catch(cause){
      if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'Não foi possível consultar os testes.');
    }finally{
      if(!controller.signal.aborted)setBusy(null);
    }
  }

  async function confirm(item:TestItem){
    if(saving.current||busy||!opened.current||item!==selected||!allowed(item))return;
    const restoring=item.deletedAt!==null;
    saving.current=true;
    setBusy('saving');setError('');setNotice('');
    try{
      const response=await fetch(endpoint,{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          type:item.type,id:item.id,revision:item.revision,action:restoring?'restore':'delete',
          expectedDeletedAt:item.deletedAt,confirmed:true
        })
      });
      const result=await response.json() as {ok?:boolean;error?:string};
      if(!response.ok||result.ok!==true)throw new Error(result.error||'Não foi possível confirmar a alteração.');
      if(opened.current)setNotice(item.label+(restoring?' voltou aos registros ativos.':' foi movido para a lixeira.'));
    }catch(cause){
      if(opened.current){
        setSelected(null);setItems(null);
        setError((cause instanceof Error?cause.message:'Não foi possível confirmar a alteração.')+' Atualize a lista antes de tentar novamente.');
      }
      return;
    }finally{
      saving.current=false;
      setBusy(null);
    }
    await load();
  }

  return <details className="test-trash no-print" onToggle={event=>{
    opened.current=event.currentTarget.open;
    if(opened.current){void load();return;}
    read.current?.abort();
    setSelected(null);setItems(null);setNotice('');setError('');
    if(!saving.current)setBusy(null);
  }}>
    <summary><Trash2 size={19} aria-hidden="true"/>Testes e simulações<ChevronDown size={18} aria-hidden="true"/></summary>
    <div className="test-trash-body">
      <div className="test-trash-intro">
        <p>Revise cada registro antes de movê-lo para a lixeira. Ele sai das listas ativas, mas o histórico e os anexos ficam preservados para restauração. Nenhuma dessas ações envia avisos.</p>
        <button type="button" className="button secondary" disabled={!!busy} onClick={()=>{setNotice('');void load();}}>
          <RefreshCw size={16} aria-hidden="true"/>Atualizar lista
        </button>
      </div>
      {notice&&<p role="status" className="visit-success">{notice}</p>}
      {error&&<p role="alert" className="error">{error}</p>}
      {busy==='loading'&&<p role="status" className="muted">Consultando testes e simulações…</p>}
      {items&&[false,true].map(restoring=>{
        const group=items.filter(item=>(item.deletedAt!==null)===restoring);
        return <section className="test-trash-group" key={String(restoring)}>
          <h2>{restoring?'Lixeira':'Ativos'} <span>{group.length}</span></h2>
          {!group.length&&<p className="muted">{restoring?'A lixeira está vazia.':'Nenhum teste ativo identificado.'}</p>}
          {group.map(item=>{
            const choosing=selected===item;
            return <article key={item.type+'-'+item.id} className="test-trash-item">
              <div>
                <small>{item.type==='maintenance'?'Manutenção':'Solicitação'}</small>
                <h3>{item.label}</h3>
                <p>{item.detail}</p>
                {item.deletedAt&&<p>Movido para a lixeira em {stamp(item.deletedAt)} (Belém)</p>}
              </div>
              {!allowed(item)?<p className="test-trash-lock"><LockKeyhole size={16} aria-hidden="true"/>Bloqueado por vínculo de trabalho.</p>:
                <button type="button" className="button secondary" aria-expanded={choosing} disabled={!!busy}
                  onClick={()=>{setNotice('');setSelected(choosing?null:item);}}>
                  {restoring?<ArchiveRestore size={16} aria-hidden="true"/>:<Trash2 size={16} aria-hidden="true"/>}
                  {restoring?'Restaurar':'Mover para a lixeira'}
                </button>}
              {choosing&&<div className="test-trash-confirm" role="group" aria-label={restoring?'Confirmar restauração':'Confirmar movimentação'}>
                <p>{restoring?'Restaurar':'Mover'} <strong>{item.label}</strong> {restoring?'para a lista de ativos?':'para a lixeira?'}</p>
                <div>
                  <button type="button" className="button secondary" disabled={!!busy} onClick={()=>setSelected(null)}>Cancelar</button>
                  <button type="button" className="button" disabled={!!busy} onClick={()=>void confirm(item)}>
                    {busy==='saving'?'Salvando…':restoring?'Confirmar restauração':'Confirmar envio à lixeira'}
                  </button>
                </div>
              </div>}
            </article>;
          })}
        </section>;
      })}
    </div>
  </details>;
}
