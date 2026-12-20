// A pure workflow builder: credential references are injected when installing.
// Secret values are never included in the exported workflow or stored in source.
import {randomUUID} from 'node:crypto';

export const deliveryValidationCode = `const b=$json.body||{};
if(Object.keys(b).some(k=>!['dry_run','session','event_id','chatId','text','file','kind'].includes(k)))throw Error('Campos de entrega inválidos');
if(b.dry_run===true){if(Object.keys(b).some(k=>!['dry_run','session'].includes(k)))throw Error('Consulta inválida');return [{json:{dry_run:true,session:b.session}}];}
if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(b.event_id)||typeof b.chatId!=='string'||!(/^[1-9]\\d{9,14}@c\\.us$/.test(b.chatId)||/^\\d[\\d-]{4,60}@g\\.us$/.test(b.chatId))||typeof b.text!=='string'||!b.text.trim()||b.text.length>4000)throw Error('Entrega inválida');
if(b.kind!==undefined&&!['rol','pickup'].includes(b.kind))throw Error('Tipo inválido');
if(b.file!==undefined&&(!b.file||typeof b.file!=='object'||b.file.mimetype!=='application/pdf'||!/^[A-Za-z0-9._-]{1,96}\\.pdf$/i.test(b.file.filename)||typeof b.file.data!=='string'||b.file.data.length>3000000||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.file.data)||!b.file.data.startsWith('JVBERi0')))throw Error('Comprovante inválido');
return [{json:{session:b.session,event_id:b.event_id,chatId:b.chatId,text:b.text,...(b.file?{file:{mimetype:'application/pdf',filename:b.file.filename,data:b.file.data}}:{})}}];`;

export function buildDeliveryWorkflow(c) {
  if (!c.credentialId || !c.wahaCredentialId || !/^[A-Za-z0-9._:-]{1,80}$/.test(c.session) ||
      c.wahaOrigin !== 'https://waha.example.invalid' || !/^\d{10,15}@c\.us$/.test(c.expectedAccount)) throw Error('Configuração da ponte inválida');
  const credential = {httpHeaderAuth: {id: c.credentialId, name: c.credentialName}};
  const waha = {httpHeaderAuth: {id: c.wahaCredentialId, name: c.wahaCredentialName}};
  const node = (name,type,parameters,x,y,typeVersion=1,extra={}) => ({id:randomUUID(),name,type:'n8n-nodes-base.'+type,typeVersion,parameters,position:[x,y],...extra});
  const condition = (leftValue) => ({conditions:{options:{caseSensitive:true,leftValue:'',typeValidation:'strict',version:2},conditions:[{id:randomUUID(),leftValue,rightValue:true,operator:{type:'boolean',operation:'true',singleValue:true}}],combinator:'and'},options:{}});
  const http = {authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',options:{timeout:10000,redirect:{redirect:{followRedirects:false}}}};
  const nodes = [
    node('Receber entrega','webhook',{httpMethod:'POST',path:'mobiliza-api-delivery',authentication:'headerAuth',responseMode:'responseNode',options:{}},0,0,2,{webhookId:randomUUID(),credentials:credential}),
    node('Validar entrega','code',{jsCode:deliveryValidationCode},220,0,2),
    node('Consultar sessão','httpRequest',{...http,url:c.wahaOrigin+'/api/sessions/'+encodeURIComponent(c.session)},440,0,4.2,{credentials:waha}),
    node('Conferir sessão','code',{jsCode:`const b=$('Validar entrega').first().json;const ready=$json.status==='WORKING'&&$json.name===${JSON.stringify(c.session)}&&$json.me?.id===${JSON.stringify(c.expectedAccount)};if(b.session!==${JSON.stringify(c.session)})throw Error('Sessão não autorizada');if(b.dry_run===true)return [{json:{dry_run:true,ready,session_status:String($json.status||'UNKNOWN'),messages_sent:0}}];if(!ready)throw Error('WhatsApp indisponível. Nenhum envio realizado');return [{json:b}];`},660,0,2),
    node('Somente consulta','if',condition('={{ $json.dry_run === true }}'),880,0,2.2),
    node('Responder saúde','respondToWebhook',{respondWith:'json',responseBody:'={{ {ready:$json.ready,session_status:$json.session_status,messages_sent:0} }}',options:{}},1100,-160,1.4),
    node('Tem PDF','if',condition('={{ !!$json.file }}'),1100,120,2.2),
    node('Entregar PDF','httpRequest',{...http,method:'POST',url:c.wahaOrigin+'/api/sendFile',sendBody:true,specifyBody:'json',jsonBody:'={{ {session:$json.session,chatId:$json.chatId,caption:$json.text,file:$json.file} }}'},1320,60,4.2,{credentials:waha}),
    node('Entregar texto','httpRequest',{...http,method:'POST',url:c.wahaOrigin+'/api/sendText',sendBody:true,specifyBody:'json',jsonBody:'={{ {session:$json.session,chatId:$json.chatId,text:$json.text} }}'},1320,240,4.2,{credentials:waha}),
    node('Conferir comprovante','code',{jsCode:`const p=typeof $json.id==='string'?$json.id:$json.id?._serialized;if(typeof p!=='string'||! /^[A-Za-z0-9@._:-]{1,200}$/.test(p))throw Error('Entrega sem confirmação');return [{json:{event_id:$('Validar entrega').first().json.event_id,provider_id:p}}];`},1540,120,2),
    node('Responder entrega','respondToWebhook',{respondWith:'json',responseBody:'={{ {event_id:$json.event_id,provider_id:$json.provider_id} }}',options:{}},1760,120,1.4),
  ];
  const edge = name => [{node:name,type:'main',index:0}];
  const connections = {};
  for (const [a,b] of [['Receber entrega','Validar entrega'],['Validar entrega','Consultar sessão'],['Consultar sessão','Conferir sessão'],['Conferir sessão','Somente consulta'],['Entregar PDF','Conferir comprovante'],['Entregar texto','Conferir comprovante'],['Conferir comprovante','Responder entrega']]) connections[a]={main:[edge(b)]};
  connections['Somente consulta']={main:[edge('Responder saúde'),edge('Tem PDF')]};
  connections['Tem PDF']={main:[edge('Entregar PDF'),edge('Entregar texto')]};
  return {name:'Mobiliza | API | Entrega de filas',nodes,connections,settings:{executionOrder:'v1',executionTimeout:40,
    saveManualExecutions:false,saveDataSuccessExecution:'none',saveDataErrorExecution:'none',saveExecutionProgress:false,availableInMCP:false}};
}
