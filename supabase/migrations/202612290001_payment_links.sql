-- Only the Next.js backend may call this API. Provision the key digest separately.
create schema if not exists arc_private;
revoke all on schema arc_private from public, anon, authenticated;
create table arc_private.credentials (id boolean primary key default true check(id), digest text not null);
create table arc_private.sessions (token text primary key, wallet text not null, expires timestamptz not null);
create table arc_private.limits (bucket text primary key, hits int not null, until_at timestamptz not null);
-- Store ordered milestones inside the immutable signed JSON, with base units as strings.
create table arc_private.payment_links (
 slug text primary key, owner_wallet text not null, terms jsonb not null, signature text not null,
 created_at timestamptz default now(), expires timestamptz not null, revoked boolean default false,
 lease text, lease_until timestamptz, payer text, deal text, tx text unique,
 unique (owner_wallet,slug)
);
create index payment_owner on arc_private.payment_links(owner_wallet,created_at desc);
create table arc_private.payment_attempts (
 tx text primary key, slug text references arc_private.payment_links, payer text not null,
 deal text unique, created_at timestamptz default now()
);
create table arc_private.payment_events (slug text references arc_private.payment_links, kind text, at_time timestamptz default now());
alter table arc_private.credentials enable row level security;
alter table arc_private.sessions enable row level security;
alter table arc_private.limits enable row level security;
alter table arc_private.payment_links enable row level security;
alter table arc_private.payment_attempts enable row level security;
alter table arc_private.payment_events enable row level security;

create function public.arc_payment(op text, p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 s text := p->>'slug'; w text := p->>'wallet'; l arc_private.payment_links; n int;
begin
 if not exists(select 1 from arc_private.credentials where digest=encode(sha256(convert_to(current_setting('request.headers',true)::jsonb->>'x-arc-key','UTF8')),'hex')) then
   raise exception 'access denied';
 end if;
 if op='limit' then
   delete from arc_private.limits where until_at < now();
   insert into arc_private.limits values(p->>'key',1,now()+interval '1 minute')
   on conflict(bucket) do update set hits=arc_private.limits.hits+1 returning hits into n;
   return to_jsonb(n);
 elsif op='nonce' then
   delete from arc_private.sessions where expires<now();
   insert into arc_private.sessions values(p->>'token',w,now()+interval '5 minutes');
 elsif op='login' then
   delete from arc_private.sessions where token=p->>'nonce' and wallet=w and expires>now();
   if not found then raise exception 'invalid nonce';end if;
   insert into arc_private.sessions values(p->>'token',w,now()+interval '2 hours');
 elsif op='session' then
   return (select to_jsonb(wallet) from arc_private.sessions where token=p->>'token' and expires>now());
 elsif op='list' then
   return (select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from
   (select slug,terms,signature,revoked,deal,tx,created_at from arc_private.payment_links
    where owner_wallet=w order by created_at desc limit 100) x);
 elsif op='create' then
   insert into arc_private.payment_links(slug,owner_wallet,terms,signature,expires)
   values(s,w,p->'terms',p->>'signature',to_timestamp((p->'terms'->>'expiry')::bigint));
 elsif op='read' then
   select * into l from arc_private.payment_links where slug=s;
   if not found then return null; end if;
   return to_jsonb(l)-'lease'-'payer';
 else
   select * into l from arc_private.payment_links where slug=s for update;
   if not found then raise exception 'missing'; end if;
   if op='confirm' then
     if l.tx=p->>'tx' then return to_jsonb(l.deal);end if;
     if l.deal is not null then raise exception 'duplicate';end if;
     insert into arc_private.payment_attempts(tx,slug,payer,deal) values(p->>'tx',s,w,p->>'deal');
     update arc_private.payment_links set deal=p->>'deal',tx=p->>'tx',payer=w,lease_until=null where slug=s;
   elsif l.revoked or l.deal is not null or l.expires<=now() then raise exception 'closed';
   elsif op='revoke' and l.owner_wallet=w and coalesce(l.lease_until,now())<=now() then
     update arc_private.payment_links set revoked=true where slug=s;
   elsif op='reserve' and (coalesce(l.lease_until,now())<=now() or (l.lease=p->>'lease' and l.payer=w)) then
     update arc_private.payment_links set lease=p->>'lease',payer=w,lease_until=now()+interval '10 minutes' where slug=s;
   elsif op='release' and l.lease=p->>'lease' and l.payer=w then
     update arc_private.payment_links set lease_until=null,lease=null where slug=s;
   else raise exception 'busy';end if;
 end if;
 if op in ('create','revoke','reserve','release','confirm') then
   insert into arc_private.payment_events(slug,kind) values(s,op);
 end if;
 return 'true'::jsonb;
end $$;
revoke all on function public.arc_payment(text,jsonb) from public, authenticated;
grant execute on function public.arc_payment(text,jsonb) to anon;
