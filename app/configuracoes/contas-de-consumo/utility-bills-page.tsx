'use client';
import {datedParts} from '../../components/metric-series';
import MetricChart from '../../components/metric-chart';

import {useEffect, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {ArrowLeft} from 'lucide-react';
import {suggestUtilityBill, UTILITY_LABELS, type UtilityDraft, type UtilityList} from '../../../lib/utility-bills';
import '../settings.css';
import '../settings.dark.css';
import './utility-bills.css';

const endpoint = '/api/settings/utility-bills';
const emptyDraft: UtilityDraft = {utility: '', provider: '', installation: '', competence: '', dueOn: '', amount: '', propertyId: '', costCenterId: ''};
const pdfFields = [
  ['utility', 'tipo'], ['provider', 'concessionária'], ['installation', 'instalação'],
  ['competence', 'competência'], ['dueOn', 'vencimento'], ['amount', 'valor'],
] as const;
const currency = new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL'});
const date = (iso: string) => iso.split('-').reverse().join('/');
const errorText = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data !== 'object') {
    const message = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error : fallback;
    throw new Error(message);
  }
  return data as T;
}

export default function UtilityBillsPage({initial}: {initial: UtilityList}) {
  const [listing, setListing] = useState(initial);
  const [draft, setDraft] = useState(emptyDraft);
  const [reviewed, setReviewed] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fileMessage, setFileMessage] = useState('');
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [notice, setNotice] = useState('');
  const pendingPdf = useRef<AbortController>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const networkBusy = useRef(false);
  useEffect(() => () => pendingPdf.current?.abort(), []);

  function edit<K extends keyof UtilityDraft>(key: K, value: UtilityDraft[K]) {
    setDraft(current => ({...current, [key]: value}));
    setReviewed(false);
  }

  async function readPdf(event: ChangeEvent<HTMLInputElement>) {
    pendingPdf.current?.abort();
    const file = event.target.files?.[0];
    if (!file) {setReading(false); setFileMessage(''); return;}
    const controller = new AbortController();
    pendingPdf.current = controller;
    setReading(true);
    setReviewed(false);
    setFileMessage('Lendo o PDF…');
    try {
      const {readLocalPdf} = await import('../../../lib/inspection-pdf-extract');
      const {pages} = await readLocalPdf(file, {signal: controller.signal});
      if (controller.signal.aborted) return;
      const suggestions = suggestUtilityBill(pages);
      setDraft(current => ({
        ...current,
        utility: current.utility || suggestions.utility || '',
        provider: current.provider || suggestions.provider || '',
        installation: current.installation || suggestions.installation || '',
        competence: current.competence || suggestions.competence || '',
        dueOn: current.dueOn || suggestions.dueOn || '',
        amount: current.amount || suggestions.amount || '',
      }));
      const missing = pdfFields.filter(([key]) => !suggestions[key]).map(([, label]) => label);
      setFileMessage(missing.length === pdfFields.length ? 'Preencha os dados à mão. O PDF não tinha campos que pudessem ser identificados com segurança.' :
        missing.length ? 'Confira as sugestões. Preencha manualmente ' + missing.join(', ') + '.' :
          'Confira as sugestões no formulário e selecione os vínculos da conta.');
    } catch (cause) {
      if (!controller.signal.aborted) setFileMessage(errorText(cause, 'Não foi possível ler o PDF. Preencha os dados à mão.'));
    } finally {
      if (!controller.signal.aborted) setReading(false);
    }
  }

  async function load(cursor: string | null = null) {
    const url = cursor ? endpoint + '?' + new URLSearchParams({cursor}) : endpoint;
    const data = await readResponse<UtilityList>(await fetch(url, {cache: 'no-store'}), 'Não foi possível consultar as contas.');
    setListing(current => {
      if (!cursor) return data;
      const seen = new Set(current.records.map(record => record.id));
      return {...data, records: [...current.records, ...data.records.filter(record => !seen.has(record.id))]};
    });
  }

  async function loadMore(cursor: string | null) {
    if (networkBusy.current) return;
    networkBusy.current = true;
    setLoadingMore(true);
    setListError('');
    try {await load(cursor);}
    catch (cause) {setListError(errorText(cause, 'Não foi possível atualizar a lista.'));}
    finally {networkBusy.current = false; setLoadingMore(false);}
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (networkBusy.current || !reviewed || reading) return;
    networkBusy.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    setListError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({...draft, reviewed}),
      });
      const result = await readResponse<{already_registered: boolean}>(response, 'Não foi possível confirmar o registro.');
      setNotice(result.already_registered ? 'Esta conta revisada já estava registrada.' : 'Conta registrada.');
      setDraft(emptyDraft);
      setReviewed(false);
      setFileMessage('');
      if (fileInput.current) fileInput.current.value = '';
      try {await load();}
      catch (cause) {setListError(errorText(cause, 'Atualize a lista para ver a conta registrada.'));}
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível confirmar o registro.'));
    } finally {
      networkBusy.current = false;
      setSaving(false);
    }
  }

  const dates = datedParts(listing.records,record=>record.due_on,'Vencimentos');
  return <main className="settings-shell utility-bills">
    <a className="nav-back" href="/configuracoes"><ArrowLeft size={18} aria-hidden="true"/>Configurações</a>
    <div className="settings-heading">
      <div><h1>Contas de água e luz</h1><p className="muted">Registre as contas revisadas por imóvel e centro de custo.</p></div>
    </div>
    <section className="settings-panel" aria-labelledby="new-bill-heading">
      <h2 id="new-bill-heading">Registrar conta</h2>
      <label className="field">
        <span>Ler PDF da conta (opcional)</span>
        <input ref={fileInput} type="file" accept="application/pdf,.pdf" aria-describedby="utility-pdf-help utility-pdf-result" disabled={saving} onChange={event => void readPdf(event)}/>
        <small id="utility-pdf-help">O arquivo é lido no navegador. As sugestões preenchem somente campos vazios.</small>
      </label>
      <p id="utility-pdf-result" className="muted" role="status">{fileMessage}</p>
      <form onSubmit={event => void save(event)}>
        <fieldset className="settings-fieldset" disabled={saving}>
          <div className="utility-grid">
            <label className="field"><span>Tipo de conta</span><select required value={draft.utility} onChange={event => edit('utility', event.target.value as UtilityDraft['utility'])}><option value="">Selecione</option>{Object.entries(UTILITY_LABELS).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
            <label className="field"><span>Concessionária</span><input required value={draft.provider} maxLength={140} onChange={event => edit('provider', event.target.value)}/></label>
            <label className="field"><span>Instalação ou unidade consumidora</span><input required value={draft.installation} maxLength={60} onChange={event => edit('installation', event.target.value)}/></label>
            <label className="field"><span>Competência</span><input required type="month" placeholder="AAAA-MM" min="1900-01" max="2199-12" value={draft.competence} onChange={event => edit('competence', event.target.value)}/></label>
            <label className="field"><span>Vencimento</span><input required type="date" value={draft.dueOn} onChange={event => edit('dueOn', event.target.value)}/></label>
            <label className="field"><span>Valor em R$</span><input required inputMode="decimal" placeholder="0,00" maxLength={26} value={draft.amount} onChange={event => edit('amount', event.target.value)}/></label>
            <label className="field"><span>Imóvel</span><select required value={draft.propertyId} onChange={event => edit('propertyId', event.target.value)}><option value="">Selecione</option>{listing.properties.map(property => <option key={property.id} value={property.id}>{property.control_number === null ? '' : property.control_number + ' · '}{property.name}</option>)}</select></label>
            <label className="field"><span>Centro de custo</span><select required value={draft.costCenterId} onChange={event => edit('costCenterId', event.target.value)}><option value="">Selecione</option>{listing.cost_centers.map(center => <option key={center.id} value={center.id}>{center.client_name} · {center.name}</option>)}</select></label>
          </div>
          <label className="settings-check"><input type="checkbox" required checked={reviewed} disabled={reading} onChange={event => setReviewed(event.target.checked)}/><span>Conferi os dados da conta e os vínculos selecionados.</span></label>
          <button className="button" type="submit" disabled={reading || loadingMore || !reviewed}>{saving ? 'Registrando…' : 'Registrar conta'}</button>
        </fieldset>
      </form>
      {error && <p className="settings-message error" role="alert">{error}</p>}
      {notice && <p className="settings-message" role="status">{notice}</p>}
    </section>
    <section className="settings-panel" aria-labelledby="bills-heading" aria-busy={loadingMore}>
      <div className="section-heading"><h2 id="bills-heading">Contas registradas</h2><button type="button" className="button secondary" disabled={saving || loadingMore} onClick={() => void loadMore(null)}>Atualizar</button></div>
      {listError && <p className="settings-message error" role="alert">{listError}</p>}
      {!listError && listing.records.length > 0 && <div className="op-chart-grid">
        <MetricChart title="Contas por serviço" seriesLabel={listing.next_cursor ? undefined : dates.seriesLabel} totalLabel="Contas" variant="ring"
          caption={listing.next_cursor ? 'Somente as contas carregadas. Use “Carregar contas anteriores” para ampliar.' : 'Quantidade de contas registradas por tipo de serviço.'}
          parts={Object.entries(UTILITY_LABELS).map(([type, label]) => ({
            label,
            ...dates.part(record => record.utility === type),
            tone: type === 'water' ? 'blue' : 'orange',
          }))}/>
      </div>}
      {listing.records.length ? <ul className="utility-records">
        {listing.records.map(record => <li key={record.id} className="utility-record">
          <h3>{UTILITY_LABELS[record.utility]} · {record.provider}</h3>
          <p>{record.control_number === null ? '' : record.control_number + ' · '}{record.property_name} · {record.cost_center_name}</p>
          <dl className="utility-grid">
            <div><dt>Instalação</dt><dd>{record.installation}</dd></div>
            <div><dt>Competência</dt><dd>{date(record.competence)}</dd></div>
            <div><dt>Vencimento</dt><dd>{date(record.due_on)}</dd></div>
            <div><dt>Valor</dt><dd>{currency.format(record.amount_cents / 100)}</dd></div>
          </dl>
        </li>)}
      </ul> : <p className="muted">Nenhuma conta registrada.</p>}
      {listing.next_cursor && <button className="button secondary" type="button" disabled={saving || loadingMore} onClick={() => void loadMore(listing.next_cursor)}>{loadingMore ? 'Carregando…' : 'Carregar contas anteriores'}</button>}
    </section>
  </main>;
}
