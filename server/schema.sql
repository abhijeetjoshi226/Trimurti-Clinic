-- Trimurti Clinic schema. Safe to run more than once.
create table if not exists users (
  id          bigserial primary key,
  phone       text not null unique,          -- 10 digits, no spaces
  name        text not null,
  role        text not null check (role in ('patient','reception','doctor')),
  pass_hash   text not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists clinic_days (
  day         date primary key,
  open        boolean not null default false,
  start_time  text not null default '09:00',
  capacity    int  not null default 30,
  online      int  not null default 15,
  avg_min     int  not null default 10,
  next_seq    int  not null default 1,
  next_token  int  not null default 1
);

create table if not exists appointments (
  id          text primary key,              -- TC-YYMMDD-NNN
  day         date not null references clinic_days(day),
  user_id     bigint references users(id),   -- patient who booked (null for walk-ins)
  name        text not null,
  phone       text not null default '',
  age         text not null default '',
  reason      text not null default '',
  mode        text not null check (mode in ('online','walkin')),
  status      text not null check (status in ('booked','arrived','in','done','cancelled')),
  token       int,
  priority    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists appointments_day_idx on appointments(day);
create index if not exists appointments_user_idx on appointments(user_id);

-- v2: family members, health details, 30-minute slots, strict 10-digit mobile numbers.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'users_phone_10_digits') then
    alter table users add constraint users_phone_10_digits check (phone ~ '^[6-9][0-9]{9}$');
  end if;
end $$;

create table if not exists members (
  id          bigserial primary key,
  user_id     bigint not null references users(id),   -- the account that manages this person
  name        text not null,
  age         int  check (age between 0 and 120),
  gender      text not null default '' check (gender in ('','male','female','other')),
  allergies   text not null default '',               -- blank = no known allergy
  bp          boolean not null default false,          -- high/low blood pressure
  sugar       boolean not null default false,          -- diabetes
  surgery     text not null default '',                -- major operation recently, blank = none
  notes       text not null default '',                -- other conditions, regular medicines
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists members_user_idx on members(user_id);

alter table clinic_days  add column if not exists end_time text not null default '13:00';
alter table clinic_days  add column if not exists slot_min int  not null default 30;
alter table appointments add column if not exists member_id bigint references members(id);
alter table appointments add column if not exists slot text;   -- 'HH:MM' start of the 30-minute slot (online bookings)

-- v3: clinic-wide settings (clinic location for travel-time estimates).
create table if not exists settings (
  key    text primary key,
  value  jsonb not null
);

-- v4: one-time codes for mobile OTP login (one live code per number, only a hash is kept).
create table if not exists otp_codes (
  phone       text primary key,
  code_hash   text not null,
  expires_at  timestamptz not null,
  attempts    int not null default 0,                  -- wrong guesses on this code
  sent_at     timestamptz not null default now(),
  hour_start  timestamptz not null default now(),       -- start of the current 1-hour send window
  sends       int not null default 1                    -- codes sent in that window
);
