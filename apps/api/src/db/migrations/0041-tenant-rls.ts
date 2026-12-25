/**
 * **0041 — 조직을 넣는 두 걸음 가운데 둘째다**(첫째는 `0040-org-id`). 옛 제약과 기본값을 없애고 조직 데이터의 표 전부에 행 수준 보안을 켠다.
 *
 * - **제약과 인덱스의 이름은 옛 이름 그대로다.** 0.2.0 과 지금의 서버가 이름으로 409 를 가려낸다(`repos/projects.ts` · `menu.ts` · `members.ts` ·
 *   `theme-packages.ts`).
 * - **외래 키는 처음 만들어진 차례로 다시 만든다**(`REFERENCES`). PostgreSQL 은 한 부모의 연쇄를 외래 키가 만들어진 차례로 돈다. 차례가 바뀌면
 *   프로젝트를 지울 때 `RESTRICT` 에 걸리는 자리가 달라진다.
 * - 외래 키 검사는 정책을 거치지 않는다. 다른 조직의 부모를 가리키는 것은 `(org_id, 부모)` 외래 키가 막는다.
 * - `users` 를 가리키는 외래 키와 ID 하나짜리 기본 키는 그대로 둔다.
 * - `down` 이 없다. 0.2.0 이 이 스키마에서 돈다. 0.1.2 는 `org_id` 를 안 적어 돌지 못한다.
 */
import type { Kysely } from 'kysely'
import { sql } from 'kysely'
import type { Migration } from 'kysely/migration'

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

