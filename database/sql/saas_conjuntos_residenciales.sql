-- =====================================================================
--  SaaS DE ADMINISTRACIÓN DE CONJUNTOS RESIDENCIALES (PROPIEDAD HORIZONTAL)
--  Base de datos PostgreSQL 15+ (probada en 16)
--
--  Niveles multi-tenant:
--    Nivel 1  Plataforma SaaS   -> plans, subscriptions, saas_invoices...
--    Nivel 2  Empresa administradora (management_companies)
--    Nivel 3  Conjunto residencial (complexes)  <- aislamiento de datos
--
--  Convenciones
--    * PK: id uuid (gen_random_uuid())
--    * Auditoría: created_at, updated_at, created_by, updated_by, deleted_at (soft delete)
--    * Todas las tablas de nivel conjunto llevan complex_id + Row Level Security
--    * Dinero numeric(16,2) | coeficientes numeric(12,9) | moneda ISO-4217 (COP)
--    * Identificadores en inglés snake_case, comentarios en español
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;       -- emails case-insensitive
CREATE EXTENSION IF NOT EXISTS pg_trgm;      -- búsqueda difusa por nombre
CREATE EXTENSION IF NOT EXISTS btree_gist;   -- exclusiones (reservas sin cruce, vigencias)

CREATE SCHEMA IF NOT EXISTS app;
COMMENT ON SCHEMA app IS 'Funciones auxiliares: contexto de sesión, auditoría, consecutivos, particiones';

-- ---------------------------------------------------------------------
-- Contexto de sesión (la API lo fija por transacción con SET LOCAL):
--   SET LOCAL app.current_user_id    = '<uuid>';
--   SET LOCAL app.current_company_id = '<uuid>';
--   SET LOCAL app.current_complex_id = '<uuid>';
--   SET LOCAL app.client_ip          = '1.2.3.4';
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app.current_company_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.current_company_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app.current_complex_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.current_complex_id', true), '')::uuid $$;

-- Mantiene updated_at (tablas con solo created_at/updated_at)
CREATE OR REPLACE FUNCTION app.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

-- Mantiene created_by / updated_by / updated_at (tablas con auditoría completa)
CREATE OR REPLACE FUNCTION app.set_audit_fields() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := COALESCE(NEW.created_by, app.current_user_id());
    NEW.updated_by := COALESCE(NEW.updated_by, NEW.created_by);
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.updated_at := now();
    NEW.updated_by := COALESCE(app.current_user_id(), NEW.updated_by);
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- TIPOS ENUMERADOS
-- ---------------------------------------------------------------------
-- Generales
CREATE TYPE id_document_type AS ENUM ('CC','CE','NIT','PA','TI','RC','PEP','PPT','NUIP','OTHER');
CREATE TYPE person_kind AS ENUM ('natural','legal');
CREATE TYPE tenant_status AS ENUM ('onboarding','active','inactive','suspended');
CREATE TYPE priority_level AS ENUM ('low','medium','high','urgent','emergency');
CREATE TYPE approval_status AS ENUM ('pending','approved','rejected','cancelled');
CREATE TYPE attachment_kind AS ENUM ('photo','document','evidence','signature','other');
CREATE TYPE schedule_type AS ENUM ('administration','gatehouse','quiet_hours','moving','visitors','maintenance','other');
CREATE TYPE complex_type AS ENUM ('residential','mixed','commercial');
-- Plataforma / usuarios
CREATE TYPE billing_cycle AS ENUM ('monthly','quarterly','semiannual','annual');
CREATE TYPE subscription_status AS ENUM ('trialing','active','past_due','suspended','canceled','expired');
CREATE TYPE saas_invoice_status AS ENUM ('draft','open','paid','void','uncollectible');
CREATE TYPE user_status AS ENUM ('pending','active','blocked','disabled');
CREATE TYPE role_scope AS ENUM ('platform','company','complex');
CREATE TYPE membership_status AS ENUM ('invited','active','suspended','revoked','expired');
CREATE TYPE token_type AS ENUM ('email_verification','password_reset','phone_verification','invitation','magic_link');
-- Inmuebles y personas
CREATE TYPE building_type AS ENUM ('sector','tower','block','building','house_cluster','commercial_center','parking_building','other');
CREATE TYPE unit_kind AS ENUM ('apartment','house','commercial_space','office','penthouse','studio','other');
CREATE TYPE unit_occupancy_status AS ENUM ('owner_occupied','rented','vacant','for_sale','for_rent','under_renovation','unavailable');
CREATE TYPE resident_type AS ENUM ('owner','tenant','family_member','authorized_occupant','domestic_worker','other');
CREATE TYPE lease_status AS ENUM ('draft','active','expired','terminated','renewed');
CREATE TYPE listing_type AS ENUM ('sale','rent');
CREATE TYPE listing_status AS ENUM ('active','paused','closed_sold','closed_rented','cancelled');
CREATE TYPE room_type AS ENUM ('bedroom','bathroom','living_room','kitchen','balcony','study','storage','laundry','terrace','other');
CREATE TYPE authorization_type AS ENUM ('permanent','temporary','recurring');
CREATE TYPE pet_species AS ENUM ('dog','cat','bird','fish','rodent','reptile','other');
-- Vehículos y accesos
CREATE TYPE vehicle_type AS ENUM ('car','motorcycle','bicycle','truck','van','electric_scooter','other');
CREATE TYPE parking_kind AS ENUM ('resident','visitor','disabled','motorcycle','bicycle','loading','commercial','other');
CREATE TYPE parking_ownership AS ENUM ('private_property','common_assigned','common_visitor','rented','other');
CREATE TYPE access_point_type AS ENUM ('main_gate','pedestrian','vehicular','service','tower_lobby','garage','other');
CREATE TYPE visit_type AS ENUM ('guest','delivery','service_provider','moving','contractor','external_worker','taxi_rideshare','official','other');
CREATE TYPE visit_status AS ENUM ('preauthorized','expected','checked_in','checked_out','denied','expired','cancelled','no_show');
CREATE TYPE authorization_method AS ENUM ('preauthorized','phone_call','app','intercom','in_person','qr','manual');
CREATE TYPE access_direction AS ENUM ('in','out');
CREATE TYPE access_method AS ENUM ('qr','rfid','biometric','facial','plate_recognition','manual','remote','pin');
CREATE TYPE access_subject AS ENUM ('resident','visitor','employee','provider','vehicle','other');
CREATE TYPE access_result AS ENUM ('granted','denied');
CREATE TYPE alert_type AS ENUM ('unauthorized_visitor','blacklisted_visitor','expired_authorization','unregistered_vehicle','forced_entry','panic_button','tailgating','other');
CREATE TYPE alert_severity AS ENUM ('info','low','medium','high','critical');
CREATE TYPE alert_status AS ENUM ('open','acknowledged','resolved','dismissed');
CREATE TYPE moving_status AS ENUM ('requested','approved','rejected','in_progress','completed','cancelled');
CREATE TYPE permit_status AS ENUM ('pending','approved','rejected','active','expired','revoked','completed');
-- Zonas comunes
CREATE TYPE common_area_type AS ENUM ('pool','social_hall','event_hall','gym','sports_court','bbq','terrace','visitor_parking','playground','coworking','sauna_spa','laundry','pet_area','other');
CREATE TYPE common_area_status AS ENUM ('available','maintenance','closed','inactive');
CREATE TYPE reservation_status AS ENUM ('pending','approved','rejected','cancelled','in_use','completed','no_show');
CREATE TYPE deposit_status AS ENUM ('not_required','pending','paid','refunded','partially_refunded','retained');
CREATE TYPE damage_status AS ENUM ('reported','assessed','charged','waived','resolved');
-- Finanzas
CREATE TYPE period_status AS ENUM ('open','closed','locked');
CREATE TYPE fee_concept_type AS ENUM ('ordinary_admin','extraordinary','parking','common_area','reservation','fine','late_interest','payment_agreement','utilities','damage','moving_fee','discount','adjustment','other');
CREATE TYPE calculation_method AS ENUM ('fixed','by_coefficient','by_area','by_unit_kind','manual');
CREATE TYPE invoice_type AS ENUM ('administration','extraordinary','service','fine','interest','agreement','credit_note','other');
CREATE TYPE invoice_status AS ENUM ('draft','issued','partially_paid','paid','overdue','void','written_off','in_agreement');
CREATE TYPE payment_method AS ENUM ('cash','bank_transfer','bank_deposit','check','debit_card','credit_card','pse','nequi','daviplata','online_gateway','credit_balance','other');
CREATE TYPE payment_status AS ENUM ('pending','confirmed','rejected','reversed');
CREATE TYPE allocation_type AS ENUM ('principal','interest','other');
CREATE TYPE gateway_provider AS ENUM ('wompi','payu','epayco','mercadopago','placetopay','stripe','other');
CREATE TYPE gateway_tx_status AS ENUM ('created','pending','approved','declined','error','voided','expired');
CREATE TYPE agreement_status AS ENUM ('draft','active','completed','defaulted','cancelled');
CREATE TYPE installment_status AS ENUM ('pending','partial','paid','overdue','cancelled');
CREATE TYPE certificate_status AS ENUM ('valid','expired','revoked');
CREATE TYPE bank_account_type AS ENUM ('savings','checking','cash','other');
CREATE TYPE budget_status AS ENUM ('draft','submitted','approved','executing','closed','rejected');
CREATE TYPE budget_line_type AS ENUM ('income','expense');
CREATE TYPE expense_status AS ENUM ('draft','approved','partially_paid','paid','void');
CREATE TYPE journal_status AS ENUM ('draft','posted','void');
CREATE TYPE accounting_account_type AS ENUM ('asset','liability','equity','income','expense','cost','memo');
-- Proveedores y contratos
CREATE TYPE provider_type AS ENUM ('electrician','plumber','gardener','cleaning_company','security_company','elevator_technician','general_contractor','accountant','lawyer','insurer','utility_company','supplier','technology','other');
CREATE TYPE provider_status AS ENUM ('pending_approval','active','inactive','blocked');
CREATE TYPE contract_type AS ENUM ('maintenance','security','cleaning','gardening','elevators','insurance','administration','legal','accounting','construction','supply','technology','other');
CREATE TYPE contract_status AS ENUM ('draft','active','expired','terminated','renewed','cancelled');
CREATE TYPE policy_type AS ENUM ('common_areas','civil_liability','fire','all_risk','fidelity','contractor_guarantee','other');
CREATE TYPE policy_status AS ENUM ('active','expired','cancelled');
CREATE TYPE interval_unit AS ENUM ('day','week','month','year');
-- Recursos humanos
CREATE TYPE employment_status AS ENUM ('active','on_vacation','on_leave','suspended','terminated');
CREATE TYPE employment_origin AS ENUM ('direct','outsourced');
CREATE TYPE position_category AS ENUM ('security','cleaning','gardening','technical','administrative','maintenance','concierge','pool','other');
CREATE TYPE labor_contract_type AS ENUM ('indefinite','fixed_term','work_or_labor','service_provision','apprenticeship','daily_wage');
CREATE TYPE salary_type AS ENUM ('ordinary','integral');
CREATE TYPE shift_status AS ENUM ('scheduled','worked','absent','swapped','cancelled');
CREATE TYPE attendance_source AS ENUM ('manual','biometric','app','rfid','gatehouse');
CREATE TYPE attendance_status AS ENUM ('present','late','absent','justified_absence','rest_day','holiday');
CREATE TYPE novelty_type AS ENUM ('late_arrival','absence','permission','memorandum','disciplinary','commendation','work_accident','equipment_incident','other');
CREATE TYPE leave_type AS ENUM ('vacation','sick_leave','maternity','paternity','bereavement','unpaid_leave','paid_permission','work_accident','other');
CREATE TYPE overtime_type AS ENUM ('day_overtime','night_overtime','sunday_holiday_day','sunday_holiday_night','sunday_holiday_overtime_day','sunday_holiday_overtime_night','night_surcharge');
CREATE TYPE payroll_period_type AS ENUM ('monthly','biweekly','weekly');
CREATE TYPE payroll_status AS ENUM ('draft','calculated','approved','paid','void');
CREATE TYPE payroll_item_type AS ENUM ('earning','deduction','employer_contribution','provision');
CREATE TYPE employee_event_type AS ENUM ('hire','promotion','transfer','salary_change','contract_change','termination','rehire','other');
CREATE TYPE task_status AS ENUM ('pending','in_progress','completed','cancelled','overdue');
-- Mantenimiento
CREATE TYPE work_order_type AS ENUM ('corrective','preventive','predictive','improvement','inspection','emergency');
CREATE TYPE work_order_status AS ENUM ('draft','scheduled','assigned','in_progress','on_hold','completed','verified','cancelled');
CREATE TYPE maintenance_request_status AS ENUM ('open','reviewed','approved','converted','rejected','cancelled','closed');
CREATE TYPE asset_status AS ENUM ('operational','under_maintenance','out_of_service','decommissioned');
CREATE TYPE cost_type AS ENUM ('labor','material','service','transport','other');
-- PQRS y encuestas
CREATE TYPE pqrs_type AS ENUM ('petition','complaint','claim','suggestion','damage_report','coexistence_report','administrative_request','document_request','compliment','other');
CREATE TYPE pqrs_status AS ENUM ('new','in_review','in_progress','waiting_requester','resolved','closed','rejected','reopened','escalated');
CREATE TYPE request_channel AS ENUM ('app','web','email','phone','in_person','whatsapp','other');
CREATE TYPE survey_type AS ENUM ('pqrs_satisfaction','general','assembly','service_quality');
CREATE TYPE survey_status AS ENUM ('draft','active','closed');
CREATE TYPE question_type AS ENUM ('rating','text','single_choice','multiple_choice','yes_no','number');
-- Convivencia y sanciones
CREATE TYPE incident_type AS ENUM ('noise','pets','parking','property_damage','security','misconduct','violence','theft','fire_flood','other');
CREATE TYPE incident_status AS ENUM ('reported','under_review','in_process','resolved','escalated','archived');
CREATE TYPE party_role AS ENUM ('reporter','offender','victim','witness','other');
CREATE TYPE sanction_type AS ENUM ('warning','fine','common_area_restriction','publication','compensation','other');
CREATE TYPE sanction_status AS ENUM ('opened','notified','defense_period','evidence','hearing_scheduled','decision_pending','sanctioned','dismissed','appealed','closed');
CREATE TYPE sanction_event_type AS ENUM ('notification','defense_submitted','evidence','hearing','decision','appeal','payment','closure','other');
CREATE TYPE deciding_body AS ENUM ('council','assembly','coexistence_committee','administrator');
-- Asambleas
CREATE TYPE governing_position AS ENUM ('administrator','council_president','council_vice_president','council_secretary','council_member','alternate_member','fiscal_auditor','coexistence_committee_member','assembly_president','other');
CREATE TYPE assembly_type AS ENUM ('ordinary','extraordinary','non_face_to_face','second_call','council_meeting','committee_meeting');
CREATE TYPE assembly_modality AS ENUM ('in_person','virtual','hybrid');
CREATE TYPE assembly_status AS ENUM ('draft','convened','in_progress','completed','cancelled','postponed');
CREATE TYPE attendance_type AS ENUM ('owner','proxy','legal_representative');
CREATE TYPE proxy_status AS ENUM ('pending','validated','rejected','revoked');
CREATE TYPE voting_type AS ENUM ('simple_majority','qualified_70','unanimity','coefficient_majority','election','informative');
CREATE TYPE voting_basis AS ENUM ('coefficient','unit','person');
CREATE TYPE voting_status AS ENUM ('draft','open','closed','cancelled');
CREATE TYPE voting_result AS ENUM ('pending','approved','rejected','tie','no_quorum');
CREATE TYPE decision_status AS ENUM ('pending','in_progress','completed','cancelled','overdue');
-- Comunicaciones
CREATE TYPE announcement_type AS ENUM ('general','emergency','maintenance','payment_reminder','meeting','event','regulation','security','other');
CREATE TYPE announcement_status AS ENUM ('draft','scheduled','published','archived');
CREATE TYPE audience_type AS ENUM ('all','building','floor','unit','role','custom');
CREATE TYPE notification_channel AS ENUM ('in_app','email','whatsapp','push','sms');
CREATE TYPE notification_type AS ENUM ('announcement','emergency','maintenance','payment_reminder','reservation','visitor','package','pqrs','expiration','assembly','system','other');
CREATE TYPE notification_status AS ENUM ('pending','queued','sent','delivered','read','failed','cancelled');
CREATE TYPE device_platform AS ENUM ('ios','android','web');
-- Documentos, correspondencia, reportes, mapa
CREATE TYPE document_type AS ENUM ('regulation','assembly_minutes','council_minutes','contract','insurance_policy','certificate','invoice','receipt','employee_document','owner_document','coexistence_manual','provider_document','legal','financial','plan_drawing','other');
CREATE TYPE document_visibility AS ENUM ('all_residents','owners_only','council','admin_only','restricted');
CREATE TYPE document_status AS ENUM ('active','expired','archived','superseded');
CREATE TYPE package_type AS ENUM ('package','envelope','document','food_delivery','large_item','perishable','other');
CREATE TYPE package_status AS ENUM ('received','notified','delivered','returned','unclaimed','lost');
CREATE TYPE export_format AS ENUM ('xlsx','pdf','csv');
CREATE TYPE export_status AS ENUM ('queued','processing','completed','failed');
CREATE TYPE map_element_type AS ENUM ('boundary','building','floor_plan','unit','parking_space','common_area','access_point','asset','road','green_area','label','other');
CREATE TYPE map_geometry_type AS ENUM ('polygon','rect','circle','polyline','point');


-- =====================================================================
-- 1. USUARIOS (cuentas de acceso, globales)
-- =====================================================================
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL,
  password_hash text,
  first_name varchar(100) NOT NULL,
  last_name varchar(100),
  phone varchar(30),
  avatar_url text,
  locale varchar(10) NOT NULL DEFAULT 'es-CO',
  timezone varchar(50) NOT NULL DEFAULT 'America/Bogota',
  status user_status NOT NULL DEFAULT 'pending',
  is_platform_admin boolean NOT NULL DEFAULT false,         -- Superadministrador SaaS
  email_verified_at timestamptz,
  phone_verified_at timestamptz,
  last_login_at timestamptz,
  last_login_ip inet,
  failed_login_attempts int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  password_changed_at timestamptz,
  must_change_password boolean NOT NULL DEFAULT false,
  mfa_enabled boolean NOT NULL DEFAULT false,
  mfa_secret text,                                          -- cifrar a nivel de aplicación
  accepted_terms_at timestamptz,
  accepted_terms_version varchar(20),
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_users_email ON users (email) WHERE deleted_at IS NULL;
COMMENT ON TABLE users IS 'Cuentas de acceso. La relación con conjuntos/roles está en memberships.';

CREATE TABLE user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash text NOT NULL UNIQUE,
  ip_address inet,
  user_agent text,
  device_name varchar(120),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_type token_type NOT NULL,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_user_tokens_lookup ON user_tokens (token_type, token_hash);

-- =====================================================================
-- 2. GEOGRAFÍA
-- =====================================================================
CREATE TABLE countries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iso2 char(2) NOT NULL UNIQUE,
  iso3 char(3) NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  phone_code varchar(8),
  currency_code char(3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_id uuid NOT NULL REFERENCES countries(id),
  code varchar(10) NOT NULL,                                -- código DANE
  name varchar(120) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (country_id, code)
);

CREATE TABLE cities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES departments(id),
  code varchar(10) NOT NULL,                                -- código DANE (5 dígitos)
  name varchar(120) NOT NULL,
  latitude numeric(9,6),
  longitude numeric(9,6),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (department_id, code)
);

