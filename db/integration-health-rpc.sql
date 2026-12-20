-- Read-only administrative aggregates. No message, contact, provider body or credentials.
CREATE OR REPLACE FUNCTION public.mobiliza_integration_health(p_owner_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE result jsonb;
BEGIN
 IF p_owner_id IS NULL OR length(p_owner_id) NOT BETWEEN 1 AND 160 OR btrim(p_owner_id)='' THEN
  RAISE EXCEPTION 'Invalid health scope' USING ERRCODE='22023';
 END IF;
 WITH omie AS (
  SELECT j.status,j.created_at,j.completed_at
  FROM app.omie_jobs j WHERE j.owner_id=p_owner_id
 ), laundry AS (
  SELECT o.status,o.created_at,o.updated_at
  FROM app.laundry_outbox o JOIN app.laundry_rols r ON r.id=o.rol_id
  WHERE r.owner_id=p_owner_id
 ), requests AS (
  SELECT o.status,o.created_at,o.updated_at
  FROM app.request_message_outbox o JOIN app.request_invitations i ON i.id=o.invitation_id
  WHERE i.owner_id=p_owner_id
 )
 SELECT jsonb_build_object(
  'owner_found',EXISTS(SELECT 1 FROM app.omie_connections WHERE owner_id=p_owner_id)
   OR EXISTS(SELECT 1 FROM app.laundry_rols WHERE owner_id=p_owner_id)
   OR EXISTS(SELECT 1 FROM app.request_invitations WHERE owner_id=p_owner_id)
   OR EXISTS(SELECT 1 FROM omie),
  'queues',jsonb_build_array(
   (SELECT jsonb_build_object(
    'key','omie',
    'counts',jsonb_build_object(
     'queued',count(*) FILTER(WHERE status='queued'),
     'sending',count(*) FILTER(WHERE status='sending'),
     'uncertain',count(*) FILTER(WHERE status='uncertain'),
     'failed',count(*) FILTER(WHERE status IN ('error','failed')),
     'done',count(*) FILTER(WHERE status='done'),
     'cancelled',count(*) FILTER(WHERE status='cancelled'),
     'review_required',(SELECT count(*) FROM app.omie_cost_runs WHERE owner_id=p_owner_id AND status='error'),
     'total',count(*)),
    'oldest_pending_at',min(created_at) FILTER(WHERE status IN ('queued','sending','uncertain','error','failed')),
    'last_success_at',max(completed_at) FILTER(WHERE status='done'),
    'errors_24h',CASE WHEN count(*) FILTER(WHERE status IN ('error','failed','uncertain') AND completed_at IS NULL)>0 THEN NULL
     ELSE count(*) FILTER(WHERE status IN ('error','failed','uncertain') AND completed_at>=now()-interval '24 hours') END
   ) FROM omie),
   (SELECT jsonb_build_object(
    'key','laundry',
    'counts',jsonb_build_object(
     'queued',count(*) FILTER(WHERE status='queued'),
     'sending',count(*) FILTER(WHERE status='sending'),
     'uncertain',count(*) FILTER(WHERE status='uncertain'),
     'failed',count(*) FILTER(WHERE status='failed'),
     'sent',count(*) FILTER(WHERE status='sent'),
     'total',count(*)),
    'oldest_pending_at',min(created_at) FILTER(WHERE status IN ('queued','sending','uncertain','failed')),
    'last_success_at',max(updated_at) FILTER(WHERE status='sent'),
    'errors_24h',count(*) FILTER(WHERE status IN ('failed','uncertain') AND updated_at>=now()-interval '24 hours')
   ) FROM laundry),
   (SELECT jsonb_build_object(
    'key','legacy_requests',
    'counts',jsonb_build_object(
     'queued',count(*) FILTER(WHERE status='queued'),
     'sending',count(*) FILTER(WHERE status='sending'),
     'uncertain',count(*) FILTER(WHERE status='uncertain'),
     'failed',count(*) FILTER(WHERE status='failed'),
     'sent',count(*) FILTER(WHERE status='sent'),
     'total',count(*)),
    'oldest_pending_at',min(created_at) FILTER(WHERE status IN ('queued','sending','uncertain','failed')),
    'last_success_at',max(updated_at) FILTER(WHERE status='sent'),
    'errors_24h',count(*) FILTER(WHERE status IN ('failed','uncertain') AND updated_at>=now()-interval '24 hours')
   ) FROM requests)
  )
 ) INTO result;
 RETURN result;
END
$function$;
REVOKE ALL ON FUNCTION public.mobiliza_integration_health(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mobiliza_integration_health(text) TO service_role;
