'use client';
/* eslint-disable @next/next/no-html-link-for-pages -- Native navigation is required by the deployed Worker router. */
/* eslint-disable @next/next/no-img-element -- The shared fixed-size local logo follows the existing app header. */
import {dailySeries} from '../components/metric-series';
import MetricChart from '../components/metric-chart';

import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {ArrowLeft, ClipboardList, MessageCircle, RefreshCw, Send, Users, X} from 'lucide-react';
import {NOTICE_EVENT_LABELS, NOTICE_STATUS_LABELS, NOTICE_TARGET_LABELS, type RequestNoticeItem} from '../../lib/request-notices';
import {
  CATEGORY_LABELS, OUTBOX_LABELS, SENTIMENT_LABELS, STATUS_LABELS, URGENCY_LABELS,
  type GroupRole, type RequestStatus, type WhatsappChat, type WhatsappMessage, type WhatsappOutboxItem, type WhatsappRequest, type WhatsappSummary,
} from '../../lib/whatsapp';
import './whatsapp.css';
import './whatsapp.dark.css';

type Totals = {monitored_chats: number; messages_today: number; open_requests: number; urgent_requests: number; queued_outbox: number; failed_outbox: number; pending_analysis: number; last_capture_at: string | null};
type Overview = {chats: WhatsappChat[]; chats_limited: boolean; totals: Totals; summaries: WhatsappSummary[]; properties: {id: string; name: string}[]; can_manage: boolean; retention_days: number; today: string};
type ChatData = {chat: WhatsappChat; messages: WhatsappMessage[]; has_more: boolean; requests: WhatsappRequest[]; summaries: WhatsappSummary[]; can_manage: boolean};
type RequestsData = {requests: WhatsappRequest[]; counts: {total: number; urgent: number; unassigned: number}; next_cursor: string | null};
type OutboxData = {items: WhatsappOutboxItem[]; notices: RequestNoticeItem[]};
type Tab = 'overview' | 'chats' | 'requests' | 'outbox';
// The two roles an administrator gives to a group, with the texts of their controls.
const GROUP_ROLE_TEXT: Record<GroupRole, {badge: string; on: string; off: string; help: string; confirm: string; given: string; taken: string}> = {
  requests: {
    badge: 'Grupo geral de solicitações', on: 'Usar como grupo geral de solicitações', off: 'Deixar de usar como grupo geral',
    help: 'O grupo geral recebe os avisos das solicitações cujo imóvel não tem grupo vinculado. Só um grupo tem essa função.',
    confirm: 'Usar este grupo como grupo geral de solicitações? Ele passa a receber os avisos das solicitações cujo imóvel não tem grupo. Se outro grupo tinha essa função, deixa de ter.',
    given: 'Grupo geral de solicitações definido.', taken: 'Este grupo deixou de ser o grupo geral de solicitações.',
  },
  management: {
    badge: 'Gestão', on: 'Usar como grupo da gestão (assistente Mobi)', off: 'Deixar de usar como grupo da gestão',
    help: 'O grupo da gestão é onde o assistente Mobi conversa com os gestores. O painel não envia nada sozinho para ele, e não é preciso acompanhá-lo. Só um grupo tem essa função.',
    confirm: 'Usar este grupo como grupo da gestão? O assistente Mobi passa a responder nele. Se outro grupo tinha essa função, deixa de ter.',
    given: 'Grupo da gestão definido.', taken: 'Este grupo deixou de ser o grupo da gestão.',
  },
};
const chatRoles = (chat: WhatsappChat): GroupRole[] => [...(chat.requests_default ? ['requests' as const] : []), ...(chat.management_default ? ['management' as const] : [])];
function RoleBadges({chat}: {chat: WhatsappChat}) {
  const roles = chatRoles(chat);
  return roles.length ? <p className="wa-topics">{roles.map(role => <span key={role} className="pill neutral">{GROUP_ROLE_TEXT[role].badge}</span>)}</p> : null;
}