/** 조직의 표를 가리키는 외래 키. **차례를 바꾸지 않는다**(머리말). */
const REFERENCES: [table: string, name: string, columns: string, parent: string, key: string, onDelete: 'cascade' | 'restrict'][] = [
  ['project_members', 'project_members_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['menu_nodes', 'menu_nodes_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['menu_nodes', 'menu_nodes_parent_id_fkey', 'parent_id', 'menu_nodes', 'id', 'restrict'],
  ['pages', 'pages_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['pages', 'pages_menu_node_id_fkey', 'menu_node_id', 'menu_nodes', 'id', 'restrict'],
  ['revisions', 'revisions_page_id_fkey', 'page_id', 'pages', 'id', 'cascade'],
  ['comments', 'comments_page_id_fkey', 'page_id', 'pages', 'id', 'cascade'],
  ['snapshots', 'snapshots_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['api_tokens', 'api_tokens_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['comment_tombstones', 'comment_tombstones_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['page_seq_floors', 'page_seq_floors_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['projects', 'projects_theme_fk', 'theme_id, theme_version', 'theme_packages', 'theme_id, version', 'restrict'],
  ['modules', 'modules_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['project_assets', 'project_assets_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['project_assets', 'project_assets_sha256_fkey', 'sha256', 'asset_blobs', 'sha256', 'restrict'],
  ['personal_assets', 'personal_assets_sha256_fkey', 'sha256', 'asset_blobs', 'sha256', 'restrict'],
  ['code_groups', 'code_groups_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
  ['code_items', 'code_items_group_id_fkey', 'group_id', 'code_groups', 'id', 'cascade'],
  ['project_view_prefs', 'project_view_prefs_project_id_fkey', 'project_id', 'projects', 'id', 'cascade'],
]

/** 조직마다 하나씩이어야 하는 것. */
const KEYS: [table: string, name: string, kind: 'primary key' | 'unique', columns: string][] = [
  ['projects', 'projects_slug_key', 'unique', 'slug'],
  ['project_members', 'project_members_pk', 'primary key', 'project_id, user_id'],
  ['code_groups', 'code_groups_project_key_unique', 'unique', 'project_id, key'],
  ['code_items', 'code_items_group_value_unique', 'unique', 'group_id, value'],
  ['theme_packages', 'theme_packages_pkey', 'primary key', 'theme_id, version'],
  ['asset_blobs', 'asset_blobs_pkey', 'primary key', 'sha256'],
  ['project_assets', 'project_assets_pkey', 'primary key', 'project_id, sha256'],
  ['personal_assets', 'personal_assets_pkey', 'primary key', 'owner_id, sha256'],
  ['api_tokens', 'api_tokens_token_hash_key', 'unique', 'token_hash'],
]

/** 정책이 모든 질의에 `org_id = …` 를 붙이므로 인덱스도 그것으로 시작한다. */
const INDEXES: [table: string, name: string, columns: string, unique?: 'unique'][] = [
  ['revisions', 'revisions_page_seq_idx', 'page_id, seq', 'unique'],
  ['comments', 'comments_page_author_idempotency_key_idx', 'page_id, author_id, idempotency_key', 'unique'],
  ['comment_tombstones', 'comment_tombstones_page_author_key_idx', 'page_id, author_id, idempotency_key', 'unique'],
  ['snapshots', 'snapshots_project_tag_key', 'project_id, tag', 'unique'],
  ['api_tokens', 'api_tokens_project_user_created_idx', 'project_id, user_id, created_at'],
  ['api_tokens', 'api_tokens_user_created_idx', 'user_id, created_at'],
  ['comment_tombstones', 'comment_tombstones_project_idx', 'project_id'],
  ['comments', 'comments_page_node_idx', 'page_id, node_id'],
  ['menu_nodes', 'menu_nodes_project_parent_sort_idx', 'project_id, parent_id, sort_order'],
  ['modules', 'modules_project_created_idx', 'project_id, created_at'],
  ['page_seq_floors', 'page_seq_floors_project_idx', 'project_id'],
  ['pages', 'pages_project_menu_sort_idx', 'project_id, menu_node_id, sort_order'],
  ['personal_assets', 'personal_assets_sha256_idx', 'sha256'],
  ['personal_modules', 'personal_modules_owner_created_idx', 'owner_id, created_at'],
  ['project_assets', 'project_assets_sha256_idx', 'sha256'],
  ['project_members', 'project_members_user_id_idx', 'user_id'],
  ['project_view_prefs', 'project_view_prefs_project_idx', 'project_id'],
  ['revisions', 'revisions_page_actor_seq_idx', 'page_id, actor_id, seq desc'],
]

export const migration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    const run = (statement: string) => sql.raw(statement).execute(db)
    // 도는 요청과 서로 잠그면 오래 매달리지 않고 실패한다 — 한 트랜잭션이라 아무것도 안 바뀐다.
    await run(`set local lock_timeout = '5s'`)
    // 기본값이 남으면 `org_id` 를 빠뜨린 쓰기가 말없이 기본 조직으로 간다.
    for (const table of TABLES) await run(`alter table public.${table} alter column org_id drop default, alter column org_id set not null`)

    // 외래 키가 옛 기본 키에 매여 있어 먼저 뗀다.
    for (const [table, name] of REFERENCES) await run(`alter table public.${table} drop constraint ${name}`)
    for (const [table, name, kind, columns] of KEYS) {
      await run(`alter table public.${table} drop constraint ${name}, add constraint ${name} ${kind} (org_id, ${columns})`)
    }
    // 0040 이 만든 인덱스를 기본 키로 이어 쓴다. 인덱스의 이름도 제약의 이름으로 바뀐다.
    await run(`alter table public.project_view_prefs drop constraint project_view_prefs_pkey,
      add constraint project_view_prefs_pkey primary key using index project_view_prefs_org_key`)
    for (const [table, name, columns, unique = ''] of INDEXES) {
      await run(`drop index public.${name}`)
      await run(`create ${unique} index ${name} on public.${table} (org_id, ${columns})`)
    }
    for (const [table, name, columns, parent, key, onDelete] of REFERENCES) {
      await run(`alter table public.${table} add constraint ${name}
        foreign key (org_id, ${columns}) references public.${parent} (org_id, ${key}) on delete ${onDelete}`)
    }

    // 마지막으로 쓰는 곳이 없어지면 그림을 지운다(0030). 정책을 우회하는 역할로 돌아도 제 조직만 보도록 조건에 적는다.
    await run(`
      create or replace function public.wb_release_asset_blob() returns trigger language plpgsql as $$
      begin
        if exists (select 1 from public.project_assets where org_id = old.org_id and sha256 = old.sha256)
           or exists (select 1 from public.personal_assets where org_id = old.org_id and sha256 = old.sha256) then
          return null;
        end if;
        perform 1 from public.asset_blobs where org_id = old.org_id and sha256 = old.sha256 for update;
        if not exists (select 1 from public.project_assets where org_id = old.org_id and sha256 = old.sha256)
           and not exists (select 1 from public.personal_assets where org_id = old.org_id and sha256 = old.sha256) then
          delete from public.asset_blobs where org_id = old.org_id and sha256 = old.sha256;
        end if;
        return null;
      end
      $$`)

    for (const table of TABLES) await run(`select core.enable_tenant_rls('public.${table}')`)
    await run(`set local lock_timeout = default`)
  },
}
