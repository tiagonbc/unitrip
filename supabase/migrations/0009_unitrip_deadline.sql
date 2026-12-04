-- Prazo da votação: o organizador escolhe o último dia para votar (horário de Brasília).
-- Até o fim desse dia dá para votar, trocar e tirar o voto; depois os votos ficam como estão.
-- Sem prazo, vale como antes: aberta até o organizador encerrar.

alter table public.unitrip_trips add column if not exists vote_deadline date;

-- Dá para votar agora? Votação aberta e prazo ainda não passou.
create or replace function public.unitrip_voting_open(p_trip_id uuid)
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce((
    select t.status = 'open'
       and (t.vote_deadline is null or (now() at time zone 'America/Sao_Paulo')::date <= t.vote_deadline)
      from unitrip_trips t where t.id = p_trip_id
  ), false)
$$;

revoke all on function public.unitrip_voting_open(uuid) from public, anon, authenticated;

-- Mensagem de erro quando não dá mais para mexer nos votos.
create or replace function public.unitrip_voting_closed_reason(p_trip_id uuid)
returns text
language sql
stable
set search_path = public
as $$
  select case
    when t.status <> 'open' then 'unitrip: a votação já foi encerrada'
    else 'unitrip: o prazo para votar terminou em ' || to_char(t.vote_deadline, 'DD/MM/YYYY')
  end
  from unitrip_trips t where t.id = p_trip_id
$$;

revoke all on function public.unitrip_voting_closed_reason(uuid) from public, anon, authenticated;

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
      'status', t.status, 'winner_hotel_id', t.winner_hotel_id, 'created_at', t.created_at,
      'vote_deadline', t.vote_deadline,
      'voting_open', unitrip_voting_open(t.id),
      'today', (now() at time zone 'America/Sao_Paulo')::date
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

-- Votar ou trocar o voto: só enquanto a votação está aberta e dentro do prazo.
create or replace function public.unitrip_vote(p_token text, p_hotel_id uuid, p_comment text default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_me(p_token);
begin
  if me.id is null then
    raise exception 'unitrip: entre na votação antes de votar' using errcode = '28000';
  end if;
  if not unitrip_voting_open(me.trip_id) then
    raise exception '%', unitrip_voting_closed_reason(me.trip_id) using errcode = '55000';
  end if;
  if not exists (select 1 from unitrip_hotels where id = p_hotel_id and trip_id = me.trip_id and in_ballot) then
    raise exception 'unitrip: este hotel não está na votação' using errcode = 'P0002';
  end if;

  insert into unitrip_votes (participant_id, trip_id, hotel_id, comment, updated_at)
  values (me.id, me.trip_id, p_hotel_id, nullif(trim(p_comment), ''), now())
  on conflict (participant_id) do update
    set hotel_id = excluded.hotel_id, comment = excluded.comment, updated_at = now();

  return json_build_object('ok', true);
end $$;

revoke all on function public.unitrip_vote(text, uuid, text) from public;
grant execute on function public.unitrip_vote(text, uuid, text) to anon, authenticated;

-- Tirar o voto (mudou de ideia): também só dentro do prazo.
create or replace function public.unitrip_clear_vote(p_token text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_me(p_token);
begin
  if me.id is null then
    raise exception 'unitrip: token inválido' using errcode = '28000';
  end if;
  if not unitrip_voting_open(me.trip_id) then
    raise exception '%', unitrip_voting_closed_reason(me.trip_id) using errcode = '55000';
  end if;
  delete from unitrip_votes where participant_id = me.id;
  return json_build_object('ok', true);
end $$;

revoke all on function public.unitrip_clear_vote(text) from public;
grant execute on function public.unitrip_clear_vote(text) to anon, authenticated;

-- O organizador define (ou tira, com null) o prazo. Não pode ser no passado nem depois da entrada no hotel.
create or replace function public.unitrip_set_deadline(p_token text, p_deadline date)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
  t unitrip_trips;
begin
  select * into t from unitrip_trips where id = me.trip_id;
  if p_deadline is not null and p_deadline < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'unitrip: escolha um prazo de hoje em diante' using errcode = '22023';
  end if;
  if p_deadline is not null and t.start_date is not null and p_deadline > t.start_date then
    raise exception 'unitrip: o prazo precisa terminar antes da viagem' using errcode = '22023';
  end if;
  update unitrip_trips set vote_deadline = p_deadline, updated_at = now() where id = t.id;
  return json_build_object('ok', true);
end $$;

revoke all on function public.unitrip_set_deadline(text, date) from public;
grant execute on function public.unitrip_set_deadline(text, date) to anon, authenticated;

-- Mudar os hotéis da votação apaga votos: depois do prazo, não.
create or replace function public.unitrip_set_ballot(p_token text, p_hotel_ids uuid[])
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
  removed int := 0;
begin
  if not unitrip_voting_open(me.trip_id) then
    raise exception '%', replace(unitrip_voting_closed_reason(me.trip_id), 'unitrip: ', 'unitrip: não dá para mudar os hotéis: ')
      using errcode = '55000';
  end if;
  if not exists (select 1 from unitrip_hotels where trip_id = me.trip_id and id = any(coalesce(p_hotel_ids, '{}'))) then
    raise exception 'unitrip: deixe pelo menos um hotel na votação' using errcode = '22023';
  end if;

  update unitrip_hotels
     set in_ballot = (id = any(p_hotel_ids))
   where trip_id = me.trip_id
     and in_ballot is distinct from (id = any(p_hotel_ids));

  delete from unitrip_votes v
   using unitrip_hotels h
   where v.hotel_id = h.id and h.trip_id = me.trip_id and not h.in_ballot;
  get diagnostics removed = row_count;

  return json_build_object('ok', true, 'removed_votes', removed);
end $$;

revoke all on function public.unitrip_set_ballot(text, uuid[]) from public;
grant execute on function public.unitrip_set_ballot(text, uuid[]) to anon, authenticated;