const errorText = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
const dateTime = (value: string) => new Date(value).toLocaleString('pt-BR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
const dayText = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('pt-BR', {day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'});
const count = (total: number, one: string, many: string) => total + ' ' + (total === 1 ? one : many);
const urgencyPill = {high: 'danger', normal: 'warning', low: 'neutral'} as const;
const statusPill = {detected: 'warning', accepted: 'ok', done: 'neutral', dismissed: 'neutral'} as const;
const outboxPill = {queued: 'warning', sending: 'warning', sent: 'ok', failed: 'danger', cancelled: 'neutral'} as const;

async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  let data: unknown;
  try {data = await response.json();} catch {throw new Error(fallback);}
  if (!data || typeof data !== 'object') throw new Error(fallback);
  if (!response.ok) throw new Error('error' in data && typeof data.error === 'string' ? data.error : fallback);
  return data as T;
}
async function query<T>(params: Record<string, string>, signal?: AbortSignal) {
  return readResponse<T>(await fetch('/api/whatsapp?' + new URLSearchParams(params), {cache: 'no-store', signal}), 'Não foi possível carregar a central.');
}
async function act<T>(body: Record<string, unknown>) {
  const response = await fetch('/api/whatsapp', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(20000)});
  return readResponse<T>(response, 'Não foi possível confirmar. Atualize a central antes de repetir.');
}

/** Carrega uma consulta e a recarrega quando `reload` é chamado ou os parâmetros mudam. */
function useQuery<T>(params: Record<string, string> | null) {
  const key = params ? JSON.stringify(params) : '';
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!!params);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      query<T>(JSON.parse(key), controller.signal)
        .then(result => {if (!controller.signal.aborted) {setData(result); setError('');}})
        .catch(cause => {if (!controller.signal.aborted) setError(errorText(cause, 'Não foi possível carregar a central.'));})
        .finally(() => {if (!controller.signal.aborted) setLoading(false);});
    }, 0);
    return () => {window.clearTimeout(timer); controller.abort();};
  }, [key, version]);
  const reload = useCallback(() => setVersion(current => current + 1), []);
  return {data: key ? data : null, error, loading, reload};
}

