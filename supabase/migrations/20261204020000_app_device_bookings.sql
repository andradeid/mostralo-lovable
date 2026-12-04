-- App Mostralo (Pedidos e Agenda): o serviço do celular também avisa agendamento novo e cancelado com o app fechado.
-- Celular de profissional fica marcado com professional_id: recebe só a agenda dele e nunca os pedidos da loja.
alter table public.app_devices add column if not exists professional_id uuid references public.professionals(id) on delete cascade;

create or replace function public.app_register_device(p_store_id uuid, p_label text default null)
returns text language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare
  v_key text;
  v_pro uuid;
begin
  if auth.uid() is null then raise exception 'login necessário'; end if;
  if not (
    exists (select 1 from stores where id = p_store_id and owner_id = auth.uid())
    or exists (select 1 from user_roles where user_id = auth.uid() and store_id = p_store_id)
    or has_role(auth.uid(), 'master_admin')
  ) then
    raise exception 'sem acesso a esta loja';
  end if;
  -- Só profissional (não dono, não admin/atendente da loja): o celular fica preso à agenda dele
  if not exists (select 1 from stores where id = p_store_id and owner_id = auth.uid())
     and not exists (select 1 from user_roles where user_id = auth.uid() and store_id = p_store_id and role::text <> 'professional')
     and not has_role(auth.uid(), 'master_admin') then
    select id into v_pro from professionals where user_id = auth.uid() and store_id = p_store_id limit 1;
    if v_pro is null then raise exception 'sem acesso a esta loja'; end if;
  end if;
  v_key := encode(gen_random_bytes(24), 'hex');
  insert into app_devices (store_id, key_hash, label, professional_id)
  values (p_store_id, encode(digest(v_key, 'sha256'), 'hex'), left(p_label, 120), v_pro);
  return v_key;
end $$;

create or replace function public.app_device_new_orders(p_key text, p_since_epoch double precision)
returns table(id uuid, order_number text, status text, created_at timestamptz, auto_accept boolean)
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare
  v_id uuid; v_store uuid; v_seen timestamptz; v_pro uuid;
begin
  select d.id, d.store_id, d.last_seen_at, d.professional_id into v_id, v_store, v_seen, v_pro
    from app_devices d
   where d.key_hash = encode(digest(coalesce(p_key, ''), 'sha256'), 'hex');
  if v_store is null then return; end if;
  if v_seen is null or v_seen < now() - interval '1 minute' then
    update app_devices set last_seen_at = now() where app_devices.id = v_id;
  end if;
  if v_pro is not null then return; end if; -- celular de profissional não recebe pedidos
  return query
    select o.id, o.order_number, o.status::text, o.created_at,
           coalesce((s.delivery_config->>'auto_accept_orders')::boolean, false)
      from orders o join stores s on s.id = o.store_id
     where o.store_id = v_store
       and o.status in ('entrada', 'em_preparo', 'confirmado')
       and o.created_at > greatest(now() - interval '30 minutes', to_timestamp(coalesce(p_since_epoch, 0)))
     order by o.created_at
     limit 20;
end $$;

-- Agendamentos novos e cancelados desde a última conferência (máx. 30 min para trás)
create or replace function public.app_device_new_bookings(p_key text, p_since_epoch double precision)
returns table(id uuid, kind text, customer_name text, booking_date date, start_time text, event_at timestamptz)
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare
  v_id uuid; v_store uuid; v_seen timestamptz; v_pro uuid; v_from timestamptz;
begin
  select d.id, d.store_id, d.last_seen_at, d.professional_id into v_id, v_store, v_seen, v_pro
    from app_devices d
   where d.key_hash = encode(digest(coalesce(p_key, ''), 'sha256'), 'hex');
  if v_store is null then return; end if;
  if v_seen is null or v_seen < now() - interval '1 minute' then
    update app_devices set last_seen_at = now() where app_devices.id = v_id;
  end if;
  v_from := greatest(now() - interval '30 minutes', to_timestamp(coalesce(p_since_epoch, 0)));
  return query
    select x.id, x.kind, x.customer_name, x.booking_date, x.start_time, x.event_at from (
      select b.id, 'new'::text kind, b.customer_name, b.booking_date, left(b.start_time::text, 5) start_time, b.created_at event_at
        from bookings b
       where b.store_id = v_store and (v_pro is null or b.professional_id = v_pro)
         and b.created_at > v_from and b.status <> 'cancelled'
      union all
      select b.id, 'cancelled', b.customer_name, b.booking_date, left(b.start_time::text, 5), b.cancelled_at
        from bookings b
       where b.store_id = v_store and (v_pro is null or b.professional_id = v_pro)
         and b.status = 'cancelled' and b.cancelled_at > v_from
    ) x
    order by x.event_at
    limit 20;
end $$;

revoke all on function public.app_device_new_bookings(text, double precision) from public;
grant execute on function public.app_device_new_bookings(text, double precision) to anon, authenticated;
