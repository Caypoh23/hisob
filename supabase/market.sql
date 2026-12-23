-- «Аналитика»: the shared base of the market. Everyone's extension adds what its owner has seen on uzum.uz, and a person who
-- opens Hisob for the first time gets the figures of all. The same count and the same answers as in market.py.
-- Run in Supabase → SQL Editor. Safe to run again: tables stay, functions are replaced.
-- Only the Edge Function hisob-market calls hisob_market(), with the service key: RLS is on, there are no policies, and
-- nobody else may execute the functions. Shared: goods, shops, categories. Own to each seller: phrases, places, followed goods.

create table if not exists public.mk_cat(id bigint primary key, parent bigint, title text, total bigint, leaf int, path text);
create table if not exists public.mk_shop(id bigint primary key, title text, url text, orders bigint, ts float8, u float8, r float8, goods int, sold int);
create table if not exists public.mk_prod(pid bigint primary key, cat bigint, title text, shop bigint, price bigint, "full" bigint, rating float8, reviews bigint,
  photo text, stock bigint, first float8, ts float8, w bigint, wt float8, orders bigint, u float8, src text not null default '', r float8, by_owner text);
create index if not exists mk_prod_cat on public.mk_prod(cat);
create index if not exists mk_prod_shop on public.mk_prod(shop);
create index if not exists mk_prod_r on public.mk_prod(src, r desc nulls last);
create index if not exists mk_prod_owner on public.mk_prod(by_owner);  -- to take out what one member has sent
create table if not exists public.mk_shopday(shop bigint, day date, orders bigint, ts float8, primary key(shop, day));
create table if not exists public.mk_pday(pid bigint, day date, price bigint, stock bigint, w bigint, primary key(pid, day));
create table if not exists public.mk_cnow(cat bigint primary key, u float8, r float8, goods int, sold int, shops int, top float8, known float8, opened int);
create table if not exists public.mk_member(owner text primary key, key_hash text unique, at timestamptz not null default now(), day date, goods int not null default 0, opened int not null default 0, blocked boolean not null default false);
create table if not exists public.mk_watch(owner text, kind text, id bigint, at float8, primary key(owner, kind, id));
create table if not exists public.mk_query(owner text, text text, at float8, total bigint, ts float8, primary key(owner, text));
create table if not exists public.mk_place(owner text, text text, day date, pid bigint, place int, primary key(owner, text, day, pid));
create table if not exists public.mk_meta(k text primary key, v float8);