CREATE TABLE holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_id uuid NOT NULL REFERENCES countries(id),
  holiday_date date NOT NULL,
  name varchar(120) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (country_id, holiday_date)
);
COMMENT ON TABLE holidays IS 'Festivos: recargos de nómina, reservas, calendario.';

CREATE TABLE usury_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  annual_effective_rate numeric(8,4) NOT NULL,              -- tasa de usura certificada (% E.A.)
  rate_type varchar(40) NOT NULL DEFAULT 'consumer_ordinary',
  resolution varchar(100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (valid_to >= valid_from),
  UNIQUE (rate_type, valid_from)
);
COMMENT ON TABLE usury_rates IS 'Tasa de usura (Superfinanciera) = tope de intereses de mora en cuotas de administración.';

-- =====================================================================
-- 3. NIVEL 1 - PLATAFORMA SAAS: planes, funcionalidades, suscripciones
-- =====================================================================
CREATE TABLE plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  description text,
  price_monthly numeric(14,2) NOT NULL DEFAULT 0,
  price_annual numeric(14,2),
  currency char(3) NOT NULL DEFAULT 'COP',
  max_complexes int,                                        -- NULL = ilimitado
  max_units int,
  max_users int,
  max_storage_mb int,
  trial_days smallint NOT NULL DEFAULT 14,
  is_public boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE features (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feature_key varchar(80) NOT NULL UNIQUE,
  name varchar(120) NOT NULL,
  module varchar(50),
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE plan_features (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  feature_id uuid NOT NULL REFERENCES features(id) ON DELETE CASCADE,
  is_enabled boolean NOT NULL DEFAULT true,
  limit_value int,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_id, feature_id)
);

-- Nivel 2: empresa administradora (el "cliente" del SaaS)
CREATE TABLE management_companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug varchar(60) NOT NULL,
  legal_name varchar(200) NOT NULL,
  trade_name varchar(200),
  tax_id_type id_document_type NOT NULL DEFAULT 'NIT',
  tax_id varchar(30) NOT NULL,
  tax_id_dv char(1),
  email citext,
  phone varchar(30),
  address text,
  city_id uuid REFERENCES cities(id),
  website varchar(200),
  logo_url text,
  legal_representative_name varchar(200),
  legal_representative_document varchar(30),
  timezone varchar(50) NOT NULL DEFAULT 'America/Bogota',
  locale varchar(10) NOT NULL DEFAULT 'es-CO',
  currency char(3) NOT NULL DEFAULT 'COP',
  status tenant_status NOT NULL DEFAULT 'onboarding',
  onboarding_completed_at timestamptz,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_companies_slug ON management_companies (slug) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX ux_companies_tax_id ON management_companies (tax_id) WHERE deleted_at IS NULL;

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES management_companies(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES plans(id),
  status subscription_status NOT NULL DEFAULT 'trialing',
  billing_cycle billing_cycle NOT NULL DEFAULT 'monthly',
  started_at date NOT NULL DEFAULT current_date,
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  canceled_at timestamptz,
  cancel_reason text,
  auto_renew boolean NOT NULL DEFAULT true,
  price numeric(14,2) NOT NULL DEFAULT 0,                   -- precio pactado
  discount_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
  currency char(3) NOT NULL DEFAULT 'COP',
  external_customer_id varchar(120),
  external_subscription_id varchar(120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_subscriptions_one_live ON subscriptions (company_id)
  WHERE status IN ('trialing','active','past_due') AND deleted_at IS NULL;

CREATE TABLE saas_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES management_companies(id),
  subscription_id uuid REFERENCES subscriptions(id),
  invoice_number varchar(30) NOT NULL UNIQUE,
  issue_date date NOT NULL DEFAULT current_date,
  due_date date NOT NULL,
  period_start date,
  period_end date,
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  tax_total numeric(14,2) NOT NULL DEFAULT 0,
  total numeric(14,2) NOT NULL DEFAULT 0,
  currency char(3) NOT NULL DEFAULT 'COP',
  status saas_invoice_status NOT NULL DEFAULT 'open',
  paid_at timestamptz,
  pdf_url text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE saas_invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES saas_invoices(id) ON DELETE CASCADE,
  description varchar(255) NOT NULL,
  quantity numeric(10,2) NOT NULL DEFAULT 1,
  unit_price numeric(14,2) NOT NULL,
  total numeric(14,2) GENERATED ALWAYS AS (round(quantity * unit_price, 2)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE saas_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES saas_invoices(id),
  company_id uuid NOT NULL REFERENCES management_companies(id),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_method varchar(40),
  gateway_provider gateway_provider,
  transaction_id varchar(120),
  status payment_status NOT NULL DEFAULT 'pending',
  paid_at timestamptz,
  raw_response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

-- =====================================================================
-- 4. NIVEL 3 - CONJUNTO RESIDENCIAL (unidad de aislamiento de datos)
-- =====================================================================
CREATE TABLE complexes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES management_companies(id) ON DELETE CASCADE,
  slug varchar(60) NOT NULL,                                -- subdominio
  name varchar(200) NOT NULL,
  legal_name varchar(200),                                  -- razón social de la copropiedad
  tax_id_type id_document_type NOT NULL DEFAULT 'NIT',
  tax_id varchar(30),
  tax_id_dv char(1),
  complex_type complex_type NOT NULL DEFAULT 'residential',
  legal_existence_resolution varchar(100),                  -- personería jurídica (acto administrativo)
  legal_existence_date date,
  horizontal_property_deed varchar(100),                    -- escritura del reglamento de P.H.
  horizontal_property_deed_date date,
  notary varchar(100),
  address text,
  city_id uuid REFERENCES cities(id),
  neighborhood varchar(120),
  postal_code varchar(12),
  latitude numeric(9,6),
  longitude numeric(9,6),
  phone varchar(30),
  email citext,
  website varchar(200),
  logo_url text,
  primary_color char(7),
  secondary_color char(7),
  timezone varchar(50) NOT NULL DEFAULT 'America/Bogota',
  locale varchar(10) NOT NULL DEFAULT 'es-CO',
  currency char(3) NOT NULL DEFAULT 'COP',
  total_units int,
  construction_year smallint,
  status tenant_status NOT NULL DEFAULT 'onboarding',
  activated_at timestamptz,
  map_config jsonb NOT NULL DEFAULT '{}'::jsonb,            -- centro, zoom, fondo del mapa interactivo
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_complexes_slug ON complexes (slug) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX ux_complexes_company_tax ON complexes (company_id, tax_id) WHERE tax_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX ix_complexes_company ON complexes (company_id);

CREATE TABLE complex_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  schedule_type schedule_type NOT NULL,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),   -- ISO: 1 = lunes
  open_time time,
  close_time time,
  is_closed boolean NOT NULL DEFAULT false,
  notes varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (complex_id, schedule_type, day_of_week)
);

CREATE TABLE complex_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  policy_key varchar(100) NOT NULL,
  value jsonb NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (complex_id, policy_key)
);
COMMENT ON TABLE complex_policies IS 'Políticas configurables (ej. visitors.require_preauthorization, reservations.block_if_overdue).';

CREATE TABLE number_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  sequence_key varchar(50) NOT NULL,                        -- invoice, receipt, pqrs, work_order...
  prefix varchar(20) NOT NULL DEFAULT '',
  next_value bigint NOT NULL DEFAULT 1,
  padding smallint NOT NULL DEFAULT 6,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (complex_id, sequence_key)
);

CREATE OR REPLACE FUNCTION app.next_number(p_complex_id uuid, p_key text) RETURNS text
LANGUAGE plpgsql AS
$$
DECLARE v number_sequences%ROWTYPE;
BEGIN
  INSERT INTO number_sequences (complex_id, sequence_key) VALUES (p_complex_id, p_key)
  ON CONFLICT (complex_id, sequence_key) DO NOTHING;
  UPDATE number_sequences SET next_value = next_value + 1
   WHERE complex_id = p_complex_id AND sequence_key = p_key
   RETURNING * INTO v;
  RETURN v.prefix || lpad((v.next_value - 1)::text, v.padding, '0');
END $$;
COMMENT ON FUNCTION app.next_number IS 'Consecutivo seguro ante concurrencia: SELECT app.next_number(complex_id, ''invoice'')';

-- =====================================================================
-- 5. ROLES, PERMISOS Y MEMBRESÍAS (RBAC)
-- =====================================================================
CREATE TABLE permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(100) NOT NULL UNIQUE,                        -- modulo.accion (visitors.create)
  module varchar(50) NOT NULL,
  action varchar(40) NOT NULL,
  description varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES management_companies(id) ON DELETE CASCADE,   -- rol personalizado de la empresa
  complex_id uuid REFERENCES complexes(id) ON DELETE CASCADE,              -- rol personalizado del conjunto
  scope role_scope NOT NULL,
  code varchar(60) NOT NULL,
  name varchar(120) NOT NULL,
  description text,
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (NOT (company_id IS NOT NULL AND complex_id IS NOT NULL)),
  CHECK ((is_system AND company_id IS NULL AND complex_id IS NULL)
      OR (NOT is_system AND (company_id IS NOT NULL OR complex_id IS NOT NULL)))
);
CREATE UNIQUE INDEX ux_roles_system ON roles (code) WHERE company_id IS NULL AND complex_id IS NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX ux_roles_company ON roles (company_id, code) WHERE company_id IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX ux_roles_complex ON roles (complex_id, code) WHERE complex_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE role_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (role_id, permission_id)
);

-- Un usuario puede tener varios roles en varios conjuntos/empresas
CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id),
  company_id uuid REFERENCES management_companies(id) ON DELETE CASCADE,
  complex_id uuid REFERENCES complexes(id) ON DELETE CASCADE,
  person_id uuid,                                           -- FK a persons (se agrega más adelante)
  status membership_status NOT NULL DEFAULT 'active',
  is_default boolean NOT NULL DEFAULT false,
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  invited_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (valid_until IS NULL OR valid_until > valid_from)
);
CREATE UNIQUE INDEX ux_memberships_unique ON memberships
  (user_id, role_id, COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
   COALESCE(complex_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE deleted_at IS NULL;

-- Excepciones por usuario (conceder o revocar permisos individuales)
CREATE TABLE membership_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  is_granted boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (membership_id, permission_id)
);

CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES management_companies(id) ON DELETE CASCADE,
  complex_id uuid REFERENCES complexes(id) ON DELETE CASCADE,
  name varchar(100) NOT NULL,
  key_prefix varchar(12) NOT NULL,
  key_hash text NOT NULL,
  scopes text[] NOT NULL DEFAULT '{}',
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (company_id IS NOT NULL OR complex_id IS NOT NULL)
);


-- =====================================================================
-- 6. ARCHIVOS Y GESTIÓN DOCUMENTAL
-- =====================================================================
CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  storage_provider varchar(20) NOT NULL DEFAULT 's3',
  bucket varchar(120),
  storage_key text NOT NULL,
  original_name varchar(255) NOT NULL,
  mime_type varchar(120),
  size_bytes bigint CHECK (size_bytes >= 0),
  checksum_sha256 char(64),
  width int,
  height int,
  is_public boolean NOT NULL DEFAULT false,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
COMMENT ON TABLE files IS 'Metadatos de archivos (el binario vive en S3/GCS/MinIO).';

-- Adjuntos polimórficos: fotografías, evidencias, firmas de cualquier entidad
CREATE TABLE file_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  file_id uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  entity_type varchar(60) NOT NULL,                         -- nombre de tabla: 'work_orders', 'pqrs_requests'...
  entity_id uuid NOT NULL,
  kind attachment_kind NOT NULL DEFAULT 'document',
  caption varchar(255),
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_file_attachments_entity ON file_attachments (entity_type, entity_id);

CREATE TABLE document_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES document_categories(id) ON DELETE SET NULL,
  code varchar(40) NOT NULL,
  name varchar(150) NOT NULL,
  description text,
  retention_years smallint,
  default_visibility document_visibility NOT NULL DEFAULT 'admin_only',
  sort_order smallint NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (complex_id, code)
);

CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  category_id uuid REFERENCES document_categories(id) ON DELETE SET NULL,
  doc_type document_type NOT NULL DEFAULT 'other',
  title varchar(255) NOT NULL,
  description text,
  document_number varchar(60),
  issue_date date,
  expires_at date,
  reminder_days smallint NOT NULL DEFAULT 30,               -- aviso previo al vencimiento
  visibility document_visibility NOT NULL DEFAULT 'admin_only',
  status document_status NOT NULL DEFAULT 'active',
  is_confidential boolean NOT NULL DEFAULT false,
  tags text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_documents_expiry ON documents (complex_id, expires_at) WHERE expires_at IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX ix_documents_tags ON documents USING gin (tags);

-- Control de versiones
CREATE TABLE document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_number int NOT NULL,
  file_id uuid NOT NULL REFERENCES files(id),
  change_notes text,
  is_current boolean NOT NULL DEFAULT true,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (document_id, version_number)
);
CREATE UNIQUE INDEX ux_document_versions_current ON document_versions (document_id) WHERE is_current AND deleted_at IS NULL;

-- Vínculo del documento con cualquier entidad (empleado, propietario, proveedor, contrato...)
CREATE TABLE document_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  entity_type varchar(60) NOT NULL,
  entity_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (document_id, entity_type, entity_id)
);
CREATE INDEX ix_document_links_entity ON document_links (entity_type, entity_id);

CREATE TABLE document_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  role_id uuid REFERENCES roles(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  can_view boolean NOT NULL DEFAULT true,
  can_download boolean NOT NULL DEFAULT false,
  can_edit boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (num_nonnulls(role_id, user_id) = 1)
);

-- =====================================================================
-- 7. PERSONAS (propietarios, residentes, empleados, contactos)
-- =====================================================================
CREATE TABLE persons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,     -- cuenta de acceso, si la tiene
  person_kind person_kind NOT NULL DEFAULT 'natural',
  document_type id_document_type NOT NULL DEFAULT 'CC',
  document_number varchar(30) NOT NULL,
  first_name varchar(100),
  last_name varchar(100),
  legal_name varchar(200),                                  -- persona jurídica
  full_name varchar(260) GENERATED ALWAYS AS (
    COALESCE(NULLIF(legal_name, ''), btrim(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')))
  ) STORED,
  birth_date date,
  nationality varchar(60),
  email citext,
  phone varchar(30),
  mobile varchar(30),
  whatsapp varchar(30),
  photo_url text,
  occupation varchar(120),
  correspondence_address text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK ((person_kind = 'natural' AND first_name IS NOT NULL) OR (person_kind = 'legal' AND legal_name IS NOT NULL))
);
CREATE UNIQUE INDEX ux_persons_document ON persons (complex_id, document_type, document_number) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX ux_persons_user ON persons (complex_id, user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX ix_persons_name_trgm ON persons USING gin (full_name gin_trgm_ops);
CREATE INDEX ix_persons_email ON persons (complex_id, email);

ALTER TABLE memberships ADD CONSTRAINT fk_memberships_person FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE SET NULL;

-- Habeas data (Ley 1581 de 2012): autorización de tratamiento de datos personales
CREATE TABLE data_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  purpose varchar(120) NOT NULL,
  policy_version varchar(20),
  granted boolean NOT NULL DEFAULT true,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  channel varchar(30),
  ip_address inet,
  evidence_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE emergency_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  full_name varchar(200) NOT NULL,
  relationship varchar(60),
  phone varchar(30) NOT NULL,
  alt_phone varchar(30),
  email citext,
  priority smallint NOT NULL DEFAULT 1,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

-- =====================================================================
-- 8. INFRAESTRUCTURA: torres, bloques, pisos, viviendas
-- =====================================================================
CREATE TABLE buildings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES buildings(id) ON DELETE SET NULL,   -- sector -> torre -> bloque
  building_type building_type NOT NULL DEFAULT 'tower',
  code varchar(30) NOT NULL,
  name varchar(150) NOT NULL,
  floors_count smallint,
  basements_count smallint NOT NULL DEFAULT 0,
  has_elevator boolean NOT NULL DEFAULT false,
  elevators_count smallint NOT NULL DEFAULT 0,
  description text,
  sort_order smallint NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_buildings_code ON buildings (complex_id, code) WHERE deleted_at IS NULL;

CREATE TABLE floors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  building_id uuid NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
  level_number smallint NOT NULL,                           -- negativo = sótano
  name varchar(60),
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_floors_level ON floors (building_id, level_number) WHERE deleted_at IS NULL;

CREATE TABLE units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  building_id uuid REFERENCES buildings(id) ON DELETE SET NULL,
  floor_id uuid REFERENCES floors(id) ON DELETE SET NULL,
  code varchar(40) NOT NULL,                                -- 'A-502'
  number varchar(20),
  kind unit_kind NOT NULL DEFAULT 'apartment',
  occupancy_status unit_occupancy_status NOT NULL DEFAULT 'vacant',
  real_estate_registration varchar(50),                     -- matrícula inmobiliaria
  cadastral_number varchar(50),
  built_area_m2 numeric(10,2) CHECK (built_area_m2 >= 0),
  private_area_m2 numeric(10,2) CHECK (private_area_m2 >= 0),
  terrace_area_m2 numeric(10,2),
  bedrooms smallint,
  bathrooms smallint,
  stratum smallint CHECK (stratum BETWEEN 1 AND 6),
  coefficient numeric(12,9) NOT NULL DEFAULT 0 CHECK (coefficient >= 0 AND coefficient <= 100),         -- coeficiente de copropiedad (%)
  expense_coefficient numeric(12,9) CHECK (expense_coefficient IS NULL OR (expense_coefficient >= 0 AND expense_coefficient <= 100)), -- módulo de contribución (%)
  delivery_date date,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_units_code ON units (complex_id, code) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX ux_units_registration ON units (complex_id, real_estate_registration) WHERE real_estate_registration IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX ix_units_building ON units (complex_id, building_id, floor_id);
CREATE INDEX ix_units_status ON units (complex_id, occupancy_status);

CREATE TABLE unit_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  room_type room_type NOT NULL,
  name varchar(100),
  area_m2 numeric(8,2),
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

-- Propietarios (varios por vivienda, con historial)
CREATE TABLE unit_ownerships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons(id),
  ownership_percentage numeric(5,2) NOT NULL DEFAULT 100 CHECK (ownership_percentage > 0 AND ownership_percentage <= 100),
  is_primary boolean NOT NULL DEFAULT false,
  start_date date NOT NULL DEFAULT current_date,
  end_date date,
  acquisition_type varchar(40),
  deed_number varchar(60),
  deed_date date,
  notary varchar(100),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX ux_ownerships_current ON unit_ownerships (unit_id, person_id) WHERE end_date IS NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX ux_ownerships_primary ON unit_ownerships (unit_id) WHERE is_primary AND end_date IS NULL AND deleted_at IS NULL;

-- Arrendamientos
CREATE TABLE unit_leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  landlord_person_id uuid REFERENCES persons(id),
  tenant_person_id uuid NOT NULL REFERENCES persons(id),
  guarantor_person_id uuid REFERENCES persons(id),
  start_date date NOT NULL,
  end_date date,
  monthly_rent numeric(14,2),
  deposit_amount numeric(14,2),
  status lease_status NOT NULL DEFAULT 'active',
  contract_document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  administration_notified_at timestamptz,
  terminated_at date,
  termination_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date IS NULL OR end_date >= start_date),
  EXCLUDE USING gist (unit_id WITH =, daterange(start_date, COALESCE(end_date, 'infinity'::date), '[]') WITH &&)
    WHERE (status = 'active' AND deleted_at IS NULL)
);

