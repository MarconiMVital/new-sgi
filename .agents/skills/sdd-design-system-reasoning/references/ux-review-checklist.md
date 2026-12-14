# UX review checklist: twelve interaction categories

### Lens 1 — Motion & Animation Tokens

A design token system without motion tokens is incomplete. Every interactive element that transitions between states — sidebar expanding, modal appearing, toast sliding in, skeleton shimmer pulsing — requires duration and easing values. Without them, every developer picks their own, producing a jarring, inconsistent product.

**Check for:**
- Are transition duration tokens defined? (e.g., `--transition-fast`, `--transition-base`, `--transition-slow`)
- Are easing/curve tokens defined? (e.g., `--ease-in`, `--ease-out`, `--ease-spring`)
- Is there a skeleton shimmer animation token (speed, direction, color delta)?
- Are animation curves for modals, toasts, popovers, and drawers specified?
- Is there a `prefers-reduced-motion` policy stated?
- Are hover-state transitions specified (instant toggle vs. animated)?
**Common gap:** Design systems define colors and spacing exhaustively but ship with zero motion guidance, leaving animation as a per-developer decision.

---

### Lens 2 — Skeleton Loader Behavior

The TRD's general business rules section may mention skeleton loaders as a loading pattern. Skeleton loaders require significantly more specification than a single line — each component type needs its own skeleton structure.

**Check for:**
- Is a shimmer animation direction, speed, and color delta defined?
- Are per-component-type skeleton shapes specified (tables, cards, charts, sidebar, notification feed)?
- Is there guidance for partial loads (e.g., sidebar data loads before content area)?
- Is the skeleton color derived from a token? (`--neutral-disabled`? a new `--skeleton-base` / `--skeleton-highlight` pair?)
- What happens after 10 seconds if data never loads — is there a timeout empty/error state?
- On re-fetch (SWR revalidation), does the component show skeletons again or retain stale data while loading?
- Are chart skeletons specified? (Charts with no skeleton fallback typically flash an empty axis which looks broken)
---

### Lens 3 — Toast & Notification UI Behavior

The TRD may specify toast rules (max count, auto-dismiss timing, color by type). Toasts require additional behavioral specification before they can be implemented consistently.

**Check for:**
- Screen position: top-right? bottom-right? bottom-center? Per device?
- Entry/exit animation: slide in from edge? Fade? Scale?
- Stack direction: does a new toast push existing ones up or down?
- Mobile behavior: full-width bottom-pinned? Same position as desktop?
- Z-index layer: specified relative to modals, popovers, and sidebar?
- Are action buttons inside toasts supported? (e.g., "Undo" after deletion, "View" after PDF generation)
- Is there a progress indicator inside auto-dismiss toasts (visual timer bar)?
- When 3 toasts are active and a 4th arrives, which is dismissed — oldest? Or the dismissed one becomes a "show more" count badge?
- Is the in-app notification bell feed distinct from toast notifications, or do the same events appear in both simultaneously?
---

### Lens 4 — Modal, Dialog & Drawer Patterns

Modals appear throughout feature specs (PDF config modal, confirmation dialogs, override popovers, scenario creation, goal creation overlay). Without a modal behavioral spec, every modal will be built differently.

**Check for:**
- Modal size tokens: is there a size scale (sm / md / lg / xl / fullscreen)? Which features use which sizes?
- Backdrop: color token? Opacity? Blur?
- Entry/exit animation: fade? Scale from center? Slide from bottom (mobile)?
- Close-on-backdrop-click: is this always allowed, or blocked for destructive confirmations?
- Focus trap: is keyboard focus locked inside the modal while open?
- Scroll behavior: does the page body scroll freeze when a modal is open? Does the modal body scroll independently?
- Mobile behavior: full-screen on mobile? Bottom sheet pattern for action sheets?
- Nested modals: is it possible to open a modal from within a modal? (e.g., Goal creation modal opens from 5-Uses History modal)
- Are drawer/side-panel components distinct from modals? (e.g., notification details, step-level notes sidebar)
---

### Lens 5 — Input Component States & Form Patterns

Every input field in the product passes through multiple visual states. The design token system may define colors but not how those colors apply to input states.

