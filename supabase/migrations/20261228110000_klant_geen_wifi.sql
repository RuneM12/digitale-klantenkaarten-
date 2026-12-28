-- Klant zonder internet: de kassa geeft de stempel zelf, met vermelding in het logboek.
-- Beslissing: docs/decisions/0023-klant-geen-wifi.md

alter table public.visits add column no_wifi boolean not null default false;

drop function public.award_stamps(uuid, integer, text, numeric);

create function public.award_stamps(p_customer_id uuid, p_count integer default 1, p_staff_token text default null,
                                    p_amount numeric default null, p_no_wifi boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant_id uuid;
  v_result      jsonb;
begin
  select merchant_id into v_merchant_id from public.customers where id = p_customer_id;
  if not found or not private.can_access_merchant(v_merchant_id) then
    raise exception 'Onbekende klant' using errcode = 'P0002';
  end if;
  v_result := private.award_visit(p_customer_id, p_count, private.acting_staff(v_merchant_id, p_staff_token), p_amount);
  if p_no_wifi then
    update public.visits set no_wifi = true where id = (v_result ->> 'visit_id')::uuid;
  end if;
  return v_result;
end;
$$;
revoke all on function public.award_stamps(uuid, integer, text, numeric, boolean) from public, anon;
grant execute on function public.award_stamps(uuid, integer, text, numeric, boolean) to authenticated, service_role;

-- Logboek: ook "klant geen wifi"
create or replace function public.activity_log(
  p_merchant_id uuid,
  p_limit integer default 100,
  p_customer_id uuid default null,
  p_staff_token text default null
)
returns table (
  at          timestamptz,
  kind        text,
  customer_id uuid,
  customer    text,
  amount      integer,
  detail      text,
  staff       text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- De geschiedenis van één klant mag elke medewerker zien; het volledige logboek enkel een beheerder.
  perform private.acting_staff(p_merchant_id, p_staff_token, p_customer_id is null);

  return query
  select * from (
    select v.created_at, 'visit'::text, v.customer_id, trim(c.first_name || ' ' || coalesce(c.last_name, '')),
           v.stamps,
           nullif(concat_ws(' · ', '€ ' || replace(v.amount::text, '.', ','),
                            case when v.rewards_earned > 0 then v.rewards_earned || ' beloning(en) verdiend' end,
                            case when v.no_wifi then 'klant geen wifi' end), ''),
           s.display_name
      from public.visits v
      join public.customers c on c.id = v.customer_id
      left join public.staff s on s.id = v.staff_id
     where v.merchant_id = p_merchant_id and (p_customer_id is null or v.customer_id = p_customer_id)
    union all
    select a.created_at, 'adjustment', a.customer_id, trim(c.first_name || ' ' || coalesce(c.last_name, '')),
           a.delta, a.reason, s.display_name
      from public.adjustments a
      join public.customers c on c.id = a.customer_id
      left join public.staff s on s.id = a.staff_id
     where a.merchant_id = p_merchant_id and (p_customer_id is null or a.customer_id = p_customer_id)
    union all
    select r.created_at, 'redemption', r.customer_id, trim(c.first_name || ' ' || coalesce(c.last_name, '')),
           1, r.reward_title, s.display_name
      from public.redemptions r
      join public.customers c on c.id = r.customer_id
      left join public.staff s on s.id = r.staff_id
     where r.merchant_id = p_merchant_id and (p_customer_id is null or r.customer_id = p_customer_id)
    union all
    select q.decided_at, 'rejected', q.customer_id, trim(c.first_name || ' ' || coalesce(c.last_name, '')),
           0, null, s.display_name
      from public.scan_requests q
      join public.customers c on c.id = q.customer_id
      left join public.staff s on s.id = q.decided_staff_id
     where q.merchant_id = p_merchant_id and q.status = 'rejected'
       and (p_customer_id is null or q.customer_id = p_customer_id)
  ) log
  order by 1 desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;