-- Residentes (historial de ocupación)
CREATE TABLE unit_occupancies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons(id),
  resident_type resident_type NOT NULL DEFAULT 'owner',
  lease_id uuid REFERENCES unit_leases(id) ON DELETE SET NULL,
  start_date date NOT NULL DEFAULT current_date,           -- fecha de ingreso
  end_date date,                                           -- fecha de salida
  is_primary_contact boolean NOT NULL DEFAULT false,
  can_authorize_visits boolean NOT NULL DEFAULT true,
  can_make_reservations boolean NOT NULL DEFAULT true,
  can_receive_packages boolean NOT NULL DEFAULT true,
  receives_notifications boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX ux_occupancies_current ON unit_occupancies (unit_id, person_id) WHERE end_date IS NULL AND deleted_at IS NULL;
CREATE INDEX ix_occupancies_person ON unit_occupancies (person_id) WHERE end_date IS NULL;

-- Viviendas en venta / alquiler
CREATE TABLE unit_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  listing_type listing_type NOT NULL,
  listing_status listing_status NOT NULL DEFAULT 'active',
  price numeric(16,2),
  currency char(3) NOT NULL DEFAULT 'COP',
  contact_person_id uuid REFERENCES persons(id),
  description text,
  published_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

-- Personas autorizadas para ingresar a una vivienda
CREATE TABLE authorized_persons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  authorized_by_person_id uuid REFERENCES persons(id),
  person_id uuid REFERENCES persons(id),
  document_type id_document_type,
  document_number varchar(30),
  full_name varchar(200) NOT NULL,
  phone varchar(30),
  relationship varchar(80),
  authorization_type authorization_type NOT NULL DEFAULT 'permanent',
  valid_from date NOT NULL DEFAULT current_date,
  valid_until date,
  allowed_days smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6,7}',
  allowed_from time,
  allowed_until time,
  photo_url text,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (valid_until IS NULL OR valid_until >= valid_from)
);

CREATE TABLE pets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  owner_person_id uuid REFERENCES persons(id),
  name varchar(80) NOT NULL,
  species pet_species NOT NULL DEFAULT 'dog',
  breed varchar(80),
  color varchar(60),
  sex varchar(10),
  birth_date date,
  weight_kg numeric(6,2),
  microchip_number varchar(40),
  is_potentially_dangerous boolean NOT NULL DEFAULT false,  -- Ley 746 de 2002
  is_sterilized boolean,
  photo_url text,
  registered_on date NOT NULL DEFAULT current_date,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE pet_vaccinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  pet_id uuid NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  vaccine_name varchar(100) NOT NULL,
  applied_on date NOT NULL,
  valid_until date,
  veterinarian varchar(150),
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);


-- =====================================================================
-- 9. PROVEEDORES, CONTRATOS Y PÓLIZAS
-- =====================================================================
CREATE TABLE providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  provider_type provider_type NOT NULL DEFAULT 'other',
  person_kind person_kind NOT NULL DEFAULT 'legal',
  tax_id_type id_document_type NOT NULL DEFAULT 'NIT',
  tax_id varchar(30) NOT NULL,
  tax_id_dv char(1),
  legal_name varchar(200) NOT NULL,
  trade_name varchar(200),
  contact_name varchar(150),
  email citext,
  phone varchar(30),
  mobile varchar(30),
  address text,
  city_id uuid REFERENCES cities(id),
  website varchar(200),
  tax_regime varchar(60),
  withholding_rate numeric(5,2),                            -- % retención en la fuente habitual
  bank_name varchar(100),
  bank_account_type bank_account_type,
  bank_account_number varchar(40),
  services_description text,
  status provider_status NOT NULL DEFAULT 'pending_approval',
  rating_avg numeric(3,2),
  rating_count int NOT NULL DEFAULT 0,
  is_recommended boolean NOT NULL DEFAULT false,
  show_in_directory boolean NOT NULL DEFAULT false,         -- directorio de servicios recomendados para residentes
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_providers_tax ON providers (complex_id, tax_id_type, tax_id) WHERE deleted_at IS NULL;
CREATE INDEX ix_providers_name_trgm ON providers USING gin (legal_name gin_trgm_ops);

CREATE TABLE provider_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  full_name varchar(150) NOT NULL,
  job_title varchar(100),
  phone varchar(30),
  email citext,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE provider_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  name varchar(150) NOT NULL,
  description text,
  base_price numeric(14,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES providers(id),
  previous_contract_id uuid REFERENCES contracts(id) ON DELETE SET NULL,   -- cadena de renovaciones
  contract_number varchar(40) NOT NULL,
  contract_type contract_type NOT NULL DEFAULT 'other',
  title varchar(200) NOT NULL,
  description text,
  scope text,
  start_date date NOT NULL,
  end_date date,
  auto_renew boolean NOT NULL DEFAULT false,
  renewal_notice_days smallint NOT NULL DEFAULT 30,
  total_value numeric(16,2),
  monthly_value numeric(16,2),
  currency char(3) NOT NULL DEFAULT 'COP',
  payment_terms text,
  status contract_status NOT NULL DEFAULT 'draft',
  signed_at date,
  supervisor_person_id uuid REFERENCES persons(id),
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  terminated_at date,
  termination_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX ux_contracts_number ON contracts (complex_id, contract_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_contracts_expiry ON contracts (complex_id, end_date) WHERE status = 'active' AND deleted_at IS NULL;

CREATE TABLE insurance_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  insurer_provider_id uuid REFERENCES providers(id),
  contract_id uuid REFERENCES contracts(id) ON DELETE SET NULL,
  policy_number varchar(60) NOT NULL,
  policy_type policy_type NOT NULL DEFAULT 'common_areas',
  coverage_description text,
  insured_value numeric(16,2),
  premium_amount numeric(16,2),
  deductible numeric(16,2),
  start_date date NOT NULL,
  end_date date NOT NULL,
  status policy_status NOT NULL DEFAULT 'active',
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date >= start_date)
);

-- =====================================================================
-- 10. CONTABILIDAD
-- =====================================================================
CREATE TABLE accounting_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES accounting_accounts(id) ON DELETE SET NULL,
  code varchar(20) NOT NULL,                                -- PUC
  name varchar(200) NOT NULL,
  account_type accounting_account_type NOT NULL,
  normal_balance varchar(6) NOT NULL DEFAULT 'debit' CHECK (normal_balance IN ('debit','credit')),
  allows_movements boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_accounts_code ON accounting_accounts (complex_id, code) WHERE deleted_at IS NULL;

CREATE TABLE fiscal_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  year smallint NOT NULL,
  month smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
  start_date date NOT NULL,
  end_date date NOT NULL,
  status period_status NOT NULL DEFAULT 'open',
  closed_at timestamptz,
  closed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (complex_id, year, month)
);

CREATE TABLE bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  bank_name varchar(100) NOT NULL,
  account_type bank_account_type NOT NULL DEFAULT 'savings',
  account_number varchar(40) NOT NULL,                      -- cifrar a nivel de aplicación si se requiere
  holder_name varchar(200),
  holder_tax_id varchar(30),
  currency char(3) NOT NULL DEFAULT 'COP',
  opening_balance numeric(16,2) NOT NULL DEFAULT 0,
  opening_balance_date date,
  accounting_account_id uuid REFERENCES accounting_accounts(id) ON DELETE SET NULL,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_bank_accounts_number ON bank_accounts (complex_id, bank_name, account_number) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX ux_bank_accounts_default ON bank_accounts (complex_id) WHERE is_default AND deleted_at IS NULL;

CREATE TABLE journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  fiscal_period_id uuid REFERENCES fiscal_periods(id),
  entry_number varchar(30) NOT NULL,
  entry_date date NOT NULL,
  description text NOT NULL,
  status journal_status NOT NULL DEFAULT 'draft',
  source_type varchar(60),                                  -- 'invoices','payments','expenses'...
  source_id uuid,
  posted_at timestamptz,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_journal_number ON journal_entries (complex_id, entry_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_journal_source ON journal_entries (source_type, source_id);

CREATE TABLE journal_entry_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  journal_entry_id uuid NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounting_accounts(id),
  description varchar(255),
  debit numeric(16,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(16,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  person_id uuid REFERENCES persons(id) ON DELETE SET NULL,
  provider_id uuid REFERENCES providers(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (debit = 0 OR credit = 0)
);

-- =====================================================================
-- 11. FACTURACIÓN DE ADMINISTRACIÓN Y CARTERA
-- =====================================================================
CREATE TABLE fee_concepts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  code varchar(30) NOT NULL,
  name varchar(150) NOT NULL,
  concept_type fee_concept_type NOT NULL DEFAULT 'ordinary_admin',
  description text,
  calculation_method calculation_method NOT NULL DEFAULT 'fixed',
  default_amount numeric(14,2),
  is_recurring boolean NOT NULL DEFAULT false,
  is_taxable boolean NOT NULL DEFAULT false,
  tax_rate numeric(5,2) NOT NULL DEFAULT 0,
  accrues_interest boolean NOT NULL DEFAULT true,           -- ¿genera interés de mora?
  payment_priority smallint NOT NULL DEFAULT 100,           -- orden de imputación de pagos
  income_account_id uuid REFERENCES accounting_accounts(id) ON DELETE SET NULL,
  receivable_account_id uuid REFERENCES accounting_accounts(id) ON DELETE SET NULL,
  sort_order smallint NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_fee_concepts_code ON fee_concepts (complex_id, code) WHERE deleted_at IS NULL;

-- Tarifas / cuotas por vigencia (la asamblea las aprueba)
CREATE TABLE fee_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  fee_concept_id uuid NOT NULL REFERENCES fee_concepts(id),
  name varchar(150) NOT NULL,
  unit_kind unit_kind,
  building_id uuid REFERENCES buildings(id),
  valid_from date NOT NULL,
  valid_to date,
  amount numeric(14,2),                                     -- fijo por vivienda
  total_amount numeric(16,2),                               -- a distribuir por coeficiente/área
  amount_per_m2 numeric(14,2),
  installments_count smallint,                              -- cuotas extraordinarias
  approved_in_assembly_id uuid,                             -- FK se agrega con asambleas
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);

CREATE TABLE billing_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  billing_day smallint NOT NULL DEFAULT 1 CHECK (billing_day BETWEEN 1 AND 28),
  due_day smallint NOT NULL DEFAULT 10 CHECK (due_day BETWEEN 1 AND 31),
  grace_days smallint NOT NULL DEFAULT 0,
  interest_enabled boolean NOT NULL DEFAULT true,
  interest_rate_type varchar(20) NOT NULL DEFAULT 'usury_max' CHECK (interest_rate_type IN ('usury_max','fixed_annual','fixed_monthly')),
  interest_rate numeric(8,4),
  interest_compounded boolean NOT NULL DEFAULT false,
  early_payment_discount_pct numeric(5,2) NOT NULL DEFAULT 0,
  early_payment_days smallint NOT NULL DEFAULT 0,
  allow_partial_payments boolean NOT NULL DEFAULT true,
  auto_generate_invoices boolean NOT NULL DEFAULT false,
  auto_send_invoices boolean NOT NULL DEFAULT false,
  reminder_days_before_due smallint[] NOT NULL DEFAULT '{5,1}',
  invoice_prefix varchar(10) NOT NULL DEFAULT 'FA-',
  receipt_prefix varchar(10) NOT NULL DEFAULT 'RC-',
  default_bank_account_id uuid REFERENCES bank_accounts(id) ON DELETE SET NULL,
  payment_instructions text,
  invoice_footer text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (complex_id)
);

CREATE TABLE payment_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id),
  person_id uuid NOT NULL REFERENCES persons(id),
  agreement_number varchar(30) NOT NULL,
  total_debt numeric(16,2) NOT NULL,
  down_payment numeric(16,2) NOT NULL DEFAULT 0,
  financed_amount numeric(16,2) NOT NULL,
  installments_count smallint NOT NULL CHECK (installments_count > 0),
  annual_interest_rate numeric(8,4) NOT NULL DEFAULT 0,
  start_date date NOT NULL,
  status agreement_status NOT NULL DEFAULT 'draft',
  signed_document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  defaulted_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_agreements_number ON payment_agreements (complex_id, agreement_number) WHERE deleted_at IS NULL;

