-- Serialize webhook ordering under the subscription row lock, including concurrent upserts.
alter table public.subscriptions
  add column stripe_sub_created bigint not null default 0,
  add column stripe_event_created bigint not null default 0,
  add column stripe_event_rank smallint not null default 0;

create function public.guard_subscription_order() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.stripe_event_rank > 0 and (
    new.stripe_sub_created < old.stripe_sub_created
    or (new.stripe_subscription_id = old.stripe_subscription_id and (
      old.stripe_event_rank = 3
      or (new.stripe_event_created, new.stripe_event_rank)
         < (old.stripe_event_created, old.stripe_event_rank)
    ))
    or (new.stripe_subscription_id <> old.stripe_subscription_id
        and old.stripe_sub_created = 0 and old.status <> 'canceled'
        and new.stripe_event_rank = 3)
  ) then
    -- Return the unchanged row so PostgREST distinguishes stale events from missing users.
    return old;
  end if;
  return new;
end;
$$;

create trigger guard_subscription_order before update on public.subscriptions
for each row execute function public.guard_subscription_order();
