-- UniTrip 0005: resumo do grupo da viagem, sem nomes, para todo mundo.
-- O botão "Ver disponibilidade" monta o link do sistema de reservas com as datas e a ocupação
-- de cada quarto (adultos e idades das crianças). Os nomes continuam só com o organizador.

create or replace function public.unitrip_group_of(p_trip_id uuid)
returns json
language sql
stable
set search_path = public
as $$
  select json_build_object(
    -- Quartos das listas de hóspedes: adultos e idades das crianças (da mais velha para a mais nova).
    'rooms', coalesce((
      select json_agg(json_build_object(
        'adults', (select count(*) from jsonb_array_elements(rm.value->'guests') g where g.value->>'age' is null),
        'ages', (select coalesce(json_agg((g.value->>'age')::int order by (g.value->>'age')::int desc), '[]'::json)
                   from jsonb_array_elements(rm.value->'guests') g where g.value->>'age' is not null)
      ) order by p.created_at, rm.ordinality)
      from unitrip_participants p, jsonb_array_elements(p.guests) with ordinality rm
      where p.trip_id = p_trip_id and p.guests is not null
    ), '[]'::json),
    -- Quem só disse quantos quartos e pessoas (sem a lista).
    'counted_rooms', (select coalesce(sum(rooms), 0) from unitrip_participants where trip_id = p_trip_id and guests is null),
    'counted_people', (select coalesce(sum(people), 0) from unitrip_participants where trip_id = p_trip_id and guests is null),
    -- Quem ainda não disse nada.
    'unknown', (select count(*) from unitrip_participants where trip_id = p_trip_id and guests is null and (rooms is null or people is null))
  )
$$;
revoke all on function public.unitrip_group_of(uuid) from public, anon, authenticated;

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
        'created_at', h.created_at, 'updated_at', h.updated_at
      ) order by h.created_at)
      from unitrip_hotels h where h.trip_id = t.id
    ), '[]'::json),
    'participants', coalesce((
      select json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'is_admin', p.is_admin, 'created_at', p.created_at,
        'rooms', p.rooms, 'people', p.people,
        'has_guests', p.guests is not null,
        'guests', case when am_admin or p.id = me.id then p.guests else null end,
        'email', case when am_admin or p.id = me.id then p.email else null end
      ) order by p.created_at)
      from unitrip_participants p where p.trip_id = t.id
    ), '[]'::json),
    'votes', coalesce((
      select json_agg(json_build_object(
        'participant_id', v.participant_id, 'hotel_id', v.hotel_id,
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