CREATE TABLE payment_agreement_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  agreement_id uuid NOT NULL REFERENCES payment_agreements(id) ON DELETE CASCADE,
  installment_number smallint NOT NULL,
  due_date date NOT NULL,
  principal_amount numeric(16,2) NOT NULL,
  interest_amount numeric(16,2) NOT NULL DEFAULT 0,
  amount numeric(16,2) NOT NULL,
  paid_amount numeric(16,2) NOT NULL DEFAULT 0,
  status installment_status NOT NULL DEFAULT 'pending',
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (agreement_id, installment_number)
);

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id),
  billed_person_id uuid REFERENCES persons(id),
  fiscal_period_id uuid REFERENCES fiscal_periods(id),
  agreement_id uuid REFERENCES payment_agreements(id) ON DELETE SET NULL,
  related_invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,      -- nota crédito -> factura
  journal_entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  invoice_number varchar(30) NOT NULL,
  invoice_type invoice_type NOT NULL DEFAULT 'administration',
  status invoice_status NOT NULL DEFAULT 'draft',
  issue_date date NOT NULL DEFAULT current_date,
  due_date date NOT NULL,
  currency char(3) NOT NULL DEFAULT 'COP',
  subtotal numeric(16,2) NOT NULL DEFAULT 0,
  discount_total numeric(16,2) NOT NULL DEFAULT 0,
  tax_total numeric(16,2) NOT NULL DEFAULT 0,
  total numeric(16,2) NOT NULL DEFAULT 0,
  amount_paid numeric(16,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  balance numeric(16,2) GENERATED ALWAYS AS (total - amount_paid) STORED,
  sent_at timestamptz,
  viewed_at timestamptz,
  pdf_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  cufe varchar(120),                                        -- si se emite factura electrónica DIAN
  notes text,
  voided_at timestamptz,
  voided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  void_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (due_date >= issue_date)
);
CREATE UNIQUE INDEX ux_invoices_number ON invoices (complex_id, invoice_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_invoices_unit ON invoices (complex_id, unit_id, status);
CREATE INDEX ix_invoices_due ON invoices (complex_id, due_date) WHERE status IN ('issued','partially_paid','overdue') AND deleted_at IS NULL;
CREATE INDEX ix_invoices_period ON invoices (fiscal_period_id);

CREATE TABLE invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  fee_concept_id uuid REFERENCES fee_concepts(id),
  description varchar(255) NOT NULL,
  quantity numeric(12,3) NOT NULL DEFAULT 1,
  unit_price numeric(16,2) NOT NULL,
  discount_amount numeric(16,2) NOT NULL DEFAULT 0,
  tax_rate numeric(5,2) NOT NULL DEFAULT 0,
  net_amount numeric(16,2) GENERATED ALWAYS AS (round(quantity * unit_price - discount_amount, 2)) STORED,
  tax_amount numeric(16,2) GENERATED ALWAYS AS (round((quantity * unit_price - discount_amount) * tax_rate / 100, 2)) STORED,
  total_amount numeric(16,2) GENERATED ALWAYS AS (
    round(quantity * unit_price - discount_amount, 2) + round((quantity * unit_price - discount_amount) * tax_rate / 100, 2)
  ) STORED,
  reference_type varchar(60),                               -- 'reservations','sanction_cases'...
  reference_id uuid,
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

-- Recibos de caja / pagos
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  receipt_number varchar(30) NOT NULL,
  unit_id uuid NOT NULL REFERENCES units(id),
  person_id uuid REFERENCES persons(id),
  bank_account_id uuid REFERENCES bank_accounts(id),
  journal_entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  payment_date date NOT NULL DEFAULT current_date,
  amount numeric(16,2) NOT NULL CHECK (amount > 0),
  payment_method payment_method NOT NULL DEFAULT 'bank_transfer',
  status payment_status NOT NULL DEFAULT 'pending',
  reference varchar(100),
  gateway_transaction_id uuid,                              -- FK abajo
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  confirmed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  rejected_reason text,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  proof_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_payments_receipt ON payments (complex_id, receipt_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_payments_unit ON payments (complex_id, unit_id, payment_date DESC);
CREATE INDEX ix_payments_date ON payments (complex_id, payment_date) WHERE status = 'confirmed';

-- Imputación del pago a facturas (pagos parciales / saldo a favor = amount - sum(allocations))
CREATE TABLE payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  invoice_item_id uuid REFERENCES invoice_items(id) ON DELETE SET NULL,
  allocation_type allocation_type NOT NULL DEFAULT 'principal',
  amount numeric(16,2) NOT NULL CHECK (amount > 0),
  applied_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_allocations_invoice ON payment_allocations (invoice_id) WHERE reversed_at IS NULL;

CREATE TABLE payment_gateway_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  provider gateway_provider NOT NULL,
  display_name varchar(100),
  environment varchar(12) NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox','production')),
  public_key text,
  secret_ref text,                                          -- referencia a gestor de secretos, NO la llave en claro
  webhook_secret_ref text,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (complex_id, provider)
);

CREATE TABLE payment_gateway_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  config_id uuid REFERENCES payment_gateway_configs(id),
  provider gateway_provider NOT NULL,
  reference varchar(100) NOT NULL UNIQUE,
  external_id varchar(120),
  unit_id uuid REFERENCES units(id),
  person_id uuid REFERENCES persons(id),
  payment_id uuid REFERENCES payments(id) ON DELETE SET NULL,
  amount numeric(16,2) NOT NULL,
  currency char(3) NOT NULL DEFAULT 'COP',
  status gateway_tx_status NOT NULL DEFAULT 'created',
  payment_method_detail varchar(60),
  payer_email citext,
  redirect_url text,
  request_payload jsonb,
  response_payload jsonb,
  error_message text,
  approved_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_gateway_external ON payment_gateway_transactions (provider, external_id) WHERE external_id IS NOT NULL;
ALTER TABLE payments ADD CONSTRAINT fk_payments_gateway_tx FOREIGN KEY (gateway_transaction_id) REFERENCES payment_gateway_transactions(id) ON DELETE SET NULL;

CREATE TABLE gateway_transaction_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  gateway_transaction_id uuid NOT NULL REFERENCES payment_gateway_transactions(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  amount numeric(16,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (gateway_transaction_id, invoice_id)
);

-- Trazabilidad del cálculo de intereses de mora
CREATE TABLE interest_calculations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  usury_rate_id uuid REFERENCES usury_rates(id),
  charged_invoice_item_id uuid REFERENCES invoice_items(id) ON DELETE SET NULL,
  calculated_on date NOT NULL DEFAULT current_date,
  period_start date NOT NULL,
  period_end date NOT NULL,
  days smallint NOT NULL,
  principal_balance numeric(16,2) NOT NULL,
  annual_rate numeric(8,4) NOT NULL,
  interest_amount numeric(16,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_agreement_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  agreement_id uuid NOT NULL REFERENCES payment_agreements(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  balance_at_agreement numeric(16,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agreement_id, invoice_id)
);

-- Paz y salvos
CREATE TABLE clearance_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id),
  person_id uuid REFERENCES persons(id),
  certificate_number varchar(30) NOT NULL,
  issued_date date NOT NULL DEFAULT current_date,
  valid_until date NOT NULL,
  balance_at_issue numeric(16,2) NOT NULL DEFAULT 0,
  purpose varchar(150),
  status certificate_status NOT NULL DEFAULT 'valid',
  issued_by uuid REFERENCES users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoke_reason text,
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_certificates_number ON clearance_certificates (complex_id, certificate_number) WHERE deleted_at IS NULL;

-- =====================================================================
-- 12. GASTOS, PRESUPUESTO, INGRESOS ADICIONALES, BANCOS
-- =====================================================================
CREATE TABLE expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES expense_categories(id) ON DELETE SET NULL,
  code varchar(30) NOT NULL,
  name varchar(150) NOT NULL,
  accounting_account_id uuid REFERENCES accounting_accounts(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_expense_categories_code ON expense_categories (complex_id, code) WHERE deleted_at IS NULL;

CREATE TABLE budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  fiscal_year smallint NOT NULL,
  name varchar(150) NOT NULL,
  status budget_status NOT NULL DEFAULT 'draft',
  total_income numeric(16,2) NOT NULL DEFAULT 0,
  total_expense numeric(16,2) NOT NULL DEFAULT 0,
  approved_in_assembly_id uuid,                             -- FK se agrega con asambleas
  approved_at timestamptz,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (complex_id, fiscal_year, name)
);

CREATE TABLE budget_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  budget_id uuid NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
  line_type budget_line_type NOT NULL,
  expense_category_id uuid REFERENCES expense_categories(id),
  fee_concept_id uuid REFERENCES fee_concepts(id),
  month smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
  amount numeric(16,2) NOT NULL DEFAULT 0,
  notes varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK ((line_type = 'expense' AND expense_category_id IS NOT NULL) OR (line_type = 'income' AND fee_concept_id IS NOT NULL))
);
CREATE UNIQUE INDEX ux_budget_lines ON budget_lines
  (budget_id, line_type, COALESCE(expense_category_id, '00000000-0000-0000-0000-000000000000'::uuid),
   COALESCE(fee_concept_id, '00000000-0000-0000-0000-000000000000'::uuid), month) WHERE deleted_at IS NULL;

-- Gastos y cuentas por pagar
CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  expense_number varchar(30) NOT NULL,
  expense_category_id uuid REFERENCES expense_categories(id),
  provider_id uuid REFERENCES providers(id),
  contract_id uuid REFERENCES contracts(id) ON DELETE SET NULL,
  work_order_id uuid,                                       -- FK se agrega con mantenimiento
  journal_entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  provider_invoice_number varchar(60),
  description text NOT NULL,
  expense_date date NOT NULL DEFAULT current_date,
  due_date date,
  subtotal numeric(16,2) NOT NULL DEFAULT 0,
  tax_total numeric(16,2) NOT NULL DEFAULT 0,
  withholding_total numeric(16,2) NOT NULL DEFAULT 0,       -- retefuente, reteICA, reteIVA
  withholding_detail jsonb,
  total numeric(16,2) GENERATED ALWAYS AS (subtotal + tax_total - withholding_total) STORED,
  amount_paid numeric(16,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  balance numeric(16,2) GENERATED ALWAYS AS (subtotal + tax_total - withholding_total - amount_paid) STORED,
  status expense_status NOT NULL DEFAULT 'draft',
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_expenses_number ON expenses (complex_id, expense_number) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX ux_expenses_provider_invoice ON expenses (provider_id, provider_invoice_number) WHERE provider_invoice_number IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX ix_expenses_date ON expenses (complex_id, expense_date);
CREATE INDEX ix_expenses_payable ON expenses (complex_id, due_date) WHERE status IN ('approved','partially_paid') AND deleted_at IS NULL;

CREATE TABLE expense_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  expense_id uuid NOT NULL REFERENCES expenses(id),
  bank_account_id uuid REFERENCES bank_accounts(id),
  journal_entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  payment_number varchar(30) NOT NULL,                      -- comprobante de egreso
  payment_date date NOT NULL DEFAULT current_date,
  amount numeric(16,2) NOT NULL CHECK (amount > 0),
  payment_method payment_method NOT NULL DEFAULT 'bank_transfer',
  status payment_status NOT NULL DEFAULT 'confirmed',
  reference varchar(100),
  paid_by uuid REFERENCES users(id) ON DELETE SET NULL,
  proof_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_expense_payments_number ON expense_payments (complex_id, payment_number) WHERE deleted_at IS NULL;

CREATE TABLE additional_incomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  income_number varchar(30) NOT NULL,
  fee_concept_id uuid REFERENCES fee_concepts(id),
  bank_account_id uuid REFERENCES bank_accounts(id),
  payer_person_id uuid REFERENCES persons(id),
  payer_provider_id uuid REFERENCES providers(id),
  journal_entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  concept varchar(255) NOT NULL,
  income_date date NOT NULL DEFAULT current_date,
  amount numeric(16,2) NOT NULL CHECK (amount > 0),
  payment_method payment_method NOT NULL DEFAULT 'bank_transfer',
  reference varchar(100),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_additional_incomes_number ON additional_incomes (complex_id, income_number) WHERE deleted_at IS NULL;

CREATE TABLE bank_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  bank_account_id uuid NOT NULL REFERENCES bank_accounts(id),
  transaction_date date NOT NULL,
  value_date date,
  description varchar(255),
  reference varchar(100),
  amount numeric(16,2) NOT NULL,                            -- positivo = abono, negativo = cargo
  balance_after numeric(16,2),
  external_id varchar(100),
  import_batch varchar(60),
  is_reconciled boolean NOT NULL DEFAULT false,
  reconciled_at timestamptz,
  reconciled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  payment_id uuid REFERENCES payments(id) ON DELETE SET NULL,
  expense_payment_id uuid REFERENCES expense_payments(id) ON DELETE SET NULL,
  additional_income_id uuid REFERENCES additional_incomes(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_bank_tx_external ON bank_transactions (bank_account_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX ix_bank_tx_unreconciled ON bank_transactions (bank_account_id, transaction_date) WHERE NOT is_reconciled;

-- =====================================================================
-- Lógica financiera: saldo de facturas, totales, asiento balanceado
-- =====================================================================
CREATE OR REPLACE FUNCTION app.refresh_invoice_totals(p_invoice_id uuid) RETURNS void LANGUAGE plpgsql AS
$$
BEGIN
  UPDATE invoices i SET
    subtotal       = COALESCE(s.sub, 0),
    discount_total = COALESCE(s.disc, 0),
    tax_total      = COALESCE(s.tax, 0),
    total          = COALESCE(s.tot, 0)
  FROM (SELECT SUM(quantity * unit_price) AS sub, SUM(discount_amount) AS disc,
               SUM(tax_amount) AS tax, SUM(total_amount) AS tot
          FROM invoice_items WHERE invoice_id = p_invoice_id AND deleted_at IS NULL) s
  WHERE i.id = p_invoice_id;
END $$;

CREATE OR REPLACE FUNCTION app.trg_invoice_items_totals() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  PERFORM app.refresh_invoice_totals(COALESCE(NEW.invoice_id, OLD.invoice_id));
  RETURN NULL;
END $$;
CREATE TRIGGER trg_invoice_items_totals AFTER INSERT OR UPDATE OR DELETE ON invoice_items
  FOR EACH ROW EXECUTE FUNCTION app.trg_invoice_items_totals();

-- amount_paid y estado de la factura a partir de las imputaciones vigentes
CREATE OR REPLACE FUNCTION app.refresh_invoice_payment(p_invoice_id uuid) RETURNS void LANGUAGE plpgsql AS
$$
DECLARE v_paid numeric(16,2);
BEGIN
  SELECT COALESCE(SUM(a.amount), 0) INTO v_paid
    FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
   WHERE a.invoice_id = p_invoice_id AND a.reversed_at IS NULL AND a.deleted_at IS NULL AND p.status = 'confirmed';
  UPDATE invoices SET
    amount_paid = v_paid,
    status = CASE
      WHEN status IN ('void','written_off','draft') THEN status
      WHEN v_paid >= total AND total > 0 THEN 'paid'::invoice_status
      WHEN v_paid > 0 THEN 'partially_paid'::invoice_status
      WHEN status = 'paid' THEN 'issued'::invoice_status
      WHEN status = 'partially_paid' THEN 'issued'::invoice_status
      ELSE status END
  WHERE id = p_invoice_id;
END $$;

CREATE OR REPLACE FUNCTION app.trg_allocations_refresh() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN PERFORM app.refresh_invoice_payment(OLD.invoice_id); END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN PERFORM app.refresh_invoice_payment(NEW.invoice_id); END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_allocations_refresh AFTER INSERT OR UPDATE OR DELETE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION app.trg_allocations_refresh();

-- Si cambia el estado del pago (confirmado/reversado) se recalculan sus facturas
CREATE OR REPLACE FUNCTION app.trg_payment_status_refresh() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE r record;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    FOR r IN SELECT DISTINCT invoice_id FROM payment_allocations WHERE payment_id = NEW.id LOOP
      PERFORM app.refresh_invoice_payment(r.invoice_id);
    END LOOP;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_payment_status_refresh AFTER UPDATE OF status ON payments
  FOR EACH ROW EXECUTE FUNCTION app.trg_payment_status_refresh();

-- amount_paid y estado del gasto (cuentas por pagar)
CREATE OR REPLACE FUNCTION app.trg_expense_payments_refresh() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE v_id uuid := COALESCE(NEW.expense_id, OLD.expense_id); v_paid numeric(16,2);
BEGIN
  SELECT COALESCE(SUM(amount), 0) INTO v_paid FROM expense_payments
   WHERE expense_id = v_id AND status = 'confirmed' AND deleted_at IS NULL;
  UPDATE expenses SET amount_paid = v_paid,
    status = CASE
      WHEN status IN ('draft','void') THEN status
      WHEN v_paid >= (subtotal + tax_total - withholding_total) AND v_paid > 0 THEN 'paid'::expense_status
      WHEN v_paid > 0 THEN 'partially_paid'::expense_status
      ELSE 'approved'::expense_status END
  WHERE id = v_id;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_expense_payments_refresh AFTER INSERT OR UPDATE OR DELETE ON expense_payments
  FOR EACH ROW EXECUTE FUNCTION app.trg_expense_payments_refresh();

-- Un asiento solo puede contabilizarse si débitos = créditos
CREATE OR REPLACE FUNCTION app.trg_journal_balanced() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE d numeric; c numeric;
BEGIN
  IF NEW.status = 'posted' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'posted') THEN
    SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0) INTO d, c
      FROM journal_entry_lines WHERE journal_entry_id = NEW.id AND deleted_at IS NULL;
    IF d <> c OR d = 0 THEN
      RAISE EXCEPTION 'Asiento % descuadrado o vacío (débitos %, créditos %)', NEW.entry_number, d, c;
    END IF;
    NEW.posted_at := COALESCE(NEW.posted_at, now());
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_journal_balanced BEFORE INSERT OR UPDATE OF status ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION app.trg_journal_balanced();


-- =====================================================================
-- 13. ZONAS COMUNES Y RESERVAS
-- =====================================================================
CREATE TABLE common_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  building_id uuid REFERENCES buildings(id) ON DELETE SET NULL,
  fee_concept_id uuid REFERENCES fee_concepts(id) ON DELETE SET NULL,
  code varchar(30) NOT NULL,
  name varchar(150) NOT NULL,
  area_type common_area_type NOT NULL DEFAULT 'other',
  description text,
  location_description varchar(255),
  capacity_max int,
  rules text,                                               -- reglamento de uso
  status common_area_status NOT NULL DEFAULT 'available',
  requires_reservation boolean NOT NULL DEFAULT true,
  requires_approval boolean NOT NULL DEFAULT false,
  allows_concurrent_bookings boolean NOT NULL DEFAULT false, -- gimnasio: varios a la vez; salón: exclusivo
  block_if_overdue boolean NOT NULL DEFAULT true,           -- no reservar si hay mora
  reservation_fee numeric(14,2) NOT NULL DEFAULT 0,
  deposit_amount numeric(14,2) NOT NULL DEFAULT 0,
  slot_minutes smallint,
  min_booking_minutes smallint,
  max_booking_minutes smallint,
  min_advance_hours smallint NOT NULL DEFAULT 0,
  max_advance_days smallint NOT NULL DEFAULT 60,
  max_reservations_per_unit_month smallint,
  cancellation_deadline_hours smallint NOT NULL DEFAULT 24,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_common_areas_code ON common_areas (complex_id, code) WHERE deleted_at IS NULL;

CREATE TABLE common_area_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  common_area_id uuid NOT NULL REFERENCES common_areas(id) ON DELETE CASCADE,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  open_time time NOT NULL,
  close_time time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (common_area_id, day_of_week)
);

CREATE TABLE common_area_restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  common_area_id uuid NOT NULL REFERENCES common_areas(id) ON DELETE CASCADE,
  restriction_key varchar(80) NOT NULL,                     -- min_age, max_guests, no_alcohol, residents_only...
  value jsonb,
  description varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE common_area_blackouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  common_area_id uuid NOT NULL REFERENCES common_areas(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (ends_at > starts_at)
);

CREATE TABLE reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  reservation_number varchar(30) NOT NULL,
  common_area_id uuid NOT NULL REFERENCES common_areas(id),
  unit_id uuid NOT NULL REFERENCES units(id),
  requested_by_person_id uuid REFERENCES persons(id),
  invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  deposit_payment_id uuid REFERENCES payments(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  attendees_count int,
  purpose varchar(255),
  status reservation_status NOT NULL DEFAULT 'pending',
  is_exclusive boolean NOT NULL DEFAULT true,               -- copiado de la zona al crear
  fee_amount numeric(14,2) NOT NULL DEFAULT 0,
  deposit_amount numeric(14,2) NOT NULL DEFAULT 0,
  deposit_status deposit_status NOT NULL DEFAULT 'not_required',
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejection_reason text,
  cancelled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at timestamptz,
  cancellation_reason text,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  rating smallint CHECK (rating BETWEEN 1 AND 5),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (ends_at > starts_at),
  -- Una zona exclusiva no puede tener dos reservas vigentes que se crucen
  EXCLUDE USING gist (common_area_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
    WHERE (is_exclusive AND status IN ('pending','approved','in_use') AND deleted_at IS NULL)
);
CREATE UNIQUE INDEX ux_reservations_number ON reservations (complex_id, reservation_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_reservations_area ON reservations (common_area_id, starts_at);
CREATE INDEX ix_reservations_unit ON reservations (complex_id, unit_id, starts_at DESC);

CREATE OR REPLACE FUNCTION app.trg_reservation_defaults() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  SELECT NOT allows_concurrent_bookings INTO NEW.is_exclusive FROM common_areas WHERE id = NEW.common_area_id;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_reservation_defaults BEFORE INSERT ON reservations
  FOR EACH ROW EXECUTE FUNCTION app.trg_reservation_defaults();

CREATE TABLE reservation_guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  full_name varchar(200) NOT NULL,
  document_type id_document_type,
  document_number varchar(30),
  checked_in_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE reservation_damages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  description text NOT NULL,
  status damage_status NOT NULL DEFAULT 'reported',
  estimated_cost numeric(14,2),
  final_cost numeric(14,2),
  charged_amount numeric(14,2) NOT NULL DEFAULT 0,
  invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  reported_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

-- =====================================================================
-- 14. VEHÍCULOS Y PARQUEADEROS
-- =====================================================================
CREATE TABLE vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  owner_person_id uuid REFERENCES persons(id),
  vehicle_type vehicle_type NOT NULL DEFAULT 'car',
  plate varchar(15),
  serial_number varchar(60),                                -- bicicletas
  brand varchar(60),
  model varchar(60),
  model_year smallint,
  color varchar(40),
  photo_url text,
  rfid_tag varchar(60),
  is_temporary boolean NOT NULL DEFAULT false,
  valid_until date,
  soat_expires_on date,
  technical_inspection_expires_on date,
  is_active boolean NOT NULL DEFAULT true,
  is_blocked boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (plate IS NOT NULL OR vehicle_type IN ('bicycle','electric_scooter','other'))
);
CREATE UNIQUE INDEX ux_vehicles_plate ON vehicles (complex_id, upper(plate)) WHERE plate IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX ix_vehicles_unit ON vehicles (unit_id);
CREATE UNIQUE INDEX ux_vehicles_rfid ON vehicles (complex_id, rfid_tag) WHERE rfid_tag IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE parking_spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  building_id uuid REFERENCES buildings(id) ON DELETE SET NULL,
  owner_unit_id uuid REFERENCES units(id) ON DELETE SET NULL,   -- parqueadero de propiedad privada
  code varchar(30) NOT NULL,
  kind parking_kind NOT NULL DEFAULT 'resident',
  ownership parking_ownership NOT NULL DEFAULT 'common_assigned',
  level_label varchar(30),
  location_description varchar(255),
  is_covered boolean NOT NULL DEFAULT true,
  has_ev_charger boolean NOT NULL DEFAULT false,
  area_m2 numeric(8,2),
  real_estate_registration varchar(50),
  coefficient numeric(12,9) CHECK (coefficient IS NULL OR (coefficient >= 0 AND coefficient <= 100)),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_parking_code ON parking_spaces (complex_id, code) WHERE deleted_at IS NULL;

CREATE TABLE parking_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  parking_space_id uuid NOT NULL REFERENCES parking_spaces(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id),
  vehicle_id uuid REFERENCES vehicles(id) ON DELETE SET NULL,
  fee_concept_id uuid REFERENCES fee_concepts(id) ON DELETE SET NULL,
  monthly_fee numeric(14,2) NOT NULL DEFAULT 0,
  start_date date NOT NULL DEFAULT current_date,
  end_date date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date IS NULL OR end_date >= start_date),
  EXCLUDE USING gist (parking_space_id WITH =, daterange(start_date, COALESCE(end_date, 'infinity'::date), '[]') WITH &&)
    WHERE (deleted_at IS NULL)
);

-- =====================================================================
-- 15. PORTERÍA, VISITANTES Y CONTROL DE ACCESO
-- =====================================================================
CREATE TABLE access_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  building_id uuid REFERENCES buildings(id) ON DELETE SET NULL,
  code varchar(30) NOT NULL,
  name varchar(120) NOT NULL,
  access_point_type access_point_type NOT NULL DEFAULT 'main_gate',
  location_description varchar(255),
  device_info jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_access_points_code ON access_points (complex_id, code) WHERE deleted_at IS NULL;

-- Directorio de visitantes (lista negra incluida)
CREATE TABLE visitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  document_type id_document_type NOT NULL DEFAULT 'CC',
  document_number varchar(30) NOT NULL,
  full_name varchar(200) NOT NULL,
  phone varchar(30),
  email citext,
  company_name varchar(150),
  photo_url text,
  visit_count int NOT NULL DEFAULT 0,
  last_visit_at timestamptz,
  is_blocked boolean NOT NULL DEFAULT false,
  blocked_reason text,
  blocked_until date,
  blocked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_visitors_document ON visitors (complex_id, document_type, document_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_visitors_name_trgm ON visitors USING gin (full_name gin_trgm_ops);

CREATE TABLE visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  visitor_id uuid NOT NULL REFERENCES visitors(id),
  unit_id uuid REFERENCES units(id),                        -- vivienda que visita (NULL = visita administrativa)
  authorized_by_person_id uuid REFERENCES persons(id),      -- persona que autoriza
  visit_type visit_type NOT NULL DEFAULT 'guest',
  status visit_status NOT NULL DEFAULT 'preauthorized',
  authorization_method authorization_method NOT NULL DEFAULT 'preauthorized',
  destination_description varchar(255),
  purpose varchar(255),
  valid_from timestamptz,
  valid_until timestamptz,
  expected_arrival timestamptz,
  expected_departure timestamptz,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  check_in_access_point_id uuid REFERENCES access_points(id),
  check_out_access_point_id uuid REFERENCES access_points(id),
  checked_in_by uuid REFERENCES users(id) ON DELETE SET NULL,
  checked_out_by uuid REFERENCES users(id) ON DELETE SET NULL,
  companions_count smallint NOT NULL DEFAULT 0,
  vehicle_plate varchar(15),
  vehicle_type vehicle_type,
  qr_token varchar(64) NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  qr_expires_at timestamptz,
  id_photo_url text,
  denied_reason text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (checked_out_at IS NULL OR checked_in_at IS NULL OR checked_out_at >= checked_in_at)
);
CREATE UNIQUE INDEX ux_visits_qr ON visits (qr_token);
CREATE INDEX ix_visits_unit ON visits (complex_id, unit_id, created_at DESC);
CREATE INDEX ix_visits_open ON visits (complex_id, checked_in_at) WHERE status = 'checked_in';
CREATE INDEX ix_visits_expected ON visits (complex_id, expected_arrival) WHERE status IN ('preauthorized','expected');

