-- Importar current_log_state de uma leitura integral e autorizada do estado vigente
-- na mesma transação da restauração isolada. A leitura inclui ambas as categorias.
delete from sgi.technical_errors t where not exists (
  select from current_log_state c where (c.kind,c.id)=('error',t.id)
);
update sgi.technical_errors t set preservation_case=c.preservation_case
  from current_log_state c where (c.kind,c.id)=('error',t.id)
    and t.preservation_case is distinct from c.preservation_case;
delete from sgi.auth_audit a where a.event='session.admitted' and not exists (
  select from current_log_state c where (c.kind,c.id)=('access',a.id)
);
update sgi.auth_audit a set preservation_case=c.preservation_case
  from current_log_state c where (c.kind,c.id)=('access',a.id) and a.event='session.admitted'
    and a.preservation_case is distinct from c.preservation_case;

-- Já no destino sem tráfego, aplicar o prazo corrente em todos os lotes antes da liberação.
do $$
declare before_rows bigint; after_rows bigint; cutoff timestamptz:=transaction_timestamp();
begin
  select (select count(*) from sgi.technical_errors)+(select count(*) from sgi.auth_audit where event='session.admitted') into before_rows;
  loop
    perform sgi.purge_expired_logs(cutoff);
    select (select count(*) from sgi.technical_errors)+(select count(*) from sgi.auth_audit where event='session.admitted') into after_rows;
    exit when before_rows=after_rows;
    before_rows:=after_rows;
  end loop;
end $$;