do $$ declare t text; begin
  foreach t in array array['mk_cat','mk_shop','mk_prod','mk_shopday','mk_pday','mk_cnow','mk_member','mk_watch','mk_query','mk_place','mk_meta'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------------- small parts ----------------
-- «mk.now» is set only by the tests
create or replace function public.mk_now() returns float8 language sql stable as
$$ select coalesce(nullif(current_setting('mk.now', true), '')::float8, extract(epoch from clock_timestamp())::float8) $$;
create or replace function public.mk_day(t float8) returns date language sql immutable as $$ select (to_timestamp(t) at time zone 'Etc/GMT-5')::date $$;
create or replace function public.mk_int(v jsonb, top float8 default 1e12) returns bigint language sql immutable as
$$ select case when jsonb_typeof(v) = 'number' then case when (v #>> '{}')::numeric >= 0 and (v #>> '{}')::numeric < top::numeric then trunc((v #>> '{}')::numeric)::bigint end end $$;
create or replace function public.mk_text(v jsonb, n int) returns text language sql immutable as
$$ select case when jsonb_typeof(v) = 'string' then left(btrim(regexp_replace(v #>> '{}', '\s+', ' ', 'g')), n) else '' end $$;
create or replace function public.mk_band(n bigint) returns int language sql immutable as
$$ select case when coalesce(n, 0) <= 0 then 0 when n <= 9 then 1 when n <= 49 then 2 when n <= 199 then 3 when n <= 999 then 4 else 5 end $$;
create or replace function public.mk_way(p text) returns bigint[] language sql immutable as $$ select string_to_array(btrim(p, '/'), '/')::bigint[] $$;
create or replace function public.mk_no(m text) returns void language plpgsql as $$ begin raise exception '%', m using errcode = 'P0001'; end $$;

create or replace view public.mk_good with (security_invoker = true) as
  select p.pid, p.title, p.price, p."full", p.rating, p.reviews, p.photo, p.stock, p.orders, p.u, p.src, p.r, p.cat, p.ts, p.w, p.wt, c.title cname, p.shop, s.title sname, p.first, c.path
  from public.mk_prod p left join public.mk_shop s on s.id = p.shop left join public.mk_cat c on c.id = p.cat;
create or replace function public.mk_g(g public.mk_good) returns jsonb language sql stable as $$ select to_jsonb(g) - 'path' - 'first' $$;

-- ---------------- what a member has seen ----------------
create or replace function public.mk_card(o text, g jsonb, c bigint, t float8) returns bigint language plpgsql as $$
declare i bigint := mk_int(g->'id'); price bigint := mk_int(g->'price'); name text := mk_text(g->'title', 300); was bigint; a text; b text; put bigint := c; rate float8;
begin
  if coalesce(i, 0) = 0 or coalesce(price, 0) = 0 or name = '' then return null; end if;
  select cat into was from mk_prod where pid = i;
  -- the closer category of the two stays: a page of a big section must not take a product out of its niche
  if c is null then put := was;
  elsif was is not null and was <> c then
    select path into a from mk_cat where id = was; select path into b from mk_cat where id = c;
    if a is not null and (b is null or strpos(a, '/' || c || '/') > 0) then put := was; end if;
  end if;
  if jsonb_typeof(g->'rating') = 'number' and (g->>'rating')::float8 between 0 and 5 then rate := (g->>'rating')::float8; end if;
  insert into mk_prod as p(pid, cat, title, price, "full", rating, reviews, photo, first, ts, by_owner)
    values(i, put, name, price, mk_int(g->'full'), rate, mk_int(g->'reviews'), case when g->>'photo' ~ '^[A-Za-z0-9_-]{5,60}$' then g->>'photo' else '' end, t, t, o)
    on conflict(pid) do update set cat = excluded.cat, title = excluded.title, price = excluded.price, "full" = excluded."full", rating = coalesce(excluded.rating, p.rating),
      reviews = coalesce(excluded.reviews, p.reviews), photo = case when excluded.photo <> '' then excluded.photo else p.photo end, ts = excluded.ts, by_owner = excluded.by_owner;
  insert into mk_pday(pid, day, price) values(i, mk_day(t), price) on conflict(pid, day) do update set price = excluded.price;
  return i;
end $$;

create or replace function public.mk_shop_put(d jsonb, t float8) returns void language plpgsql as $$
declare i bigint := mk_int(d->'id'); n bigint := mk_int(d->'orders'); name text := mk_text(d->'title', 200);
begin
  insert into mk_shop as s(id, title, url, orders, ts) values(i, case when name = '' then i::text else name end, case when d->>'url' ~ '^[A-Za-z0-9_.-]{1,100}$' then d->>'url' end, n, t)
    on conflict(id) do update set title = excluded.title, url = coalesce(excluded.url, s.url), orders = coalesce(excluded.orders, s.orders), ts = excluded.ts;
  -- the first figure of the day stays: two days differ by the orders of exactly the time between them
  if n > 0 then insert into mk_shopday values(i, mk_day(t), n, t) on conflict do nothing; end if;
end $$;

create or replace function public.mk_shop_week(i bigint) returns float8 language plpgsql stable as $$
declare a record; z record; f record;
begin
  select orders, ts into z from mk_shopday where shop = i and ts > mk_now() - 2592000 order by ts desc limit 1;
  select orders, ts into f from mk_shopday where shop = i and ts > mk_now() - 2592000 order by ts limit 1;
  if z.ts is null or z.ts - f.ts < 72000 then return null; end if;
  select orders, ts into a from mk_shopday where shop = i and ts > mk_now() - 2592000 and z.ts - ts >= 601200 order by ts desc limit 1;
  if a.ts is null then a := f; end if;
  return case when z.orders >= a.orders then round((z.orders - a.orders) / (z.ts - a.ts) * 604800) end;
end $$;

create or replace function public.mk_take(o text, d jsonb) returns jsonb language plpgsql as $$
declare kind text := d->>'kind'; t float8 := mk_now(); c bigint := mk_int(d->'cat'); ids bigint[]; g jsonb; i bigint; n int := 0; saved int := 0; opened int := 0; phrase text; out jsonb; row record; st bigint; wk bigint; way text; up bigint; has int; m record;
begin
  if kind = 'list' then
    n := case when jsonb_typeof(d->'goods') = 'array' then jsonb_array_length(d->'goods') else 0 end;
    if n = 0 or n > 500 then perform mk_no('Hisob не понял эту страницу Uzum'); end if;
  end if;
  opened := (kind = 'product')::int;
  insert into mk_member(owner) values(o) on conflict do nothing;
  update mk_member k set goods = case when k.day = mk_day(t) then k.goods else 0 end + n, opened = case when k.day = mk_day(t) then k.opened else 0 end + (kind = 'product')::int, day = mk_day(t) where owner = o returning * into m;
  if m.blocked then perform mk_no('Приём данных от вас остановлен. Напишите в поддержку Hisob'); end if;
  -- a person does not look through more than this in a day
  if m.goods > 30000 or m.opened > 3000 then perform mk_no('На сегодня достаточно, продолжим завтра'); end if;

  if kind = 'list' then
    phrase := lower(mk_text(d->'query', 100));
    if phrase <> '' and (select count(*) from mk_query where owner = o and text <> phrase) < 200 then
      insert into mk_query as q values(o, phrase, t, mk_int(d->'total'), t) on conflict(owner, text) do update set total = coalesce(excluded.total, q.total), ts = excluded.ts;
    else phrase := ''; end if;
    for g in select value from jsonb_array_elements(d->'goods') order by mk_int(value->'id') loop
      i := mk_card(o, g, c, t); continue when i is null;
      saved := saved + 1; ids := ids || i;
      if phrase <> '' and mk_int(g->'place') > 0 then
        insert into mk_place as p values(o, phrase, mk_day(t), i, mk_int(g->'place', 1e6)) on conflict(owner, text, day, pid) do update set place = least(p.place, excluded.place);
      end if;
    end loop;
    if saved = 0 then perform mk_no('Hisob не понял эту страницу Uzum'); end if;
    if mk_int(d->'shop') > 0 then update mk_prod set shop = mk_int(d->'shop') where pid = any(ids); end if;
    select total, path into row from mk_cat where id = c;
    out := jsonb_build_object('saved', saved, 'total', row.total, 'seen', case when row.path is not null then (select count(*) from mk_prod p join mk_cat k on k.id = p.cat where k.path like row.path || '%' and p.ts > t - 2592000) end,
      'tree', coalesce(t - (select v from mk_meta where k = 'tree') > 86400, true));

  elsif kind = 'product' then
    if jsonb_typeof(d->'skus') is distinct from 'object' or coalesce(c, 0) = 0 or (select count(*) from jsonb_object_keys(d->'skus')) > 2000 then perform mk_no('Hisob не понял страницу товара'); end if;
    if jsonb_typeof(d->'path') = 'array' and not exists(select 1 from mk_cat where id = c) then
      way := '/';
      for g in select value from jsonb_array_elements(d->'path') limit 15 loop
        i := case when jsonb_typeof(g) = 'array' then mk_int(g->0) end; continue when coalesce(i, 0) = 0 or mk_text(g->1, 120) = '';
        way := way || i || '/'; insert into mk_cat values(i, up, mk_text(g->1, 120), null, (i = c)::int, way) on conflict do nothing; up := i;
      end loop;
    end if;
    i := mk_card(o, d, c, t); if i is null then perform mk_no('Hisob не понял страницу товара'); end if;
    select coalesce(sum(mk_int(value)), 0) into st from jsonb_each(d->'skus'); wk := mk_int(d->'week', 1e7);
    update mk_prod set cat = c, stock = st, orders = coalesce(mk_int(d->'orders'), orders), w = coalesce(wk, w), wt = case when wk is null then wt else t end where pid = i;
    update mk_pday set stock = st, w = coalesce(wk, w) where pid = i and day = mk_day(t);
    if mk_int(d->'shop'->'id') > 0 then perform mk_shop_put(d->'shop', t); update mk_prod set shop = mk_int(d->'shop'->'id') where pid = i; end if;
    select jsonb_build_object('product', jsonb_build_object('pid', p.pid, 'u', p.w, 'r', p.w * p.price, 'stock', p.stock, 'price', p.price, 'sorders', s.orders),
      'watch', exists(select 1 from mk_watch x where x.owner = o and x.kind = 'product' and x.id = i)) into out from mk_prod p left join mk_shop s on s.id = p.shop where p.pid = i;

  elsif kind = 'shop' then
    if coalesce(mk_int(d->'id'), 0) = 0 or mk_text(d->'title', 200) = '' then perform mk_no('Hisob не понял страницу магазина'); end if;
    perform mk_shop_put(d, t); out := jsonb_build_object('week', mk_shop_week(mk_int(d->'id')));

  elsif kind = 'tree' then
    if jsonb_typeof(d->'cats') is distinct from 'array' then perform mk_no('Hisob не понял список категорий'); end if;
    if t - (select v from mk_meta where k = 'tree') < 72000 then return jsonb_build_object('cats', (select count(*) from mk_cat)); end if;
    create temp table if not exists mk_new(id bigint primary key, parent bigint, title text, total bigint, path text) on commit drop; truncate mk_new;
    insert into mk_new(id, parent, title, total) select mk_int(value->0), mk_int(value->1), mk_text(value->2, 120), coalesce(mk_int(value->3), 0) from jsonb_array_elements(d->'cats')
      where jsonb_typeof(value) = 'array' and jsonb_array_length(value) = 4 and mk_int(value->0) > 0 and mk_text(value->2, 120) <> '' on conflict do nothing;
    select count(*) into has from mk_new;
    -- a list that is much shorter than the known one is a part of the tree or a mistake: the shared one stays
    if has < 3 or has > 30000 or not exists(select 1 from mk_new where id = 1) or has < 0.8 * (select count(*) from mk_cat where total is not null) then perform mk_no('Hisob не понял список категорий'); end if;
    with recursive w as (select id, '/' || id || '/' p, 1 n from mk_new x where parent is null or not exists(select 1 from mk_new y where y.id = x.parent)
      union all select x.id, w.p || x.id || '/', n + 1 from mk_new x join w on x.parent = w.id where n < 16) update mk_new x set path = w.p from w where w.id = x.id;
    delete from mk_cat where true;
    insert into mk_cat select x.id, x.parent, x.title, x.total, (not exists(select 1 from mk_new y where y.parent = x.id))::int, x.path from mk_new x where x.path is not null;
    insert into mk_meta values('tree', t) on conflict(k) do update set v = excluded.v;
    out := jsonb_build_object('cats', has);
  else perform mk_no('неверные данные'); end if;
  insert into mk_meta values('last', t), ('dirty', 1) on conflict(k) do update set v = excluded.v;
  return out;
end $$;

-- ---------------- the count: sales and money for a week ----------------
create or replace function public.mk_recount() returns void language plpgsql as $$
declare t float8 := mk_now(); began timestamptz := clock_timestamp();
begin
  if not pg_try_advisory_xact_lock(874120) then return; end if;
  insert into mk_meta values('dirty', 0) on conflict(k) do update set v = 0;
  create temp table if not exists mk_p(pid bigint primary key, shop bigint, price bigint, band int, w bigint, known boolean, way bigint[], u float8, src text, r float8) on commit drop; truncate mk_p;
  insert into mk_p select p.pid, p.shop, p.price, mk_band(p.reviews), p.w, p.w is not null and t - p.wt < 1209600, coalesce(mk_way(c.path), '{}'), null, '', null from mk_prod p left join mk_cat c on c.id = p.cat where p.ts > t - 2592000;
  create temp table if not exists mk_m(cat bigint, band int, a float8, primary key(cat, band)) on commit drop; truncate mk_m;
  insert into mk_m select k, band, sum(w)::float8 / count(*) from mk_p, unnest(way[greatest(1, cardinality(way) - 2):] || 0::bigint) k where known group by k, band having count(*) >= 3;
  update mk_p set u = w, src = 'week' where known;
  update mk_p p set u = m.a, src = 'about' from (select distinct on (q.pid) q.pid, m.a from mk_p q, unnest(q.way[greatest(1, cardinality(q.way) - 2):] || 0::bigint) with ordinality k(id, n) join mk_m m on m.cat = k.id where not q.known and m.band = q.band order by q.pid, (k.id = 0), k.n desc) m where m.pid = p.pid;
  update mk_p set r = u * price where u is not null;
  update mk_prod set u = null, src = '', r = null where ts <= t - 2592000 and src <> '';
  update mk_prod x set u = p.u, src = p.src, r = round(p.r) from mk_p p where p.pid = x.pid and (x.u, x.src, x.r) is distinct from (p.u, p.src, round(p.r));
  update mk_shop set u = null, r = null, goods = null, sold = null where goods is not null;
  update mk_shop s set u = q.u, r = round(q.r), goods = q.n, sold = q.k from (select shop, coalesce(sum(u) filter(where known), 0) u, coalesce(sum(r) filter(where known), 0) r, count(*) n, count(*) filter(where known) k from mk_p where shop is not null group by shop) q where q.shop = s.id;
  delete from mk_cnow where true;
  insert into mk_cnow
    with f as (select k cat, p.shop, p.u, p.r, p.w, p.known from mk_p p, unnest(p.way) k),
      s as (select cat, shop, sum(r) r, row_number() over(partition by cat order by sum(r) desc) n from f where known group by cat, shop),
      h as (select cat, count(*) shops, sum(r) r, sum(r) filter(where n <= 10) top from s group by cat)
    select f.cat, round(sum(coalesce(f.u, 0))::numeric, 1), round(sum(coalesce(f.r, 0))), count(*), count(*) filter(where known and w > 0), coalesce(max(h.shops), 0), max(h.top) / nullif(max(h.r), 0), coalesce(max(h.r), 0) / nullif(sum(coalesce(f.r, 0)), 0), count(*) filter(where known)
    from f left join h on h.cat = f.cat group by f.cat;
  insert into mk_meta values('counted', t), ('took', extract(epoch from clock_timestamp() - began)) on conflict(k) do update set v = excluded.v;
end $$;

-- old days go once a day
create or replace function public.mk_clean() returns void language sql as $$
  delete from public.mk_pday where day < public.mk_day(public.mk_now() - 365 * 86400); delete from public.mk_shopday where day < public.mk_day(public.mk_now() - 365 * 86400); delete from public.mk_place where day < public.mk_day(public.mk_now() - 365 * 86400);
$$;

-- ---------------- answers ----------------
create or replace function public.mk_cats(i bigint) returns jsonb language plpgsql stable as $$
declare me jsonb; way bigint[];
begin
  select to_jsonb(x) into me from (select c.id, c.title, c.total, c.leaf, n.u, n.r, n.goods, n.sold, n.shops, n.top, n.known, n.opened from mk_cat c left join mk_cnow n on n.cat = c.id where c.id = i) x;
  if me is null then return '{"me":null,"rows":[],"path":[]}'; end if;
  select mk_way(path) into way from mk_cat where id = i;
  return jsonb_build_object('me', me, 'rows', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select c.id, c.title, c.total, c.leaf, n.u, n.r, n.goods, n.sold, n.shops, n.top, n.known, n.opened from mk_cat c left join mk_cnow n on n.cat = c.id where c.parent = i and (c.total is null or c.total > 0) order by c.id) x),
    'path', (select jsonb_agg(jsonb_build_array(k.id, coalesce(c.title, '')) order by k.n) from unnest(way) with ordinality k(id, n) left join mk_cat c on c.id = k.id), 'all', (select r from mk_cnow where cat = 1));
end $$;

create or replace function public.mk_prices(p text) returns jsonb language plpgsql stable as $$
declare a bigint[]; n int; cuts bigint[] := '{}'; v bigint; step float8; k int;
begin
  select array_agg(price order by price) into a from mk_good where path like p || '%' and ts > mk_now() - 2592000 and r is not null; n := coalesce(cardinality(a), 0);
  if n < 18 then return '[]'; end if;
  for k in 1..5 loop
    v := a[n * k / 6 + 1]; step := 10 ^ greatest(0, length(v::text) - 2); v := (round(v / step) * step)::bigint;
    if cardinality(cuts) = 0 or v > cuts[cardinality(cuts)] then cuts := cuts || v; end if;
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_object('from', b.lo, 'to', b.hi, 'goods', g.n, 'r', g.r, 'u', g.u) order by b.lo), '[]') from (select coalesce(cuts[j], 0) lo, cuts[j + 1] hi from generate_series(0, cardinality(cuts)) j) b,
    lateral (select count(*) n, sum(r) r, sum(u) u from mk_good where path like p || '%' and ts > mk_now() - 2592000 and r is not null and price >= b.lo and (b.hi is null or price < b.hi)) g where g.n > 0);