CREATE TABLE visit_companions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  visit_id uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  full_name varchar(200) NOT NULL,
  document_type id_document_type,
  document_number varchar(30),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE moving_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id),
  requested_by_person_id uuid REFERENCES persons(id),
  invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  movement_type varchar(10) NOT NULL CHECK (movement_type IN ('move_in','move_out')),
  requested_date date NOT NULL,
  start_time time,
  end_time time,
  moving_company varchar(150),
  driver_name varchar(150),
  driver_phone varchar(30),
  vehicle_plates text[] NOT NULL DEFAULT '{}',
  helpers_count smallint NOT NULL DEFAULT 0,
  elevator_reserved boolean NOT NULL DEFAULT false,
  status moving_status NOT NULL DEFAULT 'requested',
  deposit_amount numeric(14,2) NOT NULL DEFAULT 0,
  deposit_status deposit_status NOT NULL DEFAULT 'not_required',
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejection_reason text,
  started_at timestamptz,
  completed_at timestamptz,
  damage_notes text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE external_worker_permits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid REFERENCES units(id),
  visitor_id uuid NOT NULL REFERENCES visitors(id),
  requested_by_person_id uuid REFERENCES persons(id),
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  company_name varchar(150),
  work_description text NOT NULL,
  tools_declared text,
  start_date date NOT NULL,
  end_date date NOT NULL,
  allowed_from time,
  allowed_until time,
  arl_provider varchar(100),
  arl_valid_until date,
  social_security_valid_until date,
  status permit_status NOT NULL DEFAULT 'pending',
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date >= start_date)
);

-- Historial de accesos (alto volumen) -> particionado por mes
CREATE TABLE access_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  access_point_id uuid REFERENCES access_points(id) ON DELETE SET NULL,
  direction access_direction NOT NULL,
  method access_method NOT NULL DEFAULT 'manual',
  result access_result NOT NULL DEFAULT 'granted',
  subject_type access_subject NOT NULL,
  person_id uuid REFERENCES persons(id) ON DELETE SET NULL,
  visitor_id uuid REFERENCES visitors(id) ON DELETE SET NULL,
  visit_id uuid REFERENCES visits(id) ON DELETE SET NULL,
  employee_id uuid,                                         -- FK se agrega con RRHH
  vehicle_id uuid REFERENCES vehicles(id) ON DELETE SET NULL,
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  plate varchar(15),
  device_id varchar(60),
  confidence numeric(5,2),
  snapshot_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  registered_by uuid REFERENCES users(id) ON DELETE SET NULL,
  denial_reason varchar(255),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, occurred_at)
) PARTITION BY RANGE (occurred_at);
CREATE TABLE access_events_default PARTITION OF access_events DEFAULT;
CREATE INDEX ix_access_events_complex_time ON access_events (complex_id, occurred_at DESC);
CREATE INDEX ix_access_events_person ON access_events (person_id, occurred_at DESC);
CREATE INDEX ix_access_events_plate ON access_events (complex_id, plate, occurred_at DESC) WHERE plate IS NOT NULL;

CREATE TABLE access_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  alert_type alert_type NOT NULL,
  severity alert_severity NOT NULL DEFAULT 'medium',
  status alert_status NOT NULL DEFAULT 'open',
  access_point_id uuid REFERENCES access_points(id) ON DELETE SET NULL,
  visit_id uuid REFERENCES visits(id) ON DELETE SET NULL,
  visitor_id uuid REFERENCES visitors(id) ON DELETE SET NULL,
  vehicle_id uuid REFERENCES vehicles(id) ON DELETE SET NULL,
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  plate varchar(15),
  message text NOT NULL,
  triggered_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_by uuid REFERENCES users(id) ON DELETE SET NULL,
  acknowledged_at timestamptz,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  resolution_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_access_alerts_open ON access_alerts (complex_id, triggered_at DESC) WHERE status IN ('open','acknowledged');

CREATE TABLE visitor_parking_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  parking_space_id uuid REFERENCES parking_spaces(id) ON DELETE SET NULL,
  visit_id uuid REFERENCES visits(id) ON DELETE SET NULL,
  plate varchar(15) NOT NULL,
  vehicle_type vehicle_type NOT NULL DEFAULT 'car',
  entered_at timestamptz NOT NULL DEFAULT now(),
  exited_at timestamptz,
  fee_amount numeric(14,2) NOT NULL DEFAULT 0,
  registered_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (exited_at IS NULL OR exited_at >= entered_at)
);
CREATE INDEX ix_visitor_parking_open ON visitor_parking_sessions (complex_id, parking_space_id) WHERE exited_at IS NULL;

-- =====================================================================
-- 16. CORRESPONDENCIA Y DOMICILIOS (paquetes)
-- =====================================================================
CREATE TABLE packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id),               -- vivienda destinataria
  recipient_person_id uuid REFERENCES persons(id),
  recipient_name varchar(200),
  package_type package_type NOT NULL DEFAULT 'package',
  carrier_name varchar(100),                                -- empresa transportadora
  tracking_number varchar(100),                             -- número de guía
  description varchar(255),
  is_perishable boolean NOT NULL DEFAULT false,
  requires_signature boolean NOT NULL DEFAULT false,
  status package_status NOT NULL DEFAULT 'received',
  received_at timestamptz NOT NULL DEFAULT now(),
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  access_point_id uuid REFERENCES access_points(id) ON DELETE SET NULL,
  storage_location varchar(100),
  pickup_code varchar(12),
  notified_at timestamptz,
  delivered_at timestamptz,
  delivered_to_person_id uuid REFERENCES persons(id),
  delivered_to_name varchar(200),
  delivered_by uuid REFERENCES users(id) ON DELETE SET NULL,
  signature_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  returned_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_packages_pending ON packages (complex_id, unit_id, received_at DESC) WHERE status IN ('received','notified');
CREATE INDEX ix_packages_tracking ON packages (complex_id, tracking_number);


-- =====================================================================
-- 17. EMPLEADOS Y RECURSOS HUMANOS
-- =====================================================================
CREATE TABLE job_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  code varchar(30) NOT NULL,
  name varchar(120) NOT NULL,
  category position_category NOT NULL DEFAULT 'other',
  description text,
  base_salary numeric(14,2),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_job_positions_code ON job_positions (complex_id, code) WHERE deleted_at IS NULL;

CREATE TABLE employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons(id),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  position_id uuid REFERENCES job_positions(id),
  supervisor_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
  provider_id uuid REFERENCES providers(id),                -- empresa de vigilancia/aseo si es tercerizado
  employee_code varchar(30) NOT NULL,
  employment_origin employment_origin NOT NULL DEFAULT 'direct',
  employment_status employment_status NOT NULL DEFAULT 'active',
  hire_date date,
  termination_date date,
  termination_reason text,
  eps_name varchar(100),
  pension_fund varchar(100),
  arl_name varchar(100),
  severance_fund varchar(100),                              -- cesantías
  compensation_fund varchar(100),                           -- caja de compensación
  bank_name varchar(100),
  bank_account_type bank_account_type,
  bank_account_number varchar(40),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (employment_origin <> 'outsourced' OR provider_id IS NOT NULL),
  CHECK (termination_date IS NULL OR hire_date IS NULL OR termination_date >= hire_date)
);
CREATE UNIQUE INDEX ux_employees_code ON employees (complex_id, employee_code) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX ux_employees_person ON employees (complex_id, person_id) WHERE deleted_at IS NULL;
ALTER TABLE access_events ADD CONSTRAINT fk_access_events_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL;

CREATE TABLE employment_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  position_id uuid REFERENCES job_positions(id),
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  contract_type labor_contract_type NOT NULL,
  salary_type salary_type NOT NULL DEFAULT 'ordinary',
  status contract_status NOT NULL DEFAULT 'active',
  start_date date NOT NULL,
  end_date date,
  base_salary numeric(14,2) NOT NULL CHECK (base_salary >= 0),
  receives_transport_allowance boolean NOT NULL DEFAULT true,
  weekly_hours numeric(4,1) NOT NULL DEFAULT 44,
  arl_risk_class smallint CHECK (arl_risk_class BETWEEN 1 AND 5),
  trial_period_end date,
  signed_at date,
  terminated_at date,
  termination_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX ux_employment_contracts_active ON employment_contracts (employee_id) WHERE status = 'active' AND deleted_at IS NULL;

CREATE TABLE employee_history_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  event_type employee_event_type NOT NULL,
  event_date date NOT NULL,
  description text,
  from_value jsonb,
  to_value jsonb,
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE work_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  code varchar(20) NOT NULL,
  name varchar(100) NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,                                   -- si end < start cruza medianoche
  break_minutes smallint NOT NULL DEFAULT 0,
  is_night boolean NOT NULL DEFAULT false,
  color varchar(9),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_work_shifts_code ON work_shifts (complex_id, code) WHERE deleted_at IS NULL;

CREATE TABLE employee_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES work_shifts(id),
  work_date date NOT NULL,
  post_access_point_id uuid REFERENCES access_points(id) ON DELETE SET NULL,
  post_description varchar(150),
  status shift_status NOT NULL DEFAULT 'scheduled',
  replaced_by_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_employee_shifts ON employee_shifts (employee_id, shift_id, work_date) WHERE deleted_at IS NULL;
CREATE INDEX ix_employee_shifts_date ON employee_shifts (complex_id, work_date);

CREATE TABLE attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  employee_shift_id uuid REFERENCES employee_shifts(id) ON DELETE SET NULL,
  work_date date NOT NULL,
  check_in_at timestamptz,
  check_out_at timestamptz,
  check_in_source attendance_source NOT NULL DEFAULT 'manual',
  check_out_source attendance_source,
  worked_minutes int,
  status attendance_status NOT NULL DEFAULT 'present',
  latitude numeric(9,6),
  longitude numeric(9,6),
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (check_out_at IS NULL OR check_in_at IS NULL OR check_out_at >= check_in_at)
);
CREATE INDEX ix_attendance_employee_date ON attendance_records (employee_id, work_date);

CREATE OR REPLACE FUNCTION app.trg_attendance_minutes() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF NEW.check_in_at IS NOT NULL AND NEW.check_out_at IS NOT NULL THEN
    NEW.worked_minutes := (extract(epoch FROM (NEW.check_out_at - NEW.check_in_at)) / 60)::int;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_attendance_minutes BEFORE INSERT OR UPDATE OF check_in_at, check_out_at ON attendance_records
  FOR EACH ROW EXECUTE FUNCTION app.trg_attendance_minutes();

CREATE TABLE employee_novelties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  novelty_type novelty_type NOT NULL,
  novelty_date date NOT NULL DEFAULT current_date,
  description text NOT NULL,
  affects_payroll boolean NOT NULL DEFAULT false,
  amount numeric(14,2),
  reported_by uuid REFERENCES users(id) ON DELETE SET NULL,
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type leave_type NOT NULL,                           -- vacaciones, incapacidades, licencias
  start_date date NOT NULL,
  end_date date NOT NULL,
  days_count numeric(5,1) NOT NULL,
  is_paid boolean NOT NULL DEFAULT true,
  status approval_status NOT NULL DEFAULT 'pending',
  reason text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejection_reason text,
  certificate_document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date >= start_date)
);
CREATE INDEX ix_leave_requests_range ON leave_requests (complex_id, start_date, end_date);

CREATE TABLE vacation_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  days_earned numeric(5,1) NOT NULL DEFAULT 15,
  days_taken numeric(5,1) NOT NULL DEFAULT 0,
  days_compensated numeric(5,1) NOT NULL DEFAULT 0,
  days_balance numeric(5,1) GENERATED ALWAYS AS (days_earned - days_taken - days_compensated) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (employee_id, period_start)
);

CREATE TABLE payroll_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  period_type payroll_period_type NOT NULL DEFAULT 'monthly',
  period_start date NOT NULL,
  period_end date NOT NULL,
  payment_date date,
  status payroll_status NOT NULL DEFAULT 'draft',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (complex_id, period_type, period_start),
  CHECK (period_end >= period_start)
);

CREATE TABLE overtime_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  payroll_period_id uuid REFERENCES payroll_periods(id) ON DELETE SET NULL,
  work_date date NOT NULL,
  overtime_type overtime_type NOT NULL,
  hours numeric(5,2) NOT NULL CHECK (hours > 0),
  multiplier numeric(4,2),                                  -- 1.25, 1.75, 2.00, 2.50...
  hourly_rate numeric(14,2),
  amount numeric(14,2),
  status approval_status NOT NULL DEFAULT 'pending',
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_overtime_employee ON overtime_records (employee_id, work_date);

-- Nómina interna (administración laboral). La liquidación legal completa puede delegarse a un software de nómina.
CREATE TABLE payroll_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  payroll_period_id uuid NOT NULL REFERENCES payroll_periods(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id),
  contract_id uuid REFERENCES employment_contracts(id),
  expense_id uuid REFERENCES expenses(id) ON DELETE SET NULL,
  base_salary numeric(14,2) NOT NULL DEFAULT 0,
  days_worked numeric(5,1) NOT NULL DEFAULT 30,
  earnings_total numeric(14,2) NOT NULL DEFAULT 0,
  deductions_total numeric(14,2) NOT NULL DEFAULT 0,
  employer_contributions_total numeric(14,2) NOT NULL DEFAULT 0,
  provisions_total numeric(14,2) NOT NULL DEFAULT 0,
  net_pay numeric(14,2) GENERATED ALWAYS AS (earnings_total - deductions_total) STORED,
  status payroll_status NOT NULL DEFAULT 'draft',
  paid_at timestamptz,
  payment_method payment_method,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (payroll_period_id, employee_id)
);

CREATE TABLE payroll_entry_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  payroll_entry_id uuid NOT NULL REFERENCES payroll_entries(id) ON DELETE CASCADE,
  item_type payroll_item_type NOT NULL,
  concept_code varchar(40) NOT NULL,                        -- salary, transport, health, pension, overtime...
  name varchar(150) NOT NULL,
  base_amount numeric(14,2),
  rate numeric(8,4),
  amount numeric(14,2) NOT NULL,
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE payslips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  payroll_entry_id uuid NOT NULL UNIQUE REFERENCES payroll_entries(id) ON DELETE CASCADE,
  payslip_number varchar(30) NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  sent_at timestamptz,
  viewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (complex_id, payslip_number)
);

-- =====================================================================
-- 18. MANTENIMIENTO, REPARACIONES Y ÓRDENES DE TRABAJO
-- =====================================================================
CREATE TABLE maintenance_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  code varchar(30) NOT NULL,
  name varchar(120) NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_maintenance_categories_code ON maintenance_categories (complex_id, code) WHERE deleted_at IS NULL;

-- Equipos: ascensores, bombas, plantas eléctricas, cámaras, puertas, sistemas contra incendio...
CREATE TABLE assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  category_id uuid REFERENCES maintenance_categories(id),
  building_id uuid REFERENCES buildings(id) ON DELETE SET NULL,
  common_area_id uuid REFERENCES common_areas(id) ON DELETE SET NULL,
  provider_id uuid REFERENCES providers(id) ON DELETE SET NULL,
  contract_id uuid REFERENCES contracts(id) ON DELETE SET NULL,
  code varchar(40) NOT NULL,
  name varchar(150) NOT NULL,
  brand varchar(80),
  model varchar(80),
  serial_number varchar(80),
  location_description varchar(255),
  status asset_status NOT NULL DEFAULT 'operational',
  purchase_date date,
  installation_date date,
  purchase_value numeric(16,2),
  warranty_until date,
  useful_life_years smallint,
  last_maintenance_date date,
  next_maintenance_date date,
  qr_code varchar(60),
  specifications jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_assets_code ON assets (complex_id, code) WHERE deleted_at IS NULL;
CREATE INDEX ix_assets_next_maint ON assets (complex_id, next_maintenance_date) WHERE deleted_at IS NULL;

CREATE TABLE maintenance_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  asset_id uuid REFERENCES assets(id) ON DELETE CASCADE,
  category_id uuid REFERENCES maintenance_categories(id),
  assigned_provider_id uuid REFERENCES providers(id) ON DELETE SET NULL,
  assigned_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
  title varchar(200) NOT NULL,
  description text,
  interval_value int NOT NULL CHECK (interval_value > 0),
  interval_unit interval_unit NOT NULL DEFAULT 'month',
  start_date date NOT NULL DEFAULT current_date,
  last_done_date date,
  next_due_date date,
  advance_notice_days smallint NOT NULL DEFAULT 7,
  estimated_cost numeric(14,2),
  estimated_duration_minutes int,
  priority priority_level NOT NULL DEFAULT 'medium',
  checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_maintenance_plans_due ON maintenance_plans (complex_id, next_due_date) WHERE is_active AND deleted_at IS NULL;