**Check for:**
- Input states mapped to tokens: Default · Focus · Filled · Error · Disabled · Read-only — which token applies to border, background, text, and icon for each?
- Focus ring: which token? Width? Offset? (e.g., `2px solid var(--color-primary)` at `2px` offset)
- Error state: does the border become `--danger-default`? Is there an icon? Where is the error message positioned (below field? inline right)?
- Read-only vs disabled: are they visually distinguishable? (read-only = styled like text, not a dimmed input)
- Blur-persist pattern (inline auto-save on blur): what is the visual indicator while saving? Is there an in-field spinner or inline "Saving…" text? What if it fails?
- Inline edit "dirty" row state: which visual treatment indicates a row is in edit mode vs view mode? (highlight? border? background change?)
- Are there defined input heights and internal padding beyond the spacing scale? (e.g., 40px height for standard inputs)
- Text area: character count display? Auto-resize or fixed height with scroll?
- Required field asterisk: which color? Is there a token?
---

### Lens 6 — Dropdown, Select & Search Behavior

Dropdowns and selects appear extensively across the product (planning model, tax filing status, fund type, role selectors, etc.).

**Check for:**
- Open direction: does the dropdown prefer to open downward, and flip upward when near the viewport bottom?
- Max-height of the dropdown list: defined in tokens? Scrollable beyond that?
- Searchable/filterable dropdowns: which selects support filtering by typing? Any type-ahead?
- Multi-select dropdowns: are any fields multi-select? How are selections displayed (chips inside the field)?
- "Other" option free-text reveal: how does the text field animate in? Is it inside the dropdown or below the closed select?
- Keyboard navigation: arrow keys to navigate options, Enter to select, Escape to close — is this required?
- Empty search state: if the user types and no options match, what is shown?
- Disabled options within a dropdown: styling token?
---

### Lens 7 — Table & Data Grid Behavior

Multiple features are built around tables with inline editing, reordering, and pagination (Step 1 data sheet — 7 tabs; transaction list; user list; household list).

**Check for:**
- Row hover state: which token? (`--neutral-surface`? `--brand-surface`?)
- Selected row state (if selectable): token?
- Horizontal scroll on mobile: scrollable container? Card-stack transformation? Column hide?
- Sticky column header on vertical scroll: required? Token for the sticky background?
- Sort indicator: which icon and color for unsorted / asc / desc?
- Empty table state: illustration? Message? CTA button? Layout spec?
- Table skeleton: how many placeholder rows? What width variation per column to feel realistic?
- Inline edit row: when a row enters edit mode, does it expand vertically? Change background?
- Pagination component: numbered pages? Prev/Next only? Items per page selector? Behavior when current page empties after a deletion?
- Column widths: are they fixed, proportional, or auto?
---

### Lens 8 — Drag & Drop Behavior

Drag-to-reorder is specified for multiple features (Step 1 records, To-Do list). Without a visual spec, implementations will be inconsistent.

**Check for:**
- Ghost/drag preview: opacity of the dragged element? Does it show a shadow/elevation?
- Drop zone highlight: which token when a valid drop target is active? Border? Background tint?
- Snap animation: does the list animate to close the gap as the user drags over?
- Touch/mobile drag-and-drop: is it supported? (Touch drag requires separate implementation from mouse drag)
- Drag handle: is the entire row draggable, or only the handle icon? What is the cursor style (`grab` / `grabbing`)?
- Optimistic rollback visual: if the reorder API call fails, does the list visibly snap back to the original order? Any error toast?
- Disabled state: can drag handles be hidden or locked for specific roles (read-only)?
---

### Lens 9 — Sidebar & Navigation Behavior

The sidebar is a core structural element used in every authenticated view. Its behavior drives the entire layout experience.

**Check for:**
- Collapse/expand animation: does the sidebar animate width? What duration/easing token?
- Mobile behavior: at which breakpoint does the sidebar become a drawer (overlay) instead of a push? Is there a hamburger trigger?
- Active nav item: which token for active state? (Is `--color-primary` used for background? Icon fill? Left border indicator?)
- Tooltip on collapsed icon: hover delay? Position (right of icon)? Using which tooltip component?
- Sub-navigation: are there nested nav items? How do they expand (accordion? flyout)?
- Overlay vs push: on tablet, does expanding the sidebar overlay the content or push it?
- Portal token isolation: `--portal-background` and `--portal-hovered` are defined — but are `--portal-text-active`, `--portal-text-hover`, `--portal-border` tokens needed and missing?
- `localStorage` key name for sidebar state: defined?
---

