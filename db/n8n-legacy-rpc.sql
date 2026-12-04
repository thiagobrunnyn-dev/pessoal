-- PROPOSAL ONLY. Apply with a tracked migration after the rollback smoke test.
-- app remains outside PostgREST's exposed schemas. No anon/authenticated grants.
-- The Site supplies the fixed legacy owner; no client-supplied owner is accepted.
BEGIN;
GRANT USAGE ON SCHEMA app TO service_role;
GRANT SELECT, UPDATE ON app.omie_connections, app.omie_jobs, app.omie_syncs, app.omie_orders, app.omie_cost_runs TO service_role;
GRANT INSERT ON app.omie_jobs TO service_role;
GRANT SELECT, INSERT, UPDATE ON app.omie_catalog TO service_role;
GRANT SELECT ON app.laundry_rols, app.laundry_profiles, app.laundry_points TO service_role;
GRANT SELECT, UPDATE ON app.laundry_outbox TO service_role;
GRANT SELECT, INSERT, UPDATE ON app.laundry_automation_state TO service_role;
GRANT SELECT(id,owner_id) ON app.request_invitations TO service_role;
GRANT SELECT, UPDATE ON app.request_message_outbox TO service_role;
GRANT INSERT(message_id,status,provider_id,note) ON app.request_message_events TO service_role;
GRANT USAGE ON SEQUENCE app.request_message_events_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.mobiliza_omie_claim(p_owner_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE c app.omie_connections%ROWTYPE; j app.omie_jobs%ROWTYPE; token text; page_key text; size_key text;
BEGIN
 IF p_owner_id IS NULL OR length(p_owner_id) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Invalid owner' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM app.omie_connections WHERE owner_id=p_owner_id FOR UPDATE SKIP LOCKED;
 IF NOT FOUND OR NOT c.enabled OR c.blocked_until>now() OR c.next_call_at>now() THEN RETURN jsonb_build_object('job',null); END IF;
 -- Expiration never requeues a financial request or an unconfirmed provider call.
 -- Existing sending/error/uncertain/done rows are not replayed automatically.
 IF EXISTS(SELECT 1 FROM app.omie_jobs WHERE owner_id=p_owner_id AND status='sending') THEN RETURN jsonb_build_object('job',null); END IF;
 IF (CASE WHEN c.day=CURRENT_DATE THEN c.daily_calls ELSE 0 END) >= c.daily_limit THEN RETURN jsonb_build_object('job',null); END IF;
 SELECT * INTO j FROM app.omie_jobs WHERE owner_id=p_owner_id AND status='queued' AND available_at<=now() ORDER BY available_at,created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN jsonb_build_object('job',null); END IF;
 BEGIN
 IF jsonb_typeof(j.payload) IS DISTINCT FROM 'object' OR jsonb_typeof(j.payload->'param') IS DISTINCT FROM 'array' OR jsonb_array_length(j.payload->'param')<>1 OR jsonb_typeof(j.payload->'param'->0) IS DISTINCT FROM 'object' OR NOT COALESCE((
   (j.payload->>'path'='geral/empresas' AND j.payload->>'call'='ListarEmpresas') OR
   (j.payload->>'path'='geral/clientes' AND j.payload->>'call'='ListarClientes') OR
   (j.payload->>'path'='geral/produtos' AND j.payload->>'call'='ListarProdutos') OR
   (j.payload->>'path'='estoque/consulta' AND j.payload->>'call'='ListarPosEstoque') OR
   (j.payload->>'path'='geral/categorias' AND j.payload->>'call'='ListarCategorias') OR
   (j.payload->>'path'='geral/departamentos' AND j.payload->>'call'='ListarDepartamentos') OR
   (j.payload->>'path'='geral/parcelas' AND j.payload->>'call'='ListarParcelas') OR
   (j.payload->>'path'='produtos/pedidocompra' AND j.payload->>'call' IN ('IncluirPedCompra','ConsultarPedCompra')) OR
   (j.payload->>'path'='financas/mf' AND j.payload->>'call'='ListarMovimentos')
 ),false) OR octet_length(j.payload::text)>500000 OR j.payload::text ~* '"(app_key|app_secret|authorization|password|access_token|refresh_token|api_key)"[[:space:]]*:' THEN RAISE EXCEPTION 'Invalid queued Omie contract' USING ERRCODE='22023'; END IF;
 IF j.kind='catalog' AND NOT EXISTS(SELECT 1 FROM app.omie_syncs s WHERE s.id=j.sync_id AND s.owner_id=p_owner_id AND s.status IN ('queued','running') AND CASE s.kind WHEN 'company' THEN 'ListarEmpresas' WHEN 'partners' THEN 'ListarClientes' WHEN 'products' THEN 'ListarProdutos' WHEN 'stock' THEN 'ListarPosEstoque' WHEN 'categories' THEN 'ListarCategorias' WHEN 'departments' THEN 'ListarDepartamentos' WHEN 'terms' THEN 'ListarParcelas' END=j.payload->>'call') THEN RAISE EXCEPTION 'Invalid catalog owner or operation' USING ERRCODE='22023'; END IF;
 IF j.kind='catalog' THEN
  page_key:=CASE WHEN j.payload->>'call'='ListarPosEstoque' THEN 'nPagina' ELSE 'pagina' END;
  size_key:=CASE WHEN j.payload->>'call'='ListarPosEstoque' THEN 'nRegPorPagina' ELSE 'registros_por_pagina' END;
  IF jsonb_typeof(j.payload->'param'->0->page_key) IS DISTINCT FROM 'number' OR NOT COALESCE(j.payload->'param'->0->>page_key ~ '^[0-9]{1,4}$',false) OR jsonb_typeof(j.payload->'param'->0->size_key) IS DISTINCT FROM 'number' OR NOT COALESCE(j.payload->'param'->0->>size_key ~ '^[0-9]{1,3}$',false) THEN RAISE EXCEPTION 'Invalid catalog pagination' USING ERRCODE='22023'; END IF;
  IF (j.payload->'param'->0->>page_key)::int NOT BETWEEN 1 AND 2000 OR (j.payload->'param'->0->>size_key)::int NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid catalog pagination' USING ERRCODE='22023'; END IF;
 END IF;
 IF j.kind IN ('create','check') AND NOT EXISTS(SELECT 1 FROM app.omie_orders o WHERE o.id=j.order_id AND o.owner_id=p_owner_id AND ((j.kind='create' AND o.status='queued') OR (j.kind='check' AND o.status IN ('sending','synced','uncertain','error'))) AND o.company_code=c.company_code AND CASE j.kind WHEN 'create' THEN 'IncluirPedCompra' ELSE 'ConsultarPedCompra' END=j.payload->>'call' AND CASE j.kind WHEN 'create' THEN j.payload->'param'->0->'cabecalho_incluir'->>'cCodIntPed' ELSE j.payload->'param'->0->>'cCodIntPed' END=o.integration_code) THEN RAISE EXCEPTION 'Invalid purchase owner or integration code' USING ERRCODE='22023'; END IF;
 IF j.kind='cost' AND (NOT EXISTS(SELECT 1 FROM app.omie_cost_runs r WHERE r.id=j.cost_run_id AND r.owner_id=p_owner_id AND r.status IN ('queued','running')) OR j.payload->>'path' IS DISTINCT FROM 'financas/mf' OR j.payload->>'call' IS DISTINCT FROM 'ListarMovimentos' OR NOT COALESCE(j.payload->'param'->0->>'cTpLancamento' IN ('CP','CCS'),false) OR j.payload->'param'->0->>'cNatureza' IS DISTINCT FROM 'P' OR j.payload->'param'->0->>'cExibirDepartamentos' IS DISTINCT FROM 'S' OR jsonb_typeof(j.payload->'param'->0->'nRegPorPagina') IS DISTINCT FROM 'number' OR jsonb_typeof(j.payload->'param'->0->'nPagina') IS DISTINCT FROM 'number' OR (j.payload->'param'->0->>'nRegPorPagina')::int IS DISTINCT FROM 50 OR NOT COALESCE((j.payload->'param'->0->>'nPagina')::int BETWEEN 1 AND 200,false)) THEN RAISE EXCEPTION 'Invalid financial contract' USING ERRCODE='22023'; END IF;
 EXCEPTION WHEN invalid_parameter_value OR invalid_text_representation OR numeric_value_out_of_range THEN
  UPDATE app.omie_jobs SET status='error',last_error='Contrato da tarefa inválido; revisão necessária antes de executar',completed_at=now() WHERE id=j.id AND owner_id=p_owner_id;
  UPDATE app.omie_syncs SET status='error',error='Contrato da tarefa inválido; revisão necessária' WHERE id=j.sync_id AND owner_id=p_owner_id;
  UPDATE app.omie_cost_runs SET status='error',error='Contrato da tarefa inválido; revisão necessária' WHERE id=j.cost_run_id AND owner_id=p_owner_id;
  RETURN jsonb_build_object('job',null,'error','invalid_job','review_required',true);
 END;
 token := gen_random_uuid()::text;
 UPDATE app.omie_jobs SET status='sending',lease=token,claimed_at=now(),attempts=attempts+1 WHERE id=j.id AND owner_id=p_owner_id;
 UPDATE app.omie_connections SET day=CURRENT_DATE,daily_calls=CASE WHEN day=CURRENT_DATE THEN daily_calls+1 ELSE 1 END,next_call_at=now()+interval '30 seconds',heartbeat_at=now() WHERE owner_id=p_owner_id;
 IF j.kind='catalog' THEN UPDATE app.omie_syncs SET status='running' WHERE id=j.sync_id AND owner_id=p_owner_id; END IF;
 IF j.kind='cost' THEN UPDATE app.omie_cost_runs SET status='running' WHERE id=j.cost_run_id AND owner_id=p_owner_id; END IF;
 RETURN jsonb_build_object('job',jsonb_build_object('id',j.id,'lease',token,'path',j.payload->>'path','call',j.payload->>'call','param',j.payload->'param'));
END $fn$;

CREATE OR REPLACE FUNCTION public.mobiliza_omie_complete(p_owner_id text,p_job_id text,p_lease text,p_http_status integer,p_retry_after integer,p_response jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE j app.omie_jobs%ROWTYPE; s app.omie_syncs%ROWTYPE; o app.omie_orders%ROWTYPE;
 r jsonb; rows jsonb; v_id text; v_name text; v_data jsonb; v_active boolean;
 v_page integer; v_pages integer; v_total integer; v_next jsonb; v_error text; v_status text; source text;
BEGIN
 IF NOT COALESCE(p_http_status BETWEEN 0 AND 599,false) OR NOT COALESCE(p_retry_after BETWEEN 0 AND 86400,false) OR octet_length(COALESCE(p_response::text,''))>2000000 THEN RAISE EXCEPTION 'Invalid completion' USING ERRCODE='22023'; END IF;
 SELECT * INTO j FROM app.omie_jobs WHERE id=p_job_id AND owner_id=p_owner_id FOR UPDATE;
 IF NOT FOUND OR j.lease IS DISTINCT FROM p_lease OR p_lease IS NULL OR length(p_lease)=0 THEN RAISE EXCEPTION 'Unknown job or lease' USING ERRCODE='22023'; END IF;
 IF j.status<>'sending' THEN RETURN jsonb_build_object('status',j.status,'duplicate',true); END IF;
 BEGIN
 IF p_http_status NOT BETWEEN 200 AND 299 OR p_response IS NULL OR jsonb_typeof(p_response)<>'object' OR p_response ? 'faultcode' OR p_response ? 'faultstring' OR p_response ? 'omie_fail' THEN
  v_status:=CASE WHEN p_http_status=0 OR p_http_status>=500 OR p_http_status=408 THEN 'uncertain' ELSE 'error' END;
  v_error:=CASE WHEN v_status='uncertain' THEN 'Resultado do provedor não confirmado; não reenviar automaticamente' ELSE 'Operação recusada pelo provedor; revisar antes de reenviar' END;
  UPDATE app.omie_jobs SET status=v_status,last_error=v_error,completed_at=now() WHERE id=j.id;
  IF j.sync_id IS NOT NULL THEN UPDATE app.omie_syncs SET status='error',error=v_error WHERE id=j.sync_id AND owner_id=p_owner_id; END IF;
  IF j.cost_run_id IS NOT NULL THEN UPDATE app.omie_cost_runs SET status='error',error=v_error WHERE id=j.cost_run_id AND owner_id=p_owner_id; END IF;
  IF j.order_id IS NOT NULL THEN UPDATE app.omie_orders SET status=v_status,last_error=v_error,updated_at=now() WHERE id=j.order_id AND owner_id=p_owner_id; END IF;
  IF p_http_status=429 THEN UPDATE app.omie_connections SET blocked_until=now()+make_interval(secs=>greatest(30,p_retry_after)) WHERE owner_id=p_owner_id; END IF;
  RETURN jsonb_build_object('status',v_status,'retry_automatic',false);
 END IF;
 IF j.kind='cost' THEN
  -- Keep provider evidence in the new run, without guessing CP/CCS allocations,
  -- modifying old cost rows, or publishing invented financial totals.
  source:=j.payload->'param'->0->>'cTpLancamento';
  UPDATE app.omie_cost_runs SET status='error',error='Revisão necessária: contrato de rateio e deduplicação CP/CCS não recuperado',progress=jsonb_set(progress,ARRAY[source],COALESCE(progress->source,'{}'::jsonb)||jsonb_build_object('review_required',true,'provider_response',p_response),true) WHERE id=j.cost_run_id AND owner_id=p_owner_id;
  UPDATE app.omie_jobs SET status='error',last_error='Revisão financeira necessária; retorno preservado sem recalcular totais',completed_at=now() WHERE id=j.id;
  RETURN jsonb_build_object('status','error','review_required',true);
 END IF;
 IF j.kind IN ('create','check') THEN
  SELECT * INTO o FROM app.omie_orders WHERE id=j.order_id AND owner_id=p_owner_id FOR UPDATE;
  r:=CASE WHEN j.kind='check' THEN COALESCE(p_response->'cabecalho_consulta',p_response->'cabecalho',p_response) ELSE p_response END;
  IF NOT FOUND OR NOT COALESCE(CASE jsonb_typeof(r->'nCodPed') WHEN 'string' THEN r->>'nCodPed' ~ '^[1-9][0-9]{0,29}$' WHEN 'number' THEN CASE WHEN r->>'nCodPed' ~ '^[1-9][0-9]{0,29}$' THEN (r->>'nCodPed')::numeric<=9007199254740991 ELSE false END ELSE false END,false) OR r->>'cCodIntPed' IS DISTINCT FROM o.integration_code OR (j.kind='create' AND COALESCE(p_response->>'cCodStatus','')<>'0') THEN
   UPDATE app.omie_jobs SET status='uncertain',last_error='Confirmação de compra insuficiente; conciliar pelo código de integração',completed_at=now() WHERE id=j.id;
   UPDATE app.omie_orders SET status='uncertain',last_error='Confirmação de compra insuficiente; conciliação necessária',updated_at=now() WHERE id=j.order_id AND owner_id=p_owner_id;
   RETURN jsonb_build_object('status','uncertain','retry_automatic',false);
  END IF;
  UPDATE app.omie_orders SET status='synced',omie_id=r->>'nCodPed',number=COALESCE(r->>'cNumero',number),stage=COALESCE(r->>'cEtapa',stage),last_checked_at=now(),last_error=null,updated_at=now() WHERE id=o.id AND owner_id=p_owner_id;
 ELSE
  SELECT * INTO s FROM app.omie_syncs WHERE id=j.sync_id AND owner_id=p_owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown synchronization' USING ERRCODE='22023'; END IF;
  rows:=CASE s.kind WHEN 'company' THEN p_response->'empresas_cadastro' WHEN 'partners' THEN p_response->'clientes_cadastro' WHEN 'products' THEN p_response->'produto_servico_cadastro' WHEN 'stock' THEN p_response->'produtos' WHEN 'categories' THEN p_response->'categoria_cadastro' WHEN 'departments' THEN p_response->'departamentos' WHEN 'terms' THEN p_response->'cadastros' END;
  v_page:=COALESCE(p_response->>'pagina',p_response->>'nPagina')::integer;
  v_pages:=COALESCE(p_response->>'total_de_paginas',p_response->>'nTotPaginas')::integer;
  v_total:=COALESCE(p_response->>'total_de_registros',p_response->>'nTotRegistros')::integer;
  IF jsonb_typeof(rows) IS DISTINCT FROM 'array' OR jsonb_array_length(rows)>500 OR v_page IS NULL OR v_pages IS NULL OR v_total IS NULL OR v_page IS DISTINCT FROM COALESCE(j.payload->'param'->0->>'pagina',j.payload->'param'->0->>'nPagina')::integer OR v_page NOT BETWEEN 1 AND 2000 OR v_pages NOT BETWEEN 0 AND 2000 OR (v_pages=0 AND (v_total<>0 OR jsonb_array_length(rows)<>0 OR v_page<>1)) OR (v_pages>0 AND v_pages<v_page) OR v_total<0 THEN RAISE EXCEPTION 'Invalid catalog page' USING ERRCODE='22023'; END IF;
  v_pages:=greatest(1,v_pages);
  FOR r IN SELECT value FROM jsonb_array_elements(rows) LOOP
   v_active:=COALESCE(CASE s.kind WHEN 'company' THEN r->>'inativa' WHEN 'categories' THEN r->>'conta_inativa' ELSE r->>'inativo' END,'N')<>'S'; v_data:='{}'::jsonb;
   CASE s.kind
    WHEN 'company' THEN v_id:=r->>'codigo_empresa';v_name:=COALESCE(NULLIF(r->>'nome_fantasia',''),r->>'razao_social');v_data:=jsonb_build_object('document',COALESCE(r->>'cnpj',''));
    WHEN 'partners' THEN v_id:=r->>'codigo_cliente_omie';v_name:=COALESCE(NULLIF(r->>'nome_fantasia',''),r->>'razao_social');v_data:=jsonb_build_object('document',COALESCE(r->>'cnpj_cpf',''),'legal_name',COALESCE(r->>'razao_social',''),'city',COALESCE(r->>'cidade',''),'state',COALESCE(r->>'estado',''),'tags',COALESCE(r->'tags','[]'::jsonb));
    WHEN 'products' THEN v_id:=r->>'codigo_produto';v_name:=r->>'descricao';v_data:=jsonb_build_object('sku',COALESCE(r->>'codigo',''),'unit',COALESCE(r->>'unidade',''));
    WHEN 'stock' THEN v_id:=(r->>'nCodProd')||':'||COALESCE(r->>'codigo_local_estoque','');v_name:=r->>'cDescricao';v_data:=jsonb_build_object('product_id',r->>'nCodProd','sku',COALESCE(r->>'cCodigo',''),'location',COALESCE(r->>'codigo_local_estoque',''),'date',COALESCE(p_response->>'dDataPosicao',j.payload->'param'->0->>'dDataPosicao'),'balance',r->'nSaldo','minimum',r->'estoque_minimo','reserved',r->'reservado');
    WHEN 'categories' THEN v_id:=r->>'codigo';v_name:=r->>'descricao';
    WHEN 'departments' THEN v_id:=r->>'codigo';v_name:=r->>'descricao';
    WHEN 'terms' THEN v_id:=r->>'nCodigo';v_name:=r->>'cDescricao';v_data:=jsonb_build_object('installments',r->'nParcelas');
    ELSE RAISE EXCEPTION 'Unsupported catalog' USING ERRCODE='22023';
   END CASE;
   IF v_id IS NULL OR length(v_id) NOT BETWEEN 1 AND 200 OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Catalog row missing identity' USING ERRCODE='22023'; END IF;
   INSERT INTO app.omie_catalog(sync_id,external_id,name,active,data) VALUES(s.id,v_id,v_name,v_active,v_data) ON CONFLICT(sync_id,external_id) DO UPDATE SET name=EXCLUDED.name,active=EXCLUDED.active,data=EXCLUDED.data;
  END LOOP;
  UPDATE app.omie_syncs SET page=v_page,pages=v_pages,total=v_total,status=CASE WHEN v_page<v_pages THEN 'running' ELSE 'done' END,completed_at=CASE WHEN v_page=v_pages THEN now() ELSE null END,error=null WHERE id=s.id AND owner_id=p_owner_id;
  IF v_page<v_pages THEN
   v_next:=jsonb_set(j.payload,CASE WHEN (j.payload->'param'->0) ? 'nPagina' THEN ARRAY['param','0','nPagina'] ELSE ARRAY['param','0','pagina'] END,to_jsonb(v_page+1));
   INSERT INTO app.omie_jobs(id,owner_id,kind,sync_id,payload,fingerprint,status,available_at) VALUES(gen_random_uuid()::text,p_owner_id,'catalog',s.id,v_next,encode(sha256(convert_to(v_next::text,'UTF8')),'hex'),'queued',now());
  END IF;
 END IF;
 UPDATE app.omie_jobs SET status='done',completed_at=now(),last_error=null WHERE id=j.id AND owner_id=p_owner_id;
 RETURN jsonb_build_object('status','done');
 EXCEPTION WHEN invalid_parameter_value OR invalid_text_representation OR numeric_value_out_of_range THEN
  v_error:='Resposta do provedor inválida; revisar sem reaplicar. SHA256='||encode(sha256(convert_to(COALESCE(p_response::text,''),'UTF8')),'hex');
  UPDATE app.omie_jobs SET status='error',last_error=v_error,completed_at=now() WHERE id=j.id AND owner_id=p_owner_id;
  UPDATE app.omie_syncs SET status='error',error=v_error WHERE id=j.sync_id AND owner_id=p_owner_id;
  RETURN jsonb_build_object('status','error','review_required',true);
 END;
END $fn$;

CREATE OR REPLACE FUNCTION public.mobiliza_laundry_claim(p_owner_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE x record;
BEGIN
 SELECT o.id,o.kind,o.rol_id,regexp_replace(o.payload->>'whatsapp','[^0-9]','','g') AS whatsapp,r.protocol,r.week_start,r.snapshot,r.items,r.pickup_secret INTO x
 FROM app.laundry_outbox o JOIN app.laundry_rols r ON r.id=o.rol_id JOIN app.laundry_profiles p ON p.id=r.profile_id AND p.owner_id=r.owner_id JOIN app.laundry_points pt ON pt.id=r.point_id AND pt.owner_id=r.owner_id
 WHERE r.owner_id=p_owner_id AND o.status='queued' AND o.kind IN ('rol','pickup') AND p.consent AND pt.active
 AND regexp_replace(o.payload->>'whatsapp','[^0-9]','','g') ~ '^[0-9]{10,15}$'
 AND regexp_replace(o.payload->>'whatsapp','[^0-9]','','g')=regexp_replace(p.whatsapp,'[^0-9]','','g')
 ORDER BY o.created_at,o.id LIMIT 1 FOR UPDATE OF o SKIP LOCKED;
 IF NOT FOUND THEN RETURN jsonb_build_object('item',null); END IF;
 UPDATE app.laundry_outbox SET status='sending',attempts=attempts+1,updated_at=now(),last_error=null WHERE id=x.id;
 RETURN jsonb_build_object('item',jsonb_build_object('id',x.id,'kind',x.kind,'whatsapp',x.whatsapp,'protocol',x.protocol,'week_start',x.week_start,'snapshot',x.snapshot,'items',x.items,'pickup_secret',CASE WHEN x.kind='pickup' THEN x.pickup_secret ELSE null END));
END $fn$;

CREATE OR REPLACE FUNCTION public.mobiliza_laundry_settle(p_owner_id text,p_event_id text,p_status text,p_provider_id text,p_error text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE o app.laundry_outbox%ROWTYPE;
BEGIN
 IF NOT COALESCE(p_status IN ('sent','failed','uncertain'),false) OR length(COALESCE(p_provider_id,''))>300 OR length(COALESCE(p_error,''))>500 OR (p_status='sent' AND NULLIF(btrim(p_provider_id),'') IS NULL) THEN RAISE EXCEPTION 'Invalid send result' USING ERRCODE='22023'; END IF;
 SELECT q.* INTO o FROM app.laundry_outbox q JOIN app.laundry_rols r ON r.id=q.rol_id WHERE q.id=p_event_id AND r.owner_id=p_owner_id FOR UPDATE OF q;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown event' USING ERRCODE='22023'; END IF;
 IF o.status='sent' THEN
  IF p_status='sent' AND o.provider_id IS DISTINCT FROM p_provider_id THEN RAISE EXCEPTION 'Conflicting provider receipt' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('status','sent','duplicate',true);
 END IF;
 IF o.status NOT IN ('sending','uncertain') OR (o.status='uncertain' AND p_status<>'sent') THEN RETURN jsonb_build_object('status',o.status,'duplicate',true); END IF;
 UPDATE app.laundry_outbox SET status=p_status,provider_id=COALESCE(NULLIF(p_provider_id,''),provider_id),last_error=p_error,updated_at=now() WHERE id=o.id;
 INSERT INTO app.laundry_automation_state(owner_id,last_run_at,last_result) VALUES(p_owner_id,now(),jsonb_build_object('status',p_status)) ON CONFLICT(owner_id) DO UPDATE SET last_run_at=EXCLUDED.last_run_at,last_result=EXCLUDED.last_result;
 RETURN jsonb_build_object('status',p_status);
END $fn$;

CREATE OR REPLACE FUNCTION public.mobiliza_laundry_receipt(p_owner_id text,p_event_id text,p_provider_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
BEGIN
 IF NULLIF(btrim(p_provider_id),'') IS NULL THEN RETURN public.mobiliza_laundry_settle(p_owner_id,p_event_id,'uncertain',null,'Provedor não retornou identificador de confirmação'); END IF;
 RETURN public.mobiliza_laundry_settle(p_owner_id,p_event_id,'sent',p_provider_id,null);
END $fn$;

CREATE OR REPLACE FUNCTION public.mobiliza_request_receipt(p_owner_id text,p_event_id text,p_provider_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE o app.request_message_outbox%ROWTYPE;
BEGIN
 IF p_event_id IS NULL OR p_event_id !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' OR p_provider_id IS NULL OR length(p_provider_id) NOT BETWEEN 1 AND 200 OR length(btrim(p_provider_id))=0 THEN RAISE EXCEPTION 'Invalid receipt' USING ERRCODE='22023'; END IF;
 SELECT q.* INTO o FROM app.request_message_outbox q JOIN app.request_invitations i ON i.id=q.invitation_id WHERE q.id=p_event_id AND i.owner_id=p_owner_id FOR UPDATE OF q;
 IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
 IF o.status='sent' AND o.provider_id IS NOT DISTINCT FROM p_provider_id THEN RETURN jsonb_build_object('found',true,'status','sent','duplicate',true); END IF;
 IF o.status NOT IN ('sending','uncertain') OR (o.provider_id IS NOT NULL AND o.provider_id IS DISTINCT FROM p_provider_id) THEN RETURN jsonb_build_object('found',true,'status','conflict'); END IF;
 UPDATE app.request_message_outbox SET status='sent',provider_id=p_provider_id,last_error=null,updated_at=now() WHERE id=o.id;
 RETURN jsonb_build_object('found',true,'status','sent');
END $fn$;

REVOKE ALL ON FUNCTION public.mobiliza_omie_claim(text),public.mobiliza_omie_complete(text,text,text,integer,integer,jsonb),public.mobiliza_laundry_claim(text),public.mobiliza_laundry_settle(text,text,text,text,text),public.mobiliza_laundry_receipt(text,text,text),public.mobiliza_request_receipt(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mobiliza_omie_claim(text),public.mobiliza_omie_complete(text,text,text,integer,integer,jsonb),public.mobiliza_laundry_claim(text),public.mobiliza_laundry_settle(text,text,text,text,text),public.mobiliza_laundry_receipt(text,text,text),public.mobiliza_request_receipt(text,text,text) TO service_role;
COMMIT;
