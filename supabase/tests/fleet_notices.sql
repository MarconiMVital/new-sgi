-- Ensaio transacional exclusivo do emulador. Nenhum e-mail sai desta conexão.
begin;
set local plpgsql.check_asserts=on;
update pgmq.q_sgi_fleet_notices set vt='infinity';
create temp table notice_org as select gen_random_uuid() id,gen_random_uuid() hq,gen_random_uuid() branch;
insert into sgi.companies(id,company_code,name) select id,upper(left(replace(id::text,'-',''),12)),'Empresa sintética RN10' from notice_org;
select sgi.seed_company_catalogs(id) from notice_org;
insert into sgi.units(id,org_id,name,city,kind)
  select hq,id,'Matriz','3550308','headquarters' from notice_org union all
  select branch,id,'Filial','3550308','branch' from notice_org;
insert into sgi.activations(org_id,capability_id,enabled) select o.id,c.id,true from notice_org o,sgi.capabilities c where code='vehicle_registry';
create temp table notice_people as select label,id as org,case when label='writer' then branch else hq end as unit_id,
  gen_random_uuid() subject,gen_random_uuid() account,gen_random_uuid() employee,gen_random_uuid() sid
  from notice_org cross join (values('writer'),('first'),('second')) x(label);
insert into auth.users(id,email,email_confirmed_at) select subject,subject::text||'@sgi.example',now() from notice_people;
insert into sgi.identities(subject) select subject from notice_people;
insert into sgi.employees(id,org_id,unit_id,name,department_id)
  select employee,org,unit_id,label,d.id from notice_people p join sgi.departments d on d.org_id=p.org and d.code='operations';
insert into sgi.accounts(id,org_id,employee_id,subject,state,login_enabled,verified_at)
  select account,org,employee,subject,'active',true,now() from notice_people;
insert into auth.sessions(id,user_id,created_at,updated_at) select sid,subject,now(),now() from notice_people;
insert into sgi.sessions(handle_digest,provider_session_id,subject,role,credential_version,org_id,account_id,generation)
  select sid::text,sid,subject,'member',1,org,account,1 from notice_people;
insert into sgi.memberships(org_id,group_id,account_id) select org,g.id,account from notice_people p
  join sgi.groups g on g.org_id=org and g.template_code='local_manager' where label='writer';
insert into sgi.grants(org_id,group_id,permission_code,scope)
  select org,g.id,'fleet.write','org' from notice_people p join sgi.groups g on g.org_id=org and g.template_code='local_manager' where label='writer';

do $$
declare o notice_org; w notice_people; a notice_people; b notice_people; command uuid:=gen_random_uuid(); params jsonb;
  lead_group uuid; vehicle uuid; app uuid; attempt uuid; inbox jsonb; receipt jsonb; opening timestamptz; i int; later uuid; mail_job uuid;