end $$;

create or replace function public.mk_queries(o text, own bigint[]) returns jsonb language plpgsql stable as $$
declare q record; out jsonb := '[]'; d1 date; d2 date; head bigint[]; n int; x record; words jsonb; mine jsonb; deep int;
begin
  for q in select * from mk_query where owner = o order by coalesce(ts, at) desc loop
    select max(day) into d1 from mk_place where owner = o and text = q.text; select max(day) into d2 from mk_place where owner = o and text = q.text and day < d1;
    select array_agg(pid) into head from (select pid from mk_place where owner = o and text = q.text and day = d1 order by place, pid limit 20) h;
    select count(*), coalesce(sum(u) filter(where src = 'week'), 0) u, coalesce(sum(r) filter(where src = 'week'), 0) r, count(*) filter(where src = 'week') known, array_agg(coalesce(reviews, 0) order by coalesce(reviews, 0)) rv, array_agg(price order by price) pr into x from mk_prod where pid = any(head);
    n := x.count;
    select coalesce(jsonb_agg(jsonb_build_array(w, c) order by c desc, w), '[]') into words from (select w, count(*) c from (select distinct p.pid, m[1] w from mk_prod p, regexp_matches(lower(p.title), '[[:alpha:]]{4,}', 'g') m where p.pid = any(head)) z group by w having count(*) >= greatest(3, n * .3) order by c desc, w limit 15) y;
    select count(*), coalesce(jsonb_agg(jsonb_build_array(p.pid, p.place, b.place) order by p.place) filter(where p.pid = any(own)), '[]') into deep, mine from mk_place p left join mk_place b on b.owner = o and b.text = p.text and b.pid = p.pid and b.day = d2 where p.owner = o and p.text = q.text and p.day = d1;
    out := out || jsonb_build_object('text', q.text, 'ts', trunc(q.ts * 1000), 'total', q.total, 'u', x.u, 'r', x.r, 'known', x.known, 'head', coalesce(cardinality(head), 0), 'reviews', x.rv[n / 2 + 1], 'price', x.pr[n / 2 + 1], 'mine', mine, 'deep', deep, 'words', words);
  end loop;
  return jsonb_build_object('queries', out);