### Lens 10 — Charts & Data Visualization

Multiple chart types appear in the product: donut (5 Uses of Money), bar (deduction comparison), projection cards (Near-Term Cash Flow), line (Historic Net Worth), and potentially others across plan steps.

**Check for:**
- Chart color palette: are chart series colors defined as tokens? A 5-segment donut requires 5 distinct, accessible colors — are they in the design system?
- Chart tooltip: which component pattern? Custom popover or native SVG tooltip? Token for background, border, text?
- Chart empty/zero state: what renders when all values are $0? A grayed-out shape? A message overlay?
- Chart skeleton: does the donut render as a gray ring placeholder? The bar chart as gray bars?
- Chart accessibility: is there a screen-reader description pattern (e.g., `aria-label` on the chart container with a text summary)?
- Responsive chart behavior: do charts reflow to a smaller size on tablet/mobile, or do they scroll horizontally?
- Negative values: are negative bars / negative donut segments possible (e.g., net worth below zero)? What is the visual treatment?
- Legend component: tokens for legend dot size, spacing, label style?
---

### Lens 11 — Z-Index Scale & Layer Management

Toasts, modals, popovers, tooltips, sticky headers, and the sidebar overlay all require z-index management. Without a defined scale, components will randomly stack on top of each other.

**Check for:**
- Is a z-index token scale defined? (e.g., `--z-dropdown: 100`, `--z-sticky: 200`, `--z-modal-backdrop: 300`, `--z-modal: 400`, `--z-popover: 500`, `--z-toast: 600`)
- Are toast z-index values guaranteed to be above modal z-index values (toasts should always be visible even when a modal is open)?
- Is the sidebar overlay z-index specified on mobile?
- Is the sticky table header z-index specified so dropdowns inside the table don't render behind it?
---

### Lens 12 — Component-Level Behavioral Gaps (Miscellaneous)

Additional component-level gaps that don't fit a single lens but are equally important.

**Subgroup A — Empty States**
- Are empty states designed for: Vault (no documents), Plans tab (no plans), Notifications feed (no notifications), Transaction list (no transactions), Household list (no households assigned)?
- Do empty states have illustrations, a heading, a supporting message, and a CTA — or just a message?
- Are empty state layouts specified (centered in the container? top-aligned?)?
**Subgroup B — Status Badges & Chips**
- The system uses many status values: `active`, `inactive`, `pending`, `scheduled`, `completed`, `failed`, `expired`, `to_reschedule`, `cancelled`, `payment_pending`
- Are each of these mapped to a color token pair (background + text/icon)?
- `active` → success? `failed` → danger? `pending` → warning? `expired` → neutral?
- Is there a badge size token (height, padding, border-radius, font-size)?
**Subgroup C — File Upload Component**
- Used in Vault upload flow
- Is there a drag-and-drop upload zone style (dashed border? `--brand-surface` background on drag-hover)?
- Upload progress: linear progress bar? Inline spinner? Which tokens?
- Error state for invalid file (wrong type, over size limit): inline error below the zone? Toast only?
- Is multi-file upload supported in one action, or one file at a time?
**Subgroup D — Focus Management & Keyboard Navigation**
- Which token defines the focus ring? Width, offset, style?
- After a modal closes, where does focus return? (should return to the trigger element)
- After a row deletion, where does focus move? (next row? previous row? empty state message?)
- Are skip-navigation links required for WCAG 2.1 AA compliance?
**Subgroup E — Avatar & Profile Photo Fallback**
- When a user has no profile photo, what renders? Initials inside a circle? A generic person icon?
- Which tokens define the avatar background (when showing initials)?
- Is there a defined avatar size scale (xs / sm / md / lg)?
**Subgroup F — Scroll Behavior**
- Does the page scroll to top on every route change?
- Is scroll position restored when navigating back (browser back button)?
- For long step pages (Step 1 has 7 tabs), is there a sticky tab bar defined?
**Subgroup G — Print & Export Styles**
- Server-side PDFs are generated, but are web-view print styles (`@media print`) required?
- If a user presses Cmd+P, should the layout adapt?
---