CREATE TABLE maintenance_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  request_number varchar(30) NOT NULL,
  category_id uuid REFERENCES maintenance_categories(id),
  asset_id uuid REFERENCES assets(id) ON DELETE SET NULL,
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  building_id uuid REFERENCES buildings(id) ON DELETE SET NULL,
  common_area_id uuid REFERENCES common_areas(id) ON DELETE SET NULL,
  requested_by_person_id uuid REFERENCES persons(id),
  location_description varchar(255),
  title varchar(200) NOT NULL,
  description text,
  priority priority_level NOT NULL DEFAULT 'medium',
  status maintenance_request_status NOT NULL DEFAULT 'open',
  reported_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  rejection_reason text,
  pqrs_request_id uuid,                                     -- FK se agrega con PQRS
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_maintenance_requests_number ON maintenance_requests (complex_id, request_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_maintenance_requests_open ON maintenance_requests (complex_id, status) WHERE status IN ('open','reviewed','approved');

CREATE TABLE work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  order_number varchar(30) NOT NULL,
  maintenance_request_id uuid REFERENCES maintenance_requests(id) ON DELETE SET NULL,
  maintenance_plan_id uuid REFERENCES maintenance_plans(id) ON DELETE SET NULL,
  asset_id uuid REFERENCES assets(id) ON DELETE SET NULL,
  category_id uuid REFERENCES maintenance_categories(id),
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  common_area_id uuid REFERENCES common_areas(id) ON DELETE SET NULL,
  assigned_provider_id uuid REFERENCES providers(id) ON DELETE SET NULL,
  contract_id uuid REFERENCES contracts(id) ON DELETE SET NULL,
  expense_id uuid REFERENCES expenses(id) ON DELETE SET NULL,
  order_type work_order_type NOT NULL DEFAULT 'corrective',
  title varchar(200) NOT NULL,
  description text,
  location_description varchar(255),
  priority priority_level NOT NULL DEFAULT 'medium',
  status work_order_status NOT NULL DEFAULT 'draft',
  scheduled_start_at timestamptz,
  scheduled_end_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  estimated_cost numeric(14,2),
  budget_amount numeric(14,2),
  final_cost numeric(14,2),
  completion_notes text,
  verified_by uuid REFERENCES users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  satisfaction_rating smallint CHECK (satisfaction_rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (scheduled_end_at IS NULL OR scheduled_start_at IS NULL OR scheduled_end_at >= scheduled_start_at)
);
CREATE UNIQUE INDEX ux_work_orders_number ON work_orders (complex_id, order_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_work_orders_status ON work_orders (complex_id, status, priority);
CREATE INDEX ix_work_orders_asset ON work_orders (asset_id, completed_at DESC);

ALTER TABLE expenses ADD CONSTRAINT fk_expenses_work_order FOREIGN KEY (work_order_id) REFERENCES work_orders(id) ON DELETE SET NULL;

CREATE TABLE work_order_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  work_order_id uuid NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id),
  role varchar(20) NOT NULL DEFAULT 'assistant' CHECK (role IN ('lead','assistant')),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  hours_worked numeric(6,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (work_order_id, employee_id)
);

CREATE TABLE work_order_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  work_order_id uuid NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  description varchar(255) NOT NULL,
  is_completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE work_order_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  work_order_id uuid NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  provider_id uuid REFERENCES providers(id) ON DELETE SET NULL,
  cost_type cost_type NOT NULL DEFAULT 'material',
  description varchar(255) NOT NULL,
  quantity numeric(12,3) NOT NULL DEFAULT 1,
  unit_cost numeric(14,2) NOT NULL,
  total_cost numeric(16,2) GENERATED ALWAYS AS (round(quantity * unit_cost, 2)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

-- Actualiza final_cost de la orden con la suma de sus costos
CREATE OR REPLACE FUNCTION app.trg_work_order_costs() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE v_id uuid := COALESCE(NEW.work_order_id, OLD.work_order_id);
BEGIN
  UPDATE work_orders SET final_cost = (SELECT COALESCE(SUM(total_cost), 0) FROM work_order_costs WHERE work_order_id = v_id AND deleted_at IS NULL)
   WHERE id = v_id;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_work_order_costs AFTER INSERT OR UPDATE OR DELETE ON work_order_costs
  FOR EACH ROW EXECUTE FUNCTION app.trg_work_order_costs();

CREATE TABLE employee_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  work_order_id uuid REFERENCES work_orders(id) ON DELETE SET NULL,
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  title varchar(200) NOT NULL,
  description text,
  location_description varchar(255),
  priority priority_level NOT NULL DEFAULT 'medium',
  status task_status NOT NULL DEFAULT 'pending',
  due_at timestamptz,
  completed_at timestamptz,
  recurrence_rule text,                                     -- RRULE iCal
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_employee_tasks_open ON employee_tasks (employee_id, due_at) WHERE status IN ('pending','in_progress','overdue');

-- Calificación de proveedores (por orden de trabajo o contrato)
CREATE TABLE provider_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  work_order_id uuid REFERENCES work_orders(id) ON DELETE SET NULL,
  contract_id uuid REFERENCES contracts(id) ON DELETE SET NULL,
  rated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE OR REPLACE FUNCTION app.trg_provider_rating() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE v_id uuid := COALESCE(NEW.provider_id, OLD.provider_id);
BEGIN
  UPDATE providers p SET rating_avg = s.a, rating_count = s.c
    FROM (SELECT round(avg(rating)::numeric, 2) AS a, count(*)::int AS c
            FROM provider_ratings WHERE provider_id = v_id AND deleted_at IS NULL) s
   WHERE p.id = v_id;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_provider_rating AFTER INSERT OR UPDATE OR DELETE ON provider_ratings
  FOR EACH ROW EXECUTE FUNCTION app.trg_provider_rating();


-- =====================================================================
-- 19. PQRS (peticiones, quejas, reclamos, sugerencias)
-- =====================================================================
CREATE TABLE pqrs_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES pqrs_categories(id) ON DELETE SET NULL,
  code varchar(30) NOT NULL,
  name varchar(150) NOT NULL,
  default_sla_hours int,
  default_assignee_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_pqrs_categories_code ON pqrs_categories (complex_id, code) WHERE deleted_at IS NULL;

CREATE TABLE incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  incident_number varchar(30) NOT NULL,
  incident_type incident_type NOT NULL DEFAULT 'other',
  severity alert_severity NOT NULL DEFAULT 'low',
  status incident_status NOT NULL DEFAULT 'reported',
  occurred_at timestamptz NOT NULL DEFAULT now(),
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  building_id uuid REFERENCES buildings(id) ON DELETE SET NULL,
  common_area_id uuid REFERENCES common_areas(id) ON DELETE SET NULL,
  location_description varchar(255),
  reported_by_person_id uuid REFERENCES persons(id),
  reported_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  title varchar(200) NOT NULL,
  description text NOT NULL,
  resolution text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_incidents_number ON incidents (complex_id, incident_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_incidents_unit ON incidents (complex_id, unit_id, occurred_at DESC);

CREATE TABLE incident_parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  person_id uuid REFERENCES persons(id),
  unit_id uuid REFERENCES units(id),
  full_name varchar(200),
  role party_role NOT NULL,
  statement text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (person_id IS NOT NULL OR full_name IS NOT NULL)
);

CREATE TABLE pqrs_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  ticket_number varchar(30) NOT NULL,
  request_type pqrs_type NOT NULL,
  category_id uuid REFERENCES pqrs_categories(id),
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  requester_person_id uuid REFERENCES persons(id),
  maintenance_request_id uuid REFERENCES maintenance_requests(id) ON DELETE SET NULL,
  incident_id uuid REFERENCES incidents(id) ON DELETE SET NULL,
  assigned_to_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  channel request_channel NOT NULL DEFAULT 'app',
  is_anonymous boolean NOT NULL DEFAULT false,
  is_confidential boolean NOT NULL DEFAULT false,
  subject varchar(255) NOT NULL,
  description text NOT NULL,
  priority priority_level NOT NULL DEFAULT 'medium',
  status pqrs_status NOT NULL DEFAULT 'new',
  assigned_at timestamptz,
  due_at timestamptz,                                       -- vencimiento del SLA
  first_response_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  resolution_summary text,
  reopened_count smallint NOT NULL DEFAULT 0,
  satisfaction_rating smallint CHECK (satisfaction_rating BETWEEN 1 AND 5),
  satisfaction_comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (is_anonymous OR requester_person_id IS NOT NULL OR channel <> 'app')
);
CREATE UNIQUE INDEX ux_pqrs_ticket ON pqrs_requests (complex_id, ticket_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_pqrs_open ON pqrs_requests (complex_id, status, due_at) WHERE status NOT IN ('resolved','closed','rejected') AND deleted_at IS NULL;
CREATE INDEX ix_pqrs_requester ON pqrs_requests (requester_person_id, created_at DESC);

ALTER TABLE maintenance_requests ADD CONSTRAINT fk_maintenance_requests_pqrs FOREIGN KEY (pqrs_request_id) REFERENCES pqrs_requests(id) ON DELETE SET NULL;

CREATE TABLE pqrs_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES pqrs_requests(id) ON DELETE CASCADE,
  author_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  author_person_id uuid REFERENCES persons(id) ON DELETE SET NULL,
  body text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false,               -- visible solo para administración
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE pqrs_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES pqrs_requests(id) ON DELETE CASCADE,
  responded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  response_text text NOT NULL,
  channel request_channel NOT NULL DEFAULT 'app',
  is_final boolean NOT NULL DEFAULT false,
  sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE pqrs_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES pqrs_requests(id) ON DELETE CASCADE,
  from_status pqrs_status,
  to_status pqrs_status NOT NULL,
  changed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  notes text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_pqrs_history_request ON pqrs_status_history (request_id, changed_at);

-- Historial de seguimiento automático
CREATE OR REPLACE FUNCTION app.trg_pqrs_status_history() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO pqrs_status_history (complex_id, request_id, from_status, to_status, changed_by)
    VALUES (NEW.complex_id, NEW.id, NULL, NEW.status, app.current_user_id());
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO pqrs_status_history (complex_id, request_id, from_status, to_status, changed_by)
    VALUES (NEW.complex_id, NEW.id, OLD.status, NEW.status, app.current_user_id());
    IF NEW.status = 'reopened' THEN
      UPDATE pqrs_requests SET reopened_count = reopened_count + 1 WHERE id = NEW.id;
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_pqrs_status_history AFTER INSERT OR UPDATE OF status ON pqrs_requests
  FOR EACH ROW EXECUTE FUNCTION app.trg_pqrs_status_history();

-- Encuestas de satisfacción
CREATE TABLE surveys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  title varchar(200) NOT NULL,
  description text,
  survey_type survey_type NOT NULL DEFAULT 'general',
  status survey_status NOT NULL DEFAULT 'draft',
  is_anonymous boolean NOT NULL DEFAULT false,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE survey_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  survey_id uuid NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  question_text varchar(500) NOT NULL,
  question_type question_type NOT NULL DEFAULT 'rating',
  options jsonb,
  is_required boolean NOT NULL DEFAULT true,
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE survey_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  survey_id uuid NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  respondent_person_id uuid REFERENCES persons(id),
  pqrs_request_id uuid REFERENCES pqrs_requests(id) ON DELETE SET NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE survey_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  response_id uuid NOT NULL REFERENCES survey_responses(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES survey_questions(id) ON DELETE CASCADE,
  answer_text text,
  answer_number numeric(10,2),
  answer_options jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (response_id, question_id)
);

-- =====================================================================
-- 20. CONVIVENCIA: SANCIONES Y DEBIDO PROCESO (Ley 675 de 2001, art. 59)
-- =====================================================================
CREATE TABLE sanction_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  case_number varchar(30) NOT NULL,
  incident_id uuid REFERENCES incidents(id) ON DELETE SET NULL,
  unit_id uuid NOT NULL REFERENCES units(id),
  accused_person_id uuid REFERENCES persons(id),
  fine_invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  regulation_reference varchar(255),                        -- artículo del reglamento infringido
  allegation text NOT NULL,
  status sanction_status NOT NULL DEFAULT 'opened',
  opened_at timestamptz NOT NULL DEFAULT now(),
  opened_by uuid REFERENCES users(id) ON DELETE SET NULL,
  notified_at timestamptz,
  defense_deadline date,
  hearing_at timestamptz,
  deciding_body deciding_body,
  decided_at timestamptz,
  decision_summary text,
  sanction_type sanction_type,
  fine_amount numeric(16,2),
  restriction_until date,
  appeal_deadline date,
  appealed_at timestamptz,
  appeal_resolution text,
  closed_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_sanction_cases_number ON sanction_cases (complex_id, case_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_sanction_cases_unit ON sanction_cases (complex_id, unit_id);

CREATE TABLE sanction_case_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES sanction_cases(id) ON DELETE CASCADE,
  event_type sanction_event_type NOT NULL,
  event_at timestamptz NOT NULL DEFAULT now(),
  description text,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

-- =====================================================================
-- 21. ASAMBLEAS, CONSEJO, QUÓRUM Y VOTACIONES
-- =====================================================================
CREATE TABLE governing_body_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons(id),
  position governing_position NOT NULL,
  start_date date NOT NULL,
  end_date date,
  elected_in_assembly_id uuid,                              -- FK se agrega abajo
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX ix_governing_members_active ON governing_body_members (complex_id, position) WHERE is_active AND deleted_at IS NULL;

CREATE TABLE assemblies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  assembly_number varchar(30) NOT NULL,
  assembly_type assembly_type NOT NULL DEFAULT 'ordinary',
  modality assembly_modality NOT NULL DEFAULT 'in_person',
  title varchar(200) NOT NULL,
  description text,
  fiscal_year smallint,
  location varchar(255),
  meeting_url text,
  convened_at timestamptz,                                  -- fecha de la convocatoria
  convened_by uuid REFERENCES users(id) ON DELETE SET NULL,
  first_call_at timestamptz,
  second_call_at timestamptz,
  status assembly_status NOT NULL DEFAULT 'draft',
  quorum_required_pct numeric(7,4) NOT NULL DEFAULT 50.0001,
  quorum_reached_pct numeric(7,4),
  quorum_reached_at timestamptz,
  total_units_snapshot int,
  total_coefficient_snapshot numeric(12,9),
  started_at timestamptz,
  ended_at timestamptz,
  president_person_id uuid REFERENCES persons(id),
  secretary_person_id uuid REFERENCES persons(id),
  minutes_document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_assemblies_number ON assemblies (complex_id, assembly_number) WHERE deleted_at IS NULL;
CREATE INDEX ix_assemblies_date ON assemblies (complex_id, first_call_at DESC);

ALTER TABLE governing_body_members ADD CONSTRAINT fk_governing_assembly FOREIGN KEY (elected_in_assembly_id) REFERENCES assemblies(id) ON DELETE SET NULL;
ALTER TABLE fee_schedules ADD CONSTRAINT fk_fee_schedules_assembly FOREIGN KEY (approved_in_assembly_id) REFERENCES assemblies(id) ON DELETE SET NULL;
ALTER TABLE budgets ADD CONSTRAINT fk_budgets_assembly FOREIGN KEY (approved_in_assembly_id) REFERENCES assemblies(id) ON DELETE SET NULL;

CREATE TABLE assembly_agenda_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  assembly_id uuid NOT NULL REFERENCES assemblies(id) ON DELETE CASCADE,
  item_order smallint NOT NULL,
  title varchar(255) NOT NULL,
  description text,
  requires_vote boolean NOT NULL DEFAULT false,
  presenter_person_id uuid REFERENCES persons(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  UNIQUE (assembly_id, item_order)
);

-- Poderes de representación
CREATE TABLE assembly_proxies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  assembly_id uuid NOT NULL REFERENCES assemblies(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id),
  grantor_person_id uuid NOT NULL REFERENCES persons(id),   -- propietario que otorga
  proxy_person_id uuid NOT NULL REFERENCES persons(id),     -- apoderado
  status proxy_status NOT NULL DEFAULT 'pending',
  granted_at date NOT NULL DEFAULT current_date,
  valid_until date,
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  validated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  validated_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_assembly_proxies_unit ON assembly_proxies (assembly_id, unit_id) WHERE status IN ('pending','validated') AND deleted_at IS NULL;

-- Asistencia (una por unidad privada, con el coeficiente congelado)
CREATE TABLE assembly_attendances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  assembly_id uuid NOT NULL REFERENCES assemblies(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units(id),
  attendee_person_id uuid NOT NULL REFERENCES persons(id),
  attendance_type attendance_type NOT NULL DEFAULT 'owner',
  proxy_id uuid REFERENCES assembly_proxies(id) ON DELETE SET NULL,
  coefficient numeric(12,9) NOT NULL,
  has_voting_right boolean NOT NULL DEFAULT true,           -- propietarios en mora no votan (Ley 675, art. 37)
  voting_restriction_reason varchar(255),
  is_virtual boolean NOT NULL DEFAULT false,
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  checked_out_at timestamptz,
  signature_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_assembly_attendance_unit ON assembly_attendances (assembly_id, unit_id) WHERE deleted_at IS NULL;

CREATE TABLE assembly_quorum_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  assembly_id uuid NOT NULL REFERENCES assemblies(id) ON DELETE CASCADE,
  taken_at timestamptz NOT NULL DEFAULT now(),
  present_units int NOT NULL,
  present_coefficient numeric(12,9) NOT NULL,
  quorum_pct numeric(7,4) NOT NULL,
  quorum_met boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE votings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  assembly_id uuid NOT NULL REFERENCES assemblies(id) ON DELETE CASCADE,
  agenda_item_id uuid REFERENCES assembly_agenda_items(id) ON DELETE SET NULL,
  title varchar(255) NOT NULL,
  description text,
  voting_type voting_type NOT NULL DEFAULT 'simple_majority',
  vote_basis voting_basis NOT NULL DEFAULT 'coefficient',
  required_majority_pct numeric(7,4),
  legal_basis varchar(255),                                 -- ej. Ley 675 art. 45
  is_secret boolean NOT NULL DEFAULT false,
  status voting_status NOT NULL DEFAULT 'draft',
  opened_at timestamptz,
  closed_at timestamptz,
  result voting_result NOT NULL DEFAULT 'pending',
  total_votes_cast int,
  total_coefficient_cast numeric(12,9),
  result_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE voting_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  voting_id uuid NOT NULL REFERENCES votings(id) ON DELETE CASCADE,
  label varchar(200) NOT NULL,
  description text,
  candidate_person_id uuid REFERENCES persons(id),
  option_kind varchar(12) NOT NULL DEFAULT 'choice' CHECK (option_kind IN ('choice','abstention','blank')),
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  voting_id uuid NOT NULL REFERENCES votings(id) ON DELETE CASCADE,
  option_id uuid NOT NULL REFERENCES voting_options(id),
  attendance_id uuid NOT NULL REFERENCES assembly_attendances(id),
  unit_id uuid NOT NULL REFERENCES units(id),
  coefficient_weight numeric(12,9) NOT NULL,
  cast_by_person_id uuid REFERENCES persons(id),
  is_proxy_vote boolean NOT NULL DEFAULT false,
  cast_at timestamptz NOT NULL DEFAULT now(),
  ip_address inet,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (voting_id, unit_id)                               -- un voto por unidad privada
);

-- Compromisos y seguimiento de decisiones
CREATE TABLE assembly_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  assembly_id uuid NOT NULL REFERENCES assemblies(id) ON DELETE CASCADE,
  voting_id uuid REFERENCES votings(id) ON DELETE SET NULL,
  decision_number varchar(30),
  title varchar(255) NOT NULL,
  description text,
  responsible_person_id uuid REFERENCES persons(id),
  responsible_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  due_date date,
  status decision_status NOT NULL DEFAULT 'pending',
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_assembly_decisions_open ON assembly_decisions (complex_id, due_date) WHERE status IN ('pending','in_progress','overdue');

CREATE TABLE assembly_decision_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  decision_id uuid NOT NULL REFERENCES assembly_decisions(id) ON DELETE CASCADE,
  note text NOT NULL,
  progress_pct smallint CHECK (progress_pct BETWEEN 0 AND 100),
  reported_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

-- Cálculo de quórum con los datos de asistencia
CREATE OR REPLACE FUNCTION app.assembly_quorum(p_assembly_id uuid)
RETURNS TABLE (present_units int, present_coefficient numeric, quorum_pct numeric, quorum_met boolean)
LANGUAGE sql STABLE AS
$$
  SELECT count(*)::int, COALESCE(sum(a.coefficient), 0), COALESCE(sum(a.coefficient), 0),
         COALESCE(sum(a.coefficient), 0) >= (SELECT quorum_required_pct FROM assemblies WHERE id = p_assembly_id)
    FROM assembly_attendances a
   WHERE a.assembly_id = p_assembly_id AND a.deleted_at IS NULL AND a.checked_out_at IS NULL
$$;

-- Resultado de una votación por opción (ponderado por coeficiente)
CREATE OR REPLACE FUNCTION app.voting_tally(p_voting_id uuid)
RETURNS TABLE (option_id uuid, label text, votes bigint, coefficient numeric)
LANGUAGE sql STABLE AS
$$
  SELECT o.id, o.label::text, count(v.id), COALESCE(sum(v.coefficient_weight), 0)
    FROM voting_options o LEFT JOIN votes v ON v.option_id = o.id
   WHERE o.voting_id = p_voting_id AND o.deleted_at IS NULL
   GROUP BY o.id, o.label, o.sort_order ORDER BY o.sort_order
$$;


-- =====================================================================
-- 22. COMUNICADOS Y NOTIFICACIONES
-- =====================================================================
CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  title varchar(255) NOT NULL,
  body text NOT NULL,
  announcement_type announcement_type NOT NULL DEFAULT 'general',
  priority priority_level NOT NULL DEFAULT 'medium',
  audience_type audience_type NOT NULL DEFAULT 'all',
  status announcement_status NOT NULL DEFAULT 'draft',
  is_pinned boolean NOT NULL DEFAULT false,
  requires_read_confirmation boolean NOT NULL DEFAULT false,
  send_in_app boolean NOT NULL DEFAULT true,
  send_email boolean NOT NULL DEFAULT false,
  send_whatsapp boolean NOT NULL DEFAULT false,
  send_push boolean NOT NULL DEFAULT true,
  scheduled_for timestamptz,
  published_at timestamptz,
  expires_at timestamptz,
  published_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE INDEX ix_announcements_feed ON announcements (complex_id, published_at DESC) WHERE status = 'published' AND deleted_at IS NULL;

-- Segmentación: por torre, piso, vivienda o rol
CREATE TABLE announcement_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  announcement_id uuid NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  target_type audience_type NOT NULL,
  building_id uuid REFERENCES buildings(id) ON DELETE CASCADE,
  floor_id uuid REFERENCES floors(id) ON DELETE CASCADE,
  unit_id uuid REFERENCES units(id) ON DELETE CASCADE,
  role_id uuid REFERENCES roles(id) ON DELETE CASCADE,
  person_id uuid REFERENCES persons(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(building_id, floor_id, unit_id, role_id, person_id) <= 1)
);

-- Confirmación de lectura: quién recibió y leyó cada comunicado
CREATE TABLE announcement_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  announcement_id uuid NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  delivered_at timestamptz,
  read_at timestamptz,
  read_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (announcement_id, person_id)
);
CREATE INDEX ix_announcement_unread ON announcement_recipients (person_id) WHERE read_at IS NULL;

CREATE TABLE notification_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid REFERENCES complexes(id) ON DELETE CASCADE,       -- NULL = plantilla global de la plataforma
  code varchar(80) NOT NULL,
  channel notification_channel NOT NULL,
  language varchar(5) NOT NULL DEFAULT 'es',
  subject varchar(255),
  body text NOT NULL,
  variables jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX ux_notification_templates ON notification_templates
  (COALESCE(complex_id, '00000000-0000-0000-0000-000000000000'::uuid), code, channel, language) WHERE deleted_at IS NULL;

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  person_id uuid REFERENCES persons(id) ON DELETE CASCADE,
  template_id uuid REFERENCES notification_templates(id) ON DELETE SET NULL,
  notification_type notification_type NOT NULL DEFAULT 'system',
  channel notification_channel NOT NULL DEFAULT 'in_app',
  title varchar(255) NOT NULL,
  body text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  entity_type varchar(60),
  entity_id uuid,
  status notification_status NOT NULL DEFAULT 'pending',
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  failed_at timestamptz,
  error_message text,
  attempts smallint NOT NULL DEFAULT 0,
  provider_message_id varchar(150),
  dedupe_key varchar(150),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (user_id IS NOT NULL OR person_id IS NOT NULL)
);
CREATE INDEX ix_notifications_queue ON notifications (scheduled_at) WHERE status IN ('pending','queued');
CREATE INDEX ix_notifications_inbox ON notifications (user_id, created_at DESC) WHERE channel = 'in_app';
CREATE INDEX ix_notifications_person ON notifications (person_id, created_at DESC);
CREATE INDEX ix_notifications_entity ON notifications (entity_type, entity_id);
CREATE UNIQUE INDEX ux_notifications_dedupe ON notifications (dedupe_key, channel, COALESCE(person_id, user_id)) WHERE dedupe_key IS NOT NULL;