export default function WhatsappCentral({displayName, accessTitle}: {displayName: string; accessTitle: string}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [chatId, setChatId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const overview = useQuery<Overview>({view: 'overview'});
  const reloadOverview = overview.reload;
  // A central acompanha conversas em andamento: atualiza o resumo a cada minuto com a aba visível.
  useEffect(() => {
    const timer = window.setInterval(() => {if (document.visibilityState === 'visible') reloadOverview();}, 60000);
    return () => window.clearInterval(timer);
  }, [reloadOverview]);
  const done = useCallback((message: string) => {setNotice(message); reloadOverview();}, [reloadOverview]);
  const data = overview.data, totals = data?.totals;
  const tabs: [Tab, string, number | undefined][] = [['overview', 'Visão geral', undefined], ['chats', 'Grupos', totals?.monitored_chats], ['requests', 'Solicitações', totals?.open_requests], ['outbox', 'Envios', totals?.queued_outbox]];

  return <>
    <header className="topbar">
      <a className="brand" href="/"><img src="/mobiliza-logo-0cff20bedde7.jpeg" width={48} height={48} alt="Mobiliza Facilities"/><span>MOBILIZA GESTÃO<br/><strong>Central do WhatsApp</strong></span></a>
      <span className="clean-header-label">{accessTitle} · {displayName}</span>
    </header>
    <main className="shell work-orders-shell wa-shell">
      <a className="nav-back" href="/"><ArrowLeft size={19}/>Voltar ao painel</a>
      <section className="page-title">
        <div><div className="eyebrow">ATENDIMENTO</div><h1>Central do WhatsApp</h1><p>Grupos acompanhados, solicitações detectadas, resumos do dia e envios, registrados pelo n8n a partir do WAHA.</p></div>
        <button className="button secondary" type="button" disabled={overview.loading} onClick={() => {setNotice(''); reloadOverview();}}><RefreshCw size={18}/>Atualizar</button>
      </section>
      {notice && <p className="visit-success" role="status">{notice}</p>}
      {overview.error && <p className="error" role="alert">{overview.error}</p>}
      <nav className="wa-tabs" aria-label="Seções da central">
        {tabs.map(([id, label, count]) => <button key={id} type="button" className={'button ' + (tab === id ? '' : 'secondary')} aria-current={tab === id ? 'page' : undefined} onClick={() => {setTab(id); setChatId(null); setNotice('');}}>{label}{count ? <span className="wa-count">{count}</span> : null}</button>)}
      </nav>
      {!data ? <section className="panel"><p role="status">{overview.loading ? 'Carregando a central…' : 'Central indisponível.'}</p></section>
        : chatId ? <ChatPanel key={chatId} id={chatId} properties={data.properties} onClose={() => setChatId(null)} onDone={done}/>
          : tab === 'overview' ? <OverviewPanel data={data} onOpenChat={setChatId} onTab={setTab}/>
            : tab === 'chats' ? <ChatsPanel data={data} onOpenChat={setChatId}/>
              : tab === 'requests' ? <RequestsPanel onDone={done} onOpenChat={setChatId}/>
                : <OutboxPanel onDone={done}/>}
    </main>
  </>;
}

function OverviewPanel({data, onOpenChat, onTab}: {data: Overview; onOpenChat: (id: string) => void; onTab: (tab: Tab) => void}) {
  const {totals} = data;
  const lastMessages=data.chats_limited?undefined:dailySeries(data.chats,chat=>chat.last_message_at,data.today);
  const capture = totals.last_capture_at ? 'Última mensagem recebida em ' + dateTime(totals.last_capture_at) + '.' : 'Nenhuma mensagem recebida ainda. Confira se os fluxos do n8n estão ativos e se há grupos acompanhados.';
  return <>
    <section className="wa-cards" aria-label="Indicadores">
      <article className="panel wa-card"><Users size={22}/><strong>{totals.monitored_chats}</strong><span>{totals.monitored_chats === 1 ? 'grupo acompanhado' : 'grupos acompanhados'}</span></article>
      <article className="panel wa-card"><MessageCircle size={22}/><strong>{totals.messages_today}</strong><span>{totals.messages_today === 1 ? 'mensagem hoje' : 'mensagens hoje'}</span></article>
      <article className="panel wa-card"><ClipboardList size={22}/><strong>{totals.open_requests}</strong><span>{totals.open_requests === 1 ? 'solicitação aberta' : 'solicitações abertas'}{totals.urgent_requests ? ' · ' + count(totals.urgent_requests, 'urgente', 'urgentes') : ''}</span></article>
      <article className="panel wa-card"><Send size={22}/><strong>{totals.queued_outbox}</strong><span>{totals.queued_outbox === 1 ? 'envio na fila' : 'envios na fila'}{totals.failed_outbox ? ' · ' + count(totals.failed_outbox, 'falha', 'falhas') + ' em 24 h' : ''}</span></article>
    </section>
    {(totals.open_requests>0 || data.chats.length>0) && <div className="op-chart-grid">
      {totals.open_requests>0 && <MetricChart title="Fila de solicitações" caption="Solicitações em aberto por prioridade" totalLabel="Abertas" variant="ring" parts={[
        {label:'Urgentes', value:totals.urgent_requests, tone:'red'},
        {label:'Demais prioridades', value:totals.open_requests-totals.urgent_requests, tone:'blue'},
      ]}/>}
      {data.chats.length>0 && <MetricChart title="Acompanhamento de grupos" today={data.today} seriesLabel={lastMessages?'Última mensagem por grupo':undefined} caption={data.chats_limited?'Primeiros 300 grupos sincronizados':'Grupos sincronizados com a Central'} totalLabel="Grupos" variant="bars" parts={[
        {label:'Acompanhados', value:data.chats.filter(chat=>chat.monitored).length, series:lastMessages?.(chat=>!!chat.monitored), tone:'teal'},
        {label:'Sem acompanhamento', value:data.chats.filter(chat=>!chat.monitored).length, series:lastMessages?.(chat=>!chat.monitored), tone:'slate'},
      ]}/>}
    </div>}
    <p className="clean-access-note">{capture}{totals.pending_analysis ? ' ' + count(totals.pending_analysis, 'mensagem aguarda', 'mensagens aguardam') + ' análise.' : ''} O texto das mensagens é apagado após {data.retention_days} dias.</p>
    {totals.monitored_chats === 0 && <section className="panel"><div className="empty"><h3>Nenhum grupo acompanhado</h3><p>Depois que o n8n sincronizar os grupos do WAHA, um administrador escolhe na aba Grupos quais serão registrados.</p><button type="button" className="button secondary" onClick={() => onTab('chats')}>Ver grupos</button></div></section>}
    <section className="panel">
      <div className="section-heading"><h2>Resumos recentes</h2></div>
      {!data.summaries.length ? <p className="muted">Os resumos aparecem aqui depois da primeira análise diária do n8n.</p>
        : data.summaries.map(summary => <SummaryCard key={summary.id} summary={summary} onOpenChat={onOpenChat}/>)}
    </section>
  </>;
}

function SummaryCard({summary, onOpenChat}: {summary: WhatsappSummary; onOpenChat?: (id: string) => void}) {
  return <article className="wa-item">
    <div className="section-heading"><div><h3>{summary.chat_name}</h3><p className="muted">{dayText(summary.day)} · {count(summary.message_count, 'mensagem', 'mensagens')} · {count(summary.participant_count, 'participante', 'participantes')} · {count(summary.request_count, 'solicitação', 'solicitações')}</p></div><span className={'pill ' + (summary.sentiment === 'negative' ? 'danger' : summary.sentiment === 'positive' ? 'ok' : 'neutral')}>{SENTIMENT_LABELS[summary.sentiment]}</span></div>
    <p className="wa-text">{summary.summary}</p>
    {!!summary.topics.length && <p className="wa-topics">{summary.topics.map(topic => <span key={topic} className="pill neutral">{topic}</span>)}</p>}
    {onOpenChat && <div className="form-actions"><button type="button" className="button secondary" onClick={() => onOpenChat(summary.chat_id)}>Abrir grupo</button></div>}
  </article>;
}

function ChatsPanel({data, onOpenChat}: {data: Overview; onOpenChat: (id: string) => void}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const chats = data.chats.filter(chat => !term || chat.name.toLowerCase().includes(term) || (chat.property_name || '').toLowerCase().includes(term));
  const lastMessages=data.chats_limited?undefined:dailySeries(chats,chat=>chat.last_message_at,data.today);
  return <section className="panel">
    <div className="section-heading"><h2>Grupos</h2></div>
    <label className="field"><span>Buscar grupo ou imóvel</span><input type="search" maxLength={100} value={search} onChange={event => setSearch(event.target.value)}/></label>
    {data.chats_limited && <p className="clean-access-note">Exibindo os 300 primeiros grupos.</p>}
    {chats.length>0 && <div className="op-chart-grid">
      <MetricChart title="Vínculo com imóveis" today={data.today} seriesLabel={lastMessages?'Última mensagem por grupo':undefined} caption={data.chats_limited?'Filtro nos primeiros 300 grupos':'Grupos do filtro atual'} totalLabel="Grupos" variant="ring" parts={[
        {label:'Com imóvel', value:chats.filter(chat=>chat.property_id).length, series:lastMessages?.(chat=>!!chat.property_id), tone:'teal'},
        {label:'Sem imóvel', value:chats.filter(chat=>!chat.property_id).length, series:lastMessages?.(chat=>!chat.property_id), tone:'blue'},
      ]}/>
    </div>}
    {!data.chats.length ? <div className="empty"><h3>Nenhum grupo sincronizado</h3><p>Ative o fluxo “Central WhatsApp · Sincronizar grupos” no n8n para listar os grupos da conta.</p></div>
      : !chats.length ? <p className="muted">Nenhum grupo neste filtro.</p>
        : chats.map(chat => <article key={chat.id} className="wa-item">
          <div className="section-heading"><div><h3>{chat.name}</h3><p className="muted">{[chat.property_name, chat.participants_count ? chat.participants_count + ' participantes' : '', chat.last_message_at ? 'última mensagem ' + dateTime(chat.last_message_at) : ''].filter(Boolean).join(' · ') || 'Sem mensagens registradas'}</p><RoleBadges chat={chat}/></div><span className={'pill ' + (chat.monitored ? 'ok' : 'neutral')}>{chat.monitored ? 'Acompanhado' : 'Não registrado'}</span></div>
          <div className="form-actions"><button type="button" className="button secondary" onClick={() => onOpenChat(chat.id)}>{chat.monitored ? 'Abrir conversa' : 'Configurar'}</button>{chat.monitored ? <span className="muted">{count(chat.messages_24h, 'mensagem', 'mensagens')} em 24 h · {count(chat.open_requests, 'solicitação aberta', 'solicitações abertas')}</span> : null}</div>
        </article>)}
  </section>;
}

function ChatPanel({id, properties, onClose, onDone}: {id: string; properties: {id: string; name: string}[]; onClose: () => void; onDone: (message: string) => void}) {
  const {data, error, loading, reload} = useQuery<ChatData>({view: 'chat', id});
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [pendingRole, setPendingRole] = useState<{id: string; role: GroupRole; revision: number} | null>(null);
  const posting = useRef(false);
  const [consent, setConsent] = useState(false);
  const requestId = useRef('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {heading.current?.focus();}, []);

  async function run(body: Record<string, unknown>, message: string) {
    if (posting.current) return false;
    posting.current = true;
    setBusy(true);
    setFailure('');
    try {
      await act(body);
      onDone(message);
      reload();
      return true;
    } catch (cause) {
      setFailure(errorText(cause, 'Não foi possível confirmar.'));
      return false;
    } finally {
      posting.current = false;
      setBusy(false);
    }
  }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) return;
    // O mesmo identificador é reutilizado em uma nova tentativa, para a mensagem não entrar duas vezes na fila.
    if (!requestId.current) requestId.current = crypto.randomUUID();
    if (await run({action: 'send', chat_id: id, body: text, request_id: requestId.current}, 'Mensagem colocada na fila de envio.')) {setText(''); requestId.current = '';}
  }
  const chat = data?.chat;
  function toggleRole(role: GroupRole, enabled: boolean, revision: number) {
    if (posting.current) return;
    if (enabled) {
      setPendingRole({id, role, revision});
      return;
    }
    void run({action: 'group_role', chat_id: id, role, enabled, expected_revision: revision}, GROUP_ROLE_TEXT[role].taken);
  }
  async function confirmRole() {
    if (posting.current || !pendingRole || pendingRole.id !== id || chat?.id !== id || !data?.can_manage) return;
    const {role, revision} = pendingRole;
    const saved = await run({action: 'group_role', chat_id: id, role, enabled: true, expected_revision: revision}, GROUP_ROLE_TEXT[role].given);
    if (saved) setPendingRole(null);
  }
  return <section className="panel wa-chat" aria-busy={loading}>
    <div className="section-heading"><div><h2 ref={heading} tabIndex={-1}>{chat?.name || 'Grupo'}</h2>{chat && <p className="muted">{[chat.property_name, chat.participants_count ? chat.participants_count + ' participantes' : ''].filter(Boolean).join(' · ')}</p>}{chat && <RoleBadges chat={chat}/>}</div><button type="button" className="button secondary" aria-label="Fechar grupo" onClick={onClose}><X size={18}/></button></div>
    {error && <p className="error" role="alert">{error}</p>}
    {failure && <p className="error" role="alert">{failure}</p>}
    {!data || !chat ? <p role="status">{loading ? 'Carregando grupo…' : 'Grupo indisponível.'}</p> : <>
      {data.can_manage && <fieldset className="wa-settings" disabled={busy}>
        <legend>Configuração</legend>
        {chat.monitored ? <>
          <p className="muted">As mensagens deste grupo são registradas, analisadas e apagadas após 90 dias.</p>
          <button type="button" className="button secondary" onClick={() => {if (window.confirm('Parar de registrar as mensagens deste grupo? O histórico já salvo é mantido até o prazo de retenção.')) void run({action: 'monitor', chat_id: id, monitored: false, expected_revision: chat.revision}, 'Grupo deixou de ser acompanhado.');}}>Parar de acompanhar</button>
        </> : <>
          <label className="confirm"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}/><span>Os participantes foram avisados de que as mensagens deste grupo serão registradas e analisadas pela gestão.</span></label>
          <button type="button" className="button" disabled={!consent} onClick={() => void run({action: 'monitor', chat_id: id, monitored: true, confirmed: true, expected_revision: chat.revision}, 'Grupo passou a ser acompanhado.')}>Acompanhar este grupo</button>
        </>}
        <label className="field"><span>Imóvel relacionado (opcional)</span><select value={chat.property_id || ''} onChange={event => void run({action: 'link_property', chat_id: id, property_id: event.target.value || null, expected_revision: chat.revision}, 'Imóvel do grupo atualizado.')}><option value="">Nenhum</option>{properties.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}</select><small>Os avisos das solicitações deste imóvel são enviados a este grupo.</small></label>
        {(['requests', 'management'] as const).map(role => {
          const active = role === 'requests' ? !!chat.requests_default : !!chat.management_default;
          const confirming = !active && pendingRole?.id === id && chat.id === id && pendingRole.role === role;
          const warningId = 'wa-role-warning-' + role;
          return <div key={role}>
            <p className="muted">{GROUP_ROLE_TEXT[role].help}</p>
            <div className="form-actions"><button type="button" className="button secondary" aria-expanded={active ? undefined : confirming} onClick={() => toggleRole(role, !active, chat.revision)}>{active ? GROUP_ROLE_TEXT[role].off : GROUP_ROLE_TEXT[role].on}</button></div>
            {confirming && <div role="group" aria-labelledby={warningId}>
              <p className="clean-access-note" id={warningId} role="status">{GROUP_ROLE_TEXT[role].confirm}</p>
              <div className="form-actions">
                <button type="button" className="button" aria-describedby={warningId} onClick={() => void confirmRole()}>{role === 'requests' ? 'Confirmar grupo geral' : 'Confirmar grupo da gestão'}</button>
                <button type="button" className="button secondary" onClick={() => setPendingRole(null)}>Cancelar</button>
              </div>
            </div>}
          </div>;
        })}
      </fieldset>}
      {!!data.requests.length && <><h3>Solicitações deste grupo</h3>{data.requests.map(request => <RequestCard key={request.id} request={request} onDone={message => {onDone(message); reload();}}/>)}</>}
      {!!data.summaries.length && <details className="wa-details"><summary>Resumos diários ({data.summaries.length})</summary>{data.summaries.map(summary => <SummaryCard key={summary.id} summary={summary}/>)}</details>}
      <h3>Mensagens</h3>
      {!chat.monitored && !data.messages.length ? <p className="muted">Este grupo não é acompanhado; nenhuma mensagem é registrada.</p>
        : !data.messages.length ? <p className="muted">Nenhuma mensagem registrada ainda.</p>
          : <ol className="wa-messages">{[...data.messages].reverse().map(message => <li key={message.id} className={'wa-message ' + message.direction}>
            <p className="muted">{message.direction === 'out' ? 'Mobiliza' + (message.sender_name ? ' · ' + message.sender_name : '') : message.sender_name || 'Participante'} · {dateTime(message.sent_at)}{message.category && message.category !== 'chatter' ? ' · ' + CATEGORY_LABELS[message.category] : ''}{message.is_request ? ' · solicitação' : ''}</p>
            <p className="wa-text">{message.purged_at ? 'Texto apagado pelo prazo de retenção.' : message.body || (message.has_media ? 'Mídia sem texto (não armazenada).' : 'Mensagem sem texto.')}</p>
          </li>)}</ol>}
      {data.has_more && <p className="muted">Exibindo as 100 mensagens mais recentes.</p>}
      {chat.monitored ? <form className="wa-send" onSubmit={send}>
        <label className="field"><span>Enviar mensagem ao grupo</span><textarea rows={3} maxLength={2000} value={text} disabled={busy} onChange={event => {setText(event.target.value); requestId.current = '';}}/><small>A mensagem entra na fila e o n8n envia pelo WAHA em até um minuto, com seu nome registrado.</small></label>
        <div className="form-actions"><button className="button" type="submit" disabled={busy || !text.trim()}><Send size={16}/>{busy ? 'Enviando…' : 'Colocar na fila'}</button></div>
      </form> : null}
    </>}
  </section>;
}

