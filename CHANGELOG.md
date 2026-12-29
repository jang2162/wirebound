# Changelog

Changes that matter to people who install the npm packages or host the app.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

A release is one `v*` tag. Packages keep their own versions, so each section names the versions that went to npm.

## [Unreleased]

### Changed

- Self-hosting: the database keeps each organization's data apart with PostgreSQL row-level security. There is still one organization, and nothing on screen changes. No new settings are needed.
- Self-hosting: before this upgrade, the `backup` service saves the database again, to `before-0.3.0.dump` in the volume `wirebound-prod_backups`. You need free disk space of about the database size.
- Self-hosting: after this upgrade you can go back to 0.2.0 with the same database, but not to 0.1.2. For that, restore a backup.
- App: on phones, the editor's toolbar takes two rows instead of four. The screen width moved to the **더 보기** menu.
- App, API, server commands, and docs: the person who manages the whole server reads 서비스 관리자 instead of 인스턴스 관리자.
- Self-hosting: `/ready` also answers 503 while a wirebound migration is pending. Before, it only saw the shared ones.
- App: new favicon and home screen files, drawn from the same logo, and a web app manifest. The app still opens in a browser tab.

### Fixed

- App: Escape closes the editor's **더 보기** menu even when the canvas tries to take the keyboard focus.
- App: on phones, every item of the editor's **더 보기** menu, including sign-out, can be reached by scrolling.
- App: on iPhone and iPad, Safari no longer zooms in when you tap a small field, such as a member's role.
- App: deleting a comment asks first. Before, one click on the trash icon deleted it, and undo could not bring it back.
- App: deleting a 공통코드 group or item always asks first, and says how many items go with an unused group. Before, one that nothing used was deleted at once.
- App: when you add a project without a name or slug, the empty field says so. Before, nothing happened.
- App: in edit mode, dragging on the canvas no longer selects text in Safari.
- App: after you rename a page or menu, or close the delete confirmation in the tree, the keyboard focus returns to that row.
- App: the 공통코드 table stays a table in windows around 1200px wide.
- App: on phones, the 컴포넌트 button shows only its icon when the open right panel leaves no room for the text.
- Self-hosting: server logs and commands no longer print the values of a database row when PostgreSQL rejects it. The error code and the table, column, and constraint names stay.

## [0.2.0] - 2026-12-25

`@wirebound/cli` and `@wirebound/mcp` 0.2.0. `@wirebound/schema`, `@wirebound/themes`, `@wirebound/renderer`, `@wirebound/theme-gallery`, and `@wirebound/theme-kit` 0.1.3. `@wirebound/theme-sdk` stays at 1.10.2.

### Added

- API: `/ready` reports whether the database and its migrations are ready. `/health` reports only that the server is running.
- Self-hosting: before the first upgrade from 0.1.2, the new `backup` service saves the database to the volume `wirebound-prod_backups`. You need free disk space of about the database size.
- Self-hosting: the `wirebound-server` command in the API container, for example `docker compose exec api wirebound-server admin list`.

### Changed

