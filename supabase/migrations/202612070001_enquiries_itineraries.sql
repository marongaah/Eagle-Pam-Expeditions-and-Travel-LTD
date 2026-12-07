-- Enquiry and proposal workspace foundation. Run after supabase/schema.sql.
-- All customer records are accessed through authenticated Vercel API functions.

create table if not exists public.customer_enquiries (
    id uuid primary key default gen_random_uuid(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    created_by text not null,
    updated_by text not null,
    source text not null default 'other'
        check (source in ('website', 'email', 'whatsapp', 'phone', 'other')),
    source_external_id text,
    dedupe_key text not null,
    name text not null default '',
    email text not null default '',
    phone text not null default '',
    country text not null default '',
    destination text not null default '',
    travel_start_date date,
    travel_end_date date,
    dates_flexible boolean not null default false,
    adults integer check (adults between 0 and 100),
    children integer check (children between 0 and 100),
    budget_amount numeric(14, 2) check (budget_amount is null or budget_amount between 0 and 100000000),
    budget_currency text check (budget_currency is null or budget_currency in ('USD', 'KES', 'EUR', 'GBP')),
    accommodation_preference text not null default '',
    special_requests text not null default '',
    safari_interests text[] not null default '{}',
    original_message text not null default '',
    status text not null default 'new'
        check (status in ('new', 'reviewing', 'ready', 'closed')),
    constraint customer_enquiries_date_order check (
        travel_start_date is null or travel_end_date is null or travel_end_date >= travel_start_date
    )
);

create unique index if not exists customer_enquiries_dedupe_key_uidx
    on public.customer_enquiries (dedupe_key);
create unique index if not exists customer_enquiries_source_external_id_uidx
    on public.customer_enquiries (source, source_external_id)
    where source_external_id is not null;
create index if not exists customer_enquiries_created_at_idx
    on public.customer_enquiries (created_at desc);
create index if not exists customer_enquiries_status_idx
    on public.customer_enquiries (status, created_at desc);
create index if not exists customer_enquiries_email_idx
    on public.customer_enquiries (lower(email))
    where email <> '';

create table if not exists public.safari_packages (
    id uuid primary key default gen_random_uuid(),
    slug text not null unique,
    name text not null,
    destination text not null default '',
    duration_days integer check (duration_days is null or duration_days between 1 and 60),
    currency text check (currency is null or currency in ('USD', 'KES', 'EUR', 'GBP')),
    price_from numeric(14, 2) check (price_from is null or price_from >= 0),
    accommodation_options jsonb not null default '[]'::jsonb,
    activities jsonb not null default '[]'::jsonb,
    inclusions jsonb not null default '[]'::jsonb,
    exclusions jsonb not null default '[]'::jsonb,
    images jsonb not null default '[]'::jsonb,
    transport_details text not null default '',
    source_path text not null,
    source_checked_at timestamptz,
    needs_staff_review boolean not null default true,
    active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists safari_packages_destination_idx
    on public.safari_packages (destination, active);

create table if not exists public.safari_itineraries (
    id uuid primary key default gen_random_uuid(),
    enquiry_id uuid not null references public.customer_enquiries(id) on delete restrict,
    status text not null default 'draft'
        check (status in ('draft', 'preparing', 'approved', 'sent', 'accepted', 'declined')),
    current_version integer not null default 1 check (current_version > 0),
    created_by text not null,
    updated_by text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists safari_itineraries_status_idx
    on public.safari_itineraries (status, updated_at desc);
create index if not exists safari_itineraries_enquiry_idx
    on public.safari_itineraries (enquiry_id, updated_at desc);

create table if not exists public.safari_itinerary_versions (
    id uuid primary key default gen_random_uuid(),
    itinerary_id uuid not null references public.safari_itineraries(id) on delete cascade,
    version integer not null check (version > 0),
    content jsonb not null default '{}'::jsonb,
    created_by text not null,
    created_at timestamptz not null default now(),
    unique (itinerary_id, version)
);

create table if not exists public.safari_proposals (
    id uuid primary key default gen_random_uuid(),
    enquiry_id uuid not null references public.customer_enquiries(id) on delete restrict,
    itinerary_id uuid references public.safari_itineraries(id) on delete set null,
    itinerary_version integer not null default 1 check (itinerary_version > 0),
    status text not null default 'draft'
        check (status in ('draft', 'sent', 'accepted', 'declined')),
    total_price numeric(14, 2) check (total_price is null or total_price >= 0),
    currency text check (currency is null or currency in ('USD', 'KES', 'EUR', 'GBP')),
    sent_at timestamptz,
    sent_by text,
    customer_response_at timestamptz,
    private_pdf_path text,
    created_by text not null,
    updated_by text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
alter table public.safari_proposals add column if not exists itinerary_version integer not null default 1;
create unique index if not exists safari_proposals_itinerary_version_uidx
    on public.safari_proposals (itinerary_id, itinerary_version)
    where itinerary_id is not null;
create index if not exists safari_proposals_status_idx
    on public.safari_proposals (status, updated_at desc);
create index if not exists safari_proposals_enquiry_idx
    on public.safari_proposals (enquiry_id, updated_at desc);



-- Seed the review queue from the current public safari cards. Prices and detail fields
-- remain unapproved until staff checks the source package page.
insert into public.safari_packages (
    slug, name, destination, duration_days, currency, price_from,
    accommodation_options, activities, inclusions, exclusions, images,
    transport_details, source_path, needs_staff_review, active
) values
('3-days-mara', '3 Days Masai Mara Safari', 'Kenya · Masai Mara', 3, 'USD', 850, '[]'::jsonb, '["Big Five game drives","Expert guides","2–6 people"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/migration 1.jpg"]'::jsonb, '', '/Packages-HTML/3-days-mara.html', true, true),
('7-days-kenya-wildlife-safari', '7 Days Kenya Wildlife Safari', 'Masai Mara · Lake Nakuru · Amboseli', 7, 'USD', 2285, '[]'::jsonb, '["Three parks, one journey","Full safari circuit","2–60 people"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/lion surrounded .jpg"]'::jsonb, '', '/Packages-HTML/7-days-kenya-wildlife-safari.html', true, true),
('5-days-kenya-budget-safari', '5 Days Kenya Budget 4X4 Jeep Camping Safari', 'Masai Mara · Lake Nakuru · Lake Naivasha', 5, 'USD', 1370, '[]'::jsonb, '["4x4 Land Cruiser","Camping safari","2–60 people"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/amboseli1.jpg"]'::jsonb, '', '/Packages-HTML/5-days-kenya-budget-safari.html', true, true),
('4-days-kenya-budget-4x4-safari', '4 Days Kenya Budget 4x4 Safari', 'Masai Mara · Lake Nakuru', 4, 'USD', 1300, '[]'::jsonb, '["Game drives in the Mara","Rhino tracking at Lake Nakuru","4x4 Land Cruiser"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/potraite1.jpg"]'::jsonb, '', '/Packages-HTML/4-days-kenya-budget-4x4-safari.html', true, true),
('8-days-kenya-luxury-lodge-safari', '8 Days Kenya Luxury Lodge Safari', 'Amboseli · Aberdare · Nakuru · Masai Mara', 8, 'USD', 4850, '[]'::jsonb, '["Luxury safari lodges","Four premier destinations","Private or group options"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/potraitc1.jpg"]'::jsonb, '', '/Packages-HTML/8-days-kenya-luxury-lodge-safari.html', true, true),
('8-day-family', '8-Day Classic Kenya Family 4x4 Safari Experience', 'Lake Nakuru · Lake Naivasha · Masai Mara', 8, 'USD', 4600, '[]'::jsonb, '["Three days in the Masai Mara","Lake Nakuru & Lake Naivasha","Private 4x4 family safari"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/Potraitsafari.jpg"]'::jsonb, '', '/Packages-HTML/8-day-family.html', true, true),
('10-days-essence-of-kenya', 'The Essence of Kenya: 10 Days of Luxury Safari & Adventure', 'Nairobi · Amboseli · Mount Kenya · Nakuru · Naivasha · Masai Mara', 10, 'USD', 5650, '[]'::jsonb, '["Luxury lodges throughout","Six destinations in Kenya","Private or group options"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/PotraitElephants.jpg"]'::jsonb, '', '/Packages-HTML/10-days-essence-of-kenya.html', true, true),
('6-days-kenya-budget-camping-group', '6 Days Kenya Budget 4X4 Camping Group Safari', 'Masai Mara · Lake Nakuru · Amboseli', 6, 'USD', 1950, '[]'::jsonb, '["4x4 Land Cruiser","Camping safari","Group departures"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/potraitg1.jpg"]'::jsonb, '', '/Packages-HTML/6-days-kenya-budget-camping-group.html', true, true),
('7-day-highlights-of-kenya', '7-Day Highlights of Kenya: 4x4 Safari Adventure', 'Nairobi · Shaba · Lake Nakuru · Masai Mara', 7, 'USD', 3780, '[]'::jsonb, '["Premium safari lodges","4x4 Land Cruiser","Private safari"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/PotraitH1.jpg"]'::jsonb, '', '/Packages-HTML/7-day-highlights-of-kenya.html', true, true),
('3-days-amboseli-budget-group-safari', '3 Days Amboseli Safari', 'Amboseli National Park', 3, 'USD', 650, '[]'::jsonb, '["Views of Mount Kilimanjaro","4x4 Land Cruiser","Budget, mid-range & luxury options"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/p2.jpg"]'::jsonb, '', '/Packages-HTML/3-days-amboseli-budget-group-safari.html', true, true),
('3-days-samburu-budget-group-safari', '3 Days Samburu Safari', 'Samburu National Reserve', 3, 'USD', 840, '[]'::jsonb, '["Search for the Samburu Special Five","Stay at Samburu Simba Lodge","Budget, mid-range & luxury options"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/p1.jpg"]'::jsonb, '', '/Packages-HTML/3-days-samburu-budget-group-safari.html', true, true),
('5-days-4x4-migration-safari', '5-Day Kenya 4x4 Migration Safari Adventure: Into the Wild', 'Kenya · Masai Mara', 5, 'USD', 1390, '[]'::jsonb, '["Migration landscapes","Comfortable 4x4 safari vehicle","Small group"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/p4.jpg"]'::jsonb, '', '/Packages-HTML/5-days-4x4-migration-safari.html', true, true),
('9-day-east-africa-safari', '9-Day East Africa Safari: Explore Kenya & Tanzania on a Budget', 'Kenya · Tanzania · Masai Mara · Serengeti · Ngorongoro', 9, 'USD', 4104, '[]'::jsonb, '["Masai Mara & Serengeti","Ngorongoro Crater 4WD excursion","Nairobi wildlife & cultural visits"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/lion surrounded .jpg"]'::jsonb, '', '/Packages-HTML/9-day-east-africa-safari.html', true, true),
('7-day-north', '7-Day Northern Kenya''s Finest Luxury Safari', 'Aberdare · Mount Kenya · Samburu · Meru', 7, 'USD', 4388, '[]'::jsonb, '["Game drives in Samburu & Meru","Aberdare & Mount Kenya scenery","Private, fully guided tour"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/samburu-hero.jpg"]'::jsonb, '', '/Packages-HTML/7-day-north.html', true, true),
('5-day-kenya-jeep-safari', '5 Days Kenya Budget Jeep Safari: Masai Mara, Lake Nakuru & Hell''s Gate', 'Masai Mara · Lake Nakuru · Lake Naivasha', 5, 'USD', 1150, '[]'::jsonb, '["Masai Mara & Lake Nakuru game drives","Lake Naivasha & Hell''s Gate","Small group of 2–7"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/mara1.jpg"]'::jsonb, '', '/Packages-HTML/5-day-kenya-jeep-safari.html', true, true),
('12-days-kenya-tanzania-budget', '12 Days Tanzania & Kenya Great Migration Budget Camping Group Tour', 'Kenya · Tanzania', 12, 'USD', 3250, '[]'::jsonb, '["Masai Mara, Serengeti & Ngorongoro","Budget camps & hotels","Small group of 2–7"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/mara1.jpg"]'::jsonb, '', '/Packages-HTML/12-days-kenya-tanzania-budget.html', true, true),
('14-day-kenya-big-five-safari-beach-eagle-pam', '14-Day Ultimate Kenya Big Five Safari & Beach Adventure', 'Masai Mara · Lake Nakuru · Naivasha · Amboseli · Tsavo West · Diani Beach', 14, 'USD', 4731, '[]'::jsonb, '["Big Five safari across four parks","Four days at Diani Beach","Shared-room reference total incl. park fees"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/beach1.jpg"]'::jsonb, '', '/Packages-HTML/14-day-kenya-big-five-safari-beach-eagle-pam.html', true, true),
('6-days-kenya-big-5-adventure-4x4-safari', 'Kenya''s Big 5 Adventure: 6-Day 4x4 Safari Tour', 'Kenya · Masai Mara · Amboseli', 6, 'USD', 2380, '[]'::jsonb, '["Search for the Big Five","Masai Mara & Amboseli","Small group"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/p5.jpg"]'::jsonb, '', '/Packages-HTML/6-days-kenya-big-5-adventure-4x4-safari.html', true, true),
('7-days-kenya-tz-safari', '7 Days Kenya & Tanzania Safari', 'Kenya · Tanzania Circuit', 7, 'USD', 3550, '[]'::jsonb, '["Serengeti & Ngorongoro Crater","Masai Mara","Cross-border journey"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/lion surrounded .jpg"]'::jsonb, '', '/Packages-HTML/7-days-kenya-tz-safari.html', true, true),
('12-days-kenya-tanzania-circuit', '12 Days Kenya & Tanzania Circuit Group Safari', 'Kenya · Tanzania', 12, 'USD', 4847, '[]'::jsonb, '["Iconic East African parks","4x4 Land Cruiser","Group departures"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/p3.jpg"]'::jsonb, '', '/Packages-HTML/12-days-kenya-tanzania-circuit.html', true, true),
('13-days-kenya-tanzania-4x4-jeep-safari', '13-Day Kenya & Tanzania 4x4 Jeep Safari: From Savannah to Serengeti', 'Masai Mara · Amboseli · Ngorongoro · Serengeti · Tarangire', 13, 'USD', 6180, '[]'::jsonb, '["Five legendary parks","4x4 jeep safari","Two countries"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/p6.jpg"]'::jsonb, '', '/Packages-HTML/13-days-kenya-tanzania-4x4-jeep-safari.html', true, true),
('11-days-kenya-tanzania-classic-mid-range-jeep-safari', '11 Days Kenya & Tanzania Classic Mid-Range Jeep Safari', 'Masai Mara · Lake Nakuru · Amboseli · Serengeti · Ngorongoro', 11, 'USD', 4290, '[]'::jsonb, '["Mid-range stays","4x4 jeep safari","Two countries"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/p7.jpg"]'::jsonb, '', '/Packages-HTML/11-days-kenya-tanzania-classic-mid-range-jeep-safari.html', true, true),
('4-day-mount-kenya-trekking-adventure', 'Sirimon Summit: 4-Day Mount Kenya Trekking Adventure', 'Mount Kenya National Park', 4, 'USD', 1350, '[]'::jsonb, '["Scenic Sirimon Route","Guided trek","Mount Kenya National Park"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/Mt1.jpg"]'::jsonb, '', '/Packages-HTML/4-day-mount-kenya-trekking-adventure.html', true, true),
('5-day-trek-sirimon-chogoria', 'Conquer Mount Kenya: 5-Day Trek via Sirimon–Chogoria Route', 'Mount Kenya', 5, 'USD', 1550, '[]'::jsonb, '["Summit Point Lenana","Up Sirimon, down Chogoria","Guided trek"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/Mt2.jpg"]'::jsonb, '', '/Packages-HTML/5-day-trek-sirimon-chogoria.html', true, true),
('8-day-kenya-luxury-family-safari-beach-eagle-pam', '8-Day Kenya Luxury Family Safari & Beach Holiday', 'Masai Mara · Mombasa · Nairobi', 8, null, null, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '["../assets/images/mara1.jpg","../assets/images/mombasa1.jpg","../assets/images/nairobi2.jpg"]'::jsonb, '', '/Packages-HTML/8-day-kenya-luxury-family-safari-beach-eagle-pam.html', true, true)
on conflict (slug) do nothing;

alter table public.customer_enquiries enable row level security;
alter table public.safari_packages enable row level security;
alter table public.safari_itineraries enable row level security;
alter table public.safari_itinerary_versions enable row level security;
alter table public.safari_proposals enable row level security;

revoke all on public.customer_enquiries from public, anon, authenticated;
revoke all on public.safari_packages from public, anon, authenticated;
revoke all on public.safari_itineraries from public, anon, authenticated;
revoke all on public.safari_itinerary_versions from public, anon, authenticated;
revoke all on public.safari_proposals from public, anon, authenticated;

grant all on public.customer_enquiries to service_role;
grant all on public.safari_packages to service_role;
grant all on public.safari_itineraries to service_role;
grant all on public.safari_itinerary_versions to service_role;
grant all on public.safari_proposals to service_role;

-- Private proposal PDFs are written only by server-side staff APIs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('safari-proposals', 'safari-proposals', false, 10485760, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['application/pdf'];