CREATE TABLE notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  complex_id uuid REFERENCES complexes(id) ON DELETE CASCADE,
  notification_type notification_type NOT NULL,
  channel notification_channel NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  quiet_hours_start time,
  quiet_hours_end time,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_notification_preferences ON notification_preferences
  (user_id, notification_type, channel, COALESCE(complex_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE TABLE push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform device_platform NOT NULL,
  device_token text NOT NULL UNIQUE,
  device_name varchar(120),
  app_version varchar(20),
  last_seen_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- =====================================================================
-- 23. MAPA INTERACTIVO (constructor visual: se guardan coordenadas y relaciones, no una imagen)
-- =====================================================================
CREATE TABLE map_layers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  building_id uuid REFERENCES buildings(id) ON DELETE CASCADE,      -- NULL = plano general del conjunto
  floor_id uuid REFERENCES floors(id) ON DELETE CASCADE,            -- plano de un piso
  name varchar(120) NOT NULL,
  layer_type varchar(20) NOT NULL DEFAULT 'site' CHECK (layer_type IN ('site','building','floor','parking','amenities')),
  background_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  canvas_width numeric(10,2) NOT NULL DEFAULT 1000,
  canvas_height numeric(10,2) NOT NULL DEFAULT 1000,
  meters_per_unit numeric(10,4),                                    -- escala del lienzo
  sort_order smallint NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE map_elements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  layer_id uuid NOT NULL REFERENCES map_layers(id) ON DELETE CASCADE,
  element_type map_element_type NOT NULL,
  geometry_type map_geometry_type NOT NULL DEFAULT 'rect',
  unit_id uuid REFERENCES units(id) ON DELETE CASCADE,
  building_id uuid REFERENCES buildings(id) ON DELETE CASCADE,
  common_area_id uuid REFERENCES common_areas(id) ON DELETE CASCADE,
  parking_space_id uuid REFERENCES parking_spaces(id) ON DELETE CASCADE,
  access_point_id uuid REFERENCES access_points(id) ON DELETE CASCADE,
  asset_id uuid REFERENCES assets(id) ON DELETE CASCADE,
  label varchar(120),
  x numeric(12,4) NOT NULL DEFAULT 0,
  y numeric(12,4) NOT NULL DEFAULT 0,
  width numeric(12,4),
  height numeric(12,4),
  radius numeric(12,4),
  rotation_deg numeric(6,2) NOT NULL DEFAULT 0,
  geometry jsonb,                                                   -- polígonos / polilíneas (GeoJSON o lista de puntos)
  z_index smallint NOT NULL DEFAULT 0,
  style jsonb NOT NULL DEFAULT '{}'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_visible boolean NOT NULL DEFAULT true,
  is_clickable boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  CHECK (num_nonnulls(unit_id, building_id, common_area_id, parking_space_id, access_point_id, asset_id) <= 1),
  CHECK (geometry_type NOT IN ('polygon','polyline') OR geometry IS NOT NULL)
);
CREATE UNIQUE INDEX ux_map_elements_unit ON map_elements (layer_id, unit_id) WHERE unit_id IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX ux_map_elements_parking ON map_elements (layer_id, parking_space_id) WHERE parking_space_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX ix_map_elements_layer ON map_elements (layer_id, z_index);

-- =====================================================================
-- 24. REPORTES Y ANALÍTICA
-- =====================================================================
CREATE TABLE report_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  report_type varchar(80) NOT NULL,                         -- 'unit_receivables','monthly_financial'...
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb,
  export_format export_format NOT NULL DEFAULT 'xlsx',
  status export_status NOT NULL DEFAULT 'queued',
  file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  started_at timestamptz,
  completed_at timestamptz,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);

CREATE TABLE dashboard_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id uuid NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  snapshot_date date NOT NULL,
  metrics jsonb NOT NULL,                                   -- foto diaria de los KPI para tendencias
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (complex_id, snapshot_date)
);

-- =====================================================================
-- 25. AUDITORÍA (particionada por mes)
-- =====================================================================
CREATE TABLE audit_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  company_id uuid,
  complex_id uuid,
  user_id uuid,
  action varchar(20) NOT NULL,                              -- INSERT, UPDATE, DELETE, LOGIN, EXPORT...
  table_name varchar(63),
  record_id uuid,
  old_data jsonb,
  new_data jsonb,
  changed_fields text[],
  ip_address inet,
  user_agent text,
  request_id varchar(64),
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);
CREATE TABLE audit_logs_default PARTITION OF audit_logs DEFAULT;
CREATE INDEX ix_audit_logs_record ON audit_logs (table_name, record_id, created_at DESC);
CREATE INDEX ix_audit_logs_complex ON audit_logs (complex_id, created_at DESC);
CREATE INDEX ix_audit_logs_user ON audit_logs (user_id, created_at DESC);

-- Trigger genérico de auditoría de cambios (guarda solo los campos modificados en UPDATE)
CREATE OR REPLACE FUNCTION app.audit_row_change() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE
  v_old jsonb; v_new jsonb; v_changed text[]; v_row jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_new := to_jsonb(NEW); v_row := v_new;
  ELSIF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD); v_new := to_jsonb(NEW); v_row := v_new;
    SELECT array_agg(key) INTO v_changed FROM jsonb_each(v_new)
     WHERE key NOT IN ('updated_at','updated_by') AND v_old -> key IS DISTINCT FROM value;
    IF v_changed IS NULL THEN RETURN NULL; END IF;
    SELECT jsonb_object_agg(key, v_old -> key) INTO v_old FROM jsonb_each(v_old) WHERE key = ANY (v_changed);
    SELECT jsonb_object_agg(key, value) INTO v_new FROM jsonb_each(v_new) WHERE key = ANY (v_changed);
  ELSE
    v_old := to_jsonb(OLD); v_row := v_old;
  END IF;
  INSERT INTO audit_logs (company_id, complex_id, user_id, action, table_name, record_id, old_data, new_data, changed_fields, ip_address)
  VALUES (app.current_company_id(), NULLIF(v_row ->> 'complex_id', '')::uuid, app.current_user_id(), TG_OP, TG_TABLE_NAME,
          NULLIF(v_row ->> 'id', '')::uuid, v_old, v_new, v_changed,
          NULLIF(current_setting('app.client_ip', true), '')::inet);
  RETURN NULL;
END $$;

-- Crea particiones mensuales (programar con pg_cron: SELECT app.ensure_monthly_partitions('audit_logs'))
CREATE OR REPLACE FUNCTION app.ensure_monthly_partitions(p_parent regclass, p_months_back int DEFAULT 1, p_months_ahead int DEFAULT 12)
RETURNS void LANGUAGE plpgsql AS
$$
DECLARE m date; v_name text; v_parent text := (SELECT relname FROM pg_class WHERE oid = p_parent);
BEGIN
  FOR i IN -p_months_back .. p_months_ahead LOOP
    m := (date_trunc('month', now()) + make_interval(months => i))::date;
    v_name := format('%s_%s', v_parent, to_char(m, 'YYYY_MM'));
    IF to_regclass(v_name) IS NULL THEN
      EXECUTE format('CREATE TABLE %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L)',
                     v_name, v_parent, m, (m + interval '1 month')::date);
    END IF;
  END LOOP;
END $$;
SELECT app.ensure_monthly_partitions('audit_logs');
SELECT app.ensure_monthly_partitions('access_events');


-- =====================================================================
-- 26. VISTAS DE REPORTES (security_invoker = respetan RLS del usuario que consulta)
-- =====================================================================
CREATE VIEW v_unit_current_owners WITH (security_invoker = true) AS
SELECT o.complex_id, o.unit_id,
       jsonb_agg(jsonb_build_object('person_id', p.id, 'name', p.full_name, 'document', p.document_number,
                                    'percentage', o.ownership_percentage, 'is_primary', o.is_primary)
                 ORDER BY o.is_primary DESC, p.full_name) AS owners
  FROM unit_ownerships o JOIN persons p ON p.id = o.person_id
 WHERE o.end_date IS NULL AND o.deleted_at IS NULL
 GROUP BY o.complex_id, o.unit_id;

CREATE VIEW v_unit_current_residents WITH (security_invoker = true) AS
SELECT oc.complex_id, oc.unit_id,
       jsonb_agg(jsonb_build_object('person_id', p.id, 'name', p.full_name, 'type', oc.resident_type,
                                    'phone', COALESCE(p.mobile, p.phone), 'is_primary_contact', oc.is_primary_contact)
                 ORDER BY oc.is_primary_contact DESC, p.full_name) AS residents,
       count(*) AS residents_count
  FROM unit_occupancies oc JOIN persons p ON p.id = oc.person_id
 WHERE oc.end_date IS NULL AND oc.deleted_at IS NULL
 GROUP BY oc.complex_id, oc.unit_id;

-- Cartera por vivienda con edades de mora
CREATE VIEW v_unit_receivables WITH (security_invoker = true) AS
SELECT i.complex_id, i.unit_id, u.code AS unit_code,
       count(*) AS open_invoices,
       sum(i.balance) AS total_balance,
       COALESCE(sum(i.balance) FILTER (WHERE i.due_date >= current_date), 0) AS current_balance,
       COALESCE(sum(i.balance) FILTER (WHERE i.due_date < current_date), 0) AS overdue_balance,
       COALESCE(sum(i.balance) FILTER (WHERE current_date - i.due_date BETWEEN 1 AND 30), 0) AS overdue_1_30,
       COALESCE(sum(i.balance) FILTER (WHERE current_date - i.due_date BETWEEN 31 AND 60), 0) AS overdue_31_60,
       COALESCE(sum(i.balance) FILTER (WHERE current_date - i.due_date BETWEEN 61 AND 90), 0) AS overdue_61_90,
       COALESCE(sum(i.balance) FILTER (WHERE current_date - i.due_date > 90), 0) AS overdue_over_90,
       min(i.due_date) FILTER (WHERE i.due_date < current_date) AS oldest_overdue_date
  FROM invoices i JOIN units u ON u.id = i.unit_id
 WHERE i.deleted_at IS NULL AND i.status IN ('issued','partially_paid','overdue') AND i.balance > 0
 GROUP BY i.complex_id, i.unit_id, u.code;

-- Pagos confirmados con saldo sin imputar (saldo a favor)
CREATE VIEW v_payment_unapplied WITH (security_invoker = true) AS
SELECT p.complex_id, p.id AS payment_id, p.unit_id, p.receipt_number, p.amount,
       COALESCE(a.applied, 0) AS applied_amount, p.amount - COALESCE(a.applied, 0) AS unapplied_amount
  FROM payments p
  LEFT JOIN LATERAL (SELECT sum(amount) AS applied FROM payment_allocations
                      WHERE payment_id = p.id AND reversed_at IS NULL AND deleted_at IS NULL) a ON true
 WHERE p.status = 'confirmed' AND p.deleted_at IS NULL;

CREATE VIEW v_unit_credit_balance WITH (security_invoker = true) AS
SELECT complex_id, unit_id, sum(unapplied_amount) AS credit_balance
  FROM v_payment_unapplied WHERE unapplied_amount > 0 GROUP BY complex_id, unit_id;

-- Los coeficientes de copropiedad deben sumar 100 %
CREATE VIEW v_complex_coefficient_totals WITH (security_invoker = true) AS
SELECT c.id AS complex_id,
       (SELECT count(*) FROM units u WHERE u.complex_id = c.id AND u.deleted_at IS NULL AND u.is_active) AS units_count,
       (SELECT COALESCE(sum(u.coefficient), 0) FROM units u WHERE u.complex_id = c.id AND u.deleted_at IS NULL AND u.is_active)
     + (SELECT COALESCE(sum(ps.coefficient), 0) FROM parking_spaces ps WHERE ps.complex_id = c.id AND ps.deleted_at IS NULL AND ps.is_active) AS total_coefficient
  FROM complexes c WHERE c.deleted_at IS NULL;

CREATE VIEW v_contracts_expiring WITH (security_invoker = true) AS
SELECT c.complex_id, c.id AS contract_id, c.contract_number, c.title, c.contract_type, c.end_date,
       (c.end_date - current_date) AS days_to_expire, c.auto_renew, c.renewal_notice_days, p.legal_name AS provider_name
  FROM contracts c JOIN providers p ON p.id = c.provider_id
 WHERE c.status = 'active' AND c.deleted_at IS NULL AND c.end_date IS NOT NULL
   AND c.end_date <= current_date + GREATEST(c.renewal_notice_days, 60);

CREATE VIEW v_expiring_documents WITH (security_invoker = true) AS
SELECT d.complex_id, d.id AS document_id, d.title, d.doc_type, d.expires_at, (d.expires_at - current_date) AS days_to_expire
  FROM documents d
 WHERE d.deleted_at IS NULL AND d.status = 'active' AND d.expires_at IS NOT NULL
   AND d.expires_at <= current_date + d.reminder_days;

-- Historial de intervenciones por equipo
CREATE VIEW v_asset_intervention_history WITH (security_invoker = true) AS
SELECT w.complex_id, w.asset_id, a.code AS asset_code, a.name AS asset_name, w.id AS work_order_id, w.order_number,
       w.order_type, w.title, w.status, w.completed_at, w.final_cost, pr.legal_name AS provider_name
  FROM work_orders w JOIN assets a ON a.id = w.asset_id LEFT JOIN providers pr ON pr.id = w.assigned_provider_id
 WHERE w.deleted_at IS NULL;

-- Panel de control del administrador
CREATE VIEW v_complex_dashboard WITH (security_invoker = true) AS
SELECT c.id AS complex_id, c.name AS complex_name,
  (SELECT count(*) FROM units u WHERE u.complex_id = c.id AND u.deleted_at IS NULL AND u.is_active) AS total_units,
  (SELECT count(*) FROM units u WHERE u.complex_id = c.id AND u.deleted_at IS NULL AND u.is_active
      AND u.occupancy_status IN ('owner_occupied','rented')) AS occupied_units,
  (SELECT count(*) FROM units u WHERE u.complex_id = c.id AND u.deleted_at IS NULL AND u.is_active
      AND u.occupancy_status IN ('vacant','for_sale','for_rent')) AS available_units,
  (SELECT count(DISTINCT oc.person_id) FROM unit_occupancies oc WHERE oc.complex_id = c.id AND oc.end_date IS NULL AND oc.deleted_at IS NULL) AS total_residents,
  (SELECT count(*) FROM visits v WHERE v.complex_id = c.id AND v.deleted_at IS NULL
      AND (v.checked_in_at AT TIME ZONE c.timezone)::date = (now() AT TIME ZONE c.timezone)::date) AS visitors_today,
  (SELECT count(*) FROM vehicles ve WHERE ve.complex_id = c.id AND ve.deleted_at IS NULL AND ve.is_active) AS registered_vehicles,
  (SELECT COALESCE(sum(i.balance), 0) FROM invoices i WHERE i.complex_id = c.id AND i.deleted_at IS NULL
      AND i.status IN ('issued','partially_paid','overdue')) AS outstanding_receivables,
  (SELECT COALESCE(sum(p.amount), 0) FROM payments p WHERE p.complex_id = c.id AND p.deleted_at IS NULL AND p.status = 'confirmed'
      AND date_trunc('month', p.payment_date) = date_trunc('month', current_date)) AS collected_this_month,
  (SELECT COALESCE(sum(e.total), 0) FROM expenses e WHERE e.complex_id = c.id AND e.deleted_at IS NULL AND e.status <> 'void'
      AND date_trunc('month', e.expense_date) = date_trunc('month', current_date)) AS expenses_this_month,
  (SELECT count(*) FROM reservations r WHERE r.complex_id = c.id AND r.deleted_at IS NULL
      AND r.status IN ('approved','in_use','completed') AND date_trunc('month', r.starts_at) = date_trunc('month', now())) AS reservations_this_month,
  (SELECT count(*) FROM pqrs_requests q WHERE q.complex_id = c.id AND q.deleted_at IS NULL
      AND q.status NOT IN ('resolved','closed','rejected')) AS pending_pqrs,
  (SELECT count(*) FROM work_orders w WHERE w.complex_id = c.id AND w.deleted_at IS NULL
      AND w.status NOT IN ('completed','verified','cancelled')) AS pending_maintenance,
  (SELECT count(*) FROM employees em WHERE em.complex_id = c.id AND em.deleted_at IS NULL AND em.employment_status IN ('active','on_vacation','on_leave')) AS active_employees,
  (SELECT count(*) FROM contracts ct WHERE ct.complex_id = c.id AND ct.deleted_at IS NULL AND ct.status = 'active'
      AND ct.end_date BETWEEN current_date AND current_date + 60) AS contracts_expiring_60d
FROM complexes c WHERE c.deleted_at IS NULL;


-- =====================================================================
-- 27. DATOS SEMILLA (catálogos de plataforma)
-- =====================================================================
INSERT INTO countries (iso2, iso3, name, phone_code, currency_code) VALUES ('CO', 'COL', 'Colombia', '+57', 'COP');

