-- UniTrip 0002: quartos e pessoas por participante, convites por e-mail e registro de e-mails enviados.
-- Mesmo modelo de segurança da 0001: tabelas com RLS e sem políticas; acesso só pelas funções RPC.

alter table public.unitrip_participants
  add column if not exists rooms int check (rooms between 1 and 20),
  add column if not exists people int check (people between 1 and 60);

-- Convidados por e-mail (o organizador digita os e-mails; o app manda o link).
create table if not exists public.unitrip_invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.unitrip_trips (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 200),
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  send_count int not null default 0
);
create unique index if not exists unitrip_invites_trip_email on public.unitrip_invites (trip_id, lower(email));

-- Registro dos e-mails enviados pela Edge Function unitrip-email (limite de abuso).
create table if not exists public.unitrip_email_log (
  id bigint generated always as identity primary key,
  trip_id uuid references public.unitrip_trips (id) on delete cascade,
  kind text not null,
  recipients int not null default 1,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists unitrip_email_log_created on public.unitrip_email_log (created_at);

alter table public.unitrip_invites enable row level security;
alter table public.unitrip_email_log enable row level security;
revoke all on public.unitrip_invites, public.unitrip_email_log from anon, authenticated;

-- Valida quartos/pessoas vindos do app (null = não informado).
create or replace function public.unitrip_check_party(p_rooms int, p_people int)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_rooms is not null and (p_rooms < 1 or p_rooms > 20) then
    raise exception 'unitrip: número de quartos deve ser de 1 a 20' using errcode = '22023';
  end if;
  if p_people is not null and (p_people < 1 or p_people > 60) then
    raise exception 'unitrip: número de pessoas deve ser de 1 a 60' using errcode = '22023';
  end if;
end $$;
revoke all on function public.unitrip_check_party(int, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Criar votação: agora com quartos e pessoas do organizador (opcionais).
-- ---------------------------------------------------------------------------
drop function if exists public.unitrip_create_trip(text, text, double precision, double precision, date, date, text, jsonb, text, text);

create or replace function public.unitrip_create_trip(
  p_title text,
  p_destination text,
  p_destination_lat double precision,
  p_destination_lng double precision,
  p_start date,
  p_end date,
  p_notes text,
  p_pois jsonb,
  p_name text,
  p_email text,
  p_rooms int default null,
  p_people int default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  t unitrip_trips;
  p unitrip_participants;
begin
  if coalesce(trim(p_title), '') = '' then
    raise exception 'unitrip: dê um nome para a viagem' using errcode = '22023';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'unitrip: informe seu nome' using errcode = '22023';
  end if;
  if p_pois is not null and (jsonb_typeof(p_pois) <> 'array' or jsonb_array_length(p_pois) > 12) then
    raise exception 'unitrip: no máximo 12 pontos de interesse' using errcode = '22023';
  end if;
  perform unitrip_check_party(p_rooms, p_people);

  insert into unitrip_trips (slug, title, destination, destination_lat, destination_lng, start_date, end_date, notes, pois)
  values (unitrip_new_slug(), trim(p_title), nullif(trim(p_destination), ''), p_destination_lat, p_destination_lng,
          p_start, p_end, nullif(trim(p_notes), ''), coalesce(p_pois, '[]'::jsonb))
  returning * into t;

  insert into unitrip_participants (trip_id, name, email, is_admin, rooms, people)
  values (t.id, trim(p_name), unitrip_clean_email(p_email), true, p_rooms, p_people)
  returning * into p;

  return json_build_object('slug', t.slug, 'token', p.token, 'participant_id', p.id);
end $$;

-- ---------------------------------------------------------------------------
-- Ler a votação: participantes com quartos/pessoas; convites só para o organizador.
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
      'rooms', me.rooms, 'people', me.people
    ) end
  );
end $$;

-- ---------------------------------------------------------------------------
-- Entrar: nome, e-mail, quartos e pessoas. Mesmo e-mail recupera o participante.
-- ---------------------------------------------------------------------------
drop function if exists public.unitrip_join(text, text, text);

create or replace function public.unitrip_join(
  p_slug text,
  p_name text,
  p_email text,
  p_rooms int default null,
  p_people int default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  t unitrip_trips;
  p unitrip_participants;
  e text := unitrip_clean_email(p_email);
begin
  select * into t from unitrip_trips where slug = lower(trim(p_slug));
  if t.id is null then
    raise exception 'unitrip: votação não encontrada' using errcode = 'P0002';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'unitrip: informe seu nome' using errcode = '22023';
  end if;
  perform unitrip_check_party(p_rooms, p_people);

  select * into p from unitrip_participants where trip_id = t.id and lower(email) = e;
  if p.id is null then
    if (select count(*) from unitrip_participants where trip_id = t.id) >= 60 then
      raise exception 'unitrip: esta votação já tem participantes demais' using errcode = '54000';
    end if;
    insert into unitrip_participants (trip_id, name, email, rooms, people)
    values (t.id, trim(p_name), e, p_rooms, p_people)
    returning * into p;
  else
    update unitrip_participants
       set name = trim(p_name),
           rooms = coalesce(p_rooms, rooms),
           people = coalesce(p_people, people)
     where id = p.id
    returning * into p;
  end if;

  return json_build_object('token', p.token, 'participant_id', p.id);
end $$;

-- Editar os próprios dados (nome, quartos, pessoas).
create or replace function public.unitrip_update_me(p_token text, p_name text, p_rooms int, p_people int)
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
  perform unitrip_check_party(p_rooms, p_people);
  update unitrip_participants
     set name = coalesce(nullif(trim(p_name), ''), name),
         rooms = p_rooms,
         people = p_people
   where id = me.id;
  return json_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Convites (só o organizador). O envio do e-mail é feito pela Edge Function unitrip-email.
-- ---------------------------------------------------------------------------
create or replace function public.unitrip_add_invites(p_token text, p_emails text[])
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
  raw text;
  e text;
  ids uuid[] := '{}';
  invalid text[] := '{}';
  new_id uuid;
begin
  if coalesce(array_length(p_emails, 1), 0) > 100 then
    raise exception 'unitrip: no máximo 100 e-mails de uma vez' using errcode = '54000';
  end if;
  foreach raw in array coalesce(p_emails, '{}') loop
    e := lower(trim(raw));
    continue when e = '';
    if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 200 then
      invalid := invalid || raw;
      continue;
    end if;
    if (select count(*) from unitrip_invites where trip_id = me.trip_id) >= 150 then
      raise exception 'unitrip: no máximo 150 convidados por votação' using errcode = '54000';
    end if;
    insert into unitrip_invites (trip_id, email) values (me.trip_id, e)
    on conflict (trip_id, lower(email)) do update set email = excluded.email
    returning id into new_id;
    ids := ids || new_id;
  end loop;
  return json_build_object('ids', to_json(ids), 'invalid', to_json(invalid));
end $$;

create or replace function public.unitrip_remove_invite(p_token text, p_invite_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  me unitrip_participants := unitrip_require_admin(p_token);
begin
  delete from unitrip_invites where id = p_invite_id and trip_id = me.trip_id;
  return json_build_object('ok', true);
end $$;

revoke all on function
  public.unitrip_create_trip(text, text, double precision, double precision, date, date, text, jsonb, text, text, int, int),
  public.unitrip_get_trip(text, text),
  public.unitrip_join(text, text, text, int, int),
  public.unitrip_update_me(text, text, int, int),
  public.unitrip_add_invites(text, text[]),
  public.unitrip_remove_invite(text, uuid)
from public;

grant execute on function
  public.unitrip_create_trip(text, text, double precision, double precision, date, date, text, jsonb, text, text, int, int),
  public.unitrip_get_trip(text, text),
  public.unitrip_join(text, text, text, int, int),
  public.unitrip_update_me(text, text, int, int),
  public.unitrip_add_invites(text, text[]),
  public.unitrip_remove_invite(text, uuid)
to anon, authenticated;
