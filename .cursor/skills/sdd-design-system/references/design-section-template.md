# Canonical design-system section template

## § 18 — Design System & UI Tokens

Generate all subsections below in order. Do not omit any subsection — mark missing data `[TBD — not defined in design system source]`.

---

### 18.0 — Overview

→ Cross-reference: Business PRD § 9 — Design Guidelines

Write 2–3 sentences stating:
- The name of the design system
- The source of truth (e.g., "Exported from Figma — [File Name]")
- The intended usage contract: "All frontend components **must** consume values exclusively through the CSS custom properties defined in this section. Hard-coded hex values, pixel values, and font names are **not permitted** in production code."
Output this summary table:

| Attribute | Value |
|---|---|
| Design System Name | [from file header] |
| Source | Figma — [file name from header] |
| Export Date | [from file metadata or TBD] |
| Token Format | CSS Custom Properties (`:root`) |
| Font Delivery | Google Fonts / Self-hosted / [TBD] |
| Figma Library Sync | [Yes — auto / Manual / TBD] |

---

### 18.1 — Typography

#### Font Families

Output as a table:

| CSS Token | Font Family | Fallback Stack | Usage |
|---|---|---|---|
| `--font-heading` | [value] | `sans-serif` | H1–H3, display text |
| `--font-body` | [value] | `sans-serif` | Body copy, UI labels, inputs |

#### Heading Sizes (Responsive)

| CSS Token | Desktop | Mobile | Applies To |
|---|---|---|---|
| `--font-size-heading-xxl` | [value] | [value] | Page hero titles |
| `--font-size-heading-xl` | [value] | [value] | Section headings |
| `--font-size-heading-lg` | [value] | [value] | Card / panel headings |

> **Implementation note**: Heading sizes use responsive values. Apply mobile values via `@media (max-width: var(--bp-mobile-sm))`.

#### Body Sizes (Fixed)

| CSS Token | Value | Usage |
|---|---|---|
| `--font-size-body-xl` | [value] | Large body / intro copy |
| `--font-size-body-lg` | [value] | Default body text |
| `--font-size-body-md` | [value] | Secondary text, captions |
| `--font-size-body-sm` | [value] | Labels, tags, helper text |
| `--font-size-body-xs` | [value] | Legal text, footnotes |

#### Font Weights

| CSS Token | Value | Usage |
|---|---|---|
| `--font-weight-regular` | [value] | Body copy |
| `--font-weight-medium` | [value] | Emphasized body, nav items |
| `--font-weight-semibold` | [value] | UI labels, button text |
| `--font-weight-bold` | [value] | Headings, key metrics |

---

### 18.2 — Colour — System Tokens

These are the **primary interface tokens** that components must reference. Never bypass these in favour of raw Brand or Semantic tokens.

| CSS Token | Hex | Usage |
|---|---|---|
| `--color-primary` | [value] | Primary actions, links, focus rings |
| `--color-contrast` | [value] | Text/icons on primary backgrounds |
| `--color-text` | [value] | Default text |
| `--color-surface` | [value] | Page / card surfaces |
| `--color-background` | [value] | Root page background |
| `--color-destructive` | [value] | Delete actions, error states |
| `--color-success` | [value] | Confirmation, completed states |
| `--color-alert` | [value] | Warnings, advisory states |

---

### 18.3 — Colour — Neutrals

#### Scale

| CSS Token | Hex | Semantic Use |
|---|---|---|
| `--neutral-surface` | [value] | Page / section backgrounds |
| `--neutral-borders` | [value] | Dividers, input borders |
| `--neutral-disabled` | [value] | Disabled controls |
| `--neutral-placeholder` | [value] | Input placeholder text |
| `--neutral-text-body` | [value] | Body text on light surfaces |
| `--neutral-text-subtitle` | [value] | Subtitles, secondary labels |
| `--neutral-text-title` | [value] | Primary headings |
| `--neutral-hover` | [value] | Hover state on dark elements |
| `--neutral-button` | [value] | Neutral button fill |
| `--neutral-placeholder-disable` | [value] | Placeholder in disabled inputs |

---

### 18.4 — Colour — Brand

| CSS Token | Hex | State |
|---|---|---|
| `--brand-surface` | [value] | Light brand tint (badges, highlights) |
| `--brand-default` | [value] | Default brand colour |
| `--brand-hovered` | [value] | Hover on brand elements |
| `--brand-pressed` | [value] | Active / pressed brand state |

> **Usage rule**: Use `--brand-default` for interactive elements. Use `--brand-surface` for non-interactive brand accents. Never use the raw Blue Scale tokens in components — use Brand tokens only.

---

### 18.5 — Colour — Semantic

#### Success

| CSS Token | Hex | State |
|---|---|---|
| `--success-surface` | [value] | Background tint |
| `--success-default` | [value] | Icon, text, border |
| `--success-hovered` | [value] | Interactive hover |
| `--success-pressed` | [value] | Active/pressed |

#### Warning

| CSS Token | Hex | State |
|---|---|---|
| `--warning-surface` | [value] | Background tint |
| `--warning-default` | [value] | Icon, text, border |
| `--warning-hovered` | [value] | Interactive hover |
| `--warning-pressed` | [value] | Active/pressed |

#### Danger

| CSS Token | Hex | State |
|---|---|---|
| `--danger-surface` | [value] | Background tint |
| `--danger-default` | [value] | Icon, text, border |
| `--danger-hovered` | [value] | Interactive hover |
| `--danger-pressed` | [value] | Active/pressed |

> **Usage rule**: Semantic tokens map to toast notifications, inline validation messages, and status badges. Always pair `*-surface` as the background with `*-default` as the foreground text/icon for accessible contrast.

