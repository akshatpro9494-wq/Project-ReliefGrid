# ReliefGrid Crisis Field

Crisis Field uses matte surfaces, left-aligned text and operational language. Start each workspace with the decision or action people came to make. Place secondary information behind a labelled disclosure, a dedicated view or a modal.

## Colour

| Base token | Hex | Use |
| --- | --- | --- |
| Midnight | `#101C28` | Dark background and primary light-theme text |
| Slate | `#25394A` | Dark selection and interactive surfaces |
| Safety amber | `#F4B942` | Primary calls to action and attention |
| Alert red | `#E56860` | Critical states, with adjusted foreground variants for contrast |
| Emerald | `#32B88A` | Verified completion and positive status |
| Cloud | `#F2F5F7` | Daylight background and night text |

The `--field-*` tokens assign text, surfaces, borders, focus indicators and semantic status to each theme. Paired colours provide contrast for small status text. Use a word or an icon in addition to colour for status. The browser preference is the default. The appearance choice persists on this device and is applied before the first stylesheet paints.

## Typography and layout

Use the system sans-serif stack with Devanagari fallback. Operational counts and tables use tabular numerals. The shared container grows to 89 rem and uses fluid side margins. Content sections and table rows use spacing, borders and column alignment to establish hierarchy.

- The public homepage uses an editorial heading, an emergency contact strip, verified service availability and one primary assistance action.
- Citizens see an assistance form when applications are open, a request tracker and public centres. Volunteers and suppliers see their own task and offer workflows.
- The organization workspace opens with a map and record counts. Inventory uses search, sort, page navigation and expandable lot details. Consignments use a vertical timeline.
- Operations navigation follows the signed-in account's permissions. Local exercises have their own clearly marked banner.

## Components and interaction

Use Lucide icons with short labels. Desktop navigation stays in the top bar. Narrow layouts use a safe-area-aware dock and the More dialog. Native dialogs support keyboard dismissal and focus restoration. The section search opens with Control+K or Command+K and searches navigation labels. Forms use readable labels and visible focus indicators. Tables keep horizontal scrolling inside the table container.

Interactions use brief, browser-native colour and position transitions. Reduced-motion preferences suppress transitions and animation. ReliefGrid displays saved, queued and confirmed records according to their actual state.