function RequestCard({request, onDone, onOpenChat}: {request: WhatsappRequest; onDone: (message: string) => void; onOpenChat?: (id: string) => void}) {
  const [note, setNote] = useState(request.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function change(status: RequestStatus, message: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await act({action: 'request_status', id: request.id, status, note, expected_revision: request.revision});
      onDone(message);
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível confirmar.'));
    } finally {
      setBusy(false);
    }
  }
  const open = request.status === 'detected' || request.status === 'accepted';
  return <article className="wa-item">
    <div className="section-heading"><div><h3>{CATEGORY_LABELS[request.category]} · {request.chat_name}</h3><p className="muted">{request.requester_name || 'Participante'} · {dateTime(request.created_at)}{request.handled_by_name ? ' · tratada por ' + request.handled_by_name : ''}</p></div><span><span className={'pill ' + urgencyPill[request.urgency]}>Urgência {URGENCY_LABELS[request.urgency].toLowerCase()}</span> <span className={'pill ' + statusPill[request.status]}>{STATUS_LABELS[request.status]}</span></span></div>
    <p className="wa-text">{request.summary}</p>
    <fieldset className="wa-settings" disabled={busy}>
      <label className="field"><span>Observação{open ? ' (obrigatória para descartar)' : ''}</span><textarea rows={2} maxLength={1000} value={note} onChange={event => setNote(event.target.value)}/></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        {request.status === 'detected' && <button type="button" className="button" onClick={() => void change('accepted', 'Solicitação em andamento.')}>Assumir</button>}
        {open && <button type="button" className="button secondary" onClick={() => void change('done', 'Solicitação concluída.')}>Concluir</button>}
        {open && <button type="button" className="button secondary" disabled={!note.trim()} onClick={() => void change('dismissed', 'Solicitação descartada.')}>Descartar</button>}
        {!open && <button type="button" className="button secondary" onClick={() => void change('detected', 'Solicitação reaberta.')}>Reabrir</button>}
        {onOpenChat && <button type="button" className="button secondary" onClick={() => onOpenChat(request.chat_id)}>Abrir grupo</button>}
      </div>
    </fieldset>
  </article>;
}

