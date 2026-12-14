# PRD review examples (synthetic)

- **Gap (High):** §4 allows an owner to invite members but never says when invitations expire. Stale invitations affect access. Ask: What is the maximum validity of an unused invitation?
- **Implication:** §5 allows offline edits and §7 requires cross-device sync. Infer a need to decide conflict behavior; don't turn an inferred need into a confirmed last-write-wins rule.
- **Dependency:** In a marketplace, seller verification → published listing → buyer checkout → payout eligibility. If §3 permits checkout before verification, cite §3 and the verification rule rather than assuming precedence.
- **Focused question:** §8 names admins as export users but omits ownership scope. Ask: May an organization admin export records owned by another organization?
