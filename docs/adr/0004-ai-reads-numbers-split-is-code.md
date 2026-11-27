# 0004: AI only reads numbers; the split is plain code and the Manager confirms

**Status:** accepted

**Context.** A wrong split is the project's worst failure ("nobody disputes an amount"). Vision models misread digits.

**Decision.** Gemini returns `{items, total}` only. The Manager confirms every number. `confirmBill` checks that items sum to the total and computes shares with a pure, unit-tested splitter. Money is integer VND; indivisible remainders go to the Manager so shares always sum exactly to the total.

**Alternatives rejected.**
- Let the model compute the split: not exact, not testable.
- Auto-accept readings above a confidence threshold: removes the human check that protects trust.

**Consequences.** Exact, testable arithmetic and a safe manual fallback. The Manager must tap confirm each month; accepted.
