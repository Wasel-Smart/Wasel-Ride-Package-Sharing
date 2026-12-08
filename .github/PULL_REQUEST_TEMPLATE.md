## Summary

- What changed:
- Why it changed:

## Validation

- [ ] `npm run verify:ci`
- [ ] `npm run build`
- [ ] `npm run test:e2e:smoke` (when browser flows or routes are affected)
- [ ] For `mobile/` changes: `cd mobile && npm ci && npm run type-check && npm run lint && npm test -- --runInBand`
- [ ] For `scripts/` changes: `cd scripts && npm ci && npm run build`
- [ ] Relevant migration and contract verification ran when database or API contracts changed

## Dependency updates

- [ ] Dependency updates are grouped appropriately and lockfiles are included
- [ ] Major upgrades have compatibility and migration notes
- [ ] No unrelated dependency or generated-file changes are included

## Release notes

- [ ] No special rollout steps
- [ ] Rollout steps documented below

## Risks

- User impact:
- Monitoring signals to watch:
- Follow-up work:
