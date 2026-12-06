-- Run this file in Supabase Dashboard > SQL Editor.
-- Then invite each staff user. A trusted database owner can grant staff access with:
-- update public.profiles set role = 'staff' where id = (select id from auth.users where email = lower('staff@example.com'));
-- If the profile row is missing, use this owner-only upsert instead:
-- insert into public.profiles (id, full_name, role)
-- select id, coalesce(nullif(trim(raw_user_meta_data ->> 'full_name'), ''), 'Academy staff'), 'staff'
-- from auth.users where lower(email) = lower('staff@example.com')
-- on conflict (id) do update set role = 'staff';
-- Authenticated admins can use public.promote_user_to_staff(user_id).
-- Only a trusted database owner should grant the admin role directly.
-- Create private payment-slips and course-notes buckets and their object policies in Supabase Dashboard > Storage.
-- course-notes stores staff PDFs at <staff-uid>/<course-code>/<YYYY-MM>/<uuid>.pdf.
-- The payment-slips DELETE policy must protect paths referenced by pending/approved enrollment or monthly-payment rows.
-- Never put a Supabase service-role key in the website.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default 'Student' check (length(trim(full_name)) between 1 and 120),
  role text not null default 'student' check (role in ('student', 'staff', 'admin')),
  created_at timestamptz not null default now()
);
alter table public.profiles
  drop constraint if exists profiles_full_name_check;
alter table public.profiles
  add constraint profiles_full_name_check check (length(trim(full_name)) between 1 and 120);
alter table public.profiles
  drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('student', 'staff', 'admin'));
alter table public.profiles
  alter column role set default 'student';

create table if not exists public.course_enrollments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  course_code text not null check (course_code in ('level-01', 'level-02')),
  branch text not null check (length(branch) between 1 and 80),
  whatsapp text not null check (length(whatsapp) between 8 and 32),
  student_id text,
  teacher_name text,
  national_id text,
  payment_bucket text not null default 'payment-slips' check (payment_bucket in ('payment-slips', 'payment-proofs')),
  payment_path text,
  status text not null default 'pending' check (status in ('unpaid', 'pending', 'approved', 'rejected')),
  reviewer_note text check (reviewer_note is null or length(reviewer_note) <= 500),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  completed_by uuid references auth.users (id),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint payment_path_owned_by_student check (split_part(payment_path, '/', 1) = user_id::text)
);
alter table public.course_enrollments
  drop constraint if exists course_enrollments_course_code_check;
alter table public.course_enrollments
  add constraint course_enrollments_course_code_check
  check (course_code in ('level-01', 'level-02'));
alter table public.course_enrollments
  add column if not exists payment_bucket text not null default 'payment-proofs';
alter table public.course_enrollments
  add column if not exists student_id text;
alter table public.course_enrollments
  add column if not exists teacher_name text;
alter table public.course_enrollments
  add column if not exists national_id text;
alter table public.course_enrollments
  add column if not exists completed_by uuid references auth.users (id);
alter table public.course_enrollments
  add column if not exists completed_at timestamptz;
alter table public.course_enrollments
  alter column payment_path drop not null;
alter table public.course_enrollments
  drop constraint if exists course_enrollments_status_check;
alter table public.course_enrollments
  add constraint course_enrollments_status_check
  check (status in ('unpaid', 'pending', 'approved', 'rejected'));
alter table public.course_enrollments
  alter column payment_bucket set default 'payment-slips';
alter table public.course_enrollments
  drop constraint if exists course_enrollments_payment_bucket_check;
alter table public.course_enrollments
  add constraint course_enrollments_payment_bucket_check
  check (payment_bucket in ('payment-slips', 'payment-proofs'));
alter table public.course_enrollments
  drop constraint if exists course_enrollments_level_fields_check;
alter table public.course_enrollments
  add constraint course_enrollments_level_fields_check
  check (
    (student_id is null or length(trim(student_id)) between 1 and 80)
    and (teacher_name is null or length(trim(teacher_name)) between 1 and 120)
    and (national_id is null or length(trim(national_id)) between 1 and 20)
  );

