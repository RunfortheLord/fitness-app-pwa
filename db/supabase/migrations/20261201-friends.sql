begin;

create schema if not exists friends;
revoke all on schema friends from public, anon, authenticated;

create table friends.profiles (
  account uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9][a-z0-9.-]{2,23}$'),
  name text not null check (char_length(name) between 1 and 50),
  invite uuid unique not null default gen_random_uuid()
);

create table friends.pairs (
  id uuid primary key default gen_random_uuid(),
  low uuid not null references friends.profiles(account) on delete cascade,
  high uuid not null references friends.profiles(account) on delete cascade,
  sender uuid not null check (sender in (low, high)),
  accepted boolean not null default false,
  unique (low, high),
  check (low < high)
);

create table friends.blocks (
  owner uuid references friends.profiles(account) on delete cascade,
  target uuid references friends.profiles(account) on delete cascade,
  primary key (owner, target),
  check (owner <> target)
);

create table friends.posts (
  id uuid primary key,
  owner uuid not null references friends.profiles(account) on delete cascade,
  kind text not null check (kind in ('program', 'template', 'workout', 'history', 'pr', 'collection')),
  title text not null check (char_length(title) between 1 and 160),
  snapshot jsonb not null check (
    jsonb_typeof(snapshot) = 'object' and pg_column_size(snapshot) <= 2097152
  ),
  created timestamptz not null default now()
);

create table friends.audience (
  post uuid references friends.posts(id) on delete cascade,
  pair uuid references friends.pairs(id) on delete cascade,
  primary key (post, pair)
);

create index on friends.pairs(high);
create index on friends.blocks(target);
create index on friends.posts(owner, created desc);
create index on friends.audience(pair);

alter table friends.profiles enable row level security;
alter table friends.pairs enable row level security;
alter table friends.blocks enable row level security;
alter table friends.posts enable row level security;
alter table friends.audience enable row level security;
revoke all on all tables in schema friends from public, anon, authenticated;

