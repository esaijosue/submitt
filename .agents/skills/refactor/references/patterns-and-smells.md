# Code Smells, Refactoring Catalog & Examples

Reference patterns adapted from `github/awesome-copilot/skills/refactor`.

## 10 Core Code Smells & Target Fixes

| Smell | Symptom | Surgical Fix |
|---|---|---|
| **Long Method / Function** | >50–80 lines mixing fetch, validation, transform, side effects | **Extract Function**: split into cohesive named steps (`fetch*`, `validate*`, `transform*`, `persist*`). |
| **Duplicated Code** | Same branching or boilerplate repeated across 2+ functions/routes | **Extract Shared Helper / Table**: parameterize differences via config object or mapping. |
| **Large File / God Module** | Single file owning UI rendering + network I/O + PDF/binary logic + modals | **Extract Module / Hook / Subcomponent**: separate pure domain logic (`src/lib/...`) from view components. |
| **Long Parameter List** | Functions taking 5+ loose positional arguments | **Introduce Parameter Object**: group into a typed `interface Options`. |
| **Feature Envy** | Function reaches repeatedly into another module's internals | **Move Method / Ask, Don't Tell**: co-locate behavior with the data owner. |
| **Primitive Obsession** | Passing raw unvalidated strings/numbers for IDs, plans, currencies, modes | **Replace Type Code with Union/Enum/Helper**: narrow union types + single config lookup. |
| **Magic Numbers / Strings** | Inline `200`, `86400000`, status strings scattered in logic | **Replace Magic Value with Named Constant**: central `const` / config map. |
| **Nested Conditionals** | Deep "arrow code" `if (...) { if (...) { ... } }` | **Guard Clauses / Early Returns**: invert failure conditions and return early at the top. |
| **Dead Code** | Unreferenced exports, old commented blocks, unused imports/deps | **Delete**: git history preserves old implementations if ever needed. |
| **Variant `if/else` Sprawl** | Repeating `if (kind === 'a') ... else if (kind === 'b')` | **Lookup Map or Strategy Interface**: dispatch via typed `Record<Kind, Handler>`. |

---

## Representative Refactoring Patterns (TypeScript)

### Guard Clauses (Flatten Arrow Code)

```ts
// Before
function processOrder(order: Order | null) {
  if (order) {
    if (order.user?.isActive) {
      if (order.total > 0) {
        return submitOrder(order);
      }
      return { error: 'Invalid total' };
    }
    return { error: 'Inactive user' };
  }
  return { error: 'Missing order' };
}

// After
function processOrder(order: Order | null) {
  if (!order) return { error: 'Missing order' };
  if (!order.user?.isActive) return { error: 'Inactive user' };
  if (order.total <= 0) return { error: 'Invalid total' };
  return submitOrder(order);
}
```

### Parameterized Helper / Table (Eliminate Variant Conditionals)

```ts
// Before
function getDiscountRate(tier: string): number {
  if (tier === 'gold') return 0.2;
  if (tier === 'silver') return 0.1;
  return 0;
}

// After
const TIER_DISCOUNT_RATES: Record<string, number> = {
  gold: 0.2,
  silver: 0.1,
};

function getDiscountRate(tier: string): number {
  return TIER_DISCOUNT_RATES[tier] ?? 0;
}
```

### Strategy Dispatch for Pluggable Rules

```ts
export interface PricingStrategy {
  calculate(total: number): number;
}

const STRATEGIES: Record<'standard' | 'express' | 'overnight', PricingStrategy> = {
  standard: { calculate: (total) => (total > 50 ? 0 : 5.99) },
  express: { calculate: (total) => (total > 100 ? 9.99 : 14.99) },
  overnight: { calculate: () => 29.99 },
};
```

### Composable Validation Chain

For sequential independent rules (auth -> rate limit -> size -> magic bytes -> payload), prefer small typed guard functions or a shared route wrapper returning structured errors early rather than repeating `try/catch` boilerplate across endpoints.
