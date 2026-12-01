-- Run only in a disposable test database after applying the Friends migration.
begin;

insert into auth.users(id)
values ('10000000-0000-4000-8000-000000000001'),
       ('10000000-0000-4000-8000-000000000002'),
       ('10000000-0000-4000-8000-000000000003');

set local role authenticated;

do $$
declare
  owner uuid := '10000000-0000-4000-8000-000000000001';
  friend uuid := '10000000-0000-4000-8000-000000000002';
  outsider uuid := '10000000-0000-4000-8000-000000000003';
  post uuid := '20000000-0000-4000-8000-000000000001';
  newpost uuid := '20000000-0000-4000-8000-000000000002';
  postids uuid[] := '{}';
  kind text;
  invitation text;
  postinput jsonb;
  data jsonb;
begin
  if has_function_privilege('anon', 'public.friendsaction(text,jsonb)', 'execute')
    or has_schema_privilege('authenticated', 'friends', 'usage') then
    raise exception 'Friends tables or actions are exposed to the wrong role';
  end if;
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.friendsaction('profile', '{"username":"atlas","name":"Atlas"}');
  invitation := public.friendsaction('overview')->'profile'->>'invite';

  perform set_config('request.jwt.claim.sub', friend::text, true);
  perform public.friendsaction('profile', '{"username":"beacon","name":"Beacon"}');
  data := public.friendsaction('find', jsonb_build_object('invite', invitation));
  if data->>'name' <> 'Atlas' or data ? 'invite' or data ? 'email' then
    raise exception 'Incorrect invite result: %', data;
  end if;

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  perform public.friendsaction('profile', '{"username":"cedar","name":"Cedar"}');
  if public.friendsaction('find', '{"username":"atla"}') is not null then
    raise exception 'Discovery matched a partial username';
  end if;

  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.friendsaction('request', jsonb_build_object('id', friend));
  perform public.friendsaction('request', jsonb_build_object('id', friend));
  perform public.friendsaction('accept', jsonb_build_object('id', friend));
  if public.friendsaction('overview')->'people'->0->>'status' <> 'outgoing' then
    raise exception 'The request sender must not accept their own request';
  end if;
  perform public.friendsaction('cancel', jsonb_build_object('id', friend));
  if jsonb_array_length(public.friendsaction('overview')->'people') <> 0 then
    raise exception 'Cancellation did not remove the request';
  end if;
  perform public.friendsaction('request', jsonb_build_object('id', friend));

  perform set_config('request.jwt.claim.sub', friend::text, true);
  perform public.friendsaction('decline', jsonb_build_object('id', owner));
  if jsonb_array_length(public.friendsaction('overview')->'people') <> 0 then
    raise exception 'Declining did not remove the request';
  end if;
  perform public.friendsaction('request', jsonb_build_object('id', owner));

  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.friendsaction('request', jsonb_build_object('id', friend));
  data := public.friendsaction('overview')->'people';
  if jsonb_array_length(data) <> 1 or data->0->>'status' <> 'incoming' then
    raise exception 'Crossed requests created a duplicate or accepted automatically';
  end if;
  perform public.friendsaction('accept', jsonb_build_object('id', friend));
  postinput := jsonb_build_object('id', post, 'kind', 'workout', 'title', 'Upper body',
    'snapshot', '{"name":"Upper body","date":"2026-12-01","exercises":[]}'::jsonb,
    'recipients', jsonb_build_array(friend));
  begin
    perform public.friendsaction('publish', postinput || jsonb_build_object('recipients', jsonb_build_array(friend, outsider)));
    raise exception 'Publish accepted a non-friend in the audience' using errcode = 'P0002';
  exception when raise_exception then
    null;
  end;
  perform public.friendsaction('publish', postinput);
  perform public.friendsaction('publish', postinput);
  for kind in select unnest(array['program', 'template', 'history', 'pr', 'collection']) loop
    newpost := gen_random_uuid();
    postids := array_append(postids, newpost);
    perform public.friendsaction('publish', postinput || jsonb_build_object('id', newpost, 'kind', kind));
  end loop;

  perform set_config('request.jwt.claim.sub', friend::text, true);
  if jsonb_array_length(public.friendsaction('feed')) <> 6 then
    raise exception 'The accepted friend did not receive every share type';
  end if;
  foreach newpost in array array_append(postids, post) loop
    if public.friendsaction('detail', jsonb_build_object('id', newpost))->'snapshot' is null then
      raise exception 'An intended recipient could not read the snapshot';
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  if public.friendsaction('detail', jsonb_build_object('id', post)) is not null
     or jsonb_array_length(public.friendsaction('feed')) <> 0 then
    raise exception 'An unrelated account could see a post';
  end if;
  perform public.friendsaction('revoke', jsonb_build_object('id', post));

  perform set_config('request.jwt.claim.sub', owner::text, true);
  if public.friendsaction('detail', jsonb_build_object('id', post)) is null then
    raise exception 'A non-owner revoked a post';
  end if;
  perform public.friendsaction('remove', jsonb_build_object('id', friend));
  perform public.friendsaction('request', jsonb_build_object('id', friend));

  perform set_config('request.jwt.claim.sub', friend::text, true);
  perform public.friendsaction('accept', jsonb_build_object('id', owner));
  if public.friendsaction('detail', jsonb_build_object('id', post)) is not null
     or jsonb_array_length(public.friendsaction('feed')) <> 0 then
    raise exception 'Re-friending restored an old share';
  end if;

  perform set_config('request.jwt.claim.sub', owner::text, true);
  newpost := gen_random_uuid();
  perform public.friendsaction('publish', postinput || jsonb_build_object('id', newpost));
  perform public.friendsaction('revoke', jsonb_build_object('id', newpost));
  perform public.friendsaction('request', jsonb_build_object('id', outsider));

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  perform public.friendsaction('accept', jsonb_build_object('id', owner));
  if public.friendsaction('detail', jsonb_build_object('id', post)) is not null then
    raise exception 'A new friend inherited an old share';
  end if;

  perform set_config('request.jwt.claim.sub', friend::text, true);
  if public.friendsaction('detail', jsonb_build_object('id', newpost)) is not null then
    raise exception 'A revoked post remained visible';
  end if;
  newpost := gen_random_uuid();
  perform public.friendsaction('publish', postinput || jsonb_build_object('id', newpost, 'recipients', jsonb_build_array(owner)));
  perform public.friendsaction('block', jsonb_build_object('id', owner));

  perform set_config('request.jwt.claim.sub', owner::text, true);
  if public.friendsaction('detail', jsonb_build_object('id', newpost)) is not null
     or public.friendsaction('find', '{"username":"beacon"}') is not null then
    raise exception 'A blocked account could view a share or discover the blocker';
  end if;
end $$;

rollback;