INSERT INTO departments (country_id, code, name)
SELECT (SELECT id FROM countries WHERE iso2 = 'CO'), v.code, v.name FROM (VALUES
 ('05','Antioquia'),('08','Atlántico'),('11','Bogotá, D.C.'),('13','Bolívar'),('15','Boyacá'),('17','Caldas'),
 ('18','Caquetá'),('19','Cauca'),('20','Cesar'),('23','Córdoba'),('25','Cundinamarca'),('27','Chocó'),
 ('41','Huila'),('44','La Guajira'),('47','Magdalena'),('50','Meta'),('52','Nariño'),('54','Norte de Santander'),
 ('63','Quindío'),('66','Risaralda'),('68','Santander'),('70','Sucre'),('73','Tolima'),('76','Valle del Cauca'),
 ('81','Arauca'),('85','Casanare'),('86','Putumayo'),('88','San Andrés y Providencia'),('91','Amazonas'),
 ('94','Guainía'),('95','Guaviare'),('97','Vaupés'),('99','Vichada')) AS v(code, name);

-- Principales ciudades (importar el listado DANE completo de municipios para producción)
INSERT INTO cities (department_id, code, name)
SELECT d.id, v.code, v.name FROM (VALUES
 ('11','11001','Bogotá, D.C.'),('05','05001','Medellín'),('76','76001','Cali'),('08','08001','Barranquilla'),
 ('13','13001','Cartagena de Indias'),('47','47001','Santa Marta'),('68','68001','Bucaramanga'),
 ('54','54001','Cúcuta'),('66','66001','Pereira'),('17','17001','Manizales'),('73','73001','Ibagué'),
 ('50','50001','Villavicencio'),('52','52001','Pasto'),('23','23001','Montería'),('70','70001','Sincelejo'),
 ('20','20001','Valledupar')) AS v(dep, code, name)
JOIN departments d ON d.code = v.dep;

-- Planes de ejemplo (ajustar precios)
INSERT INTO plans (code, name, description, price_monthly, price_annual, max_complexes, max_units, max_users, max_storage_mb, trial_days, sort_order) VALUES
 ('starter', 'Starter', 'Un conjunto pequeño', 149000, 1490000, 1, 100, 15, 5120, 14, 1),
 ('professional', 'Professional', 'Conjuntos medianos y empresas pequeñas', 399000, 3990000, 5, 1000, 100, 51200, 14, 2),
 ('enterprise', 'Enterprise', 'Empresas administradoras grandes', 0, NULL, NULL, NULL, NULL, NULL, 30, 3);

INSERT INTO features (feature_key, name, module) VALUES
 ('map_builder', 'Constructor de mapa interactivo', 'map'), ('online_payments', 'Pagos en línea', 'payments'),
 ('assemblies', 'Asambleas y votaciones', 'assemblies'), ('payroll', 'Empleados y nómina', 'payroll'),
 ('whatsapp', 'Notificaciones por WhatsApp', 'notifications'), ('advanced_reports', 'Reportes avanzados', 'reports'),
 ('api_access', 'Acceso por API', 'api');

INSERT INTO plan_features (plan_id, feature_id, is_enabled)
SELECT p.id, f.id, (p.code = 'enterprise' OR (p.code = 'professional' AND f.feature_key <> 'api_access')
                    OR (p.code = 'starter' AND f.feature_key IN ('online_payments','assemblies')))
  FROM plans p CROSS JOIN features f;

-- =====================================================================
-- 28. PERMISOS Y ROLES DEL SISTEMA
-- =====================================================================
INSERT INTO permissions (code, module, action, description)
SELECT m || '.' || a, m, a, initcap(a) || ' ' || m
  FROM unnest(ARRAY['platform','companies','complexes','users','roles','persons','units','buildings','pets','vehicles','parking',
        'visitors','access','packages','common_areas','reservations','invoices','payments','agreements','certificates','expenses',
        'budgets','accounting','bank_accounts','providers','contracts','employees','payroll','shifts','attendance','maintenance',
        'work_orders','assets','tasks','pqrs','surveys','announcements','documents','assemblies','votings','incidents',
        'sanctions','map','reports','settings','audit']) AS m
 CROSS JOIN unnest(ARRAY['view','create','update','delete','export']) AS a;

INSERT INTO permissions (code, module, action, description)
SELECT module || '.' || action, module, action, 'Acción especial: ' || action || ' en ' || module
  FROM (VALUES ('invoices','void'),('payments','confirm'),('payments','reverse'),('reservations','approve'),
        ('visitors','check_in'),('visitors','check_out'),('pqrs','assign'),('pqrs','respond'),('assemblies','vote'),
        ('documents','download'),('payroll','approve'),('work_orders','assign'),('work_orders','verify'),
        ('expenses','approve'),('budgets','approve'),('sanctions','decide'),('users','invite'),
        ('roles','assign_permissions'),('agreements','approve'),('announcements','publish'),('certificates','issue'))
       AS s(module, action);

INSERT INTO roles (scope, code, name, description, is_system) VALUES
 ('platform','super_admin','Superadministrador SaaS','Control total de la plataforma', true),
 ('company','company_admin','Administrador de empresa','Gestiona sus conjuntos', true),
 ('complex','complex_admin','Administrador del conjunto','Control administrativo', true),
 ('complex','council_member','Consejo de administración','Consulta y supervisión', true),
 ('complex','accountant','Contador','Finanzas y reportes', true),
 ('complex','receptionist','Recepcionista','Visitantes y correspondencia', true),
 ('complex','security_guard','Vigilante','Control de acceso', true),
 ('complex','resident','Residente','Solicitudes, reservas y pagos', true),
 ('complex','owner','Propietario','Viviendas, documentos y pagos', true),
 ('complex','employee','Empleado','Turnos y tareas', true),
 ('complex','provider','Proveedor','Servicios y órdenes asignadas', true);

-- Asignación de permisos por rol
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p WHERE r.code = 'super_admin' AND r.is_system;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
 WHERE r.code IN ('company_admin','complex_admin') AND r.is_system AND p.module <> 'platform';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
 WHERE r.code = 'council_member' AND r.is_system
   AND ((p.action IN ('view','export') AND p.module NOT IN ('platform','payroll','roles','audit','users'))
        OR p.code IN ('assemblies.vote','sanctions.decide'));

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
 WHERE r.code = 'accountant' AND r.is_system
   AND (p.module IN ('invoices','payments','agreements','certificates','expenses','budgets','accounting','bank_accounts','reports')
        OR (p.action = 'view' AND p.module IN ('units','persons','providers','contracts','payroll','employees','buildings'))
        OR p.code = 'payroll.export');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
 WHERE r.code = 'receptionist' AND r.is_system
   AND ((p.module IN ('visitors','access','packages') AND p.action <> 'delete')
        OR (p.action = 'view' AND p.module IN ('units','persons','vehicles','parking','reservations','announcements','buildings','map'))
        OR p.code IN ('pqrs.view','pqrs.create','reservations.create'));

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
 WHERE r.code = 'security_guard' AND r.is_system
   AND ((p.module IN ('visitors','access') AND p.action <> 'delete')
        OR (p.module = 'packages' AND p.action IN ('view','create','update'))
        OR (p.action = 'view' AND p.module IN ('units','persons','vehicles','parking','buildings','pets','map'))
        OR p.code IN ('incidents.view','incidents.create'));

DO $$
DECLARE
  v_resident text[] := ARRAY['visitors.view','visitors.create','visitors.update','reservations.view','reservations.create',
    'pqrs.view','pqrs.create','announcements.view','documents.view','packages.view','invoices.view','payments.view',
    'payments.create','assemblies.view','surveys.view','surveys.create','map.view','vehicles.view','vehicles.create',
    'vehicles.update','pets.view','pets.create','pets.update','common_areas.view','certificates.view'];
  v_owner text[] := ARRAY['assemblies.vote','documents.download','units.view','agreements.view'];
BEGIN
  INSERT INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r, permissions p
   WHERE r.code = 'resident' AND r.is_system AND p.code = ANY (v_resident);
  INSERT INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r, permissions p
   WHERE r.code = 'owner' AND r.is_system AND p.code = ANY (v_resident || v_owner);
END $$;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
 WHERE r.code = 'employee' AND r.is_system
   AND p.code IN ('maintenance.view','work_orders.view','work_orders.update','shifts.view','attendance.view','attendance.create',
                  'tasks.view','tasks.update','announcements.view','assets.view');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
 WHERE r.code = 'provider' AND r.is_system
   AND p.code IN ('work_orders.view','work_orders.update','contracts.view','announcements.view');

-- =====================================================================
-- 29. VALORES POR DEFECTO AL CREAR UN CONJUNTO (consecutivos, conceptos, catálogos)
-- =====================================================================
CREATE OR REPLACE FUNCTION app.seed_complex_defaults(p_complex_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS
$$
BEGIN
  INSERT INTO number_sequences (complex_id, sequence_key, prefix, padding) VALUES
    (p_complex_id,'invoice','FA-',6), (p_complex_id,'receipt','RC-',6), (p_complex_id,'expense','GA-',6),
    (p_complex_id,'expense_payment','CE-',6), (p_complex_id,'additional_income','IA-',6), (p_complex_id,'reservation','RES-',6),
    (p_complex_id,'pqrs','PQ-',6), (p_complex_id,'work_order','OT-',6), (p_complex_id,'maintenance_request','SM-',6),
    (p_complex_id,'assembly','AS-',4), (p_complex_id,'sanction_case','SC-',5), (p_complex_id,'incident','IN-',6),
    (p_complex_id,'agreement','AP-',5), (p_complex_id,'certificate','PS-',6), (p_complex_id,'contract','CT-',5),
    (p_complex_id,'journal_entry','AC-',6), (p_complex_id,'payslip','CP-',6)
  ON CONFLICT (complex_id, sequence_key) DO NOTHING;

  INSERT INTO billing_settings (complex_id) VALUES (p_complex_id) ON CONFLICT (complex_id) DO NOTHING;

  INSERT INTO fee_concepts (complex_id, code, name, concept_type, calculation_method, is_recurring, accrues_interest, payment_priority, sort_order) VALUES
    (p_complex_id,'ADM','Cuota de administración ordinaria','ordinary_admin','by_coefficient', true, true, 10, 1),
    (p_complex_id,'EXT','Cuota extraordinaria','extraordinary','by_coefficient', false, true, 20, 2),
    (p_complex_id,'PARQ','Parqueadero','parking','fixed', true, true, 30, 3),
    (p_complex_id,'RESV','Reserva de zona común','reservation','fixed', false, false, 40, 4),
    (p_complex_id,'MULTA','Multa / sanción','fine','fixed', false, false, 50, 5),
    (p_complex_id,'DANO','Cobro por daños','damage','manual', false, false, 60, 6),
    (p_complex_id,'MUDZ','Cobro por mudanza','moving_fee','fixed', false, false, 70, 7),
    (p_complex_id,'ACUE','Cuota de acuerdo de pago','payment_agreement','manual', false, false, 80, 8),
    (p_complex_id,'INT','Intereses de mora','late_interest','manual', false, false, 1, 9),
    (p_complex_id,'DESC','Descuento por pronto pago','discount','manual', false, false, 90, 10),
    (p_complex_id,'AJUS','Ajuste','adjustment','manual', false, false, 95, 11);

  INSERT INTO document_categories (complex_id, code, name, default_visibility, sort_order) VALUES
    (p_complex_id,'REGLAMENTO','Reglamento de propiedad horizontal','all_residents',1),
    (p_complex_id,'CONVIVENCIA','Manual de convivencia','all_residents',2),
    (p_complex_id,'ACTAS_ASAM','Actas de asamblea','owners_only',3),
    (p_complex_id,'ACTAS_CONS','Actas del consejo','council',4),
    (p_complex_id,'CONTRATOS','Contratos','admin_only',5),
    (p_complex_id,'POLIZAS','Pólizas','admin_only',6),
    (p_complex_id,'CERTIFICADOS','Certificados','admin_only',7),
    (p_complex_id,'FINANCIERO','Estados financieros y facturas','council',8),
    (p_complex_id,'EMPLEADOS','Documentos de empleados','admin_only',9),
    (p_complex_id,'PROPIETARIOS','Documentos de propietarios','admin_only',10),
    (p_complex_id,'PROVEEDORES','Documentos de proveedores','admin_only',11),
    (p_complex_id,'LEGAL','Documentos legales','admin_only',12);

  INSERT INTO pqrs_categories (complex_id, code, name, default_sla_hours) VALUES
    (p_complex_id,'ADMIN','Administrativo',72), (p_complex_id,'CONVIV','Convivencia',72), (p_complex_id,'SEGUR','Seguridad',24),
    (p_complex_id,'MANT','Mantenimiento y daños',48), (p_complex_id,'FINAN','Cartera y facturación',72),
    (p_complex_id,'ZONAS','Zonas comunes',72), (p_complex_id,'OTROS','Otros',120);

  INSERT INTO maintenance_categories (complex_id, code, name) VALUES
    (p_complex_id,'ASC','Ascensores'), (p_complex_id,'ELEC','Electricidad'), (p_complex_id,'PLOM','Plomería'),
    (p_complex_id,'JARD','Jardinería'), (p_complex_id,'PISC','Piscinas'), (p_complex_id,'ASEO','Aseo'),
    (p_complex_id,'BOMB','Bombas de agua'), (p_complex_id,'PLAN','Plantas eléctricas'), (p_complex_id,'CCTV','Cámaras de seguridad'),
    (p_complex_id,'PUER','Puertas eléctricas'), (p_complex_id,'INCE','Sistemas contra incendios'), (p_complex_id,'INFRA','Reparaciones de infraestructura');

  INSERT INTO expense_categories (complex_id, code, name) VALUES
    (p_complex_id,'NOMINA','Nómina y seguridad social'), (p_complex_id,'VIGIL','Vigilancia'), (p_complex_id,'ASEO','Aseo y cafetería'),
    (p_complex_id,'SERV','Servicios públicos'), (p_complex_id,'MANT','Mantenimiento'), (p_complex_id,'SEGU','Seguros'),
    (p_complex_id,'HONOR','Honorarios (administración, revisoría, contador)'), (p_complex_id,'IMPR','Imprevistos'),
    (p_complex_id,'INVER','Inversiones y mejoras');

  INSERT INTO work_shifts (complex_id, code, name, start_time, end_time, break_minutes, is_night) VALUES
    (p_complex_id,'DIA','Turno día','06:00','18:00',60,false), (p_complex_id,'NOCHE','Turno noche','18:00','06:00',60,true),
    (p_complex_id,'ADMIN','Horario administrativo','08:00','17:00',60,false);

  INSERT INTO complex_schedules (complex_id, schedule_type, day_of_week, open_time, close_time, is_closed)
  SELECT p_complex_id, 'administration', d, '08:00', '17:00', d >= 6 FROM generate_series(1, 7) d;
  INSERT INTO complex_schedules (complex_id, schedule_type, day_of_week, open_time, close_time)
  SELECT p_complex_id, 'quiet_hours', d, '22:00', '06:00' FROM generate_series(1, 7) d;

  INSERT INTO complex_policies (complex_id, policy_key, value, description) VALUES
    (p_complex_id,'visitors.require_preauthorization','false','Exigir preautorización del residente para ingresar visitantes'),
    (p_complex_id,'visitors.qr_validity_hours','24','Vigencia del código QR de visita'),
    (p_complex_id,'reservations.block_if_overdue','true','Bloquear reservas a viviendas con mora'),
    (p_complex_id,'packages.notify_on_receive','true','Notificar al residente cuando llega un paquete'),
    (p_complex_id,'assemblies.block_vote_if_overdue','true','Propietarios en mora no votan (Ley 675, art. 37)'),
    (p_complex_id,'pqrs.default_sla_hours','72','SLA por defecto de PQRS');
END $$;

CREATE OR REPLACE FUNCTION app.trg_seed_complex() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN PERFORM app.seed_complex_defaults(NEW.id); RETURN NULL; END $$;
CREATE TRIGGER trg_complexes_seed AFTER INSERT ON complexes FOR EACH ROW EXECUTE FUNCTION app.trg_seed_complex();

-- =====================================================================
-- 30. TRIGGERS DE AUDITORÍA (created_by/updated_by/updated_at + bitácora de cambios)
-- =====================================================================
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname,
           EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'updated_by' AND NOT a.attisdropped) AS has_by
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relispartition
       AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'updated_at' AND NOT a.attisdropped)
  LOOP
    IF r.has_by THEN
      EXECUTE format('CREATE TRIGGER trg_audit_fields BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app.set_audit_fields()', r.relname);
    ELSE
      EXECUTE format('CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()', r.relname);
    END IF;
  END LOOP;
END $$;

-- Bitácora de cambios en tablas sensibles
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','memberships','membership_permissions','roles','role_permissions','subscriptions','complexes',
    'complex_policies','billing_settings','units','persons','unit_ownerships','unit_leases','visitors','invoices','payments',
    'payment_allocations','payment_agreements','clearance_certificates','expenses','expense_payments','bank_accounts',
    'fee_schedules','budgets','contracts','employees','employment_contracts','payroll_entries','assemblies','votings',
    'sanction_cases']
  LOOP
    EXECUTE format('CREATE TRIGGER trg_audit_log AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.audit_row_change()', t);
  END LOOP;
END $$;

-- =====================================================================
-- 31. ROW LEVEL SECURITY: aislamiento por conjunto
--   Un residente de Torres del Mar nunca ve datos de Mirador de Cartagena.
--   La API debe conectarse con un rol SIN BYPASSRLS y hacer, por transacción:
--     SET LOCAL app.current_complex_id = '<uuid>';  SET LOCAL app.current_user_id = '<uuid>';
-- =====================================================================
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'complex_id' AND NOT a.attisdropped
     WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relispartition
       AND c.relname NOT IN ('complexes','roles','notification_templates','audit_logs','memberships','api_keys','notification_preferences')
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', r.relname);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (complex_id = app.current_complex_id()) WITH CHECK (complex_id = app.current_complex_id())', r.relname);
  END LOOP;
END $$;

ALTER TABLE complexes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON complexes
  USING (id = app.current_complex_id() OR company_id = app.current_company_id())
  WITH CHECK (company_id = app.current_company_id());

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON roles
  USING ((company_id IS NULL AND complex_id IS NULL) OR complex_id = app.current_complex_id() OR company_id = app.current_company_id())
  WITH CHECK (NOT is_system AND (complex_id = app.current_complex_id() OR company_id = app.current_company_id()));

ALTER TABLE notification_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON notification_templates
  USING (complex_id IS NULL OR complex_id = app.current_complex_id())
  WITH CHECK (complex_id = app.current_complex_id());

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_read ON audit_logs FOR SELECT USING (complex_id = app.current_complex_id());
CREATE POLICY audit_insert ON audit_logs FOR INSERT WITH CHECK (true);

-- Roles de base de datos recomendados (ejecutar como superusuario):
--   CREATE ROLE saas_app LOGIN PASSWORD '...' NOBYPASSRLS;      -- la API (con RLS)
--   CREATE ROLE saas_admin LOGIN PASSWORD '...' BYPASSRLS;      -- migraciones, reportes globales, autenticación
--   GRANT USAGE ON SCHEMA public, app TO saas_app;
--   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO saas_app;
--   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO saas_app;
--   REVOKE UPDATE, DELETE ON audit_logs FROM saas_app;           -- bitácora inmutable

-- =====================================================================
-- 32. ÍNDICES AUTOMÁTICOS PARA TODA LLAVE FORÁNEA SIN ÍNDICE
--     (se omiten created_by / updated_by para no sobre-indexar)
-- =====================================================================
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT cl.relname AS tbl, a.attname AS col
      FROM pg_constraint c
      JOIN pg_class cl ON cl.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = cl.relnamespace AND n.nspname = 'public'
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1
       AND cl.relkind IN ('r','p') AND NOT cl.relispartition
       AND a.attname NOT IN ('created_by','updated_by')
       AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1])
  LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (%I)', left('ix_' || r.tbl || '_' || r.col, 63), r.tbl, r.col);
  END LOOP;
END $$;

-- Rastrea automáticamente las tablas con partición por si se agregan más
ANALYZE;