---

### 18.6 — Colour — Specialised Surfaces

*Generate this subsection only if the design system defines portal, dark-mode, or tenant-specific palettes. If none exist, write: `N/A — no specialised surface palette defined.`*

| CSS Token | Hex | Usage |
|---|---|---|
| `--portal-text` | [value] | Text on dark portal background |
| `--portal-background` | [value] | Portal / sidebar dark background |
| `--portal-hovered` | [value] | Hover state within portal |

> **Usage rule**: Portal tokens apply exclusively to authenticated admin/student portal surfaces. They must not be used on public-facing pages.

---

### 18.7 — Spacing Scale

All layout spacing **must** use these tokens. Do not hard-code `margin` or `padding` pixel values in components.

| CSS Token | Value | Common Uses |
|---|---|---|
| `--spacing-none` | 0px | Reset |
| `--spacing-xxs` | [value] | Inline icon gaps |
| `--spacing-xs` | [value] | Tight internal padding |
| `--spacing-sm` | [value] | Form field internal spacing |
| `--spacing-md` | [value] | Default component internal padding |
| `--spacing-lg` | [value] | Card internal padding (compact) |
| `--spacing-xl` | [value] | Card internal padding (default) |
| `--spacing-2xl` | [value] | Section gap (compact) |
| `--spacing-3xl` | [value] | Section gap (default) |
| `--spacing-4xl` | [value] | Block-level vertical rhythm |
| `--spacing-5xl` | [value] | Page section padding |
| `--spacing-6xl` | [value] | Hero section padding |
| `--spacing-7xl` | [value] | Large layout gaps |
| `--spacing-8xl` | [value] | Full-page vertical sections |
| `--spacing-9xl` | [value] | Oversized hero / splash areas |
| `--spacing-10xl` | [value] | Maximum layout spacing |

---

### 18.8 — Border Radius Scale

| CSS Token | Value | Usage |
|---|---|---|
| `--radius-none` | 0px | Flush edges (tables, full-bleed banners) |
| `--radius-xxs` | [value] | Subtle rounding (badges, tags) |
| `--radius-xs` | [value] | Small inputs, chips |
| `--radius-sm` | [value] | Default input fields |
| `--radius-md` | [value] | Default cards, modals |
| `--radius-lg` | [value] | Larger cards |
| `--radius-xl` | [value] | Prominent cards, dialogs |
| `--radius-2xl` | [value] | Feature cards, drawers |
| `--radius-3xl` | [value] | Large modals |
| `--radius-4xl` | [value] | Hero panels |
| `--radius-pill` | [value] | Pills, avatars, toggle switches |

---

### 18.9 — Breakpoints

All responsive layout rules must reference these tokens. Use `min-width` (mobile-first).

| CSS Token | Value | Context |
|---|---|---|
| `--bp-mobile-xs` | [value] | Smallest supported mobile viewport |
| `--bp-mobile-sm` | [value] | Standard mobile (default base) |
| `--bp-tablet-sm` | [value] | Small tablet / large phone landscape |
| `--bp-tablet-md` | [value] | Standard tablet |
| `--bp-tablet-lg` | [value] | Tablet landscape |
| `--bp-desktop-xl` | [value] | Standard desktop |
| `--bp-desktop-2xl` | [value] | Wide desktop / ultrawide |

**Implementation contract**:
- All layouts must be built **mobile-first**: default styles target `--bp-mobile-sm` (≥ [value])
- Each breakpoint upgrade layer is additive — never reset rules downward
- Heading font sizes switch at `--bp-mobile-sm` per the values in § 18.1
---

### 18.10 — CSS Custom Properties Reference

Paste into the project's global stylesheet root to activate all tokens:

```css
:root {
  /* ── TYPOGRAPHY ─────────────────────────────── */
  /* [Generate full :root block verbatim from the
     "Tokens CSS (referência rápida)" section of
     the design system file, preserving all comments
     and groupings exactly as authored] */
}
```

> **Source of truth**: The `:root` block above is the canonical token reference.  
> Any discrepancy between this block and the tables in §§ 18.1–18.9 must be resolved in favour of this block. Flag the discrepancy in the output and suggest filing a design-system issue; do not create one without authorization.

---

### 18.11 — Component Token Usage Rules

These rules are **engineering constraints**, not suggestions. All frontend engineers and AI coding agents must follow them:

1. **No raw hex values** — every colour reference in component code must use a `var(--token-name)` expression.
2. **No raw pixel values for spacing or radius** — always use `var(--spacing-*)` and `var(--radius-*)`.
3. **No raw font strings** — always use `var(--font-heading)` or `var(--font-body)`.
4. **State hierarchy**: For interactive elements, implement all four states in order — Default → Hover → Pressed → Disabled — using the appropriate `*-default`, `*-hovered`, `*-pressed`, and `--neutral-disabled` tokens.
5. **Semantic-before-Brand**: Prefer Semantic tokens (success, warning, danger) over Brand tokens for feedback states. Reserve Brand tokens for navigation, CTAs, and brand accent elements only.
6. **Portal isolation**: Portal tokens (`--portal-*`) must be scoped to the authenticated portal layout component. They must not leak into public page components via global selectors.
7. **Responsive headings**: Heading size tokens must be accompanied by their mobile counterpart via the `--bp-mobile-sm` media query breakpoint — never use heading tokens without the responsive override.
8. **Accessibility floor**: Every colour pairing must meet WCAG 2.1 AA contrast ratio (≥ 4.5:1 for normal text, ≥ 3:1 for large text). Treat a pairing as validated only if the supplied source provides evidence or it is actually checked. Flag custom or unverified pairings for contrast testing.
---
