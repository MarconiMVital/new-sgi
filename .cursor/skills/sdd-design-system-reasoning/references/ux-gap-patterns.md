# UX review examples (synthetic)

- **Motion:** §8 animates a drawer but §18 defines no reduced-motion behavior. Consequence: different components apply different fallbacks. Ask: What transition is used with reduced motion enabled?
- **Table:** §8 specifies sortable columns but not how sort state is shown. Ask whether sort state must be announced to assistive technology; suggest an accessible header state as a recommendation, not a confirmed token.
- **Layers:** §18 puts notifications below dialogs but §8 requires notifications from dialog actions to remain visible. Cite both and ask whether those notifications belong inside the dialog or above it.
- **Status chips:** §8 introduces Pending and Failed without defining token mappings. Propose a mapping using already-defined semantic tokens; keep it pending design confirmation.
- **Empty state:** §8 says editors can add records; §18 defines no empty-state CTA. Ask what to show when an editor opens an empty list, and separately check the read-only experience.
