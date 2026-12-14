# TRD review examples (synthetic)

- **Model gap:** §5 stores delivery preferences in structured JSON but gives no permitted shape or schema version. Flag migration risks and ask who owns the contract.
- **Orphan business rule:** §8 says project deletion requires zero active tasks; §6's delete contract has no failed-precondition behavior. Cite both sections and ask for the specified outcome.
- **API semantic conflict:** §6 promises an idempotent create operation, but §8 treats every retry as a new record. Ask how repeat requests are identified within the account.
- **Integration risk:** §10 relies on duplicate-capable delivery, while §5 omits an external event identifier. Propose recording a deduplication key as an engineering decision, not an existing requirement.
- **Blocking question:** §7 leaves access to shared reports unresolved. Owner: Product. Options: membership only versus specific link grants. Consequence: report permissions cannot be accepted until decided.
