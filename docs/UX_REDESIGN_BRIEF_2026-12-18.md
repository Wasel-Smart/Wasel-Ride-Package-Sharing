# Wasel UI/UX Redesign Brief — 2026-12-18

## Objective
Make Wasel immediately understandable, calm, fast, accessible, and consistent across web and mobile, with Arabic RTL treated as a first-class layout rather than a mirrored afterthought.

## Product information architecture
The three customer services are:
1. Rides — find a shared ride or offer available seats.
2. Packages — send, carry, or track a package.
3. Buses — discover and book scheduled bus journeys.

Keep personal activity (My Trips) as a utility destination, not a fourth service. Move secondary actions such as Offer Ride into the relevant Rides journey. Keep Network/Mobility OS discoverable through contextual links rather than primary customer navigation.

## Interaction principles
- One visually dominant action per screen.
- Show advanced filters, secondary actions, and operational details only when relevant.
- Remove customer-facing Offline/Online mode controls and generic service-promotion banners.
- Preserve essential error, booking, safety, and service-degradation feedback; do not hide actionable failures.
- Use progressive disclosure instead of exposing every control at once.
- Keep labels concise and consistent in Jordanian Arabic and English.

## Visual system
- Retain Wasel's deep-ink foundation and restrained cyan, green, and orange service accents.
- Use consistent spacing, typography, card radius, button hierarchy, and semantic status colors.
- Avoid excessive gradients, glow, decorative motion, nested cards, and repeated calls to action.
- Respect reduced motion, keyboard focus, minimum touch target sizes, and WCAG contrast.

## Arabic RTL acceptance criteria
- Set direction at the page/shell boundary and use logical CSS properties (margin-inline, padding-inline, inset-inline, text-align: start).
- Verify icon placement, chevrons, maps, route order, dates, currency, phone numbers, mixed-script content, forms, dialogs, and bottom navigation in RTL.
- Use Arabic-friendly line heights and prevent clipping or awkward word breaks.
- Never reverse semantic route origin/destination or numeric values when mirroring layout.

## Quality gates
- Validate 360px, 390px, 768px, 1024px, and wide desktop viewports.
- Test English LTR and Arabic RTL for guest, signed-in rider, and driver roles.
- Check loading, empty, error, success, and offline/degraded states.
- Run typecheck, lint, unit tests, accessibility checks, and production build.
- Compare before/after screenshots and verify no booking, navigation, authentication, or driver workflow regression.

## Delivery approach
Redesign in small reviewable slices: primary navigation and shell; landing page; Find Ride; Offer Ride; Packages; Bus; account and support surfaces; then mobile parity. Do not claim a 10/10 score until the acceptance gates and real-device visual checks pass.