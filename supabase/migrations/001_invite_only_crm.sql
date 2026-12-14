begin;

create schema crm_private;
revoke all on schema crm_private from public, anon, authenticated;

create table crm_private.members (
  email text primary key check (email = lower(trim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  role text not null check (role in ('admin', 'manager', 'rep', 'viewer')),
  active boolean not null default true
);

create table crm_private.workspace (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0,
  document jsonb not null default '{"version":1,"contacts":[],"activities":[],"campaigns":[]}'
);
insert into crm_private.workspace default values;
alter table crm_private.members enable row level security;
alter table crm_private.workspace enable row level security;

create function crm_private.signup_is_invited() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select from crm_private.members m where m.active and m.email = lower(trim(new.email))
  ) then
    raise exception 'Invitation required' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger crm_signup_requires_invite before insert on auth.users
for each row execute function crm_private.signup_is_invited();

create function crm_private.who() returns crm_private.members
language plpgsql security definer set search_path = ''
as $$
declare member crm_private.members;
begin
  select m.* into member from crm_private.members m join auth.users u
    on m.email = lower(u.email)
  where u.id = auth.uid() and u.email_confirmed_at is not null and m.active
  for share of m;
  if not found then
    raise exception 'An active invitation is required' using errcode = '42501';
  end if;
  return member;
end;
$$;

create function crm_private.project(data jsonb, member crm_private.members) returns jsonb
language plpgsql set search_path = ''
as $$
declare contacts jsonb; activities jsonb;
begin
  if member.role <> 'rep' then return data; end if;
  select coalesce(jsonb_agg(c || '{"campaignId":""}' order by n), '[]') into contacts
  from jsonb_array_elements(data->'contacts') with ordinality as x(c,n)
  where c->>'assignedEmail' = member.email;
  select coalesce(jsonb_agg(a order by n), '[]') into activities
  from jsonb_array_elements(data->'activities') with ordinality as x(a,n)
  where exists (select from jsonb_array_elements(contacts) c where c->>'id' = a->>'contactId');
  return jsonb_build_object('version', 1, 'contacts', contacts, 'activities', activities, 'campaigns', '[]'::jsonb);
end;
$$;

create function public.crm_snapshot() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare member crm_private.members; current_data crm_private.workspace; team jsonb := '[]';
begin
  member := crm_private.who();
  select * into current_data from crm_private.workspace;
  if member.role in ('admin', 'manager') then
    select coalesce(jsonb_agg(to_jsonb(m) order by m.email), '[]') into team
    from crm_private.members m where member.role = 'admin' or m.active;
  end if;
  return jsonb_build_object(
    'email', member.email, 'role', member.role, 'team', team,
    'revision', current_data.revision, 'state', crm_private.project(current_data.document, member)
  );
end;
$$;

create function crm_private.check_document(data jsonb) returns void
language plpgsql set search_path = ''
as $$
declare collection text; required text[]; item jsonb;
begin
  if jsonb_typeof(data) is distinct from 'object' or data->'version' is distinct from '1'::jsonb
    or (data - array['version','contacts','activities','campaigns']) <> '{}'::jsonb then
    raise exception 'Invalid workspace document' using errcode = '22023';
  end if;
  foreach collection in array array['contacts','activities','campaigns'] loop
    if jsonb_typeof(data->collection) is distinct from 'array' then
      raise exception 'Invalid workspace collection' using errcode = '22023';
    end if;
    if exists (select from jsonb_array_elements(data->collection) e group by e->>'id' having count(*) > 1) then
      raise exception 'Duplicate record ID' using errcode = '22023';
    end if;
    required := case collection
      when 'contacts' then array['id','business','person','email','phone','location','product','owner','campaignId','source','nextStep','followUp','notes','type','stage']
      when 'activities' then array['id','contactId','date','channel','result','owner','notes']
      else array['id','name','channel','status','start','notes'] end;
    for item in select value from jsonb_array_elements(data->collection) loop
      if jsonb_typeof(item) <> 'object' or nullif(trim(item->>'id'), '') is null
        or exists (select from unnest(required) as k where jsonb_typeof(item->k) is distinct from 'string') then
        raise exception 'Invalid record fields' using errcode = '22023';
      end if;
      if collection = 'contacts' and (
        jsonb_typeof(item->'value') is distinct from 'number' or (item->>'value')::numeric not between 0 and 1000000000
        or item->>'type' not in ('Restaurant','Specialty butcher','Grocery','Distributor','Pet retailer','Leather goods','Design & events','Body care','Gifts & decor','Uncategorized')
        or item->>'stage' not in ('New','Contacted','Qualified','Proposal','Won','Lost')
        or exists (
          select from unnest(array['website','contactUrl','productCategory','fitCategory','whyPotential','reviewedOn','assignedEmail']) k
          where item ? k and jsonb_typeof(item->k) <> 'string'
        )
        or length(item->>'whyPotential') > 600
        or (item ? 'sourceUrls' and (
          jsonb_typeof(item->'sourceUrls') <> 'array'
          or jsonb_path_exists(item, '$.sourceUrls[*] ? (@.type() != "string")')
        ))
        or (item->>'campaignId' <> '' and not exists (
          select from jsonb_array_elements(data->'campaigns') c where c->>'id' = item->>'campaignId'))
      ) then raise exception 'Invalid customer lead' using errcode = '22023'; end if;
      if collection = 'activities' and not exists (
        select from jsonb_array_elements(data->'contacts') c where c->>'id' = item->>'contactId'
      ) then raise exception 'Outreach requires a customer lead' using errcode = '22023'; end if;
      if collection = 'campaigns' and (
        jsonb_typeof(item->'budget') is distinct from 'number' or (item->>'budget')::numeric not between 0 and 1000000000
      ) then raise exception 'Invalid campaign' using errcode = '22023'; end if;
    end loop;
  end loop;
end;
$$;

create function public.crm_save(next_data jsonb, expected_revision bigint) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  member crm_private.members; current_data crm_private.workspace; projected jsonb;
  collection text; merged jsonb; new_contacts jsonb; new_activity jsonb;
begin
  member := crm_private.who();
  if member.role = 'viewer' then raise exception 'Viewer access is read only' using errcode = '42501'; end if;
  select * into current_data from crm_private.workspace for update;
  if current_data.revision is distinct from expected_revision then
    raise exception 'The workspace changed. Refresh it before saving.' using errcode = '40001';
  end if;
  perform crm_private.check_document(next_data);
  if member.role = 'rep' then
    projected := crm_private.project(current_data.document, member);
    if next_data->'campaigns' <> '[]'::jsonb or
      jsonb_array_length(next_data->'contacts') <> jsonb_array_length(projected->'contacts')
      or exists (
        select from jsonb_array_elements(next_data->'contacts') n
        where n->>'campaignId' <> '' or not exists (
          select from jsonb_array_elements(projected->'contacts') o
          where o->>'id' = n->>'id'
            and n->'assignedEmail' is not distinct from o->'assignedEmail'
            and n->'owner' is not distinct from o->'owner'
        )
      ) or exists (
        select from jsonb_array_elements(projected->'activities') o
        where not exists (select from jsonb_array_elements(next_data->'activities') n where n = o)
      ) or exists (
        select from jsonb_array_elements(next_data->'activities') n
        join jsonb_array_elements(current_data.document->'activities') o on n->>'id' = o->>'id'
        where n <> o
      )
    then raise exception 'Sales reps can only edit assigned records and add their outreach' using errcode = '42501'; end if;

    select coalesce(jsonb_agg(case when n is null then o else n || jsonb_build_object('campaignId', o->'campaignId') end order by pos), '[]')
    into new_contacts
    from jsonb_array_elements(current_data.document->'contacts') with ordinality as x(o,pos)
    left join jsonb_array_elements(next_data->'contacts') n on n->>'id' = o->>'id';
    select coalesce(jsonb_agg(n order by pos), '[]') into new_activity
    from jsonb_array_elements(next_data->'activities') with ordinality as x(n,pos)
    where not exists (select from jsonb_array_elements(projected->'activities') o where o->>'id' = n->>'id');
    merged := current_data.document || jsonb_build_object(
      'contacts', new_contacts, 'activities', (current_data.document->'activities') || new_activity
    );
  else
    if member.role = 'manager' then
      foreach collection in array array['contacts','activities','campaigns'] loop
        if exists (
          select from jsonb_array_elements(current_data.document->collection) o where not exists (
            select from jsonb_array_elements(next_data->collection) n where n->>'id' = o->>'id'
          )
        ) then raise exception 'Only admins can delete records' using errcode = '42501'; end if;
      end loop;
    end if;
    if exists (
      select from jsonb_array_elements(next_data->'contacts') n
      where coalesce(n->>'assignedEmail', '') <> ''
        and not exists (select from crm_private.members m where m.email = n->>'assignedEmail' and m.active and m.role <> 'viewer')
        and not exists (
          select from jsonb_array_elements(current_data.document->'contacts') o
          where o->>'id' = n->>'id' and o->>'assignedEmail' = n->>'assignedEmail'
        )
    ) then raise exception 'Choose an active employee to receive this lead' using errcode = '22023'; end if;
    merged := next_data;
  end if;
  update crm_private.workspace set document = merged, revision = revision + 1;
  return public.crm_snapshot();
end;
$$;

create function public.crm_manage_member(target_email text, target_role text, enabled boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare member crm_private.members; normalized text := lower(trim(target_email));
begin
  member := crm_private.who();
  if member.role <> 'admin' or member.email = normalized then
    raise exception 'Only admins can manage other workspace members' using errcode = '42501';
  end if;
  insert into crm_private.members (email,role,active) values (normalized,target_role,enabled)
  on conflict (email) do update set role = excluded.role, active = excluded.active;
  return public.crm_snapshot();
end;
$$;

revoke all on all functions in schema crm_private from public, anon, authenticated;
revoke all on function public.crm_snapshot(), public.crm_save(jsonb,bigint), public.crm_manage_member(text,text,boolean)
  from public, anon, authenticated;
grant execute on function public.crm_snapshot(), public.crm_save(jsonb,bigint), public.crm_manage_member(text,text,boolean)
  to authenticated;

commit;
