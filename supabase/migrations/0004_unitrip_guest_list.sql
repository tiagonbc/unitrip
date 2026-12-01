-- UniTrip 0004: lista de hóspedes por quarto e datas coerentes.
-- Cada participante diz quem vai em cada quarto (nome e, se for criança, a idade). O app pede
-- isso logo depois do voto. rooms e people passam a ser calculados da lista.
-- Formato de guests: [{"guests": [{"name": "Ana", "age": null}, {"name": "Pedro", "age": 8}]}, ...]
-- age null = adulto; 0 a 17 = criança (os hotéis cobram por idade).

alter table public.unitrip_participants
  add column if not exists guests jsonb;

-- Saída depois da entrada (as datas continuam opcionais no banco; o app exige).
alter table public.unitrip_trips
  drop constraint if exists unitrip_trips_dates_order;
alter table public.unitrip_trips
  add constraint unitrip_trips_dates_order
  check (start_date is null or end_date is null or (end_date > start_date and end_date - start_date <= 60));

-- ---------------------------------------------------------------------------
-- Salvar a própria lista de hóspedes.
-- ---------------------------------------------------------------------------
create or replace function public.unitrip_set_guests(p_token text, p_rooms jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_me(p_token);
  room jsonb;
  g jsonb;
  clean_rooms jsonb := '[]'::jsonb;
  clean_guests jsonb;
  nm text;
  age_txt text;
  age int;
  total int := 0;
begin
  if me.id is null then
    raise exception 'unitrip: entre na votação antes' using errcode = '28000';
  end if;
  if p_rooms is null or jsonb_typeof(p_rooms) <> 'array' then
    raise exception 'unitrip: lista de quartos inválida' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rooms) < 1 or jsonb_array_length(p_rooms) > 20 then
    raise exception 'unitrip: informe de 1 a 20 quartos' using errcode = '22023';
  end if;

  for room in select value from jsonb_array_elements(p_rooms) loop
    if jsonb_typeof(room) <> 'object' or jsonb_typeof(room->'guests') is distinct from 'array'
       or jsonb_array_length(room->'guests') < 1 or jsonb_array_length(room->'guests') > 12 then
      raise exception 'unitrip: cada quarto precisa de 1 a 12 hóspedes' using errcode = '22023';
    end if;
    clean_guests := '[]'::jsonb;
    for g in select value from jsonb_array_elements(room->'guests') loop
      nm := left(regexp_replace(trim(coalesce(g->>'name', '')), '\s+', ' ', 'g'), 80);
      if nm = '' then
        raise exception 'unitrip: escreva o nome de cada hóspede' using errcode = '22023';
      end if;
      age_txt := g->>'age';
      if age_txt is null or age_txt = '' then
        age := null;
      elsif age_txt ~ '^\d{1,2}$' and age_txt::int between 0 and 17 then
        age := age_txt::int;
      else
        raise exception 'unitrip: idade de criança deve ser de 0 a 17 anos' using errcode = '22023';
      end if;
      clean_guests := clean_guests || jsonb_build_array(jsonb_build_object('name', nm, 'age', age));
      total := total + 1;
    end loop;
    clean_rooms := clean_rooms || jsonb_build_array(jsonb_build_object('guests', clean_guests));
  end loop;

  if total > 60 then
    raise exception 'unitrip: no máximo 60 hóspedes por participante' using errcode = '22023';
  end if;

  update unitrip_participants
     set guests = clean_rooms,
         rooms = jsonb_array_length(clean_rooms),
         people = total
   where id = me.id;

  return json_build_object('ok', true, 'rooms', jsonb_array_length(clean_rooms), 'people', total);
end $$;

-- ---------------------------------------------------------------------------
-- get_trip: guests de cada participante (só para o organizador e para a própria pessoa).
-- ---------------------------------------------------------------------------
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

revoke all on function public.unitrip_set_guests(text, jsonb) from public;
grant execute on function public.unitrip_set_guests(text, jsonb) to anon, authenticated;
revoke all on function public.unitrip_get_trip(text, text) from public;
grant execute on function public.unitrip_get_trip(text, text) to anon, authenticated;
