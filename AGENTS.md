# Welcome to TeachNotes
This application was created to reduce the time it takes a teacher to track students' attendance and associated lesson notes.

# A note from Daniel
I like ambitious, simple systems, and software that feels obvious to use. I don't want you to preserve complexity just because it already exists. Do not introduce new systems just because they're the most impressive. Understand what the real problem to be solved is. Try the simplest model that solves the problem.

Channel "Measure twice, cut once" and "yagni". Fight against scope creep. Try to do what the dev intended in a minimal and realistic way.

The rest of this document is meant to help you navigate the codebase and make changes effectively. These instructions are not hard rules, but good defaults. The developer's preferences should be able to override anything here.

# Glossary

You and the developer need to be on the same page regarding terminology.

- you are the agent reading this document and editing TeachNotes
- user or teacher means the person using TeachNotes to track students attendance and lesson notes

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