function RequestsPanel({onDone, onOpenChat}: {onDone: (message: string) => void; onOpenChat: (id: string) => void}) {
  const [status, setStatus] = useState('open');
  const [urgency, setUrgency] = useState('');
  const [responsible, setResponsible] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const params = {view: 'requests', status, urgency, responsible, limit: '50', ...(cursor ? {cursor} : {})};
  return <section className="panel">
    <div className="section-heading"><h2>Solicitações detectadas</h2></div>
    <div className="form-actions">
      <label className="field"><span>Situação</span><select value={status} onChange={event => {setStatus(event.target.value); setCursors([]);}}><option value="open">Abertas</option><option value="done">Concluídas</option><option value="dismissed">Descartadas</option><option value="all">Todas</option></select></label>
      <label className="field"><span>Urgência</span><select value={urgency} onChange={event => {setUrgency(event.target.value); setCursors([]);}}><option value="">Todas</option><option value="high">Urgentes</option><option value="normal">Normal</option><option value="low">Baixa</option></select></label>
      <label className="field"><span>Responsável</span><select value={responsible} onChange={event => {setResponsible(event.target.value); setCursors([]);}}><option value="">Todos</option><option value="unassigned">Sem responsável</option></select></label>
    </div>
    <p className="muted">A análise do n8n marca as mensagens que parecem pedidos. Confira antes de assumir: a detecção é automática e pode errar.</p>
    <RequestsPage key={JSON.stringify(params)} params={params} page={cursors.length + 1} onOpenChat={onOpenChat}
      onPrevious={() => setCursors(current => current.slice(0, -1))}
      onNext={next => setCursors(current => [...current, next])}
      onDone={message => {onDone(message); setCursors([]);}}/>
  </section>;
}