- App: every screen, from sign-in and the project list to the editor's toolbar, panels, and dialogs, uses the `@develma/ui` components, on a white background with a gray sidebar.
- App: on narrow screens, the admin and common code tables fold each row into a card.
- App: labels, messages, and help text are shorter and use the same word for the same thing on every screen. Roles read 소유자, 편집자, and 열람자; the values in the API, CLI, and MCP server stay `owner`, `editor`, and `viewer`.
- API, `@wirebound/cli`, `@wirebound/mcp`, and the server commands and logs: the Korean messages follow the same wording as the app. Error codes, field names, log keys, options, and exit codes are unchanged.
- `@wirebound/schema`: the Korean names and descriptions of components and the messages of its checks are reworded. `wireb lint` and the MCP server print the new text; rule codes are unchanged. `@wirebound/themes`, `@wirebound/renderer`, `@wirebound/theme-gallery`, and `@wirebound/theme-kit` 0.1.3 use the new text.
- `@wirebound/cli` and `@wirebound/mcp` 0.2.0 need a wirebound server 0.2.0 or later. Version 0.1.2 keeps working with both older and newer servers.
- Self-hosting: these variables now start with `WIREBOUND_`, and the old names are ignored: `SESSION_COOKIE_NAME`, `SESSION_TTL_HOURS`, `SEED_USER_*`, `EXPORT_RENDER_LIMIT`, `ASSET_*_MAX_BYTES`, `PASSWORD_SCRYPT_N`, and `DB_*`. Rename them in `.env` before you upgrade. `docker compose` stops before it touches any service if one of them, other than `SEED_USER_*`, is still there without its new name.
- Self-hosting: `compose.yaml` passes only the listed variables to each container. The API connects to PostgreSQL as `wirebound_app`, a login without superuser rights that the new `grant` service creates.
- Self-hosting: after this upgrade, deploying 0.1.2 again does not roll back, because its `migrate` stops at the newer database. Build the 0.1.2 code and start only `api` and `web` with `--no-deps`.
- API: project, module, image, and theme data is also served under `/api/v1/orgs/default/…`, with lists as `{ data, nextCursor }` and errors as `application/problem+json`. The old addresses keep working until the next major version and answer with a `Deprecation` header.

### Security

- App: the server checks that a request that changes data, or opens the live-editing connection, comes from the app's own address. API tokens, the CLI, and the MCP server work as before. A reverse proxy must pass the original `Host` or `X-Forwarded-Host` header.

### Fixed

- App: text typed into a right-panel field is no longer lost when you click the canvas (Firefox) or switch to another tab, including with a screen reader or voice control.
- App: Escape closes only the top dialog, even when the key is held or pressed while a confirm dialog is closing.
- App: clearing a search while composing Korean text also clears the filter.
- App: dragging a card in Safari no longer selects text on the page.
- App: on phones, the editor opens with both side panels folded, so the right panel no longer covers the canvas. Only one panel opens at a time.
- App: on phones, a table row's **…** menu sits at the top right of its card.
- App: dates and times use one format (`2026-12-25 09:30`) on every screen.

## [0.1.2] - 2026-12-21

`@wirebound/theme-sdk` 1.10.2, all other packages 0.1.2.

### Added

- `@wirebound/theme-kit` ships the license notices of the code bundled into its gallery, in `dist/client/THIRD_PARTY_LICENSES.txt`.
- App: a request for `/` that prefers `text/markdown` gets `/llms.txt`.

### Changed

- App: the editor has a new logo, app icon, and accent color.

### Fixed

- `@wirebound/renderer`, `@wirebound/theme-sdk`, and `@wirebound/theme-gallery` install `@types/react`. TypeScript projects no longer get missing-type errors from their declarations.
- The declarations of `@wirebound/cli` no longer need `@types/node`.
- App: `/llms.txt` says that `wireb codes` can change and delete common codes. It used to call the CLI read-only.

## [0.1.1] - 2026-11-26

`@wirebound/theme-sdk` 1.10.1, all other packages 0.1.1.

### Changed

- Packages are published from GitHub Actions with provenance. The code is the same as in 0.1.0.
- The package READMEs link to the user manual.

## 0.1.0 - 2026-11-26

`@wirebound/theme-sdk` 1.10.0, all other packages 0.1.0.

### Added

- First npm release of `@wirebound/cli` (`wireb`), `@wirebound/mcp` (`wireb-mcp`), `@wirebound/theme-kit` (`wb-theme`), `@wirebound/theme-sdk`, `@wirebound/schema`, `@wirebound/themes`, `@wirebound/renderer`, and `@wirebound/theme-gallery`.

[Unreleased]: https://github.com/jang2162/wirebound/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/jang2162/wirebound/releases/tag/v0.2.0
[0.1.2]: https://github.com/jang2162/wirebound/releases/tag/v0.1.2
[0.1.1]: https://github.com/jang2162/wirebound/releases/tag/v0.1.1
