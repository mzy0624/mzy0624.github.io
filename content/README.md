# Customizing the Single-User Homepage

Profile, answer, and routing content lives in this directory. Papers live in self-contained directories under [`../publications/`](../publications/README.md). Reusing the template should not require edits under `src/`.

## Files

- `site.json`: owner name, publication name, Agent name, page metadata, copyright year, avatar path, startup-loader Cookie, source-repository button and hover Easter egg, composer placeholder, and hero greetings.
- `profile.json`: emails, affiliations, links, education, skills, hobbies, services, correspondence addresses, and publication venue icons.
- `answers.json`: fixed answer variants, structured answer blocks, portrait metadata, unknown responses, and repeat responses.
- `questions.json`: labels, display prompts, synonymous questions, keyword fallback data, routing-data examples, Try Asking placement, and follow-up placement.
- `router/label-boundaries.json`: semantic inclusion and exclusion rules for every label.
- `router/routing-evaluation-source.json`: calibration and test semantic groups used to evaluate routing changes.
- `router/question-bank.json`: the human-reviewed English prototypes embedded by the browser router.

Static files referenced by these JSON files live under `public/assets/`. Paths are written relative to `public/`, for example `assets/avatar.png`.

`site.json → startupLoading` controls the initial loading screen and its first-party cache Cookie. Increase `cookieVersion` whenever critical UI assets are replaced. On every visit, the loader waits only for the avatar and essential account/link icons, mounts the page, verifies that the corresponding DOM images are decoded, and waits for browser paint before it disappears. The Cookie records the validated asset version but never bypasses this display check. After entry, email icons, institution logos, answer icons, and portrait media are loaded one at a time during browser idle periods; portrait media is ordered last.

### Visitor statistics

`site.json → mapMyVisitors` links the top-left avatar in the header and sidebar to the public statistics page. Remove the section or set `enabled` to `false` to disable both the link and tracking. When reusing this site, supply your own `siteId` (after `/web/`), `widgetKey` (the image URL's `d` parameter), and production `hosts`. All hosts listed here share one counter.

After startup, production pages on those hosts request a hidden 1×1 image from MapMyVisitors unless the browser signals Global Privacy Control or Do Not Track. This sends the visitor's IP address, browser request headers and site origin, not the chat. Disclose [MapMyVisitors](https://mapmyvisitors.com/b/policy) in your privacy notice and obtain prior consent where required before enabling the counter.

## Reuse checklist

1. Replace the values in `site.json`.
2. Replace all personal records in `profile.json`.
3. Replace answer text and portrait paths in `answers.json`.
4. Update the synonymous questions in `questions.json` when the supported knowledge changes.
   If labels or their semantic scope change, update the two files under `router/` as well.
5. Replace the paper directories under `../publications/`, each with its own `publication.json` and attachments.
6. Replace the avatar, portrait, institution logos, and other icons referenced by your content.
7. Validate and run the site:

```bash
npm install
npm run content:validate
npm run dev
```

`npm run content:validate` reports missing fields, broken answer/label references, invalid publication ownership, and missing local assets.

## Answer format

Each entry in `answers.json` has a stable `id`, a `repeatMode`, and one or more `variants`. Every variant requires `text` and may also contain:

- `content`: token-level rich text segments with optional `strong` or `href` fields.
- `blocks`: structured sections such as `education`, `internships`, `skills`, `hobbies`, `services`, `publications`, `emails`, `correspondence`, `statement`, or `emphasisList`.
- `image`: an on-demand image with `src`, `fullSrc`, and `alt`.
- `samplingWeight`: a relative sampling weight for that variant.

Every label in `questions.json` points to an answer through `answerId`. Labels listed in `suggestionPlacements.tryAsking` appear on the home screen; `followUps` controls the questions shown after an answer. Labels omitted from both remain routable but hidden. `trainingQuestions` contains the English and Chinese semantic bases used when regenerating router data, while `nearScopePrompts` contains intentionally rejected boundary examples.

Changing an existing answer or question does not require application-code changes. A genuinely new structured block type still requires a renderer in `src/components/answers.js`.

## Publications

`profile.json → publicationIcons` maps venue names to SVG paths. The match uses `venueShort` and `venue`, regardless of publication type or review status; an unknown venue simply has no icon.

To override the icon for one paper, set `"logo": "iclr.svg"` in its `publication.json`. Only the filename is needed; it is loaded from `public/assets/icons/`, where the file must exist. Omit `logo`, or use `null` or an empty string, to keep automatic venue matching.

The name used to underline the homepage owner in author lists is `site.json → owner.publicationName`. Every publication must include that exact value in `authors`.

Each `publications/<id>/` directory contains its own `publication.json`, followed by optional resources using fixed filenames:

```text
publication.json
paper.pdf
code.zip
poster.png
citation.bib
```

The publication manager reads the same content configuration:

```bash
npm run publication:manage
```

Folders are discovered automatically. See [`publications/README.md`](../publications/README.md) for local-only paper directories and the development/production exclusion policy.
