'use client';

import {useEffect, useId, useRef, useState, type FormEvent} from 'react';
import type {LodgingGalleryPage, LodgingGalleryPhoto} from '../../lib/lodging-environment-gallery';
import {prepareMobilizationPhoto} from '../mobilization-form';
import PhotoFileControls from './photo-file-controls';
import './lodging-environment-gallery.css';

const endpoint = '/api/lodging/gallery';
const commonEnvironments = ['Quarto', 'Banheiro', 'Cozinha', 'Sala', 'Área de serviço'];
const dateLabel = new Intl.DateTimeFormat('pt-BR', {dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Belem'});

export default function LodgingEnvironmentGallery({propertyId}: {propertyId: string}) {
  const [page, setPage] = useState<LodgingGalleryPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState('');
  const headingId = useId();

  useEffect(() => {
    const abort = new AbortController();
    void getPage(propertyId, null, abort.signal)
      .then(result => { if (!abort.signal.aborted) setPage(result); })
      .catch(cause => { if (!abort.signal.aborted) setError(errorMessage(cause)); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [propertyId, revision]);

  function reload() {
    setPage(null);
    setAdding(false);
    setLoading(true);
    setError('');
    setRevision(value => value + 1);
  }

  async function loadMore() {
    if (!page?.next || loading) return;
    setLoading(true);
    setError('');
    try {
      const next = await getPage(propertyId, page.next);
      if (next.scope_version !== page.scope_version) throw new Error('O escopo do imóvel mudou. Atualize a galeria.');
      setPage(previous => {
        if (!previous || previous.scope_version !== next.scope_version) return previous;
        const seen = new Set(previous.photos.map(photo => photo.id));
        return {...next, photos: [...previous.photos, ...next.photos.filter(photo => !seen.has(photo.id))]};
      });
    } catch (cause) {
      setPage(null);
      setAdding(false);
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  const grouped = new Map<string, LodgingGalleryPhoto[]>();
  for (const photo of page?.photos ?? []) {
    const group = grouped.get(photo.environment_key);
    if (group) group.push(photo);
    else grouped.set(photo.environment_key, [photo]);
  }
  const names = [...new Set([...Array.from(grouped.values(), photos => photos[0].environment), ...commonEnvironments])];

  return <section id="galeria-alojamento" className="panel lodging-gallery no-print" aria-labelledby={headingId}>
    <div className="section-heading">
      <div><h2 id={headingId}>Galeria do alojamento</h2><p className="muted">Fotos por ambiente após a preparação do imóvel.</p></div>
      <a className="text-button" href="#dados-imovel">Ver foto da fachada</a>
    </div>
    {notice && <p className="visit-success" role="status">{notice}</p>}
    {error && <div role="alert" className="error"><p>{error}</p><button type="button" className="button secondary" onClick={reload}>Atualizar galeria</button></div>}
    {loading && !page && <p role="status">Consultando fotos…</p>}
    {page?.can_upload && !adding && <button type="button" className="button secondary" disabled={loading} onClick={() => {setAdding(true); setNotice('');}}>Adicionar foto do ambiente</button>}
    {page?.can_upload && adding && <GalleryUpload key={page.scope_version} propertyId={propertyId} scope={page.scope_version} names={names}
      onClose={() => setAdding(false)}
      onSaved={photo => {
        setPage(previous => previous ? {...previous, photos: [photo, ...previous.photos.filter(item => item.id !== photo.id)]} : previous);
        setAdding(false);
        setNotice('Foto do ambiente registrada.');
      }}/>}
    {page?.photos.length === 0 && <p className="muted lodging-gallery-empty">Nenhuma foto de ambiente registrada.</p>}
    {[...grouped].map(([key, photos]) => <div className="lodging-gallery-group" key={key}>
      <h3>{photos[0].environment}</h3>
      <ul>{photos.map(photo => <li key={photo.id}>
        <a href={photo.path} target="_blank" rel="noopener noreferrer" aria-label={'Ampliar foto de ' + photo.environment + ', registrada em ' + dateLabel.format(new Date(photo.created_at))}>
          <img src={photo.path} alt={'Foto de ' + photo.environment} width="320" height="210" loading="lazy" decoding="async"/>
        </a>
        <time dateTime={photo.created_at}>Registrada em {dateLabel.format(new Date(photo.created_at))}</time>
      </li>)}</ul>
    </div>)}
    {page?.next && <button type="button" className="button secondary" disabled={loading || adding} onClick={() => void loadMore()}>
      {loading ? 'Consultando fotos…' : 'Carregar mais fotos'}
    </button>}
  </section>;
}

async function getPage(propertyId: string, before: string | null, signal?: AbortSignal) {
  const query = new URLSearchParams({property_id: propertyId});
  if (before) query.set('before', before);
  const response = await fetch(endpoint + '?' + query, {cache: 'no-store', credentials: 'same-origin', signal});
  const result = await response.json() as LodgingGalleryPage & {error?: string};
  if (!response.ok) throw new Error(result.error || 'Não foi possível consultar a galeria.');
  if (result.property_id !== propertyId || !Array.isArray(result.photos)) throw new Error('A galeria não corresponde a este imóvel.');
  return result;
}

function errorMessage(cause: unknown) {
  return cause instanceof Error ? cause.message : 'Não foi possível concluir a operação.';
}

function GalleryUpload({propertyId, scope, names, onClose, onSaved}: {
  propertyId: string; scope: number; names: string[]; onClose: () => void; onSaved: (photo: LodgingGalleryPhoto) => void;
}) {
  const [environment, setEnvironment] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const draftId = useRef<string | null>(null);
  const busy = useRef(false);
  const suggestionsId = useId();

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function pick(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file || busy.current) return;
    busy.current = true;
    setPreparing(true);
    setError('');
    try {
      setPhoto(await prepareMobilizationPhoto(file));
      draftId.current = null;
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      busy.current = false;
      setPreparing(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!photo || !environment.trim() || busy.current) return;
    busy.current = true;
    setSaving(true);
    setError('');
    const form = new FormData();
    draftId.current ??= crypto.randomUUID();
    form.set('property_id', propertyId);
    form.set('expected_scope', String(scope));
    form.set('request_id', draftId.current);
    form.set('environment', environment);
    form.set('photo', photo, 'ambiente.jpg');
    try {
      const response = await fetch(endpoint, {method: 'POST', body: form, credentials: 'same-origin'});
      const result = await response.json() as {property_id?: string; photo?: LodgingGalleryPhoto; error?: string};
      if (!response.ok) throw new Error(result.error || 'Não foi possível salvar a foto.');
      if (result.property_id !== propertyId || !result.photo) throw new Error('Não foi possível confirmar a foto. Tente novamente com o mesmo arquivo.');
      onSaved(result.photo);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return <form className="lodging-gallery-form" onSubmit={event => void save(event)}>
    <fieldset disabled={preparing || saving}>
      <legend>Registrar foto do ambiente</legend>
      <label className="field">
        <span>Ambiente</span>
        <input autoFocus list={suggestionsId} required maxLength={100} placeholder="Ex.: Quarto 2" value={environment}
          onChange={event => {setEnvironment(event.target.value); draftId.current = null;}}/>
      </label>
      <datalist id={suggestionsId}>{names.map(name => <option key={name} value={name}/>)}</datalist>
      <PhotoFileControls onSelect={pick}/>
      <small className="muted">Enquadre o ambiente sem incluir pessoas ou documentos.</small>
      {photo && preview && <img className="lodging-gallery-preview" src={preview} alt="Prévia da foto selecionada"/>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={onClose}>Cancelar</button>
        <button type="submit" className="button" disabled={!photo || !environment.trim()}>{saving ? 'Salvando…' : 'Salvar foto'}</button>
      </div>
    </fieldset>
    {preparing && <p role="status">Preparando foto…</p>}
  </form>;
}