function RequestsPage({params, page, onPrevious, onNext, onOpenChat, onDone}: {
  params: Record<string, string>; page: number; onPrevious: () => void; onNext: (cursor: string) => void;
  onOpenChat: (id: string) => void; onDone: (message: string) => void;
}) {
  const {data, error, loading, reload} = useQuery<RequestsData>(params);
  const next = data?.next_cursor;
  // The totals are global to this filter; a single page must not stand in for its history.
  const requests = page===1 && !next && data?.counts && data.requests.length===data.counts.total
    && data.requests.filter(r=>r.urgency==='high').length===data.counts.urgent
    ? dailySeries(data.requests,r=>r.created_at) : undefined;
  return <div aria-busy={loading}>
    {error && <p className="error" role="alert">{error}</p>}
    {data?.counts && <p className="muted" role="status">
      {count(data.counts.total, 'solicitação no filtro', 'solicitações no filtro')} · {count(data.counts.urgent, 'urgente', 'urgentes')} · {data.counts.unassigned} sem responsável
    </p>}
    {!loading && !error && data?.counts && data.counts.total>0 && <div className="op-chart-grid">
      <MetricChart title="Prioridade das solicitações" seriesLabel={requests?'Detecções':undefined} caption="Todas as páginas deste filtro" totalLabel="Pedidos" variant="ring" parts={[
        {label:'Urgentes', value:data.counts.urgent, series:requests?.(r=>r.urgency==='high'), tone:'red'},
        {label:'Demais prioridades', value:data.counts.total-data.counts.urgent, series:requests?.(r=>r.urgency!=='high'), tone:'blue'},
      ]}/>
      <MetricChart title="Distribuição da fila" caption="Todas as páginas deste filtro" totalLabel="Pedidos" variant="bars" parts={[
        {label:'Aguardando responsável', value:data.counts.unassigned, tone:'orange'},
        {label:'Demais solicitações', value:data.counts.total-data.counts.unassigned, tone:'teal'},
      ]}/>
    </div>}
    {!data ? <p role="status">{loading ? 'Carregando solicitações…' : 'Lista indisponível.'}</p>
      : !data.requests.length ? <div className="empty"><h3>Nenhuma solicitação neste filtro</h3></div>
        : data.requests.map(request => <RequestCard key={request.id + ':' + request.revision} request={request} onOpenChat={onOpenChat} onDone={message => {onDone(message); reload();}}/>)}
    {(page > 1 || next) && <div className="form-actions" role="group" aria-label="Páginas das solicitações">
      <button type="button" className="button secondary" disabled={page === 1 || loading} onClick={onPrevious}>Anterior</button>
      <span>Página {page}</span>
      <button type="button" className="button secondary" disabled={!next || loading} onClick={() => {if (next) onNext(next);}}>Próxima</button>
    </div>}
    {error && <button type="button" className="button secondary" disabled={loading} onClick={reload}>Tentar novamente</button>}
  </div>;
}

