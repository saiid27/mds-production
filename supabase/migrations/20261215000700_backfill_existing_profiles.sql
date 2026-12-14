-- Accounts may exist before the application schema is installed. Create only
-- missing profiles from Auth-controlled identity, preserving existing profiles.
insert into public.profiles (
  id, full_name, phone, phone_verified_at, preferred_language,
  terms_accepted_at, signup_intent, created_at
)
select u.id,
  left(coalesce(u.raw_user_meta_data ->> 'full_name', ''), 200),
  private.e164(u.phone),
  case when u.phone is not null then u.phone_confirmed_at end,
  case when u.raw_user_meta_data ->> 'preferred_language' in ('ar','fr','en')
    then u.raw_user_meta_data ->> 'preferred_language' else 'fr' end,
  case when u.raw_user_meta_data ->> 'terms_accepted' = 'true' then u.created_at end,
  case when u.raw_user_meta_data ->> 'signup_intent' in ('trial','paid')
    then u.raw_user_meta_data ->> 'signup_intent' end,
  u.created_at
from auth.users u
on conflict (id) do nothing;