begin
  select * into strict o from notice_org;
  select * into strict w from notice_people where label='writer';
  select * into strict a from notice_people where label='first';
  select * into strict b from notice_people where label='second';
  select id into strict lead_group from sgi.groups where org_id=o.id and exclusive_lead;
  assert not has_function_privilege('authenticated','public.sgi_claim_fleet_notice(text)','execute');
  assert not has_function_privilege('sgi_auth_broker','public.sgi_finish_fleet_notice(uuid,text,text,text)','execute');
  assert not has_table_privilege('anon','sgi.notifications','select');
  assert not has_function_privilege('service_role','sgi.reconcile_fleet_notice(uuid,boolean,text)','execute');

  params:=jsonb_build_object('unit_id',o.hq,'ownership','owned','plate','ABC-0001','make','Marca','model','Modelo');
  receipt:=sgi.fleet_command(w.sid,w.subject,'vehicles.create',null,params,command);
  vehicle:=(receipt->>'id')::uuid;
  assert receipt=sgi.fleet_command(w.sid,w.subject,'vehicles.create',null,params,command);
  assert (select count(*)=2 and bool_and(state='waiting_for_lead') from sgi.lead_outbox where org_id=o.id and kind='fleet.change');
  assert (select count(*)=2 and bool_and(attempts=0) from sgi.deliveries where vehicle_id=vehicle);
  assert not exists(select from public.sgi_claim_fleet_notice('aviso.frota.v1'));
  assert not exists(select from sgi.fleet_delivery_attempts where org_id=o.id);

  insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead) values(o.id,lead_group,a.account,true);
  for i in 1..3 loop
    select coalesce(attempt_id,attempt) into later from public.sgi_claim_fleet_notice('aviso.frota.v1');
    attempt:=coalesce(later,attempt);
  end loop;
  assert attempt is not null;
  inbox:=sgi.fleet_notifications(a.sid,a.subject,'list',null);
  assert jsonb_array_length(inbox)=1 and (inbox->0->>'vehicle_id')::uuid=vehicle and (inbox->0->>'email_state')='sending';
  app:=(inbox->0->>'id')::uuid;
  assert (inbox->0->>'read_at') is null;
  opening:=(sgi.fleet_notifications(a.sid,a.subject,'read',app)->>'read_at')::timestamptz;
  assert opening=(sgi.fleet_notifications(a.sid,a.subject,'read',app)->>'read_at')::timestamptz;
  assert sgi.fleet_notifications(a.sid,a.subject,'list',app,1)='[]'::jsonb;
  perform public.sgi_finish_fleet_notice(attempt,'uncertain','unknown_acceptance',null);
  -- O resultado duvidoso já pertence à primeira tentativa quando o titular muda.
  update sgi.memberships set revoked_at=now() where org_id=o.id and account_id=a.account and exclusive_lead;
  insert into sgi.memberships(org_id,group_id,account_id,exclusive_lead) values(o.id,lead_group,b.account,true);
  perform public.sgi_claim_fleet_notice('aviso.frota.v1');
  assert (select count(*)=1 and bool_and(recipient_id=a.account and result='uncertain') from sgi.fleet_delivery_attempts where org_id=o.id);
  perform sgi.reconcile_fleet_notice(attempt,true,'protocolo-sintetico');
  assert (select bool_and(state='completed' and recipient_id=a.account) from sgi.lead_outbox where org_id=o.id and kind='fleet.change');
  assert sgi.fleet_notifications(b.sid,b.subject,'list',null)='[]'::jsonb;
  begin
    perform sgi.fleet_notifications(b.sid,b.subject,'read',app);
    raise exception 'Notificação de outro destinatário';
  exception when raise_exception then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
  begin
    perform sgi.fleet_notifications(a.sid,a.subject,'list',null);
    raise exception 'Titular anterior obteve o feed';
  exception when raise_exception then if sqlerrm<>'ACTION_FORBIDDEN' then raise; end if; end;

  -- Se a matriz altera o mesmo veículo, existe auditoria e não entra aviso.
  perform sgi.fleet_command(b.sid,b.subject,'vehicles.update',vehicle,jsonb_build_object('revision',receipt->'revision','model','Matriz'),gen_random_uuid());
  assert (select count(*)=2 from sgi.deliveries where vehicle_id=vehicle);

  -- Recusa temporária confirmada, esgotamento, retomada e queda após a reserva.
  perform sgi.fleet_command(w.sid,w.subject,'vehicles.create',null,params||'{"plate":"ABC-0002"}',gen_random_uuid());
  select d.id into strict mail_job from sgi.deliveries d join sgi.lead_outbox ob on ob.id=d.id
    where ob.org_id=o.id and ob.channel='email' and d.state='pending';
  for i in 1..6 loop
    update pgmq.q_sgi_fleet_notices set vt=clock_timestamp() where message->>'job'=mail_job::text;
    update sgi.deliveries set available_at=clock_timestamp() where id=mail_job;
    attempt:=null;
    for j in 1..3 loop
      select attempt_id into later from public.sgi_claim_fleet_notice('aviso.frota.v1');
      attempt:=coalesce(later,attempt);
    end loop;
    assert attempt is not null;
    perform public.sgi_finish_fleet_notice(attempt,'retry','rate_limited',null);
    if i<6 then
      assert (select state='pending' and attempts=i and
        abs(extract(epoch from available_at-clock_timestamp())-(array[60,300,900,3600,14400])[i])<2
        from sgi.deliveries where id=mail_job);
    else assert (select state='failed' and attempts=6 from sgi.deliveries where id=mail_job);
    end if;
  end loop;
  perform sgi.retry_fleet_notice(mail_job,'fornecedor-restabelecido');
  select attempt_id into strict attempt from public.sgi_claim_fleet_notice('aviso.frota.v1');
  update sgi.fleet_delivery_attempts set started_at=clock_timestamp()-interval '95 seconds' where id=attempt;
  perform sgi.wake_fleet_worker();
  assert (select state='uncertain' from sgi.deliveries where id=mail_job);
  perform sgi.reconcile_fleet_notice(attempt,false,'envio-ausente-na-brevo');
  select attempt_id into strict attempt from public.sgi_claim_fleet_notice('aviso.frota.v1');
  perform public.sgi_finish_fleet_notice(attempt,'accepted',null,'referencia-do-provedor');
  assert (select state='accepted' from sgi.deliveries where id=mail_job);
  assert (select count(*)=8 from sgi.fleet_delivery_attempts where delivery_id=mail_job);
end $$;
rollback;
