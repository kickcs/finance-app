# CLAUDE.md

Personal finance app: Vue 3 frontend (Feature-Sliced Design) + NestJS backend (DDD + CQRS) + PostgreSQL.

Layer-specific guidance lives in `backend/CLAUDE.md` and `frontend/CLAUDE.md`; the design system is documented in `frontend/DESIGN_SYSTEM.md`. Scripts, dependencies, modules, entities and directory layout are all discoverable from the repo itself — read them there rather than from a list here, which goes stale.

## Entry-point commands

```bash
bun run dev                    # frontend + backend concurrently
docker compose up -d postgres  # local DB only

# Migrations (cd backend/) — the destination path argument is required
bun run migration:generate src/database/migrations/<MigrationName>
```

Verify `bun run build` in both `backend/` and `frontend/` before committing.

Larger work goes `/grill-with-docs` → `/to-spec` → `/to-tickets` → `/implement-spec` → `/code-review` before calling it done. `docs/superpowers/` holds older specs and plans only.

## Git Push

**Push only to GitHub** (`origin`). `master` is protected (GH013): push a branch and open a PR — `git push origin <branch>`, then `gh pr create --base master`.

## Changelog

Update `frontend/src/features/changelog/model/changelogData.ts` for every user-visible change:
- **Always bump patch version** (e.g. `1.0.15` → `1.0.16`) in `model/version.ts` — it is split out so the first-paint bundle doesn't carry every entry. Only bump minor/major when the user explicitly requests it
- Add the entry at the **top** of the `CHANGELOG_ENTRIES` array
- Descriptions **на русском**, простым языком для пользователей
- Types: `feature`, `fix`, `improvement`

## Subscription & monetization

**Model**: Soft Paywall — all current features stay free; new premium features go behind a subscription. LemonSqueezy acts as Merchant of Record (handles taxes/VAT globally).

**Adding a premium-gated feature**:
1. Backend: `@UseGuards(PremiumGuard)` on the endpoint
2. Frontend: `const { requirePremium } = usePremiumFeature()` then `if (!requirePremium('Feature Name')) return;`
3. Optionally add `<PremiumBadge />` next to the feature in the UI

The LemonSqueezy webhook endpoint must be `@Public()` and needs raw body parsing (`rawBody: true` in `main.ts`).

## Cross-cutting gotchas

- **API field naming**: the backend speaks camelCase, frontend types use snake_case. Transform at the boundary, inside `entities/<name>/api/*Api.ts` — never let one convention leak into the other layer
- **Multi-currency**: account balances are NOT a column on `accounts`; they live in a separate `account_balances` table, one row per currency
- **Profile fields**: adding one means updating `ProfileResponse` AND every handler that builds it (get-profile, update-profile, create-demo-user) — miss one and the field silently disappears for some users
- **TypeORM**: `synchronize: false` — schema changes only ever go through migrations

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues of `kickcs/finance-app`, via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
