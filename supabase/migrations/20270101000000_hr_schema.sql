-- HR on Supabase: schema generated from the live DESIGN_TABS contract (53 sheet tabs)
-- plus live extra columns (users.must_change_password, employees/attendance fingerprint fields,
-- backups log columns) and fingerprint_tokens (was Script Properties).
-- IDs stay text: existing ids (emp_..., pay_<period>_<employee_id>, DUMMY rows) must survive migration.
-- Arabic status/role values stay text exactly as the frontend contract expects.
create extension if not exists pg_trgm;

create table if not exists public.companies (
  id text primary key,
  name_ar text,
  name_en text,
  cr_number text,
  hrsd_establishment_no text,
  gosi_establishment_no text,
  activity text,
  nitaqat_activity text,
  size_category text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_companies_status on public.companies (status);
create index if not exists idx_companies_created_at on public.companies (created_at);
alter table public.companies enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.branches (
  id text primary key,
  company_id text,
  name text,
  city text,
  address text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_branches_status on public.branches (status);
create index if not exists idx_branches_created_at on public.branches (created_at);
alter table public.branches enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.departments (
  id text primary key,
  company_id text,
  branch_id text,
  name text,
  manager_employee_id text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_departments_status on public.departments (status);
create index if not exists idx_departments_created_at on public.departments (created_at);
alter table public.departments enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.jobs (
  id text primary key,
  title_ar text,
  title_en text,
  department_id text,
  grade text,
  saudization_required text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_jobs_status on public.jobs (status);
create index if not exists idx_jobs_created_at on public.jobs (created_at);
alter table public.jobs enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.users (
  id text primary key,
  username text,
  display_name text,
  employee_id text,
  password_hash text,
  password_salt text,
  role text,
  branch_scope text,
  department_scope text,
  permissions text,
  status text,
  last_login_at timestamptz,
  failed_attempts numeric,
  locked_until timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  must_change_password boolean not null default false,
  temp_password_issued_at timestamptz
);
create index if not exists idx_users_username on public.users (username);
create index if not exists idx_users_employee_id on public.users (employee_id);
create index if not exists idx_users_status on public.users (status);
create index if not exists idx_users_created_at on public.users (created_at);
create index if not exists idx_users_alive on public.users (id) where deleted_at is null;
alter table public.users enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.sessions (
  id text primary key,
  user_id text,
  token_hash text,
  expires_at timestamptz,
  ip text,
  user_agent text,
  revoked_at timestamptz,
  created_at timestamptz
);
create index if not exists idx_sessions_created_at on public.sessions (created_at);
alter table public.sessions enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.audit_log (
  id text primary key,
  user_id text,
  username text,
  action text,
  entity text,
  entity_id text,
  before_json text,
  after_json text,
  reason text,
  ip text,
  created_at timestamptz
);
create index if not exists idx_audit_log_username on public.audit_log (username);
create index if not exists idx_audit_log_created_at on public.audit_log (created_at);
alter table public.audit_log enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.settings (
  id text primary key,
  key text,
  value numeric,
  effective_from date,
  description text,
  updated_by text,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_settings_key on public.settings (key);
create index if not exists idx_settings_alive on public.settings (id) where deleted_at is null;
alter table public.settings enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.rule_versions (
  id text primary key,
  rule_type text,
  parameters_json text,
  effective_from date,
  effective_to date,
  source text,
  approved_by text,
  created_at timestamptz
);
create index if not exists idx_rule_versions_created_at on public.rule_versions (created_at);
alter table public.rule_versions enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.employees (
  id text primary key,
  employee_no text,
  name_ar text,
  name_en text,
  nationality text,
  is_saudi text,
  gender text,
  birth_date date,
  national_id text,
  passport_no text,
  mobile text,
  email text,
  branch text,
  department text,
  job text,
  manager text,
  hire_date date,
  employment_status text,
  basic_salary numeric,
  housing numeric,
  transport numeric,
  other_allowances numeric,
  iban_last4 text,
  notes text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  device_user_id text,
  fingerprint_id text,
  is_demo text
);
create index if not exists idx_employees_employee_no on public.employees (employee_no);
create index if not exists idx_employees_national_id on public.employees (national_id);
create index if not exists idx_employees_mobile on public.employees (mobile);
create index if not exists idx_employees_branch on public.employees (branch);
create index if not exists idx_employees_department on public.employees (department);
create index if not exists idx_employees_employment_status on public.employees (employment_status);
create index if not exists idx_employees_created_at on public.employees (created_at);
create index if not exists idx_employees_alive on public.employees (id) where deleted_at is null;
alter table public.employees enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.dependents (
  id text primary key,
  employee_id text,
  name text,
  relation text,
  birth_date date,
  id_no text,
  medical_eligible text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_dependents_employee_id on public.dependents (employee_id);
create index if not exists idx_dependents_status on public.dependents (status);
create index if not exists idx_dependents_created_at on public.dependents (created_at);
create index if not exists idx_dependents_alive on public.dependents (id) where deleted_at is null;
alter table public.dependents enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.bank_accounts (
  id text primary key,
  employee_id text,
  bank_name text,
  iban_encrypted text,
  iban_last4 text,
  is_primary text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_bank_accounts_employee_id on public.bank_accounts (employee_id);
create index if not exists idx_bank_accounts_status on public.bank_accounts (status);
create index if not exists idx_bank_accounts_created_at on public.bank_accounts (created_at);
alter table public.bank_accounts enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.documents (
  id text primary key,
  employee_id text,
  doc_type text,
  title text,
  drive_url text,
  issue_date date,
  expiry_date date,
  visibility text,
  status text,
  uploaded_by text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_documents_employee_id on public.documents (employee_id);
create index if not exists idx_documents_expiry_date on public.documents (expiry_date);
create index if not exists idx_documents_status on public.documents (status);
create index if not exists idx_documents_created_at on public.documents (created_at);
create index if not exists idx_documents_alive on public.documents (id) where deleted_at is null;
alter table public.documents enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.contracts (
  id text primary key,
  employee_id text,
  contract_type text,
  start_date date,
  end_date date,
  probation_days numeric,
  basic_salary numeric,
  housing numeric,
  transport numeric,
  work_hours text,
  qiwa_contract_no text,
  qiwa_status text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_contracts_employee_id on public.contracts (employee_id);
create index if not exists idx_contracts_end_date on public.contracts (end_date);
create index if not exists idx_contracts_status on public.contracts (status);
create index if not exists idx_contracts_created_at on public.contracts (created_at);
create index if not exists idx_contracts_alive on public.contracts (id) where deleted_at is null;
alter table public.contracts enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.iqamas (
  id text primary key,
  employee_id text,
  iqama_no text,
  profession text,
  issue_date date,
  expiry_date date,
  sponsor text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_iqamas_employee_id on public.iqamas (employee_id);
create index if not exists idx_iqamas_expiry_date on public.iqamas (expiry_date);
create index if not exists idx_iqamas_status on public.iqamas (status);
create index if not exists idx_iqamas_created_at on public.iqamas (created_at);
create index if not exists idx_iqamas_alive on public.iqamas (id) where deleted_at is null;
alter table public.iqamas enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.passports (
  id text primary key,
  employee_id text,
  passport_no text,
  country text,
  issue_date date,
  expiry_date date,
  visa_type text,
  visa_no text,
  exit_return_deadline date,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_passports_employee_id on public.passports (employee_id);
create index if not exists idx_passports_expiry_date on public.passports (expiry_date);
create index if not exists idx_passports_status on public.passports (status);
create index if not exists idx_passports_created_at on public.passports (created_at);
create index if not exists idx_passports_alive on public.passports (id) where deleted_at is null;
alter table public.passports enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.work_permits (
  id text primary key,
  employee_id text,
  permit_no text,
  issue_date date,
  expiry_date date,
  fee numeric,
  financial_compensation numeric,
  exemption text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_work_permits_employee_id on public.work_permits (employee_id);
create index if not exists idx_work_permits_expiry_date on public.work_permits (expiry_date);
create index if not exists idx_work_permits_status on public.work_permits (status);
create index if not exists idx_work_permits_created_at on public.work_permits (created_at);
create index if not exists idx_work_permits_alive on public.work_permits (id) where deleted_at is null;
alter table public.work_permits enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.visas (
  id text primary key,
  employee_id text,
  visa_type text,
  visa_no text,
  issue_date date,
  expiry_date date,
  exit_return_deadline date,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_visas_employee_id on public.visas (employee_id);
create index if not exists idx_visas_expiry_date on public.visas (expiry_date);
create index if not exists idx_visas_status on public.visas (status);
create index if not exists idx_visas_created_at on public.visas (created_at);
alter table public.visas enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.gov_tasks (
  id text primary key,
  employee_id text,
  task_type text,
  platform text,
  due_date date,
  assignee text,
  cost_estimate numeric,
  actual_cost numeric,
  reference_no text,
  status text,
  notes text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_gov_tasks_employee_id on public.gov_tasks (employee_id);
create index if not exists idx_gov_tasks_due_date on public.gov_tasks (due_date);
create index if not exists idx_gov_tasks_status on public.gov_tasks (status);
create index if not exists idx_gov_tasks_created_at on public.gov_tasks (created_at);
create index if not exists idx_gov_tasks_alive on public.gov_tasks (id) where deleted_at is null;
alter table public.gov_tasks enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.gov_payments (
  id text primary key,
  employee_id text,
  task_id text,
  payment_type text,
  amount numeric,
  period_from date,
  period_to date,
  sadad_reference text,
  paid_at timestamptz,
  status text,
  created_at timestamptz
);
create index if not exists idx_gov_payments_employee_id on public.gov_payments (employee_id);
create index if not exists idx_gov_payments_status on public.gov_payments (status);
create index if not exists idx_gov_payments_created_at on public.gov_payments (created_at);
alter table public.gov_payments enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.gosi_profiles (
  id text primary key,
  employee_id text,
  gosi_no text,
  registration_date date,
  system_type text,
  contribution_wage numeric,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_gosi_profiles_employee_id on public.gosi_profiles (employee_id);
create index if not exists idx_gosi_profiles_status on public.gosi_profiles (status);
create index if not exists idx_gosi_profiles_created_at on public.gosi_profiles (created_at);
alter table public.gosi_profiles enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.gosi_monthly (
  id text primary key,
  employee_id text,
  period text,
  contribution_wage numeric,
  employee_pension numeric,
  employer_pension numeric,
  employee_saned numeric,
  employer_saned numeric,
  occupational_hazards numeric,
  total_employee numeric,
  total_employer numeric,
  status text,
  created_at timestamptz
);
create index if not exists idx_gosi_monthly_employee_id on public.gosi_monthly (employee_id);
create index if not exists idx_gosi_monthly_period on public.gosi_monthly (period);
create index if not exists idx_gosi_monthly_status on public.gosi_monthly (status);
create index if not exists idx_gosi_monthly_created_at on public.gosi_monthly (created_at);
alter table public.gosi_monthly enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.medical_policies (
  id text primary key,
  company_id text,
  insurer text,
  policy_no text,
  class_name text,
  network text,
  start_date date,
  end_date date,
  premium numeric,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_medical_policies_end_date on public.medical_policies (end_date);
create index if not exists idx_medical_policies_status on public.medical_policies (status);
create index if not exists idx_medical_policies_created_at on public.medical_policies (created_at);
alter table public.medical_policies enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.medical_members (
  id text primary key,
  policy_id text,
  employee_id text,
  dependent_id text,
  member_no text,
  card_no text,
  start_date date,
  end_date date,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_medical_members_employee_id on public.medical_members (employee_id);
create index if not exists idx_medical_members_end_date on public.medical_members (end_date);
create index if not exists idx_medical_members_status on public.medical_members (status);
create index if not exists idx_medical_members_created_at on public.medical_members (created_at);
alter table public.medical_members enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.shifts (
  id text primary key,
  name text,
  start_time text,
  end_time text,
  break_minutes numeric,
  work_days text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_shifts_status on public.shifts (status);
create index if not exists idx_shifts_created_at on public.shifts (created_at);
alter table public.shifts enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.attendance (
  id text primary key,
  employee_id text,
  date date,
  check_in text,
  check_out text,
  late_minutes numeric,
  overtime_minutes numeric,
  absence_type text,
  source text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  external_id text,
  fingerprint_id text,
  synced_at timestamptz,
  notes text
);
create index if not exists idx_attendance_employee_id on public.attendance (employee_id);
create index if not exists idx_attendance_date on public.attendance (date);
create index if not exists idx_attendance_status on public.attendance (status);
create index if not exists idx_attendance_created_at on public.attendance (created_at);
create index if not exists idx_attendance_external_id on public.attendance (external_id);
create index if not exists idx_attendance_alive on public.attendance (id) where deleted_at is null;
alter table public.attendance enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.leave_types (
  id text primary key,
  name_ar text,
  name_en text,
  paid_ratio numeric,
  annual_limit numeric,
  requires_attachment text,
  rule_json text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_leave_types_status on public.leave_types (status);
create index if not exists idx_leave_types_created_at on public.leave_types (created_at);
alter table public.leave_types enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.leave_balances (
  id text primary key,
  employee_id text,
  leave_type_id text,
  year numeric,
  entitled numeric,
  used numeric,
  carried numeric,
  remaining numeric,
  updated_at timestamptz
);
create index if not exists idx_leave_balances_employee_id on public.leave_balances (employee_id);
alter table public.leave_balances enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.leave_requests (
  id text primary key,
  employee_id text,
  leave_type text,
  start_date date,
  end_date date,
  days numeric,
  balance_before numeric,
  paid_ratio numeric,
  manager_status text,
  hr_status text,
  reason text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_leave_requests_employee_id on public.leave_requests (employee_id);
create index if not exists idx_leave_requests_end_date on public.leave_requests (end_date);
create index if not exists idx_leave_requests_status on public.leave_requests (status);
create index if not exists idx_leave_requests_created_at on public.leave_requests (created_at);
create index if not exists idx_leave_requests_alive on public.leave_requests (id) where deleted_at is null;
alter table public.leave_requests enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.salary_structures (
  id text primary key,
  employee_id text,
  basic numeric,
  housing numeric,
  transport numeric,
  other_fixed numeric,
  effective_from date,
  effective_to date,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_salary_structures_employee_id on public.salary_structures (employee_id);
create index if not exists idx_salary_structures_status on public.salary_structures (status);
create index if not exists idx_salary_structures_created_at on public.salary_structures (created_at);
alter table public.salary_structures enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.payroll_runs (
  id text primary key,
  period text,
  branch_id text,
  status text,
  total_gross numeric,
  total_deductions numeric,
  total_net numeric,
  prepared_by text,
  approved_by text,
  locked_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_payroll_runs_period on public.payroll_runs (period);
create index if not exists idx_payroll_runs_status on public.payroll_runs (status);
create index if not exists idx_payroll_runs_created_at on public.payroll_runs (created_at);
alter table public.payroll_runs enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.payroll_items (
  id text primary key,
  period text,
  employee_id text,
  basic numeric,
  housing numeric,
  transport numeric,
  other_allowances numeric,
  overtime_amount numeric,
  bonus numeric,
  absence_deduction numeric,
  gosi_employee numeric,
  loan_deduction numeric,
  other_deductions numeric,
  gross numeric,
  net numeric,
  iban_last4 text,
  wps_status text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_payroll_items_period on public.payroll_items (period);
create index if not exists idx_payroll_items_employee_id on public.payroll_items (employee_id);
create index if not exists idx_payroll_items_status on public.payroll_items (status);
create index if not exists idx_payroll_items_created_at on public.payroll_items (created_at);
create index if not exists idx_payroll_items_alive on public.payroll_items (id) where deleted_at is null;
alter table public.payroll_items enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.loans (
  id text primary key,
  employee_id text,
  principal numeric,
  installment numeric,
  start_period text,
  balance numeric,
  approved_by text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_loans_employee_id on public.loans (employee_id);
create index if not exists idx_loans_status on public.loans (status);
create index if not exists idx_loans_created_at on public.loans (created_at);
create index if not exists idx_loans_alive on public.loans (id) where deleted_at is null;
alter table public.loans enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.wps_files (
  id text primary key,
  payroll_run_id text,
  period text,
  file_drive_id text,
  uploaded_at timestamptz,
  compliance_rate numeric,
  status text,
  violations_json text,
  justifications_json text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_wps_files_period on public.wps_files (period);
create index if not exists idx_wps_files_status on public.wps_files (status);
create index if not exists idx_wps_files_created_at on public.wps_files (created_at);
alter table public.wps_files enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.evaluations (
  id text primary key,
  employee_id text,
  period text,
  evaluator text,
  score numeric,
  goals text,
  course text,
  certificate_expiry date,
  comments text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_evaluations_employee_id on public.evaluations (employee_id);
create index if not exists idx_evaluations_period on public.evaluations (period);
create index if not exists idx_evaluations_status on public.evaluations (status);
create index if not exists idx_evaluations_created_at on public.evaluations (created_at);
create index if not exists idx_evaluations_alive on public.evaluations (id) where deleted_at is null;
alter table public.evaluations enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.training (
  id text primary key,
  employee_id text,
  course text,
  provider text,
  start_date date,
  end_date date,
  certificate_doc_id text,
  expiry_date date,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_training_employee_id on public.training (employee_id);
create index if not exists idx_training_end_date on public.training (end_date);
create index if not exists idx_training_expiry_date on public.training (expiry_date);
create index if not exists idx_training_status on public.training (status);
create index if not exists idx_training_created_at on public.training (created_at);
alter table public.training enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.disciplinary_cases (
  id text primary key,
  employee_id text,
  violation_date date,
  violation_type text,
  description text,
  investigation text,
  employee_defense text,
  penalty text,
  deduction_amount numeric,
  approved_by text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_disciplinary_cases_employee_id on public.disciplinary_cases (employee_id);
create index if not exists idx_disciplinary_cases_status on public.disciplinary_cases (status);
create index if not exists idx_disciplinary_cases_created_at on public.disciplinary_cases (created_at);
create index if not exists idx_disciplinary_cases_alive on public.disciplinary_cases (id) where deleted_at is null;
alter table public.disciplinary_cases enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.terminations (
  id text primary key,
  employee_id text,
  termination_type text,
  reason text,
  notice_date date,
  last_working_day date,
  notice_compensation text,
  status text,
  approved_by text,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_terminations_employee_id on public.terminations (employee_id);
create index if not exists idx_terminations_status on public.terminations (status);
create index if not exists idx_terminations_created_at on public.terminations (created_at);
alter table public.terminations enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.eosb_settlements (
  id text primary key,
  employee_id text,
  termination_type text,
  last_working_day date,
  service_years numeric,
  last_wage numeric,
  eosb_amount numeric,
  leave_balance_amount numeric,
  other_dues numeric,
  deductions numeric,
  net_amount numeric,
  paid_at timestamptz,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_eosb_settlements_employee_id on public.eosb_settlements (employee_id);
create index if not exists idx_eosb_settlements_status on public.eosb_settlements (status);
create index if not exists idx_eosb_settlements_created_at on public.eosb_settlements (created_at);
create index if not exists idx_eosb_settlements_alive on public.eosb_settlements (id) where deleted_at is null;
alter table public.eosb_settlements enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.alerts (
  id text primary key,
  employee_id text,
  alert_type text,
  title text,
  due_date date,
  severity text,
  assignee text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  resolved_at timestamptz
);
create index if not exists idx_alerts_employee_id on public.alerts (employee_id);
create index if not exists idx_alerts_due_date on public.alerts (due_date);
create index if not exists idx_alerts_status on public.alerts (status);
create index if not exists idx_alerts_created_at on public.alerts (created_at);
create index if not exists idx_alerts_alive on public.alerts (id) where deleted_at is null;
alter table public.alerts enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.imports (
  id text primary key,
  import_type text,
  file_name text,
  rows_total numeric,
  rows_ok numeric,
  rows_error numeric,
  report_json text,
  imported_by text,
  created_at timestamptz
);
create index if not exists idx_imports_created_at on public.imports (created_at);
alter table public.imports enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.exports (
  id text primary key,
  export_type text,
  filters_json text,
  row_count numeric,
  exported_by text,
  reason text,
  created_at timestamptz
);
create index if not exists idx_exports_created_at on public.exports (created_at);
alter table public.exports enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.backups (
  id text primary key,
  backup_type text,
  drive_file_id text,
  created_by text,
  verified_at timestamptz,
  created_at timestamptz,
  file_name text,
  total_rows numeric,
  sheet_count numeric,
  size_bytes numeric,
  status text,
  error text
);
create index if not exists idx_backups_created_at on public.backups (created_at);
create index if not exists idx_backups_status on public.backups (status);
alter table public.backups enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.error_log (
  id text primary key,
  fingerprint text,
  source text,
  severity text,
  message text,
  context text,
  username text,
  role text,
  app_version text,
  server_version text,
  count numeric,
  first_seen_at timestamptz,
  last_seen_at timestamptz,
  status text,
  reviewed_by text,
  reviewed_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_error_log_fingerprint on public.error_log (fingerprint);
create index if not exists idx_error_log_username on public.error_log (username);
create index if not exists idx_error_log_last_seen_at on public.error_log (last_seen_at);
create index if not exists idx_error_log_status on public.error_log (status);
create index if not exists idx_error_log_created_at on public.error_log (created_at);
create index if not exists idx_error_log_alive on public.error_log (id) where deleted_at is null;
alter table public.error_log enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.gosi_app (
  id text primary key,
  employee_id text,
  gosi_no text,
  registration_date date,
  system_type text,
  contribution_wage numeric,
  employee_share numeric,
  employer_share numeric,
  period text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_gosi_app_employee_id on public.gosi_app (employee_id);
create index if not exists idx_gosi_app_period on public.gosi_app (period);
create index if not exists idx_gosi_app_status on public.gosi_app (status);
create index if not exists idx_gosi_app_created_at on public.gosi_app (created_at);
create index if not exists idx_gosi_app_alive on public.gosi_app (id) where deleted_at is null;
alter table public.gosi_app enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.medical_app (
  id text primary key,
  employee_id text,
  insurer text,
  policy_no text,
  class_name text,
  network text,
  member_no text,
  start_date date,
  end_date date,
  premium numeric,
  dependents_count numeric,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_medical_app_employee_id on public.medical_app (employee_id);
create index if not exists idx_medical_app_end_date on public.medical_app (end_date);
create index if not exists idx_medical_app_status on public.medical_app (status);
create index if not exists idx_medical_app_created_at on public.medical_app (created_at);
create index if not exists idx_medical_app_alive on public.medical_app (id) where deleted_at is null;
alter table public.medical_app enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.overtime (
  id text primary key,
  employee_id text,
  date date,
  hours numeric,
  rate_multiplier numeric,
  amount numeric,
  approved_by text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_overtime_employee_id on public.overtime (employee_id);
create index if not exists idx_overtime_date on public.overtime (date);
create index if not exists idx_overtime_status on public.overtime (status);
create index if not exists idx_overtime_created_at on public.overtime (created_at);
create index if not exists idx_overtime_alive on public.overtime (id) where deleted_at is null;
alter table public.overtime enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.nitaqat_app (
  id text primary key,
  period text,
  activity text,
  total_employees numeric,
  saudi_employees numeric,
  saudization_rate numeric,
  band text,
  target_rate numeric,
  notes text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_nitaqat_app_period on public.nitaqat_app (period);
create index if not exists idx_nitaqat_app_status on public.nitaqat_app (status);
create index if not exists idx_nitaqat_app_created_at on public.nitaqat_app (created_at);
create index if not exists idx_nitaqat_app_alive on public.nitaqat_app (id) where deleted_at is null;
alter table public.nitaqat_app enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.whatsapp_log (
  id text primary key,
  employee_id text,
  template text,
  recipient_name text,
  mobile text,
  message text,
  status text,
  sent_by text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_whatsapp_log_employee_id on public.whatsapp_log (employee_id);
create index if not exists idx_whatsapp_log_mobile on public.whatsapp_log (mobile);
create index if not exists idx_whatsapp_log_status on public.whatsapp_log (status);
create index if not exists idx_whatsapp_log_created_at on public.whatsapp_log (created_at);
create index if not exists idx_whatsapp_log_alive on public.whatsapp_log (id) where deleted_at is null;
alter table public.whatsapp_log enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.mailbox (
  id text primary key,
  sender_employee_id text,
  sender_name text,
  recipient_type text,
  employee_id text,
  department text,
  subject text,
  body text,
  attachment_name text,
  attachment_url text,
  parent_id text,
  read_by text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_mailbox_employee_id on public.mailbox (employee_id);
create index if not exists idx_mailbox_department on public.mailbox (department);
create index if not exists idx_mailbox_status on public.mailbox (status);
create index if not exists idx_mailbox_created_at on public.mailbox (created_at);
create index if not exists idx_mailbox_alive on public.mailbox (id) where deleted_at is null;
alter table public.mailbox enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.employee_requests (
  id text primary key,
  employee_id text,
  request_type text,
  title text,
  details text,
  attachment_url text,
  response text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_employee_requests_employee_id on public.employee_requests (employee_id);
create index if not exists idx_employee_requests_status on public.employee_requests (status);
create index if not exists idx_employee_requests_created_at on public.employee_requests (created_at);
create index if not exists idx_employee_requests_alive on public.employee_requests (id) where deleted_at is null;
alter table public.employee_requests enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.employee_movements (
  id text primary key,
  employee_id text,
  movement_type text,
  movement_date date,
  title text,
  from_value text,
  to_value text,
  details text,
  approved_by text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_employee_movements_employee_id on public.employee_movements (employee_id);
create index if not exists idx_employee_movements_status on public.employee_movements (status);
create index if not exists idx_employee_movements_created_at on public.employee_movements (created_at);
create index if not exists idx_employee_movements_alive on public.employee_movements (id) where deleted_at is null;
alter table public.employee_movements enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.custody (
  id text primary key,
  employee_id text,
  asset_name text,
  category text,
  serial_no text,
  value numeric,
  condition text,
  issued_at timestamptz,
  return_due date,
  returned_at date,
  photo_url text,
  acknowledgment text,
  acknowledged_at timestamptz,
  notes text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists idx_custody_employee_id on public.custody (employee_id);
create index if not exists idx_custody_status on public.custody (status);
create index if not exists idx_custody_created_at on public.custody (created_at);
create index if not exists idx_custody_alive on public.custody (id) where deleted_at is null;
alter table public.custody enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

create table if not exists public.fingerprint_tokens (
  id text primary key,
  employee_id text,
  token_hash text,
  device_name text,
  issued_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
);
create index if not exists idx_fingerprint_tokens_employee_id on public.fingerprint_tokens (employee_id);
create index if not exists idx_fingerprint_tokens_created_at on public.fingerprint_tokens (created_at);
alter table public.fingerprint_tokens enable row level security;
-- no anon/authenticated policies: direct access denied; Edge Function uses service_role only.

-- private backup bucket (daily JSON, secret-free, same payload format as Drive backups)
insert into storage.buckets (id,name,public) values ('hr-backups','hr-backups',false) on conflict (id) do nothing;