end $$;

create or replace function public.mk_state(o text) returns jsonb language sql stable as $$
  select jsonb_build_object('goods', (select count(*) from mk_prod where ts > mk_now() - 2592000), 'known', (select count(*) from mk_prod where ts > mk_now() - 2592000 and wt > mk_now() - 1209600),
    'last', (select trunc(v * 1000) from mk_meta where k = 'last'), 'tree', exists(select 1 from mk_meta where k = 'tree'), 'members', (select count(*) from mk_member where day is not null),
    'today', coalesce((select jsonb_build_object('goods', goods, 'opened', opened) from mk_member where owner = o and day = mk_day(mk_now())), '{"goods":0,"opened":0}'))
$$;

create or replace function public.mk_follow(o text, d jsonb) returns void language plpgsql as $$
declare k text := coalesce(d->>'kind', ''); i bigint := mk_int(d->'id'); link text := btrim(coalesce(d->>'link', '')); m text[];
begin
  if link <> '' then
    m := regexp_match(link, '/product/[^/?#]*?(\d+)(?:[/?#]|$)');
    if m is not null then k := 'product'; i := m[1]::bigint;
    else
      m := regexp_match(link, '/shop/([A-Za-z0-9_.-]+)'); if m is null then perform mk_no('Вставьте ссылку на товар или магазин с uzum.uz'); end if;
      select id into i from mk_shop where url = m[1]; k := 'shop'; if i is null then perform mk_no('Сначала откройте этот магазин в Chrome, потом добавьте его сюда'); end if;
    end if;
  end if;
  if k not in ('product', 'shop') or coalesce(i, 0) = 0 then perform mk_no('неверные данные'); end if;
  if coalesce(d->>'off', 'false') not in ('false', '0', '') then delete from mk_watch where owner = o and kind = k and id = i; return; end if;
  if (select count(*) from mk_watch where owner = o) >= 100 then perform mk_no('Можно следить за 100 товарами и магазинами'); end if;
  insert into mk_watch values(o, k, i, mk_now()) on conflict do nothing;
