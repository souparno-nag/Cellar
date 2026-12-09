---
inclusion: always
---

# Commit rule

After every meaningful change, however small, commit it before starting the next change.

- A meaningful change is one coherent unit: a new function, a passing test, a fixed bug, a new query file, a config or doc edit.
- Run the relevant tests first when they exist. Do not commit code that breaks the build or the tests, unless the commit message says it is a work in progress.
- Stage files by name. Do not use `git add -A` or `git add .`.
- Write messages in the imperative, with a short subject, for example `Add formula tokenizer` or `Fix R1C1 offset for absolute columns`.
- Do not amend, force-push, rebase or skip hooks unless the user asks.
- When a spec task finishes, make sure its work is committed before marking the task complete.
