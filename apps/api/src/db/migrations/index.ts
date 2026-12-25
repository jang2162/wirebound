import type { Migration, MigrationProvider } from 'kysely/migration'
import { migration as m0001 } from './0001-users-sessions'
import { migration as m0002 } from './0002-projects-members'
import { migration as m0003 } from './0003-menu-nodes'
import { migration as m0004 } from './0004-pages'
import { migration as m0005 } from './0005-revisions'
import { migration as m0006 } from './0006-themes'
import { migration as m0007 } from './0007-layouts'
import { migration as m0008 } from './0008-comments'
import { migration as m0009 } from './0009-snapshots'
import { migration as m0010 } from './0010-presets'
import { migration as m0011 } from './0011-api-tokens'
import { migration as m0012 } from './0012-comment-idempotency-key'
import { migration as m0013 } from './0013-comment-tombstones'
import { migration as m0014 } from './0014-comment-tombstones-project'
import { migration as m0015 } from './0015-comment-revision-seq'
import { migration as m0016 } from './0016-api-tokens-user-idx'
import { migration as m0017 } from './0017-page-seq-floors'
import { migration as m0018 } from './0018-drop-json-themes'
import { migration as m0019 } from './0019-theme-packages'
import { migration as m0020 } from './0020-project-menu-revs'
import { migration as m0021 } from './0021-preset-view-states'
import { migration as m0022 } from './0022-snapshot-kind'
import { migration as m0023 } from './0023-pages-structure-seq'
import { migration as m0024 } from './0024-modules'
import { migration as m0025 } from './0025-state-visibility'
import { migration as m0026 } from './0026-personal-modules'
import { migration as m0027 } from './0027-retire-system-themes'
import { migration as m0028 } from './0028-node-zones'
import { migration as m0029 } from './0029-compose-field'
import { migration as m0030 } from './0030-assets'
import { migration as m0031 } from './0031-entry-form-table'
import { migration as m0032 } from './0032-list-data-grid'
import { migration as m0033 } from './0033-modal-popup'
import { migration as m0034 } from './0034-accounts'
import { migration as m0035 } from './0035-tree-items'
import { migration as m0036 } from './0036-common-codes'
import { migration as m0037 } from './0037-page-layout'
import { migration as m0038 } from './0038-drop-layouts'
import { migration as m0039 } from './0039-view-prefs'
import { migration as m0040 } from './0040-org-id'
import { migration as m0041 } from './0041-tenant-rls'

/**
 * 정적 마이그레이션 레지스트리.
 *
 * Kysely의 `FileMigrationProvider`는 마이그레이션 파일을 동적 `import()`로 읽는다.
 * `.ts` 파일의 동적 import는 tsx·vitest·순수 node에서 서로 다르게 동작한다 —
 * 실행기마다 결과가 갈리는 부류의 문제다. 그래서 각 마이그레이션을 여기서
 * 정적으로 import해 객체에 담는다: 동적 해석이 사라지고, 마이그레이션을 추가하는
 * 비용은 import 한 줄이 되며, 순서가 파일에 그대로 드러난다. 키를 빠뜨리면
 * (참조하지 않은 import) 컴파일 오류가 된다.
 *
 * 키는 알파벳(오름차순) 순서로 적는다 — Kysely의 `Migrator`가 이 순서로 실행한다.
 */
export const MIGRATIONS: Record<string, Migration> = {
  '0001-users-sessions': m0001,
  '0002-projects-members': m0002,
  '0003-menu-nodes': m0003,
  '0004-pages': m0004,
  '0005-revisions': m0005,
  '0006-themes': m0006,
  '0007-layouts': m0007,
  '0008-comments': m0008,
  '0009-snapshots': m0009,
  '0010-presets': m0010,
  '0011-api-tokens': m0011,
  '0012-comment-idempotency-key': m0012,
  '0013-comment-tombstones': m0013,
  '0014-comment-tombstones-project': m0014,
  '0015-comment-revision-seq': m0015,
  '0016-api-tokens-user-idx': m0016,
  '0017-page-seq-floors': m0017,
  '0018-drop-json-themes': m0018,
  '0019-theme-packages': m0019,
  '0020-project-menu-revs': m0020,
  '0021-preset-view-states': m0021,
  '0022-snapshot-kind': m0022,
  '0023-pages-structure-seq': m0023,
  '0024-modules': m0024,
  '0025-state-visibility': m0025,
  '0026-personal-modules': m0026,
  '0027-retire-system-themes': m0027,
  '0028-node-zones': m0028,
  '0029-compose-field': m0029,
  '0030-assets': m0030,
  '0031-entry-form-table': m0031,
  '0032-list-data-grid': m0032,
  '0033-modal-popup': m0033,
  '0034-accounts': m0034,
  '0035-tree-items': m0035,
  '0036-common-codes': m0036,
  '0037-page-layout': m0037,
  '0038-drop-layouts': m0038,
  '0039-view-prefs': m0039,
  '0040-org-id': m0040,
  '0041-tenant-rls': m0041,
}

export const migrationProvider: MigrationProvider = {
  getMigrations: async () => MIGRATIONS,
}
