# @coolms/editor-angular

The CoolMS rich-text editor for Angular: a Tiptap bridge with a pluggable action and extension registry, paged layout,
and DTMPL-aware widget transforms.

## Install

```bash
npm install @coolms/editor-angular @coolms/core-angular @coolms/ui-client @coolms/ddoc
```

Angular (`@angular/core`, `common`, `forms`, `cdk`), RxJS, `@coolms/core-angular`, `@coolms/ui-client` and
`@coolms/ddoc` are peers; the supported ranges are declared in `package.json`, which is what an install checks. Tiptap
and its extensions are ordinary dependencies rather than peers: they are this package's implementation, and a consumer
should not have to name two dozen of them to render an editor.

`@coolms/document-engine` is an optional peer, needed only for paged layout.

## Use

```ts
import { CoolmsEditorComponent, provideCoolmsEditor } from '@coolms/editor-angular';
```

The public surface is `src/public-api.ts`. Beyond the component it exposes the two registries the host fills in,
`EditorActionRegistry` and `EditorExtensionRegistry`, and the `ContentAdapter` seam, so an application decides what a
toolbar button does and how content is stored without this package knowing about media libraries, link pickers or
DTMPL.

## Where it sits

    @coolms/core-angular        session, manifest, theme, the loader mark
      `-- @coolms/editor-angular
            `-- @coolms/ui-angular        (its rich-text form field mounts this editor)
                  `-- the application

The editor is below the UI kit: it imports nothing from `@coolms/ui-angular`.

## Building it

```bash
npm --prefix ../core-angular run build
npm run build
```

Build the document engine first as well if paged layout is in play: it is an optional peer, and only the pagination
code imports it. Peers are consumed as built output, never as sources, so an application that installs both never
receives a second copy of a peer inside this bundle.

## Tests

This package has no test runner of its own: in this repository typecheck, lint and build guard it. Its spec files run
in the admin suite of [coolms/theme-admin](https://github.com/coolms/theme-admin), which compiles this package from
source, so a change here is tested there.

## Status

A pre-release: the shape is still moving and it carries no compatibility promise.

## Licence

MIT.
