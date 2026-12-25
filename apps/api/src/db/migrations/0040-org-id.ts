/**
 * **0040 — 조직 데이터의 표에 `org_id` 를 넣는다.** 데이터가 있는 표에 조직을 넣는 두 걸음 가운데 첫째다(sillplate ADR-0010 「데이터가 있는
 * 테이블을 바꾸는 순서」).
 *
 * - 옛 제약과 기본값을 남겨 `org_id` 를 모르는 0.1.2 의 서버도 이 스키마에서 그대로 돈다. 없애는 것은 다음 걸음이다.
 * - **`(org_id, …)` 고유 인덱스는 부모가 되는 넷과 `project_view_prefs` 에만 만든다.** 0.1.2 는 `ON CONFLICT (sha256)` 처럼 옛 제약을 적어 넣는데,
 *   같은 뜻의 고유 인덱스가 곁에 있으면 동시에 넣은 둘 가운데 하나가 넘어가지 못하고 그 인덱스에 걸려 실패한다.
 * - `down` 이 없다. 앞 버전이 이 스키마에서 돌아 내릴 까닭이 없다.
 */
import type { Kysely } from 'kysely'
import { sql } from 'kysely'
import type { Migration } from 'kysely/migration'

const DEFAULT_ORG = '00000000-0000-7000-8000-000000000001'

const TABLES = [
  'projects',
  'project_members',
  'menu_nodes',
  'pages',
  'revisions',
  'page_seq_floors',
  'project_menu_revs',
  'comments',
  'comment_tombstones',
  'snapshots',
  'modules',
  'code_groups',
  'code_items',
  'project_view_prefs',
  'personal_modules',
  'personal_assets',
  'project_assets',
  'asset_blobs',
  'theme_packages',
  'api_tokens',
]

/** 다른 표가 가리키는 것. 다음 걸음의 `(org_id, 부모)` 외래 키가 이 인덱스를 쓴다. */
const PARENTS = ['projects', 'menu_nodes', 'pages', 'code_groups']

export const migration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    const run = (statement: string) => sql.raw(statement).execute(db)
    // 서버를 안 멈추고 올리면 도는 요청과 서로 잠근다. 오래 매달리지 않고 실패한다 — 한 트랜잭션이라 아무것도 안 바뀐다.
    await run(`set local lock_timeout = '5s'`)
    for (const table of TABLES) {
      // 상수 기본값은 표를 다시 쓰지 않고 있던 줄에도 적용된다.
      await run(`alter table public.${table} add column org_id uuid default '${DEFAULT_ORG}'`)
      await run(`select core.grant_tenant_access('public.${table}')`)
    }
    for (const table of PARENTS) await run(`create unique index ${table}_org_id_id on public.${table} (org_id, id)`)
    await run(`create unique index project_view_prefs_org_key on public.project_view_prefs (org_id, user_id, project_id)`)
    await run(`set local lock_timeout = default`)
    // 조직의 트랜잭션이 읽고 잠그는 로그인 표. 비밀번호 해시는 열지 않는다. 줄을 잠그려면 열 하나에 UPDATE 가 있어야 한다.
    // single 모드에는 역할이 없다.
    await run(`do $$
      begin
        if (select mode from core.db_mode) = 'roles' then
          -- public 을 모두에게 열어 두지 않은 설치도 있다.
          grant usage on schema public to app_user, app_system;
          grant select (id, email, name, is_instance_admin, deactivated_at), update (last_seen_at) on public.users to app_user;
          grant select (id, expires_at), update (last_seen_at) on public.sessions to app_user;
          grant insert on public.admin_audit to app_user;
          -- 조직을 가로지르는 관리자의 일(src/system.ts). 비밀번호와 링크의 해시는 여기서도 열지 않는다.
          grant select (id, email, name, is_instance_admin, deactivated_at, created_at, last_seen_at, invite_id),
                update (is_instance_admin, deactivated_at) on public.users to app_system;
          grant select (id, user_id, expires_at, last_seen_at), update (last_seen_at), delete on public.sessions to app_system;
          grant select (id, name, kind, expires_at, revoked_at, created_by, created_at), update (revoked_at) on public.invites to app_system;
          grant select (id, user_id, expires_at, used_at, created_by, created_at), update (used_at) on public.password_resets to app_system;
          grant select, insert on public.admin_audit to app_system;
        end if;
      end
    $$`)
  },
}
