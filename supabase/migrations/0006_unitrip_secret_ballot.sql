-- Voto secreto: os participantes veem quantos votos cada hotel tem e quem já votou,
-- mas não em quem cada pessoa votou. O organizador continua vendo tudo.
-- Cada participante ganha 'voted' (já votou?), para a lista de quem falta votar.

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