function OutboxPanel({onDone}: {onDone: (message: string) => void}) {
  const {data, error, loading, reload} = useQuery<OutboxData>({view: 'outbox'});
  const [busy, setBusy] = useState('');
  const [failure, setFailure] = useState('');
  async function cancel(id: string) {
    if (busy) return;
    setBusy(id);
    setFailure('');
    try {
      await act({action: 'cancel_send', id});
      onDone('Envio cancelado.');
      reload();
    } catch (cause) {
      setFailure(errorText(cause, 'Não foi possível cancelar.'));
    } finally {
      setBusy('');
    }
  }
  return <>
    <section className="panel" aria-busy={loading}>
      <div className="section-heading"><h2>Envios</h2><button type="button" className="button secondary" disabled={loading} onClick={reload}><RefreshCw size={16}/>Atualizar</button></div>
      <p className="muted">Mensagens escritas no painel. O n8n retira da fila a cada minuto; um envio sem confirmação em 10 minutos é marcado como falha e não é repetido sozinho. O texto dos envios finalizados é apagado após 90 dias.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {!data ? <p role="status">{loading ? 'Carregando envios…' : 'Lista indisponível.'}</p>
        : !data.items.length ? <div className="empty"><h3>Nenhum envio registrado</h3><p>Abra um grupo acompanhado para escrever uma mensagem.</p></div>
          : data.items.map(item => <article key={item.id} className="wa-item">
            <div className="section-heading"><div><h3>{item.chat_name}</h3><p className="muted">{item.created_by_name} · {dateTime(item.created_at)}{item.sent_at ? ' · enviada ' + dateTime(item.sent_at) : ''}</p></div><span className={'pill ' + outboxPill[item.status]}>{OUTBOX_LABELS[item.status]}</span></div>
            <p className="wa-text">{item.purged_at ? 'Texto apagado pelo prazo de retenção.' : item.body}</p>
            {item.error && <p className="error">{item.error}</p>}
            {item.status === 'queued' && <div className="form-actions"><button type="button" className="button secondary" disabled={!!busy} onClick={() => void cancel(item.id)}>Cancelar envio</button></div>}
          </article>)}
    </section>
    {data && <NoticesPanel notices={data.notices}/>}
  </>;
}

/** Read-only list of the automatic request notices. The number of a requester only ever arrives masked. */
function NoticesPanel({notices}: {notices: RequestNoticeItem[]}) {
  return <section className="panel">
    <div className="section-heading"><h2>Avisos de solicitações</h2></div>
    <p className="muted">Mensagens automáticas de quando uma solicitação é registrada e de quando é encerrada: para o grupo do imóvel (ou o grupo geral) e para o solicitante que autorizou. Saem pela mesma fila do n8n e não são repetidas sozinhas. O texto e o número do solicitante são apagados após 90 dias.</p>
    {!notices.length ? <div className="empty"><h3>Nenhum aviso registrado</h3><p>Os avisos aparecem aqui quando houver um grupo do imóvel, um grupo geral ou um WhatsApp autorizado pelo solicitante.</p></div>
      : notices.map(notice => <article key={notice.id} className="wa-item">
        <div className="section-heading"><div><h3>{notice.protocol} · {NOTICE_EVENT_LABELS[notice.event]}</h3><p className="muted">{NOTICE_TARGET_LABELS[notice.target]}: {notice.target === 'group' ? notice.chat_name || 'não encontrado' : notice.requester || 'número não guardado'} · {dateTime(notice.created_at)}{notice.sent_at ? ' · enviado ' + dateTime(notice.sent_at) : ''}</p></div><span className={'pill ' + outboxPill[notice.status]}>{NOTICE_STATUS_LABELS[notice.status]}</span></div>
        {notice.error && <p className="error">{notice.error}</p>}
        <div className="form-actions"><a className="button secondary" href={'/solicitacoes?' + (notice.source === 'intake' ? 'request_id=' : 'id=') + encodeURIComponent(notice.source_id)}>Ver solicitação</a></div>
      </article>)}
  </section>;
}
