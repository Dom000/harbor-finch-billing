# Time and Billing Planning Record

This folder records the technical plan and the discussion that shaped it. The current design uses immutable domain objects, integer inputs, and validation before state changes. The approved module is implemented in [src/](../src/index.ts); verification passed type checking, 110 tests, and compilation.

Initially recorded on 2026-11-28, using the conversation date in Africa/Lagos. Published to the public [GitHub repository](https://github.com/Dom000/harbor-finch-billing) on 2026-12-01.

| Document | Purpose |
| --- | --- |
| [Technical plan](technical-plan.md) | Current requirements, implemented structure, test cases, verification, and choices available for review. |
| [Run and test guide](run-test-guide.md) | Setup, nine standalone examples with expected results, input validation checklist, and focused test commands. |
| [Code explanation guide](code-explanation-guide.md) | Every production class and function, algorithm rationale, OOP choices, complexity, and the discussions that shaped the architecture. |
| [Decision log](decision-log.md) | Technical disputes, what changed, why, prompt references, and actual code locations. |
| [AI conversation log](ai-log.md) | Lightly edited user messages and unchanged assistant output through the recorded project exchanges, including the full original AI plan. |

## How to read the records

The technical plan describes the current position. The decision log preserves superseded ideas rather than silently rewriting history. The conversation log preserves the discussion, including mistakes and corrections. User prose is lightly edited for readability; technical examples and assistant output are unchanged.

`U01`, `A01`, and similar references identify messages in the conversation log. `D01` and similar references identify decisions in the decision log. Current source links point to implemented code; raw historical messages still contain earlier planned paths and superseded proposals.

## Keeping the records current

For later work on this project:

1. Append relevant exchanges to the AI log. Lightly edit user prose for readability while preserving meaning and code; retain assistant output verbatim. Honor requested exclusions and do not invent timestamps.
2. Add or amend decision records with the prompt reference, previous position, current position, reason, and implementation and test targets.
3. Update the technical plan when an accepted decision changes the design. Keep unresolved choices clearly marked as proposals.
4. Keep code references aligned with actual files and symbols, and record verification results when changes are implemented.
5. Keep the eventual project README aligned with the decision log. Historical AI output is evidence of the discussion, not the source of current requirements.

These are maintained files, not an automatic chat export. The initial conversation log ended at the documentation request and has since been appended with approval, implementation review, clarification, and implementation responses. Later exchanges require another append.