create index if not exists course_enrollments_status_created_idx
  on public.course_enrollments (status, created_at desc);
create index if not exists course_enrollments_user_course_status_idx
  on public.course_enrollments (user_id, course_code, status);
drop index if exists public.course_enrollments_one_active_application_idx;
create unique index course_enrollments_one_active_application_idx
  on public.course_enrollments (user_id, course_code)
  where status in ('unpaid', 'pending', 'approved');

create table if not exists public.course_monthly_payments (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.course_enrollments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  month_key text not null check (month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  payment_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewer_note text check (reviewer_note is null or length(reviewer_note) <= 500),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint monthly_payment_path_owned_by_student check (split_part(payment_path, '/', 1) = user_id::text),
  constraint course_monthly_payments_enrollment_month_key unique (enrollment_id, month_key)
);

create index if not exists course_monthly_payments_user_created_idx
  on public.course_monthly_payments (user_id, created_at desc);
create index if not exists course_monthly_payments_status_created_idx
  on public.course_monthly_payments (status, created_at desc);

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  email text,
  status text not null default 'pending' check (status in ('pending', 'declined')),
  reviewer_note text check (reviewer_note is null or length(reviewer_note) <= 500),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists account_deletion_requests_one_pending_per_user_idx
  on public.account_deletion_requests (user_id)
  where status = 'pending';
create index if not exists account_deletion_requests_status_created_idx
  on public.account_deletion_requests (status, created_at desc);

create table if not exists public.course_materials (
  id uuid primary key default gen_random_uuid(),
  course_code text not null default 'level-02' check (course_code in ('level-01', 'level-02')),
  kind text not null check (kind in ('live_class', 'recording')),
  title text not null check (length(title) between 1 and 140),
  url text not null check (url ~ '^https://'),
  description text not null default '' check (length(description) <= 800),
  starts_at timestamptz,
  month_key text,
  notes_path text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
alter table public.course_materials
  drop constraint if exists course_materials_course_code_check;
alter table public.course_materials
  add constraint course_materials_course_code_check
  check (course_code in ('level-01', 'level-02'));
alter table public.course_materials
  add column if not exists month_key text;
alter table public.course_materials
  add column if not exists notes_path text;
alter table public.course_materials
  drop constraint if exists course_materials_month_key_check;
alter table public.course_materials
  add constraint course_materials_month_key_check
  check (month_key is null or month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
alter table public.course_materials
  drop constraint if exists course_materials_notes_path_check;
alter table public.course_materials
  add constraint course_materials_notes_path_check
  check (notes_path is null or (kind = 'recording' and month_key is not null));

create index if not exists course_materials_kind_created_idx
  on public.course_materials (kind, starts_at, created_at desc);
create index if not exists course_materials_course_month_idx
  on public.course_materials (course_code, month_key, kind);

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role in ('staff', 'admin')
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

create or replace function public.promote_user_to_staff(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_rows integer;
begin
  if not public.is_admin() then
    raise exception 'Only an academy administrator can grant staff access.'
      using errcode = '42501';
  end if;

  update public.profiles
  set role = 'staff'
  where id = p_user_id
    and role = 'student';

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then
    raise exception 'The account was not found or is not a student account.'
      using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.can_access_course(requested_course text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_staff()
    or exists (
      select 1
      from public.course_enrollments
      where user_id = (select auth.uid())
        and course_code = requested_course
        and status = 'approved'
    );
$$;

create or replace function public.can_access_course_asset(requested_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_staff()
    or exists (
      select 1
      from public.course_materials material
      join public.course_enrollments enrollment
        on enrollment.user_id = (select auth.uid())
        and enrollment.course_code = material.course_code
        and enrollment.status = 'approved'
      where material.notes_path = requested_path
        and material.kind = 'recording'
    );
$$;

create or replace function public.mark_level_one_complete(p_enrollment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_rows integer;
begin
  if not public.is_staff() then
    raise exception 'Only authorised academy staff can mark course completion.'
      using errcode = '42501';
  end if;

  update public.course_enrollments
  set completed_by = (select auth.uid()),
      completed_at = now()
  where id = p_enrollment_id
    and course_code = 'level-01'
    and status = 'approved'
    and completed_at is null;

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then
    raise exception 'Only an approved, incomplete Level 01 enrollment can be completed.'
      using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.assign_level_one_registration_number(
  p_enrollment_id uuid,
  p_student_id text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_rows integer;
begin
  if not public.is_staff() then
    raise exception 'Only authorised academy staff can issue student registration numbers.'
      using errcode = '42501';
  end if;
  if length(trim(coalesce(p_student_id, ''))) not between 1 and 80 then
    raise exception 'Enter a registration number of 1–80 characters.'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.course_enrollments
    where course_code = 'level-01'
      and id <> p_enrollment_id
      and lower(student_id) = lower(trim(p_student_id))
  ) then
    raise exception 'That registration number is already assigned to another Level 01 student.'
      using errcode = '23505';
  end if;

  update public.course_enrollments
  set student_id = trim(p_student_id)
  where id = p_enrollment_id
    and course_code = 'level-01'
    and status = 'approved'
    and student_id is null;

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then
    raise exception 'The number can only be issued once to an approved Level 01 application without an existing number.'
      using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.submit_course_month_payment(
  p_enrollment_id uuid,
  p_month_key text,
  p_payment_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  existing_payment_id uuid;
  existing_status text;
begin
  if current_user_id is null or public.is_staff() then
    raise exception 'Sign in with a student account to submit a monthly payment.'
      using errcode = '42501';
  end if;
  if p_month_key is null or p_month_key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Choose a valid payment month.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.course_enrollments
    where id = p_enrollment_id
      and user_id = current_user_id
      and status = 'approved'
  ) then
    raise exception 'Monthly payments are available only for your approved course.'
      using errcode = '42501';
  end if;
  if p_payment_path is null
      or split_part(p_payment_path, '/', 1) <> current_user_id::text
      or not exists (
        select 1
        from storage.objects
        where bucket_id = 'payment-slips'
          and name = p_payment_path
      ) then
    raise exception 'Upload a valid payment slip from your own account.'
      using errcode = '22023';
  end if;

  select id, status
  into existing_payment_id, existing_status
  from public.course_monthly_payments
  where enrollment_id = p_enrollment_id
    and month_key = p_month_key;

  if found then
    if existing_status <> 'rejected' then
      raise exception 'A monthly payment for this month is already submitted or approved.'
        using errcode = '23505';
    end if;
    update public.course_monthly_payments
    set payment_path = p_payment_path,
        status = 'pending',
        reviewer_note = null,
        reviewed_by = null,
        reviewed_at = null,
        created_at = now()
    where id = existing_payment_id;
  else
    insert into public.course_monthly_payments (enrollment_id, user_id, month_key, payment_path)
    values (p_enrollment_id, current_user_id, p_month_key, p_payment_path);
  end if;
end;
$$;

create or replace function public.review_course_month_payment(
  p_payment_id uuid,
  p_status text,
  p_reviewer_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_rows integer;
begin
  if not public.is_staff() then
    raise exception 'Only authorised academy staff can review monthly payments.'
      using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('approved', 'rejected') then
    raise exception 'Review status must be approved or rejected.'
      using errcode = '22023';
  end if;

  update public.course_monthly_payments
  set status = p_status,
      reviewer_note = nullif(left(trim(coalesce(p_reviewer_note, '')), 500), ''),
      reviewed_by = (select auth.uid()),
      reviewed_at = now()
  where id = p_payment_id
    and status = 'pending';

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then
    raise exception 'The monthly payment was not found or is no longer pending.'
      using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.submit_own_account_deletion_request()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null or public.is_staff() then
    raise exception 'Sign in with a student account to request account deletion.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = current_user_id
      and role = 'student'
  ) then
    raise exception 'A student profile is required to request account deletion.'
      using errcode = '42501';
  end if;

  insert into public.account_deletion_requests (user_id, email)
  values (current_user_id, nullif((select auth.jwt() ->> 'email'), ''));
exception
  when unique_violation then
    raise exception 'You already have a pending account deletion request.'
      using errcode = '23505';
end;
$$;

create or replace function public.review_account_deletion_request(
  p_request_id uuid,
  p_status text,
  p_reviewer_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_rows integer;
begin
  if not public.is_staff() then
    raise exception 'Only authorised academy staff can review account deletion requests.'
      using errcode = '42501';
  end if;
  if p_status is null or p_status <> 'declined' then
    raise exception 'Request status must be declined; accepted requests are processed from Supabase Auth.'
      using errcode = '22023';
  end if;

  update public.account_deletion_requests
  set status = p_status,
      reviewer_note = nullif(left(trim(coalesce(p_reviewer_note, '')), 500), ''),
      reviewed_by = (select auth.uid()),
      reviewed_at = now()
  where id = p_request_id
    and status = 'pending';

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then
    raise exception 'The request was not found or is no longer pending.'
      using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.create_student_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Student')
  )
  on conflict (id) do nothing;

  if new.raw_user_meta_data ->> 'qc_registration' = 'level-02-phone' then
    if length(trim(coalesce(new.phone, ''))) not between 8 and 32
        or length(trim(coalesce(new.raw_user_meta_data ->> 'national_id', ''))) not between 1 and 20 then
      raise exception 'A valid phone number and National ID / Passport number are required.'
        using errcode = '22023';
    end if;

    insert into public.course_enrollments (
      user_id, course_code, branch, whatsapp, national_id, status
    )
    values (
      new.id,
      'level-02',
      'Online',
      new.phone,
      trim(new.raw_user_meta_data ->> 'national_id'),
      'unpaid'
    );
  end if;

  return new;
end;
$$;

create or replace function public.review_course_enrollment(
  p_enrollment_id uuid,
  p_status text,
  p_reviewer_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_rows integer;
begin
  if not public.is_staff() then
    raise exception 'Only authorised academy staff can review applications.'
      using errcode = '42501';
  end if;

  if p_status is null or p_status not in ('approved', 'rejected') then
    raise exception 'Review status must be approved or rejected.'
      using errcode = '22023';
  end if;

  update public.course_enrollments
  set status = p_status,
      reviewer_note = nullif(left(trim(coalesce(p_reviewer_note, '')), 500), ''),
      reviewed_by = (select auth.uid()),
      reviewed_at = now()
  where id = p_enrollment_id
    and status in ('unpaid', 'pending');

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then
    raise exception 'The application was not found or is no longer pending.'
      using errcode = 'P0002';
  end if;
end;
$$;

drop function if exists public.update_own_course_application(uuid, text, text, text);
create or replace function public.update_own_course_application(
  p_enrollment_id uuid,
  p_course_code text,
  p_branch text,
  p_student_id text,
  p_teacher_name text,
  p_national_id text,
  p_whatsapp text,
  p_payment_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  affected_rows integer;
begin
  if current_user_id is null then
    raise exception 'Sign in before updating an application.'
      using errcode = '42501';
  end if;
  if public.is_staff() then
    raise exception 'Staff accounts cannot submit student applications.'
      using errcode = '42501';
  end if;
  if p_course_code is null or p_course_code not in ('level-01', 'level-02')
      or length(trim(coalesce(p_branch, ''))) not between 1 and 80
      or (p_course_code = 'level-02'
        and length(trim(coalesce(p_student_id, ''))) not between 1 and 80)
      or length(trim(coalesce(p_national_id, ''))) not between 1 and 20
      or length(trim(coalesce(p_whatsapp, ''))) not between 8 and 32 then
    raise exception 'Enter a valid course, branch, National ID / Passport number, and WhatsApp number. Level 02 also requires the Level 01 registration number.'
      using errcode = '22023';
  end if;
  if p_course_code = 'level-01'
      and nullif(trim(coalesce(p_teacher_name, '')), '') is not null then
    raise exception 'Teacher details are not used for Level 01.'
      using errcode = '22023';
  end if;
  if p_course_code = 'level-02'
      and length(trim(coalesce(p_teacher_name, ''))) not between 1 and 120 then
    raise exception 'Level 02 requires the Level 01 registration number, teacher name, branch, and national ID.'
      using errcode = '42501';
  end if;
  if p_payment_path is null
      or split_part(p_payment_path, '/', 1) <> current_user_id::text
      or not exists (
        select 1
        from storage.objects
        where bucket_id = 'payment-slips'
          and name = p_payment_path
      ) then
    raise exception 'Upload a valid payment proof from your own account.'
      using errcode = '22023';
  end if;

  update public.course_enrollments
  set branch = trim(p_branch),
      student_id = nullif(trim(coalesce(p_student_id, '')), ''),
      teacher_name = nullif(trim(coalesce(p_teacher_name, '')), ''),
      national_id = nullif(trim(coalesce(p_national_id, '')), ''),
      whatsapp = trim(p_whatsapp),
      payment_path = p_payment_path,
      status = 'pending',
      reviewer_note = null,
      reviewed_by = null,
      reviewed_at = null,
      payment_bucket = 'payment-slips'
  where id = p_enrollment_id
    and user_id = current_user_id
    and course_code = p_course_code
    and status in ('pending', 'rejected');

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then
    raise exception 'Only your pending or rejected application can be updated.'
      using errcode = '42501';
  end if;
end;
$$;

drop trigger if exists qc_create_student_profile on auth.users;
create trigger qc_create_student_profile
  after insert on auth.users
  for each row execute function public.create_student_profile();

alter table public.profiles enable row level security;
alter table public.course_enrollments enable row level security;
alter table public.course_monthly_payments enable row level security;
alter table public.account_deletion_requests enable row level security;
alter table public.course_materials enable row level security;

drop policy if exists "Students and staff read profiles" on public.profiles;
create policy "Students and staff read profiles"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists "Staff update profiles" on public.profiles;
drop policy if exists "Admins update profiles" on public.profiles;
create policy "Admins update profiles"
  on public.profiles for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Students update their own profile" on public.profiles;
create policy "Students update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()) and role = 'student')
  with check (id = (select auth.uid()) and role = 'student');

drop policy if exists "Students and staff read enrollment applications" on public.course_enrollments;
create policy "Students and staff read enrollment applications"
  on public.course_enrollments for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists "Students submit pending level two applications" on public.course_enrollments;
drop policy if exists "Students submit course applications" on public.course_enrollments;
create policy "Students submit course applications"
  on public.course_enrollments for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and not (select public.is_staff())
    and course_code in ('level-01', 'level-02')
    and status = 'pending'
    and payment_bucket = 'payment-slips'
    and length(trim(branch)) between 1 and 80
    and length(trim(whatsapp)) between 8 and 32
    and length(trim(coalesce(national_id, ''))) between 1 and 20
    and split_part(payment_path, '/', 1) = (select auth.uid())::text
    and (
      (
        course_code = 'level-01'
        and teacher_name is null
        and (student_id is null or length(trim(student_id)) between 1 and 80)
      )
      or (
        course_code = 'level-02'
        and length(trim(coalesce(student_id, ''))) between 1 and 80
        and length(trim(coalesce(teacher_name, ''))) between 1 and 120
      )
    )
    and exists (
      select 1
      from storage.objects
      where bucket_id = 'payment-slips'
        and name = payment_path
    )
  );

drop policy if exists "Students and staff read monthly payments" on public.course_monthly_payments;
create policy "Students and staff read monthly payments"
  on public.course_monthly_payments for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists "Students and staff read account deletion requests" on public.account_deletion_requests;
create policy "Students and staff read account deletion requests"
  on public.account_deletion_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));

-- Enrollment edits and reviews are handled only by the two ownership/role-checked RPCs.
drop policy if exists "Staff review applications" on public.course_enrollments;

drop policy if exists "Approved students and staff read course materials" on public.course_materials;
create policy "Approved students and staff read course materials"
  on public.course_materials for select to authenticated
  using (
    (select public.is_staff())
    or (
      kind in ('live_class', 'recording')
      and exists (
        select 1
        from public.course_enrollments enrollment
        where enrollment.user_id = (select auth.uid())
          and enrollment.course_code = course_materials.course_code
          and enrollment.status = 'approved'
      )
    )
  );

drop policy if exists "Staff publish course materials" on public.course_materials;
create policy "Staff publish course materials"
  on public.course_materials for insert to authenticated
  with check (
    (select public.is_staff())
    and created_by = (select auth.uid())
    and (
      (kind = 'live_class' and month_key is null and notes_path is null)
      or (
        kind = 'recording'
        and month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
        and notes_path is not null
        and split_part(notes_path, '/', 1) = (select auth.uid())::text
        and exists (
          select 1
          from storage.objects
          where bucket_id = 'course-notes'
            and name = notes_path
          )
      )
    )
  );

drop policy if exists "Staff update course materials" on public.course_materials;
create policy "Staff update course materials"
  on public.course_materials for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

drop policy if exists "Staff remove course materials" on public.course_materials;
create policy "Staff remove course materials"
  on public.course_materials for delete to authenticated
  using ((select public.is_staff()));

revoke all on public.profiles from anon, authenticated;
revoke all on public.course_enrollments from anon, authenticated;
revoke all on public.course_monthly_payments from anon, authenticated;
revoke all on public.account_deletion_requests from anon, authenticated;
revoke all on public.course_materials from anon, authenticated;
revoke update (role) on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant select on public.course_enrollments to authenticated;
grant insert (user_id, course_code, branch, whatsapp, student_id, teacher_name, national_id, payment_bucket, payment_path, status)
  on public.course_enrollments to authenticated;
grant select on public.course_monthly_payments to authenticated;
grant select on public.account_deletion_requests to authenticated;
grant select, insert, update, delete on public.course_materials to authenticated;
revoke all on function public.is_staff() from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.promote_user_to_staff(uuid) from public, anon;
revoke all on function public.can_access_course(text) from public, anon;
revoke all on function public.can_access_course_asset(text) from public, anon;
revoke all on function public.mark_level_one_complete(uuid) from public, anon;
revoke all on function public.assign_level_one_registration_number(uuid, text) from public, anon;
revoke all on function public.review_course_enrollment(uuid, text, text) from public, anon;
revoke all on function public.submit_course_month_payment(uuid, text, text) from public, anon;
revoke all on function public.review_course_month_payment(uuid, text, text) from public, anon;
revoke all on function public.submit_own_account_deletion_request() from public, anon;
revoke all on function public.review_account_deletion_request(uuid, text, text) from public, anon;
revoke all on function public.update_own_course_application(uuid, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.create_student_profile() from public, anon, authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.promote_user_to_staff(uuid) to authenticated;
grant execute on function public.can_access_course(text) to authenticated;
grant execute on function public.can_access_course_asset(text) to authenticated;
grant execute on function public.mark_level_one_complete(uuid) to authenticated;
grant execute on function public.assign_level_one_registration_number(uuid, text) to authenticated;
grant execute on function public.review_course_enrollment(uuid, text, text) to authenticated;
grant execute on function public.submit_course_month_payment(uuid, text, text) to authenticated;
grant execute on function public.review_course_month_payment(uuid, text, text) to authenticated;
grant execute on function public.submit_own_account_deletion_request() to authenticated;
grant execute on function public.review_account_deletion_request(uuid, text, text) to authenticated;
grant execute on function public.update_own_course_application(uuid, text, text, text, text, text, text, text) to authenticated;

grant execute on function public.create_student_profile() to supabase_auth_admin;
