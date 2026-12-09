-- Lojas de teste do Marcos não geram cobrança (08/12/2026).
-- 1) Toda loja da conta DEV (lojas de teste/demonstração) nasce e fica com billing_enabled = false.
--    Ao transferir a loja para o cliente, ligar billing_enabled e acertar a data de vencimento à mão.
create or replace function public._store_dev_no_billing()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.owner_id = 'c9e7e489-a297-4b67-8aaa-a9b16efffd6d' then
    new.billing_enabled := false;
  end if;
  return new;
end $$;

create or replace trigger trg_store_dev_no_billing
  before insert or update of owner_id, billing_enabled on public.stores
  for each row execute function public._store_dev_no_billing();

-- 2) Desliga a cobrança das lojas de teste atuais (conta DEV + Fumaça Burger e Navalha, contas de teste do Marcos).
update public.stores set billing_enabled = false
where billing_enabled
  and (owner_id = 'c9e7e489-a297-4b67-8aaa-a9b16efffd6d' or slug in ('fumaca-burger', 'navalha-barbearia'));

-- 3) Cancela as faturas em aberto dessas lojas (e da Farma Bella Exemplo 3, demonstração).
update public.subscription_invoices i
set payment_status = 'cancelled',
    notes = coalesce(i.notes || E'\n', '') || 'Cancelada em 08/12/2026: loja de teste/demonstração, sem cobrança.'
from public.stores s
where s.id = i.store_id
  and i.payment_status in ('pending', 'overdue')
  and (s.owner_id = 'c9e7e489-a297-4b67-8aaa-a9b16efffd6d' or s.slug in ('fumaca-burger', 'navalha-barbearia'));
