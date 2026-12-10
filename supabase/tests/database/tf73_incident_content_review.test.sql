begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(7);

select has_column('public', 'incident_types', 'content_approved', 'incident_types has content_approved');
select ok((select content_approved from public.incident_types where code = 'FLOOD'), 'flood content is approved');

-- จำลองผลตรวจ: ให้ ANIMAL ผ่านการตรวจในธุรกรรมนี้ (rollback ตอนจบ)
update public.incident_types set content_approved = true, is_enabled = false where code = 'ANIMAL';
update public.incident_types set content_approved = false, is_enabled = false where code = 'COLLAPSE';

insert into auth.users(id) values ('a7300000-0000-0000-0000-000000000001');
insert into public.users(id, auth_user_id, display_name, role, status) values
  ('b7300000-0000-0000-0000-000000000001', 'a7300000-0000-0000-0000-000000000001', 'TF73 admin', 'ADMIN', 'ACTIVE');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a7300000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select throws_ok(
  $$select public.admin_manage('incident_type', '{"code":"COLLAPSE","enabled":true}')$$,
  '22023', null, 'admin cannot enable a type whose content is not approved'
);
select lives_ok(
  $$select public.admin_manage('incident_type', '{"code":"ANIMAL","enabled":true}')$$,
  'admin can enable a type after its content is approved'
);
select ok((select is_enabled from public.incident_types where code = 'ANIMAL'), 'approved type is now enabled');
select lives_ok(
  $$select public.admin_manage('incident_type', '{"code":"ANIMAL","enabled":false}')$$,
  'admin can disable an approved type again'
);
select ok(not (select is_enabled from public.incident_types where code = 'COLLAPSE'), 'unapproved type stays disabled');

select * from finish();
rollback;