create function public.friendsaction(action text, input jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  profile friends.profiles;
  other uuid;
  link friends.pairs;
  entry friends.posts;
  targets uuid[];
  allowed uuid[];
  result jsonb;
begin
  if actor is null then
    raise exception 'Sign in to use Friends.' using errcode = '42501';
  end if;
  if jsonb_typeof(input) is distinct from 'object' then
    raise exception 'Invalid Friends input.';
  end if;

  if action = 'profile' then
    insert into friends.profiles(account, username, name)
    values (actor, lower(trim(input->>'username')), trim(input->>'name'))
    on conflict (account) do update set username = excluded.username, name = excluded.name;
    return 'null'::jsonb;
  end if;

  select * into profile from friends.profiles where account = actor;
  if action = 'overview' then
    return jsonb_build_object(
      'profile', case when profile.account is not null then jsonb_build_object(
        'username', profile.username, 'name', profile.name, 'invite', profile.invite
      ) end,
      'people', coalesce((
        select jsonb_agg(person order by person->>'username') from (
          select jsonb_build_object('id', p.account, 'username', p.username, 'name', p.name,
            'status', case when f.accepted then 'friend' when f.sender = actor then 'outgoing' else 'incoming' end
          ) as person
          from friends.pairs f join friends.profiles p
            on p.account = case when f.low = actor then f.high else f.low end
          where actor in (f.low, f.high)
          union all
          select jsonb_build_object('id', p.account, 'username', p.username, 'name', p.name, 'status', 'blocked')
          from friends.blocks b join friends.profiles p on p.account = b.target where b.owner = actor
        ) listed
      ), '[]'::jsonb)
    );
  end if;
  if profile.account is null then
    raise exception 'Create a Friends profile first.' using errcode = '42501';
  end if;

  if action = 'find' then
    select jsonb_build_object('id', p.account, 'name', p.name, 'username', p.username,
      'status', case when f.accepted then 'friend' when f.sender = actor then 'outgoing'
                       when f.sender is not null then 'incoming' else 'available' end)
      into result
      from friends.profiles p
      left join friends.pairs f on f.low = least(actor,p.account) and f.high = greatest(actor,p.account)
      where p.account <> actor
        and (p.username = lower(trim(input->>'username')) or p.invite = (input->>'invite')::uuid)
        and not exists (
          select from friends.blocks b where (b.owner,b.target) in ((actor,p.account),(p.account,actor))
        )
      limit 1;
    return result;
  end if;

  if action in ('request', 'accept', 'decline', 'cancel', 'remove', 'block', 'unblock') then
    other := (input->>'id')::uuid;
    if other is null or other = actor then
      raise exception 'Choose another user.';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(least(actor,other)::text || greatest(actor,other)::text, 0));
    select * into link from friends.pairs where low = least(actor,other) and high = greatest(actor,other);
    if action = 'block' then
      delete from friends.pairs where id = link.id;
      insert into friends.blocks values (actor,other) on conflict do nothing;
    elsif action = 'unblock' then
      delete from friends.blocks where owner = actor and target = other;
    elsif action = 'request' then
      if exists (select from friends.blocks where (owner,target) in ((actor,other),(other,actor))) then
        raise exception 'This profile is unavailable.';
      end if;
      insert into friends.pairs(low,high,sender) values (least(actor,other),greatest(actor,other),actor)
      on conflict (low, high) do nothing;
    elsif action = 'accept' and link.sender = other then
      update friends.pairs set accepted = true where id = link.id;
    elsif (action = 'decline' and link.sender = other and not link.accepted)
      or (action = 'cancel' and link.sender = actor and not link.accepted)
      or (action = 'remove' and link.accepted) then
      delete from friends.pairs where id = link.id;
    end if;
    return 'null'::jsonb;
  end if;

  if action = 'publish' then
    select array_agg(distinct value::uuid) into targets from jsonb_array_elements_text(input->'recipients');
    if coalesce(cardinality(targets), 0) not between 1 and 250 then
      raise exception 'Choose between 1 and 250 current friends.';
    end if;
    select array_agg(id) into allowed from (
      select f.id from friends.pairs f
      where f.accepted and (
        (f.low = actor and f.high = any(targets)) or (f.high = actor and f.low = any(targets))
      ) order by f.id for key share
    ) eligible;
    if coalesce(cardinality(allowed), 0) <> cardinality(targets) then
      raise exception 'The audience changed. Review your current friends and try again.';
    end if;
    insert into friends.posts(id, owner, kind, title, snapshot)
      values ((input->>'id')::uuid, actor, input->>'kind', input->>'title', input->'snapshot')
      on conflict (id) do nothing returning * into entry;
    if entry.id is not null then
      insert into friends.audience(post,pair) select entry.id, unnest(allowed);
    elsif not exists (select from friends.posts where id = (input->>'id')::uuid and owner = actor) then
      raise exception 'That share could not be saved.';
    end if;
    return 'null'::jsonb;
  end if;

  if action = 'revoke' then
    delete from friends.posts where id = (input->>'id')::uuid and owner = actor;
    return 'null'::jsonb;
  end if;

  if action in ('feed', 'detail') then
    with visible as (
      select p.id, p.title, p.kind, p.created, p.owner = actor as mine, a.name,
        case when action = 'detail' then p.snapshot end as snapshot
      from friends.posts p join friends.profiles a on a.account = p.owner
      where (action = 'feed' or p.id = (input->>'id')::uuid)
        and (action = 'detail' or not (input ? 'before') or (p.created, p.id) <
          ((input->'before'->>'created')::timestamptz, (input->'before'->>'id')::uuid))
        and (p.owner = actor or exists (
          select from friends.audience audience join friends.pairs pair on pair.id = audience.pair
          where audience.post = p.id and pair.accepted
            and pair.low = least(actor,p.owner) and pair.high = greatest(actor,p.owner)
        ))
      order by p.created desc, p.id desc limit 100
    )
    select case when action = 'detail' then jsonb_agg(to_jsonb(visible))->0
           else coalesce(jsonb_agg(to_jsonb(visible) order by created desc, id desc), '[]'::jsonb) end
      into result from visible;
    return result;
  end if;

  raise exception 'Unknown Friends action.';
end;
$$;

revoke all on function public.friendsaction(text, jsonb) from public, anon, authenticated;
grant execute on function public.friendsaction(text, jsonb) to authenticated;

commit;