end $$;

create or replace function public.hisob_market(p_owner text, p_path text, p_data jsonb) returns jsonb language plpgsql as $$
declare d jsonb := coalesce(p_data, '{}'); i bigint := case when d->>'id' ~ '^\d{1,12}$' then (d->>'id')::bigint end; find text := lower(left(coalesce(d->>'text', ''), 100)); live float8 := mk_now() - 2592000; p text; ids bigint[]; phrase text; w text[]; s jsonb;
begin
  if p_owner is null or length(p_owner) < 16 then perform mk_no('неверные данные'); end if;
  if jsonb_typeof(d->'ids') = 'array' then select array_agg(mk_int(value)) into ids from (select value from jsonb_array_elements(d->'ids') limit 100) z; end if;
  if p_path = 'take' then return mk_take(p_owner, d); end if;
  if p_path = 'goods' then return jsonb_build_object('goods', (select coalesce(jsonb_agg(jsonb_build_object('pid', pid, 'u', mk_prod.w, 'r', mk_prod.w * price, 'src', 'week', 'stock', stock) order by pid), '[]') from mk_prod where wt > mk_now() - 1209600 and pid = any(ids))); end if;
  -- the schedule counts every five minutes; a small base is counted at once
  if (select v from mk_meta where k = 'dirty') = 1 and coalesce((select v from mk_meta where k = 'took'), 0) < 1.5 then perform mk_recount(); end if;
  case p_path
    when '' then null;
    when 'cats' then return mk_cats(coalesce(i, 1));
    when 'niches' then return jsonb_build_object('rows', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select u.title up, c.id, c.title, c.total, c.leaf, n.u, n.r, n.goods, n.sold, n.shops, n.top, n.known, n.opened from mk_cat c left join mk_cnow n on n.cat = c.id left join mk_cat u on u.id = c.parent
      where c.leaf = 1 and (c.total is null or c.total > 0) and (strpos(lower(c.title), find) > 0 or strpos(lower(coalesce(u.title, '')), find) > 0) order by coalesce(n.r, -1) desc, coalesce(n.goods, 0) desc, c.total desc nulls last limit 500) x));
    when 'cat' then
      select path into p from mk_cat where id = i; if p is null then perform mk_no('Такой категории нет'); end if;
      return mk_cats(i) || jsonb_build_object('goods', (select coalesce(jsonb_agg(mk_g(g)), '[]') from (select * from mk_good where path like p || '%' and ts > live order by (src = 'week') desc, r desc nulls last limit 300) g),
        'shops', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select g.shop id, max(k.title) title, max(k.orders) orders, sum(g.r) r, sum(g.u) u, count(*) goods from mk_good g join mk_shop k on k.id = g.shop where g.path like p || '%' and g.ts > live and g.src = 'week' group by g.shop order by r desc limit 100) x),
        'prices', mk_prices(p), 'todo', (select coalesce(jsonb_agg(mk_g(g)), '[]') from (select * from mk_good where path like p || '%' and ts > live and src <> 'week' order by reviews desc nulls last, r desc nulls last limit 12) g));
    when 'find' then
      select array_agg(m[1]) into w from (select m from regexp_matches(find, '\w+', 'g') m limit 6) z;
      return jsonb_build_object('goods', (select coalesce(jsonb_agg(mk_g(g)), '[]') from (select * from mk_good where ts > live and not exists(select 1 from unnest(w) x where strpos(lower(title), x) = 0) order by (src = 'week') desc, r desc nulls last limit 300) g));
    when 'shops' then return jsonb_build_object('shops', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select id, title, url, orders, u, r, goods, sold, ts, mk_shop_week(id) week from mk_shop where strpos(lower(title), find) > 0 order by coalesce(r, 0) desc, orders desc nulls last limit 300) x));
    when 'shop' then
      select to_jsonb(x) || jsonb_build_object('week', mk_shop_week(i)) into s from mk_shop x where id = i; if s is null then perform mk_no('Этого магазина ещё нет в базе'); end if;
      return jsonb_build_object('shop', s, 'goods', (select coalesce(jsonb_agg(mk_g(g)), '[]') from (select * from mk_good where shop = i order by (src = 'week') desc, r desc nulls last limit 300) g),
        'days', (select coalesce(jsonb_agg(to_jsonb(x) order by day), '[]') from (select day, orders from mk_shopday where shop = i order by day desc limit 60) x), 'watch', exists(select 1 from mk_watch where owner = p_owner and kind = 'shop' and id = i));
    when 'product' then
      select mk_g(g) || jsonb_build_object('first', first) into s from mk_good g where pid = i; if s is null then perform mk_no('Этого товара ещё нет в базе'); end if;
      return jsonb_build_object('product', s, 'days', (select coalesce(jsonb_agg(to_jsonb(x) order by day), '[]') from (select day, price, stock, x.w from mk_pday x where pid = i order by day desc limit 90) x),
        'near', (select coalesce(jsonb_agg(mk_g(g)), '[]') from (select * from mk_good where cat = (s->>'cat')::bigint and pid <> i and src = 'week' order by r desc nulls last limit 10) g), 'watch', exists(select 1 from mk_watch where owner = p_owner and kind = 'product' and id = i),
        'places', (select coalesce(jsonb_agg(jsonb_build_object('text', x.text, 'place', x.place, 'day', x.day) order by x.day desc, x.text), '[]') from mk_place x where owner = p_owner and pid = i and day >= mk_day(live)));
    when 'watch' then return jsonb_build_object('goods', (select coalesce(jsonb_agg(mk_g(g) || jsonb_build_object('days', (select coalesce(jsonb_agg(to_jsonb(y) order by day), '[]') from (select day, price, stock, y.w from mk_pday y where y.pid = g.pid order by day desc limit 30) y)) order by x.at desc), '[]') from mk_watch x join mk_good g on g.pid = x.id where x.owner = p_owner and x.kind = 'product'),
        'shops', (select coalesce(jsonb_agg(to_jsonb(k) || jsonb_build_object('week', mk_shop_week(k.id)) order by x.at desc), '[]') from mk_watch x join mk_shop k on k.id = x.id where x.owner = p_owner and x.kind = 'shop'),
        'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id)), '[]') from mk_watch x where x.owner = p_owner and x.kind = 'product' and not exists(select 1 from mk_prod where pid = x.id)));
    when 'queries' then
      select array_agg(mk_int(value)) into ids from jsonb_array_elements(case when jsonb_typeof(d->'own') = 'array' then d->'own' else '[]' end);
      return mk_queries(p_owner, coalesce(ids, '{}'));
    when 'own' then return jsonb_build_object('goods', (select coalesce(jsonb_agg(mk_g(g)), '[]') from mk_good g where wt is not null and pid = any(ids)));
    when 'follow' then perform mk_follow(p_owner, d);
    when 'phrase' then
      phrase := lower(mk_text(d->'text', 100)); if length(phrase) < 2 then perform mk_no('Напишите запрос'); end if;
      if coalesce(d->>'off', 'false') not in ('false', '0', '') then delete from mk_query where owner = p_owner and text = phrase; delete from mk_place where owner = p_owner and text = phrase;
      else
        if (select count(*) from mk_query where owner = p_owner) >= 200 then perform mk_no('Можно хранить 200 запросов'); end if;
        insert into mk_query(owner, text, at) values(p_owner, phrase, mk_now()) on conflict do nothing;
      end if;
    else perform mk_no('нет такого запроса');
  end case;
  return mk_state(p_owner);
end $$;

-- nobody but the service key runs any of this
do $$ declare f record; begin
  for f in select p.oid::regprocedure s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'mk\_%' or p.proname = 'hisob_market') loop
    execute format('revoke all on function %s from public', f.s);
    if exists(select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.s); execute format('grant execute on function %s to service_role', f.s); end if;
  end loop;
  if exists(select 1 from pg_roles where rolname = 'anon') then revoke all on public.mk_good from anon, authenticated; end if;
end $$;

-- the count every five minutes and the cleaning every night, where pg_cron is available
do $$ begin
  if exists(select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('hisob-market-count', '*/5 * * * *', $c$ select public.mk_recount() where (select v from public.mk_meta where k = 'dirty') = 1 $c$);
    perform cron.schedule('hisob-market-clean', '20 22 * * *', $c$ select public.mk_clean() $c$);
  end if;
end $$;
