-- Řádek = člověk, dva řádky se stejným pair_id = pár. Tajný token v odkazu je jediný "účet".
create table public.pair (
  token uuid primary key default gen_random_uuid(),
  pair_id int not null
);
-- Další pár: tentýž insert s dalším volným číslem.
insert into public.pair (pair_id) values (1), (1);

create table public.drawings (
  id bigint generated always as identity primary key,
  sender uuid not null references public.pair (token) on update cascade,
  image text not null,
  sent_at timestamptz not null default now()
);

-- Bez policies: tabulky jsou dostupné jen přes funkce níže.
alter table public.pair enable row level security;
alter table public.drawings enable row level security;
revoke all on public.pair, public.drawings from public, anon, authenticated;

create function public.send_drawing(p_token uuid, p_image text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_image is null or length(p_image) > 1000000
     or p_image !~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' then
    raise exception 'invalid image';
  end if;
  if not exists (select 1 from public.pair where token = p_token) then
    raise exception 'unknown token';
  end if;
  insert into public.drawings (sender, image) values (p_token, p_image);
end $$;

create function public.get_drawing(p_token uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.pair where token = p_token) then
    raise exception 'unknown token';
  end if;
  return (
    select d.image from public.drawings d
    join public.pair partner on partner.token = d.sender
    join public.pair me on me.pair_id = partner.pair_id
    where me.token = p_token and partner.token <> p_token
    order by d.id desc limit 1
  );
end $$;

-- Od nejnovější, po 20 kusech; p_before je id poslední už načtené kresby.
create function public.get_history(p_token uuid, p_before bigint default null)
returns table (id bigint, mine boolean, image text, sent_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.pair where token = p_token) then
    raise exception 'unknown token';
  end if;
  return query
    select d.id, d.sender = p_token, d.image, d.sent_at from public.drawings d
    join public.pair author on author.token = d.sender
    join public.pair me on me.pair_id = author.pair_id
    where me.token = p_token and (p_before is null or d.id < p_before)
    order by d.id desc limit 20;
end $$;

revoke execute on function public.send_drawing(uuid, text) from public, authenticated;
revoke execute on function public.get_drawing(uuid) from public, authenticated;
revoke execute on function public.get_history(uuid, bigint) from public, authenticated;
grant execute on function public.send_drawing(uuid, text) to anon;
grant execute on function public.get_drawing(uuid) to anon;
grant execute on function public.get_history(uuid, bigint) to anon;
