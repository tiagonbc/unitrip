-- Cédula: o organizador escolhe quais hotéis da lista vão para a votação.
-- Os hotéis fora da votação continuam guardados, mas só o organizador os vê.
-- Hotel novo entra na votação (default true), como antes.

alter table public.unitrip_hotels add column if not exists in_ballot boolean not null default true;

create or replace function public.unitrip_get_trip(p_slug text, p_token text default null)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t unitrip_trips;
  me unitrip_participants;
  am_admin boolean := false;
begin
  select * into t from unitrip_trips where slug = lower(trim(p_slug));
  if t.id is null then
    return null;
  end if;

  me := unitrip_me(p_token);
  if me.id is not null and me.trip_id <> t.id then
    me := null;
  end if;
  am_admin := coalesce(me.is_admin, false);

  return json_build_object(
    'trip', json_build_object(
      'id', t.id, 'slug', t.slug, 'title', t.title, 'destination', t.destination,
      'destination_lat', t.destination_lat, 'destination_lng', t.destination_lng,
      'start_date', t.start_date, 'end_date', t.end_date, 'notes', t.notes, 'pois', t.pois,
      'status', t.status, 'winner_hotel_id', t.winner_hotel_id, 'created_at', t.created_at
    ),
    'group', unitrip_group_of(t.id),
    'hotels', coalesce((
      select json_agg(json_build_object(
        'id', h.id, 'url', h.url, 'name', h.name, 'data', h.data,
        'in_ballot', h.in_ballot,
        'created_at', h.created_at, 'updated_at', h.updated_at
      ) order by h.created_at)
      from unitrip_hotels h
      -- Hotéis fora da votação só vão para o organizador.
      where h.trip_id = t.id and (am_admin or h.in_ballot)
    ), '[]'::json),
    'participants', coalesce((
      select json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'is_admin', p.is_admin, 'created_at', p.created_at,
        'rooms', p.rooms, 'people', p.people,
        'has_guests', p.guests is not null,
        'guests', case when am_admin or p.id = me.id then p.guests else null end,
        'email', case when am_admin or p.id = me.id then p.email else null end,
        'voted', exists (select 1 from unitrip_votes v where v.participant_id = p.id)
      ) order by p.created_at)
      from unitrip_participants p where p.trip_id = t.id
    ), '[]'::json),
    'votes', coalesce((
      select json_agg(json_build_object(
        -- Voto secreto: quem votou em cada hotel só vai para o organizador e para a própria pessoa.
        'participant_id', case when am_admin or v.participant_id = me.id then v.participant_id else null end,
        'hotel_id', v.hotel_id,
        'comment', v.comment, 'updated_at', v.updated_at
      ) order by v.updated_at)
      from unitrip_votes v where v.trip_id = t.id
    ), '[]'::json),
    'invites', case when am_admin then coalesce((
      select json_agg(json_build_object(
        'id', i.id, 'email', i.email, 'created_at', i.created_at,
        'last_sent_at', i.last_sent_at, 'send_count', i.send_count,
        'participant_id', (select p.id from unitrip_participants p where p.trip_id = t.id and lower(p.email) = lower(i.email))
      ) order by i.created_at)
      from unitrip_invites i where i.trip_id = t.id
    ), '[]'::json) else '[]'::json end,
    'me', case when me.id is null then null else json_build_object(
      'id', me.id, 'name', me.name, 'email', me.email, 'is_admin', me.is_admin,
      'rooms', me.rooms, 'people', me.people, 'guests', me.guests
    ) end
  );
end $$;

revoke all on function public.unitrip_get_trip(text, text) from public;
grant execute on function public.unitrip_get_trip(text, text) to anon, authenticated;

-- Voto só em hotel que está na votação.
create or replace function public.unitrip_vote(p_token text, p_hotel_id uuid, p_comment text default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_me(p_token);
  t unitrip_trips;
begin
  if me.id is null then
    raise exception 'unitrip: entre na votação antes de votar' using errcode = '28000';
  end if;
  select * into t from unitrip_trips where id = me.trip_id;
  if t.status <> 'open' then
    raise exception 'unitrip: a votação já foi encerrada' using errcode = '55000';
  end if;
  if not exists (select 1 from unitrip_hotels where id = p_hotel_id and trip_id = t.id and in_ballot) then
    raise exception 'unitrip: este hotel não está na votação' using errcode = 'P0002';
  end if;

  insert into unitrip_votes (participant_id, trip_id, hotel_id, comment, updated_at)
  values (me.id, t.id, p_hotel_id, nullif(trim(p_comment), ''), now())
  on conflict (participant_id) do update
    set hotel_id = excluded.hotel_id, comment = excluded.comment, updated_at = now();

  return json_build_object('ok', true);
end $$;

revoke all on function public.unitrip_vote(text, uuid, text) from public;
grant execute on function public.unitrip_vote(text, uuid, text) to anon, authenticated;

-- O organizador diz quais hotéis ficam na votação. Votos em hotéis que saem são apagados.
create or replace function public.unitrip_set_ballot(p_token text, p_hotel_ids uuid[])
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
  t unitrip_trips;
  removed int := 0;
begin
  select * into t from unitrip_trips where id = me.trip_id;
  if t.status <> 'open' then
    raise exception 'unitrip: reabra a votação para mudar os hotéis dela' using errcode = '55000';
  end if;
  if not exists (select 1 from unitrip_hotels where trip_id = t.id and id = any(coalesce(p_hotel_ids, '{}'))) then
    raise exception 'unitrip: deixe pelo menos um hotel na votação' using errcode = '22023';
  end if;

  update unitrip_hotels
     set in_ballot = (id = any(p_hotel_ids))
   where trip_id = t.id
     and in_ballot is distinct from (id = any(p_hotel_ids));

  delete from unitrip_votes v
   using unitrip_hotels h
   where v.hotel_id = h.id and h.trip_id = t.id and not h.in_ballot;
  get diagnostics removed = row_count;

  return json_build_object('ok', true, 'removed_votes', removed);
end $$;

revoke all on function public.unitrip_set_ballot(text, uuid[]) from public;
grant execute on function public.unitrip_set_ballot(text, uuid[]) to anon, authenticated;

-- O vencedor precisa estar na votação.
create or replace function public.unitrip_set_status(p_token text, p_status text, p_winner uuid default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
begin
  if p_status not in ('open', 'closed') then
    raise exception 'unitrip: status inválido' using errcode = '22023';
  end if;
  if p_winner is not null and not exists (select 1 from unitrip_hotels where id = p_winner and trip_id = me.trip_id and in_ballot) then
    raise exception 'unitrip: hotel vencedor inválido' using errcode = '22023';
  end if;
  update unitrip_trips
     set status = p_status,
         winner_hotel_id = case when p_status = 'closed' then p_winner else null end,
         updated_at = now()
   where id = me.trip_id;
  return json_build_object('ok', true);
end $$;

revoke all on function public.unitrip_set_status(text, text, uuid) from public;
grant execute on function public.unitrip_set_status(text, text, uuid) to anon, authenticated;
