-- Keep the privileged implementation outside the PostgREST-exposed schema.
-- The backend key check remains mandatory inside the private function.
alter function public.arc_payment(text,jsonb) set schema arc_private;
revoke all on all tables in schema arc_private from anon,authenticated,public;
grant usage on schema arc_private to anon;
create function public.arc_payment(op text, p jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 select arc_private.arc_payment(op,p)
$$;
revoke all on function public.arc_payment(text,jsonb) from public,authenticated;
grant execute on function public.arc_payment(text,jsonb) to anon;
create index arc_attempts_slug on arc_private.payment_attempts(slug);
create index arc_event_slug on arc_private.payment_events(slug);
create index arc_sessions_expiry on arc_private.sessions(expires);
create index arc_limit_expiry on arc_private.limits(until_at);
