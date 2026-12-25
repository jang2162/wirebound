SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;
CREATE FUNCTION public.wb_release_asset_blob() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF EXISTS (SELECT 1 FROM project_assets WHERE sha256 = OLD.sha256)
           OR EXISTS (SELECT 1 FROM personal_assets WHERE sha256 = OLD.sha256) THEN
          RETURN NULL;
        END IF;
        PERFORM 1 FROM asset_blobs WHERE sha256 = OLD.sha256 FOR UPDATE;
        IF NOT EXISTS (SELECT 1 FROM project_assets WHERE sha256 = OLD.sha256)
           AND NOT EXISTS (SELECT 1 FROM personal_assets WHERE sha256 = OLD.sha256) THEN
          DELETE FROM asset_blobs WHERE sha256 = OLD.sha256;
        END IF;
        RETURN NULL;
      END
      $$;
SET default_tablespace = '';
SET default_table_access_method = heap;
CREATE TABLE public.admin_audit (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    action text NOT NULL,
    actor_id uuid,
    target_user_id uuid,
    project_id uuid,
    invite_id uuid,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE public.api_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    last_used_at timestamp with time zone
);
CREATE TABLE public.asset_blobs (
    sha256 text NOT NULL,
    bytes bytea NOT NULL,
    mime text NOT NULL,
    size integer NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT asset_blobs_sha256_check CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))
);
CREATE TABLE public.code_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    key text NOT NULL,
    name text NOT NULL,
    sort_order integer NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public.code_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    group_id uuid NOT NULL,
    value text NOT NULL,
    name text NOT NULL,
    sort_order integer NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public.comment_tombstones (
    comment_id uuid NOT NULL,
    page_id uuid NOT NULL,
    author_id uuid NOT NULL,
    idempotency_key text NOT NULL,
    deleted_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    project_id uuid NOT NULL
);
CREATE TABLE public.comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    page_id uuid NOT NULL,
    node_id text NOT NULL,
    body text NOT NULL,
    author_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    idempotency_key text,
    revision_seq bigint
);
CREATE TABLE public.invites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT invites_kind_check CHECK ((kind = ANY (ARRAY['single'::text, 'multi'::text])))
);
CREATE TABLE public.kysely_migration (
    name character varying(255) NOT NULL,
    "timestamp" character varying(255) NOT NULL
);
CREATE TABLE public.kysely_migration_lock (
    id character varying(255) NOT NULL,
    is_locked integer DEFAULT 0 NOT NULL
);
CREATE TABLE public.menu_nodes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    parent_id uuid,
    title text NOT NULL,
    sort_order integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.modules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    name text NOT NULL,
    nodes jsonb NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public.page_seq_floors (
    page_id uuid NOT NULL,
    project_id uuid NOT NULL,
    head_seq bigint NOT NULL
);
CREATE TABLE public.pages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    menu_node_id uuid NOT NULL,
    title text NOT NULL,
    sort_order integer NOT NULL,
    description text,
    schema jsonb NOT NULL,
    schema_version integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    head_seq bigint DEFAULT 0 NOT NULL,
    structure_seq bigint DEFAULT 0 NOT NULL
);
CREATE TABLE public.password_resets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public.personal_assets (
    owner_id uuid NOT NULL,
    sha256 text NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public.personal_modules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    nodes jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public.project_assets (
    project_id uuid NOT NULL,
    sha256 text NOT NULL,
    name text NOT NULL,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
CREATE TABLE public.project_members (
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL,
    invited_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_members_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'editor'::text, 'viewer'::text])))
);
CREATE TABLE public.project_menu_revs (
    project_id uuid NOT NULL,
    rev bigint NOT NULL
);
CREATE TABLE public.project_view_prefs (
    user_id uuid NOT NULL,
    project_id uuid NOT NULL,
    hidden_regions jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT project_view_prefs_hidden_array CHECK ((jsonb_typeof(hidden_regions) = 'array'::text))
);
CREATE TABLE public.projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    theme_id text,
    theme_version text,
    theme_tokens json DEFAULT '{}'::json NOT NULL,
    theme_rev integer DEFAULT 0 NOT NULL,
    CONSTRAINT projects_theme_pair CHECK (((theme_id IS NULL) = (theme_version IS NULL)))
);
CREATE TABLE public.revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    page_id uuid NOT NULL,
    seq bigint NOT NULL,
    actor_type text NOT NULL,
    actor_id uuid,
    actor_label text NOT NULL,
    ops jsonb NOT NULL,
    inverse jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT revisions_actor_type_check CHECK ((actor_type = ANY (ARRAY['user'::text, 'mcp'::text, 'cli'::text]))),
    CONSTRAINT revisions_user_actor_id_check CHECK (((actor_type <> 'user'::text) OR (actor_id IS NOT NULL)))
);
CREATE TABLE public.sessions (
    id text NOT NULL,
    user_id uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    tag text NOT NULL,
    description text,
    payload jsonb NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text DEFAULT 'tag'::text NOT NULL,
    CONSTRAINT snapshots_kind_check CHECK ((kind = ANY (ARRAY['tag'::text, 'restore-safety'::text, 'cascade-safety'::text])))
);
CREATE TABLE public.theme_packages (
    theme_id text NOT NULL,
    version text NOT NULL,
    name text NOT NULL,
    description text,
    sdk_range text NOT NULL,
    manifest json NOT NULL,
    files bytea NOT NULL,
    size integer NOT NULL,
    sha256 text NOT NULL,
    uploaded_by uuid,
    uploaded_at timestamp with time zone DEFAULT now() NOT NULL,
    hidden_at timestamp with time zone
);
CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    name text NOT NULL,
    password_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    is_instance_admin boolean DEFAULT false NOT NULL,
    deactivated_at timestamp with time zone,
    invite_id uuid,
    last_seen_at timestamp with time zone
);
INSERT INTO public.admin_audit VALUES ('8a290d0c-f903-4f3a-8e63-5ff31f59f122', '2026-12-25 06:33:25.133056+00', 'invite.create', '906424e0-b189-4cd0-917c-4d230c339bfd', NULL, NULL, '2027c76d-80dd-453d-bcca-e806feea2807', '{"kind": "multi", "inviteName": "동료 my2m6ohe1rzp", "expiresInDays": 7}');
INSERT INTO public.admin_audit VALUES ('7db50fb2-955d-4ed9-bbff-1d0335e8c008', '2026-12-25 06:33:25.177421+00', 'invite.signup', '2c2b6153-170a-4c36-b2f3-6a93ba242654', '2c2b6153-170a-4c36-b2f3-6a93ba242654', NULL, '2027c76d-80dd-453d-bcca-e806feea2807', '{"inviteName": "동료 my2m6ohe1rzp", "targetName": "동료", "targetEmail": "mate-my2m6ohe1rzp@example.com", "inviteCreatedBy": "906424e0-b189-4cd0-917c-4d230c339bfd"}');
INSERT INTO public.admin_audit VALUES ('70401ca6-7c46-4023-8ced-f00be991f2cb', '2026-12-25 06:33:25.54651+00', 'theme.upload', '906424e0-b189-4cd0-917c-4d230c339bfd', NULL, NULL, NULL, '{"name": "샘플", "themeId": "sample", "version": "1.0.0"}');
INSERT INTO public.admin_audit VALUES ('c1a31b5c-f750-4bb0-83c7-6aad6be3ea41', '2026-12-25 06:33:25.811073+00', 'reset.create', '906424e0-b189-4cd0-917c-4d230c339bfd', '2c2b6153-170a-4c36-b2f3-6a93ba242654', NULL, NULL, '{"targetName": "동료", "targetEmail": "mate-my2m6ohe1rzp@example.com"}');
INSERT INTO public.admin_audit VALUES ('a688af1e-3f3f-4e3c-baad-0e5bc595ee50', '2026-12-25 06:33:25.8182+00', 'user.deactivate', '906424e0-b189-4cd0-917c-4d230c339bfd', '2c2b6153-170a-4c36-b2f3-6a93ba242654', NULL, NULL, '{"tokens": 0, "sessions": 1, "targetName": "동료", "targetEmail": "mate-my2m6ohe1rzp@example.com", "revokedLinks": 0}');
INSERT INTO public.admin_audit VALUES ('1dbe47ed-55d6-444b-943b-eca099e38085', '2026-12-25 06:33:25.876052+00', 'invite.create', '906424e0-b189-4cd0-917c-4d230c339bfd', NULL, NULL, '68c59e32-4a9c-401e-b20a-9eb981226ae1', '{"kind": "multi", "inviteName": "동료 my2m6p251rzq", "expiresInDays": 7}');
INSERT INTO public.admin_audit VALUES ('04765675-8804-4306-b426-42a5b63678cc', '2026-12-25 06:33:25.919411+00', 'invite.signup', '26629628-54bf-49c1-9f44-18a0faaa7389', '26629628-54bf-49c1-9f44-18a0faaa7389', NULL, '68c59e32-4a9c-401e-b20a-9eb981226ae1', '{"inviteName": "동료 my2m6p251rzq", "targetName": "동료", "targetEmail": "mate-my2m6p251rzq@example.com", "inviteCreatedBy": "906424e0-b189-4cd0-917c-4d230c339bfd"}');
INSERT INTO public.admin_audit VALUES ('8c0f6b7a-bb5b-4841-9798-36d402e24702', '2026-12-25 06:33:26.363967+00', 'reset.create', '906424e0-b189-4cd0-917c-4d230c339bfd', '26629628-54bf-49c1-9f44-18a0faaa7389', NULL, NULL, '{"targetName": "동료", "targetEmail": "mate-my2m6p251rzq@example.com"}');
INSERT INTO public.admin_audit VALUES ('aa05d874-aa3d-4531-b015-7bdc86e135eb', '2026-12-25 06:33:26.370193+00', 'user.deactivate', '906424e0-b189-4cd0-917c-4d230c339bfd', '26629628-54bf-49c1-9f44-18a0faaa7389', NULL, NULL, '{"tokens": 0, "sessions": 1, "targetName": "동료", "targetEmail": "mate-my2m6p251rzq@example.com", "revokedLinks": 0}');
INSERT INTO public.api_tokens VALUES ('bd27387f-589e-4f73-9a15-a7d4f873fd5c', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', '906424e0-b189-4cd0-917c-4d230c339bfd', 'c0384e870a1528e124a76cfe59860ab6a8cae30ab81328b19993e7b120f5eee4', '도구', '2026-12-25 06:33:25.626148+00', '2026-12-25 06:33:25.631362+00');
INSERT INTO public.api_tokens VALUES ('8693ddc0-9a36-46a5-b3f9-e57333aedaff', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', '906424e0-b189-4cd0-917c-4d230c339bfd', 'c40eca54bed99629b6af6ff52691e165c726446c3f4f62f08c0a40c468b463f3', '도구', '2026-12-25 06:33:26.318493+00', '2026-12-25 06:33:26.323771+00');
INSERT INTO public.asset_blobs VALUES ('2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a', '\x89504e470d0a1a0a0000000d49484452000000080000000808020000004b6d29dc0000000f49444154789c63e0c2011886960400eee607810e50f89b0000000049454e44ae426082', 'image/png', 72, 8, 8, '2026-12-25 06:33:25.290172+00');
INSERT INTO public.code_groups VALUES ('b06ed268-973b-4fed-8b78-261c414f042f', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', 'STATUS', '상태', 0, '2026-12-25 06:33:25.59424+00', '2026-12-25 06:33:25.59424+00');
INSERT INTO public.code_groups VALUES ('b69493c6-c576-4f73-9104-c523cd4693d7', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', 'STATUS', '상태', 0, '2026-12-25 06:33:26.29542+00', '2026-12-25 06:33:26.29542+00');
INSERT INTO public.code_items VALUES ('b584d3b1-175d-4736-8f32-962dd982a36c', 'b06ed268-973b-4fed-8b78-261c414f042f', 'ON', '켜짐', 0, true, '2026-12-25 06:33:25.594549+00', '2026-12-25 06:33:25.594549+00');
INSERT INTO public.code_items VALUES ('0608254e-aeff-4d91-a2b7-9168d0489318', 'b69493c6-c576-4f73-9104-c523cd4693d7', 'ON', '켜짐', 0, true, '2026-12-25 06:33:26.295738+00', '2026-12-25 06:33:26.295738+00');
INSERT INTO public.comment_tombstones VALUES ('1ee6379b-a4f9-45ec-b558-10bf49fda508', 'e2adbdc3-bdf5-4a6f-a22b-f6352c975841', '906424e0-b189-4cd0-917c-4d230c339bfd', 'key-my2m6ohe1rzp-2', '2026-12-25 06:33:25.511236+00', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd');
INSERT INTO public.comment_tombstones VALUES ('52e204d6-3edc-45aa-be42-74ed6238f4eb', '089e0f86-6fa3-4237-84e5-bac9c432ff71', '906424e0-b189-4cd0-917c-4d230c339bfd', 'key-my2m6p251rzq-2', '2026-12-25 06:33:26.222983+00', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf');
INSERT INTO public.comments VALUES ('a728a3d8-852a-4eef-ae43-1fd054ca4c0a', 'e2adbdc3-bdf5-4a6f-a22b-f6352c975841', 'n_button01', '이 단추는 무엇인가?', '2c2b6153-170a-4c36-b2f3-6a93ba242654', '2026-12-25 06:33:25.482462+00', '2026-12-25 06:33:25.505563+00', 'key-my2m6ohe1rzp-1', 3);
INSERT INTO public.comments VALUES ('df7042c4-c76d-40fd-a6c4-ccbaf554d893', '089e0f86-6fa3-4237-84e5-bac9c432ff71', 'n_button01', '이 단추는 무엇인가?', '26629628-54bf-49c1-9f44-18a0faaa7389', '2026-12-25 06:33:26.201299+00', '2026-12-25 06:33:26.217875+00', 'key-my2m6p251rzq-1', 3);
INSERT INTO public.invites VALUES ('2027c76d-80dd-453d-bcca-e806feea2807', '동료 my2m6ohe1rzp', 'multi', '9f4e65066d8e97e7834a62f885169ecc28e2691e44bda52f7515b3244df7231c', '2027-01-01 06:33:25.136+00', NULL, '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:25.132363+00');
INSERT INTO public.invites VALUES ('68c59e32-4a9c-401e-b20a-9eb981226ae1', '동료 my2m6p251rzq', 'multi', '7f9686fb6f5c5cd2dce94a9d6dcea00272cf4d2a60106ca9cc27870d99d5fa3a', '2027-01-01 06:33:25.879+00', NULL, '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:25.875608+00');
INSERT INTO public.kysely_migration VALUES ('0001-users-sessions', '2026-12-25T06:33:23.873Z');
INSERT INTO public.kysely_migration VALUES ('0002-projects-members', '2026-12-25T06:33:23.878Z');
INSERT INTO public.kysely_migration VALUES ('0003-menu-nodes', '2026-12-25T06:33:23.881Z');
INSERT INTO public.kysely_migration VALUES ('0004-pages', '2026-12-25T06:33:23.884Z');
INSERT INTO public.kysely_migration VALUES ('0005-revisions', '2026-12-25T06:33:23.887Z');
INSERT INTO public.kysely_migration VALUES ('0006-themes', '2026-12-25T06:33:23.891Z');
INSERT INTO public.kysely_migration VALUES ('0007-layouts', '2026-12-25T06:33:23.894Z');
INSERT INTO public.kysely_migration VALUES ('0008-comments', '2026-12-25T06:33:23.897Z');
INSERT INTO public.kysely_migration VALUES ('0009-snapshots', '2026-12-25T06:33:23.899Z');
INSERT INTO public.kysely_migration VALUES ('0010-presets', '2026-12-25T06:33:23.902Z');
INSERT INTO public.kysely_migration VALUES ('0011-api-tokens', '2026-12-25T06:33:23.905Z');
INSERT INTO public.kysely_migration VALUES ('0012-comment-idempotency-key', '2026-12-25T06:33:23.906Z');
INSERT INTO public.kysely_migration VALUES ('0013-comment-tombstones', '2026-12-25T06:33:23.908Z');
INSERT INTO public.kysely_migration VALUES ('0014-comment-tombstones-project', '2026-12-25T06:33:23.911Z');
INSERT INTO public.kysely_migration VALUES ('0015-comment-revision-seq', '2026-12-25T06:33:23.912Z');
INSERT INTO public.kysely_migration VALUES ('0016-api-tokens-user-idx', '2026-12-25T06:33:23.913Z');
INSERT INTO public.kysely_migration VALUES ('0017-page-seq-floors', '2026-12-25T06:33:23.914Z');
INSERT INTO public.kysely_migration VALUES ('0018-drop-json-themes', '2026-12-25T06:33:23.917Z');
INSERT INTO public.kysely_migration VALUES ('0019-theme-packages', '2026-12-25T06:33:23.921Z');
INSERT INTO public.kysely_migration VALUES ('0020-project-menu-revs', '2026-12-25T06:33:23.922Z');
INSERT INTO public.kysely_migration VALUES ('0021-preset-view-states', '2026-12-25T06:33:23.923Z');
INSERT INTO public.kysely_migration VALUES ('0022-snapshot-kind', '2026-12-25T06:33:23.924Z');
INSERT INTO public.kysely_migration VALUES ('0023-pages-structure-seq', '2026-12-25T06:33:23.925Z');
INSERT INTO public.kysely_migration VALUES ('0024-modules', '2026-12-25T06:33:23.929Z');
INSERT INTO public.kysely_migration VALUES ('0025-state-visibility', '2026-12-25T06:33:23.931Z');
INSERT INTO public.kysely_migration VALUES ('0026-personal-modules', '2026-12-25T06:33:23.933Z');
INSERT INTO public.kysely_migration VALUES ('0027-retire-system-themes', '2026-12-25T06:33:23.934Z');
INSERT INTO public.kysely_migration VALUES ('0028-node-zones', '2026-12-25T06:33:23.936Z');
INSERT INTO public.kysely_migration VALUES ('0029-compose-field', '2026-12-25T06:33:23.937Z');
INSERT INTO public.kysely_migration VALUES ('0030-assets', '2026-12-25T06:33:23.945Z');
INSERT INTO public.kysely_migration VALUES ('0031-entry-form-table', '2026-12-25T06:33:23.947Z');
INSERT INTO public.kysely_migration VALUES ('0032-list-data-grid', '2026-12-25T06:33:23.948Z');
INSERT INTO public.kysely_migration VALUES ('0033-modal-popup', '2026-12-25T06:33:23.949Z');
INSERT INTO public.kysely_migration VALUES ('0034-accounts', '2026-12-25T06:33:23.960Z');
INSERT INTO public.kysely_migration VALUES ('0035-tree-items', '2026-12-25T06:33:23.961Z');
INSERT INTO public.kysely_migration VALUES ('0036-common-codes', '2026-12-25T06:33:23.967Z');
INSERT INTO public.kysely_migration VALUES ('0037-page-layout', '2026-12-25T06:33:23.967Z');
INSERT INTO public.kysely_migration VALUES ('0038-drop-layouts', '2026-12-25T06:33:23.970Z');
INSERT INTO public.kysely_migration VALUES ('0039-view-prefs', '2026-12-25T06:33:23.973Z');
INSERT INTO public.kysely_migration_lock VALUES ('migration_lock', 0);
INSERT INTO public.menu_nodes VALUES ('df071678-58e9-48ff-be36-31069739a552', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', NULL, '회원', 0, '2026-12-25 06:33:25.209208+00');
INSERT INTO public.menu_nodes VALUES ('adfd9fe5-1993-46b8-89fc-e8d57cd97084', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', 'df071678-58e9-48ff-be36-31069739a552', '등급', 0, '2026-12-25 06:33:25.216022+00');
INSERT INTO public.menu_nodes VALUES ('c9dc31bb-6f74-41a3-a5e1-155dcb07cfe9', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', NULL, '회원', 0, '2026-12-25 06:33:25.94655+00');
INSERT INTO public.menu_nodes VALUES ('2e6da567-4fa1-4366-a343-3a0648568d9d', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', 'c9dc31bb-6f74-41a3-a5e1-155dcb07cfe9', '등급', 0, '2026-12-25 06:33:25.952391+00');
INSERT INTO public.modules VALUES ('13ede3ff-9a2d-467d-89c6-00031f1cdebe', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', '큰 단추', '[{"id": "n_button01", "type": "Button", "props": {"label": "저장"}}]', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:25.522725+00', '2026-12-25 06:33:25.531897+00');
INSERT INTO public.modules VALUES ('faa4fb71-15c4-4e04-9759-ff1b8d7ef3d9', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', '큰 단추', '[{"id": "n_button01", "type": "Button", "props": {"label": "저장"}}]', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:26.233756+00', '2026-12-25 06:33:26.242178+00');
INSERT INTO public.pages VALUES ('ea7c6b1b-6c8e-4413-91d4-a99276053884', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', 'adfd9fe5-1993-46b8-89fc-e8d57cd97084', '등급 고르기', 0, NULL, '{"root": {"id": "n_87f1cdc729a3", "type": "Popup", "props": {"title": "등급 고르기"}, "zones": {"footer": [{"id": "n_5bf5818b969f", "type": "Button", "props": {"label": "취소"}, "interactions": [{"on": "click", "actions": [{"type": "closeModal"}]}]}, {"id": "n_32197f4a64b1", "type": "Button", "props": {"label": "저장"}, "variant": "primary"}]}, "children": []}, "layout": "popup", "version": 7}', 7, '2026-12-25 06:33:25.228891+00', '2026-12-25 06:33:25.228891+00', 0, 0);
INSERT INTO public.pages VALUES ('089e0f86-6fa3-4237-84e5-bac9c432ff71', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', 'c9dc31bb-6f74-41a3-a5e1-155dcb07cfe9', '목록', 0, NULL, '{"root": {"id": "n_4f42a70dac69", "type": "Page", "children": [{"id": "n_button01", "type": "Button", "props": {"label": "등록"}, "marker": 1}, {"id": "n_image001", "type": "Placeholder", "props": {"image": "2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a", "label": "로고"}}]}, "layout": "subpage", "version": 7}', 7, '2026-12-25 06:33:25.958463+00', '2026-12-25 06:33:26.286209+00', 5, 1);
INSERT INTO public.pages VALUES ('e2adbdc3-bdf5-4a6f-a22b-f6352c975841', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', 'df071678-58e9-48ff-be36-31069739a552', '목록', 0, NULL, '{"root": {"id": "n_258e8b10d2ac", "type": "Page", "children": [{"id": "n_button01", "type": "Button", "props": {"label": "등록"}, "marker": 1}, {"id": "n_image001", "type": "Placeholder", "props": {"image": "2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a", "label": "로고"}}]}, "layout": "subpage", "version": 7}', 7, '2026-12-25 06:33:25.222485+00', '2026-12-25 06:33:25.580808+00', 5, 1);
INSERT INTO public.pages VALUES ('512ddf33-56e0-43ca-a92e-a9bfcc0b8677', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', '2e6da567-4fa1-4366-a343-3a0648568d9d', '등급 고르기', 0, NULL, '{"root": {"id": "n_2a318f4d0ef9", "type": "Popup", "props": {"title": "등급 고르기"}, "zones": {"footer": [{"id": "n_0566e3073a76", "type": "Button", "props": {"label": "취소"}, "interactions": [{"on": "click", "actions": [{"type": "closeModal"}]}]}, {"id": "n_73267a8c8300", "type": "Button", "props": {"label": "저장"}, "variant": "primary"}]}, "children": []}, "layout": "popup", "version": 7}', 7, '2026-12-25 06:33:25.96455+00', '2026-12-25 06:33:25.96455+00', 0, 0);
INSERT INTO public.password_resets VALUES ('175e474b-c090-424f-93e1-790de1265717', '2c2b6153-170a-4c36-b2f3-6a93ba242654', '7b60088e1264c996e4949b5aa342d3cc881f8259d799abca5a37d781be75a7f4', '2026-12-26 06:33:25.81051+00', '2026-12-25 06:33:25.817049+00', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:25.81051+00');
INSERT INTO public.password_resets VALUES ('cd20f239-7046-4d43-9afe-f6c27dab1aea', '26629628-54bf-49c1-9f44-18a0faaa7389', '51c3dda1bbb195cc135b60bee1b89b25c26aee87345c47cc8ebc780c5cef281f', '2026-12-26 06:33:26.363559+00', '2026-12-25 06:33:26.369164+00', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:26.363559+00');
INSERT INTO public.personal_assets VALUES ('906424e0-b189-4cd0-917c-4d230c339bfd', '2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a', '로고.png', '2026-12-25 06:33:25.312563+00');
INSERT INTO public.personal_modules VALUES ('cc0c0cab-514e-40c2-a8a9-b3ac53af807b', '2c2b6153-170a-4c36-b2f3-6a93ba242654', '내 단추', '[{"id": "n_button01", "type": "Button", "props": {"label": "저장"}}]', '2026-12-25 06:33:25.526789+00', '2026-12-25 06:33:25.526789+00');
INSERT INTO public.personal_modules VALUES ('dd68988b-2877-477e-a540-aea4a9569761', '26629628-54bf-49c1-9f44-18a0faaa7389', '내 단추', '[{"id": "n_button01", "type": "Button", "props": {"label": "저장"}}]', '2026-12-25 06:33:26.237415+00', '2026-12-25 06:33:26.237415+00');
INSERT INTO public.project_assets VALUES ('9f5940a7-039c-483a-9ea1-c07fff3b6ecd', '2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a', '로고.png', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:25.292732+00');
INSERT INTO public.project_assets VALUES ('70fab8e4-0be4-4a3e-ac7d-8830015a6b22', '2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a', '로고.png', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:25.306466+00');
INSERT INTO public.project_assets VALUES ('f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', '2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a', '로고.png', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:26.025688+00');
INSERT INTO public.project_assets VALUES ('3840a016-b438-4784-a10c-74c9469b493b', '2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a', '로고.png', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:26.037959+00');
INSERT INTO public.project_members VALUES ('9f5940a7-039c-483a-9ea1-c07fff3b6ecd', '906424e0-b189-4cd0-917c-4d230c339bfd', 'owner', '2026-12-25 06:33:25.18221+00');
INSERT INTO public.project_members VALUES ('70fab8e4-0be4-4a3e-ac7d-8830015a6b22', '906424e0-b189-4cd0-917c-4d230c339bfd', 'owner', '2026-12-25 06:33:25.18689+00');
INSERT INTO public.project_members VALUES ('9f5940a7-039c-483a-9ea1-c07fff3b6ecd', '2c2b6153-170a-4c36-b2f3-6a93ba242654', 'editor', '2026-12-25 06:33:25.196937+00');
INSERT INTO public.project_members VALUES ('f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', '906424e0-b189-4cd0-917c-4d230c339bfd', 'owner', '2026-12-25 06:33:25.923449+00');
INSERT INTO public.project_members VALUES ('3840a016-b438-4784-a10c-74c9469b493b', '906424e0-b189-4cd0-917c-4d230c339bfd', 'owner', '2026-12-25 06:33:25.927508+00');
INSERT INTO public.project_members VALUES ('f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', '26629628-54bf-49c1-9f44-18a0faaa7389', 'editor', '2026-12-25 06:33:25.93582+00');
INSERT INTO public.project_menu_revs VALUES ('9f5940a7-039c-483a-9ea1-c07fff3b6ecd', 6);
INSERT INTO public.project_menu_revs VALUES ('f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', 6);
INSERT INTO public.project_view_prefs VALUES ('2c2b6153-170a-4c36-b2f3-6a93ba242654', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', '["subpage.lnb"]', '2026-12-25 06:33:25.540497+00');
INSERT INTO public.project_view_prefs VALUES ('26629628-54bf-49c1-9f44-18a0faaa7389', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', '["subpage.lnb"]', '2026-12-25 06:33:26.250325+00');
INSERT INTO public.projects VALUES ('70fab8e4-0be4-4a3e-ac7d-8830015a6b22', '관리자', 'admin-my2m6ohe1rzp', NULL, '2026-12-25 06:33:25.18689+00', '2026-12-25 06:33:25.18689+00', 'system-admin', '2.2.0', '{}', 0);
INSERT INTO public.projects VALUES ('9f5940a7-039c-483a-9ea1-c07fff3b6ecd', '쇼핑몰', 'shop-my2m6ohe1rzp', '설명', '2026-12-25 06:33:25.18221+00', '2026-12-25 06:33:25.580808+00', 'sample', '1.0.0', '{}', 2);
INSERT INTO public.projects VALUES ('3840a016-b438-4784-a10c-74c9469b493b', '관리자', 'admin-my2m6p251rzq', NULL, '2026-12-25 06:33:25.927508+00', '2026-12-25 06:33:25.927508+00', 'system-admin', '2.2.0', '{}', 0);
INSERT INTO public.projects VALUES ('f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', '쇼핑몰', 'shop-my2m6p251rzq', '설명', '2026-12-25 06:33:25.923449+00', '2026-12-25 06:33:26.286209+00', 'sample', '1.0.0', '{}', 2);
INSERT INTO public.revisions VALUES ('0ac8b1b6-da97-441b-8ddb-0fc64b501cb7', 'e2adbdc3-bdf5-4a6f-a22b-f6352c975841', 1, 'user', '906424e0-b189-4cd0-917c-4d230c339bfd', '관리자', '[{"op": "add", "path": "/root/children/-", "value": {"id": "n_button01", "type": "Button", "props": {"label": "저장"}}}, {"op": "add", "path": "/root/children/-", "value": {"id": "n_image001", "type": "Placeholder", "props": {"image": "2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a", "label": "로고"}}}]', '[{"op": "remove", "path": "/root/children/1"}, {"op": "remove", "path": "/root/children/0"}]', '2026-12-25 06:33:25.348525+00');
INSERT INTO public.revisions VALUES ('e10941b3-7276-4b7c-bb18-0e2ae17e52a2', 'e2adbdc3-bdf5-4a6f-a22b-f6352c975841', 2, 'user', '2c2b6153-170a-4c36-b2f3-6a93ba242654', '동료', '[{"op": "replace", "path": "/root/children/0/props/label", "value": "등록"}]', '[{"op": "replace", "path": "/root/children/0/props/label", "value": "저장"}]', '2026-12-25 06:33:25.417782+00');
INSERT INTO public.revisions VALUES ('f8daaf7a-f808-4110-9621-bd7ff85235ee', 'e2adbdc3-bdf5-4a6f-a22b-f6352c975841', 3, 'user', '2c2b6153-170a-4c36-b2f3-6a93ba242654', '동료', '[{"op": "add", "path": "/root/children/0/marker", "value": 1}]', '[{"op": "remove", "path": "/root/children/0/marker"}]', '2026-12-25 06:33:25.4768+00');
INSERT INTO public.revisions VALUES ('7d8f5313-95ad-417f-8847-401168aa4baf', 'e2adbdc3-bdf5-4a6f-a22b-f6352c975841', 4, 'user', '906424e0-b189-4cd0-917c-4d230c339bfd', '관리자', '[{"op": "add", "path": "/root/marker", "value": 2}]', '[{"op": "remove", "path": "/root/marker"}]', '2026-12-25 06:33:25.493409+00');
INSERT INTO public.revisions VALUES ('615a5f36-6346-41be-885a-24c7a60b4cb1', 'e2adbdc3-bdf5-4a6f-a22b-f6352c975841', 5, 'user', '906424e0-b189-4cd0-917c-4d230c339bfd', '관리자', '[{"op": "remove", "path": "/root/marker"}]', '[{"op": "add", "path": "/root/marker", "value": 2}]', '2026-12-25 06:33:25.509349+00');
INSERT INTO public.revisions VALUES ('0adaf041-a8e5-4562-ba32-2ed3900042c7', '089e0f86-6fa3-4237-84e5-bac9c432ff71', 1, 'user', '906424e0-b189-4cd0-917c-4d230c339bfd', '관리자', '[{"op": "add", "path": "/root/children/-", "value": {"id": "n_button01", "type": "Button", "props": {"label": "저장"}}}, {"op": "add", "path": "/root/children/-", "value": {"id": "n_image001", "type": "Placeholder", "props": {"image": "2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a", "label": "로고"}}}]', '[{"op": "remove", "path": "/root/children/1"}, {"op": "remove", "path": "/root/children/0"}]', '2026-12-25 06:33:26.073835+00');
INSERT INTO public.revisions VALUES ('bac2a984-68bf-4159-8adc-08e53a98c069', '089e0f86-6fa3-4237-84e5-bac9c432ff71', 2, 'user', '26629628-54bf-49c1-9f44-18a0faaa7389', '동료', '[{"op": "replace", "path": "/root/children/0/props/label", "value": "등록"}]', '[{"op": "replace", "path": "/root/children/0/props/label", "value": "저장"}]', '2026-12-25 06:33:26.136832+00');
INSERT INTO public.revisions VALUES ('3ce30faf-2de4-49c7-a611-fe658f8115ae', '089e0f86-6fa3-4237-84e5-bac9c432ff71', 3, 'user', '26629628-54bf-49c1-9f44-18a0faaa7389', '동료', '[{"op": "add", "path": "/root/children/0/marker", "value": 1}]', '[{"op": "remove", "path": "/root/children/0/marker"}]', '2026-12-25 06:33:26.196111+00');
INSERT INTO public.revisions VALUES ('a8f86b91-1ba1-4d69-80e9-cf9f335fbd7c', '089e0f86-6fa3-4237-84e5-bac9c432ff71', 4, 'user', '906424e0-b189-4cd0-917c-4d230c339bfd', '관리자', '[{"op": "add", "path": "/root/marker", "value": 2}]', '[{"op": "remove", "path": "/root/marker"}]', '2026-12-25 06:33:26.206743+00');
INSERT INTO public.revisions VALUES ('20c31dd8-de6a-4fd7-84ea-5f2bde84978e', '089e0f86-6fa3-4237-84e5-bac9c432ff71', 5, 'user', '906424e0-b189-4cd0-917c-4d230c339bfd', '관리자', '[{"op": "remove", "path": "/root/marker"}]', '[{"op": "add", "path": "/root/marker", "value": 2}]', '2026-12-25 06:33:26.221452+00');
INSERT INTO public.sessions VALUES ('9503be85d75a79bda3e09297165d4d3969117873a558eba63c64a8e8c333c56c', '906424e0-b189-4cd0-917c-4d230c339bfd', '2027-01-24 06:33:25.123+00', '2026-12-25 06:33:25.119272+00', '2026-12-25 06:33:25.826+00');
INSERT INTO public.sessions VALUES ('2b2b8be2b23a3e9e975852ac45daa24d0acfefdec15e2cea7f29501a8364daea', '906424e0-b189-4cd0-917c-4d230c339bfd', '2027-01-24 06:33:25.869+00', '2026-12-25 06:33:25.865112+00', '2026-12-25 06:33:26.377+00');
INSERT INTO public.snapshots VALUES ('ae7a2663-d856-48ad-8767-847a7d5c2644', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', 'v1', '첫 판', '{"menu": [{"id": "df071678-58e9-48ff-be36-31069739a552", "title": "회원", "parentId": null, "sortOrder": 0}, {"id": "adfd9fe5-1993-46b8-89fc-e8d57cd97084", "title": "등급", "parentId": "df071678-58e9-48ff-be36-31069739a552", "sortOrder": 0}], "codes": [{"key": "STATUS", "name": "상태", "items": [{"name": "켜짐", "value": "ON", "active": true}]}], "pages": [{"id": "ea7c6b1b-6c8e-4413-91d4-a99276053884", "title": "등급 고르기", "schema": {"root": {"id": "n_87f1cdc729a3", "type": "Popup", "props": {"title": "등급 고르기"}, "zones": {"footer": [{"id": "n_5bf5818b969f", "type": "Button", "props": {"label": "취소"}, "interactions": [{"on": "click", "actions": [{"type": "closeModal"}]}]}, {"id": "n_32197f4a64b1", "type": "Button", "props": {"label": "저장"}, "variant": "primary"}]}, "children": []}, "layout": "popup", "version": 7}, "headSeq": 0, "sortOrder": 0, "menuNodeId": "adfd9fe5-1993-46b8-89fc-e8d57cd97084", "description": null, "schemaVersion": 7}, {"id": "e2adbdc3-bdf5-4a6f-a22b-f6352c975841", "title": "목록", "schema": {"root": {"id": "n_258e8b10d2ac", "type": "Page", "children": [{"id": "n_button01", "type": "Button", "props": {"label": "등록"}, "marker": 1}, {"id": "n_image001", "type": "Placeholder", "props": {"image": "2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a", "label": "로고"}}]}, "layout": "subpage", "version": 7}, "headSeq": 5, "sortOrder": 0, "menuNodeId": "df071678-58e9-48ff-be36-31069739a552", "description": null, "schemaVersion": 7}], "theme": {"tokens": {}, "themeId": "sample", "version": "1.0.0"}, "comments": [{"id": "a728a3d8-852a-4eef-ae43-1fd054ca4c0a", "body": "이 단추는 무엇인가?", "nodeId": "n_button01", "pageId": "e2adbdc3-bdf5-4a6f-a22b-f6352c975841", "authorId": "2c2b6153-170a-4c36-b2f3-6a93ba242654", "createdAt": "2026-12-25T06:33:25.482Z", "updatedAt": "2026-12-25T06:33:25.505Z", "authorName": "동료"}], "capturedAt": "2026-12-25T06:33:25.567Z", "payloadVersion": 5}', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:25.567+00', 'tag');
INSERT INTO public.snapshots VALUES ('b940677b-9f53-4442-8fef-d1d1a5d4c480', '9f5940a7-039c-483a-9ea1-c07fff3b6ecd', '복원 전 2026-12-25T06:33:25.588Z', '"v1"(으)로 복원하기 직전 상태 — 스냅샷 ae7a2663-d856-48ad-8767-847a7d5c2644', '{"menu": [{"id": "df071678-58e9-48ff-be36-31069739a552", "title": "회원", "parentId": null, "sortOrder": 0}, {"id": "adfd9fe5-1993-46b8-89fc-e8d57cd97084", "title": "등급", "parentId": "df071678-58e9-48ff-be36-31069739a552", "sortOrder": 0}], "codes": [{"key": "STATUS", "name": "상태", "items": [{"name": "켜짐", "value": "ON", "active": true}]}], "pages": [{"id": "ea7c6b1b-6c8e-4413-91d4-a99276053884", "title": "등급 고르기", "schema": {"root": {"id": "n_87f1cdc729a3", "type": "Popup", "props": {"title": "등급 고르기"}, "zones": {"footer": [{"id": "n_5bf5818b969f", "type": "Button", "props": {"label": "취소"}, "interactions": [{"on": "click", "actions": [{"type": "closeModal"}]}]}, {"id": "n_32197f4a64b1", "type": "Button", "props": {"label": "저장"}, "variant": "primary"}]}, "children": []}, "layout": "popup", "version": 7}, "headSeq": 0, "sortOrder": 0, "menuNodeId": "adfd9fe5-1993-46b8-89fc-e8d57cd97084", "description": null, "schemaVersion": 7}, {"id": "e2adbdc3-bdf5-4a6f-a22b-f6352c975841", "title": "회원 목록", "schema": {"root": {"id": "n_258e8b10d2ac", "type": "Page", "children": [{"id": "n_button01", "type": "Button", "props": {"label": "등록"}, "marker": 1}, {"id": "n_image001", "type": "Placeholder", "props": {"image": "2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a", "label": "로고"}}]}, "layout": "subpage", "version": 7}, "headSeq": 5, "sortOrder": 0, "menuNodeId": "df071678-58e9-48ff-be36-31069739a552", "description": null, "schemaVersion": 7}], "theme": {"tokens": {}, "themeId": "sample", "version": "1.0.0"}, "comments": [{"id": "a728a3d8-852a-4eef-ae43-1fd054ca4c0a", "body": "이 단추는 무엇인가?", "nodeId": "n_button01", "pageId": "e2adbdc3-bdf5-4a6f-a22b-f6352c975841", "authorId": "2c2b6153-170a-4c36-b2f3-6a93ba242654", "createdAt": "2026-12-25T06:33:25.482Z", "updatedAt": "2026-12-25T06:33:25.505Z", "authorName": "동료"}], "capturedAt": "2026-12-25T06:33:25.588Z", "payloadVersion": 5}', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:25.588+00', 'restore-safety');
INSERT INTO public.snapshots VALUES ('8821069d-acb5-4d02-b833-32afdad73367', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', 'v1', '첫 판', '{"menu": [{"id": "c9dc31bb-6f74-41a3-a5e1-155dcb07cfe9", "title": "회원", "parentId": null, "sortOrder": 0}, {"id": "2e6da567-4fa1-4366-a343-3a0648568d9d", "title": "등급", "parentId": "c9dc31bb-6f74-41a3-a5e1-155dcb07cfe9", "sortOrder": 0}], "codes": [{"key": "STATUS", "name": "상태", "items": [{"name": "켜짐", "value": "ON", "active": true}]}], "pages": [{"id": "512ddf33-56e0-43ca-a92e-a9bfcc0b8677", "title": "등급 고르기", "schema": {"root": {"id": "n_2a318f4d0ef9", "type": "Popup", "props": {"title": "등급 고르기"}, "zones": {"footer": [{"id": "n_0566e3073a76", "type": "Button", "props": {"label": "취소"}, "interactions": [{"on": "click", "actions": [{"type": "closeModal"}]}]}, {"id": "n_73267a8c8300", "type": "Button", "props": {"label": "저장"}, "variant": "primary"}]}, "children": []}, "layout": "popup", "version": 7}, "headSeq": 0, "sortOrder": 0, "menuNodeId": "2e6da567-4fa1-4366-a343-3a0648568d9d", "description": null, "schemaVersion": 7}, {"id": "089e0f86-6fa3-4237-84e5-bac9c432ff71", "title": "목록", "schema": {"root": {"id": "n_4f42a70dac69", "type": "Page", "children": [{"id": "n_button01", "type": "Button", "props": {"label": "등록"}, "marker": 1}, {"id": "n_image001", "type": "Placeholder", "props": {"image": "2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a", "label": "로고"}}]}, "layout": "subpage", "version": 7}, "headSeq": 5, "sortOrder": 0, "menuNodeId": "c9dc31bb-6f74-41a3-a5e1-155dcb07cfe9", "description": null, "schemaVersion": 7}], "theme": {"tokens": {}, "themeId": "sample", "version": "1.0.0"}, "comments": [{"id": "df7042c4-c76d-40fd-a6c4-ccbaf554d893", "body": "이 단추는 무엇인가?", "nodeId": "n_button01", "pageId": "089e0f86-6fa3-4237-84e5-bac9c432ff71", "authorId": "26629628-54bf-49c1-9f44-18a0faaa7389", "createdAt": "2026-12-25T06:33:26.201Z", "updatedAt": "2026-12-25T06:33:26.217Z", "authorName": "동료"}], "capturedAt": "2026-12-25T06:33:26.274Z", "payloadVersion": 5}', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:26.274+00', 'tag');
INSERT INTO public.snapshots VALUES ('ede4eacb-a4ec-4ea3-81dc-6c8726127b80', 'f3b6afd5-c1d6-4cdc-bd9c-754e1eedbbbf', '복원 전 2026-12-25T06:33:26.291Z', '"v1"(으)로 복원하기 직전 상태 — 스냅샷 8821069d-acb5-4d02-b833-32afdad73367', '{"menu": [{"id": "c9dc31bb-6f74-41a3-a5e1-155dcb07cfe9", "title": "회원", "parentId": null, "sortOrder": 0}, {"id": "2e6da567-4fa1-4366-a343-3a0648568d9d", "title": "등급", "parentId": "c9dc31bb-6f74-41a3-a5e1-155dcb07cfe9", "sortOrder": 0}], "codes": [{"key": "STATUS", "name": "상태", "items": [{"name": "켜짐", "value": "ON", "active": true}]}], "pages": [{"id": "512ddf33-56e0-43ca-a92e-a9bfcc0b8677", "title": "등급 고르기", "schema": {"root": {"id": "n_2a318f4d0ef9", "type": "Popup", "props": {"title": "등급 고르기"}, "zones": {"footer": [{"id": "n_0566e3073a76", "type": "Button", "props": {"label": "취소"}, "interactions": [{"on": "click", "actions": [{"type": "closeModal"}]}]}, {"id": "n_73267a8c8300", "type": "Button", "props": {"label": "저장"}, "variant": "primary"}]}, "children": []}, "layout": "popup", "version": 7}, "headSeq": 0, "sortOrder": 0, "menuNodeId": "2e6da567-4fa1-4366-a343-3a0648568d9d", "description": null, "schemaVersion": 7}, {"id": "089e0f86-6fa3-4237-84e5-bac9c432ff71", "title": "회원 목록", "schema": {"root": {"id": "n_4f42a70dac69", "type": "Page", "children": [{"id": "n_button01", "type": "Button", "props": {"label": "등록"}, "marker": 1}, {"id": "n_image001", "type": "Placeholder", "props": {"image": "2bcbc4e5c2cfbc8cb5b58a0b80fec79cddd662e5275f4d9e315e4643807afc4a", "label": "로고"}}]}, "layout": "subpage", "version": 7}, "headSeq": 5, "sortOrder": 0, "menuNodeId": "c9dc31bb-6f74-41a3-a5e1-155dcb07cfe9", "description": null, "schemaVersion": 7}], "theme": {"tokens": {}, "themeId": "sample", "version": "1.0.0"}, "comments": [{"id": "df7042c4-c76d-40fd-a6c4-ccbaf554d893", "body": "이 단추는 무엇인가?", "nodeId": "n_button01", "pageId": "089e0f86-6fa3-4237-84e5-bac9c432ff71", "authorId": "26629628-54bf-49c1-9f44-18a0faaa7389", "createdAt": "2026-12-25T06:33:26.201Z", "updatedAt": "2026-12-25T06:33:26.217Z", "authorName": "동료"}], "capturedAt": "2026-12-25T06:33:26.291Z", "payloadVersion": 5}', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:26.291+00', 'restore-safety');
INSERT INTO public.theme_packages VALUES ('system-admin', '2.2.0', '기본테마', '관리자 화면 기본 테마. 회색 선의 표 격자와 파란 주색을 쓴다.', '^1.10.0', '{"id":"system-admin","name":"기본테마","description":"관리자 화면 기본 테마. 회색 선의 표 격자와 파란 주색을 쓴다.","version":"2.2.0","sdk":"^1.10.0","tokens":{"groups":[{"id":"color","label":"색"},{"id":"shape","label":"모양"},{"id":"type","label":"글자"},{"id":"density","label":"밀도"}],"items":{"semantic.primary":{"type":"color","label":"주색","group":"color","default":"#0a78d8"},"semantic.primarySoft":{"type":"color","label":"주색(옅게)","group":"color","default":"#d8e9fa"},"semantic.surface":{"type":"color","label":"면","group":"color","default":"#ffffff"},"semantic.canvas":{"type":"color","label":"바탕 — 라벨 칸 · 옅은 구역","group":"color","default":"#f3f4f6"},"semantic.header":{"type":"color","label":"머리 바탕 — 표 머리 · 팝업 제목줄","group":"color","default":"{semantic.canvas}"},"semantic.border":{"type":"color","label":"테두리","group":"color","default":"#cccccc"},"semantic.borderStrong":{"type":"color","label":"테두리(짙게)","group":"color","default":"#666666"},"semantic.borderFaint":{"type":"color","label":"테두리(옅게) — 표 세로선","group":"color","default":"#e8eaee"},"semantic.text":{"type":"color","label":"글자","group":"color","default":"#333333"},"semantic.textStrong":{"type":"color","label":"글자(짙게) — 제목 · 라벨","group":"color","default":"{semantic.text}"},"semantic.textMuted":{"type":"color","label":"글자(흐리게)","group":"color","default":"#666666"},"semantic.danger":{"type":"color","label":"위험","group":"color","default":"#f04a3b"},"radius.sm":{"type":"length","label":"모서리(작게) — 입력칸 · 단추","group":"shape","default":"4px"},"radius.md":{"type":"length","label":"모서리(중간) — 폼 · 그림","group":"shape","default":"4px"},"radius.lg":{"type":"length","label":"모서리(크게) — 카드","group":"shape","default":"4px"},"shadow.md":{"type":"shadow","label":"그림자(강조 카드)","group":"shape","default":"0 1px 2px rgba(20,30,50,.06), 0 1px 1px rgba(20,30,50,.04)"},"font.body":{"type":"font","label":"서체","group":"type","default":"\"Pretendard\", -apple-system, BlinkMacSystemFont, \"Malgun Gothic\", \"Apple SD Gothic Neo\", \"Noto Sans KR\", \"Segoe UI\", sans-serif"},"typography.body.fontSize":{"type":"length","label":"본문 크기","group":"type","default":"13px"},"space.unit":{"type":"length","label":"간격 단위 — 모든 여백이 이 값의 배수","group":"density","default":"4px"}}},"components":{"Section":{"variants":[{"id":"default","label":"기본"},{"id":"hero","label":"히어로"},{"id":"muted","label":"옅게"}],"defaultVariant":"default"},"Card":{"variants":[{"id":"default","label":"기본"},{"id":"featured","label":"강조"},{"id":"borderless","label":"테두리 없음"}],"defaultVariant":"default"},"DataGrid":{"variants":[{"id":"default","label":"기본"},{"id":"featured","label":"강조"},{"id":"compact","label":"촘촘"}],"defaultVariant":"default"},"Button":{"variants":[{"id":"default","label":"기본"},{"id":"primary","label":"주"},{"id":"secondary","label":"보조"},{"id":"danger","label":"위험"},{"id":"ghost","label":"투명"}],"defaultVariant":"default"},"Link":{"variants":[{"id":"default","label":"기본"},{"id":"muted","label":"옅게"}],"defaultVariant":"default"},"RadioGroup":{"variants":[{"id":"segment","label":"세그먼트"},{"id":"radio","label":"라디오"}],"defaultVariant":"segment"},"CheckboxGroup":{"variants":[{"id":"checkbox","label":"체크박스"},{"id":"chip","label":"칩"}],"defaultVariant":"checkbox"}},"layouts":{"subpage":{"regions":[{"id":"gnb","label":"GNB"},{"id":"lnb","label":"LNB"},{"id":"breadcrumb","label":"브레드크럼브"},{"id":"title","label":"페이지 제목"}]}}}', '\x504b030414000000080000002100e9a7bfd56f0500008e1800000d0000006d616e69666573742e6a736f6edd985f4fe34610c0dff914abf405a410853fa5b46fa5a743550f545dd4be9456dad81bc7c2b12dffa1a427a454172a7a17f58e923b4295504e474b40544a21ed05294ffd287d8cd7dfa1bb5e070cf126714a8b741621f1ae77fc9b19cfec8c1f8d011093c5d8072066e64d0be526a19893d5589c8eab3087e84ca7d570ce5bee66c939da623322320543d62d5953bd0b9a05e7d753bcff1cb87b65e7b809d80ac0962480fb53093ffe1ee0e201ae5580bb5d059db3637239de2b00b75472f60b00bf6e934b70ad08f04ed3797a9860375a4386e9df643a319d48b251535ca5235f4d25a692dd314b5b45aa4986a94ae45c32345ba7e75f78e7c01ff7e698c282a66886b7d81f56601a29748690c4fce18dee7ccf72330b7514badc39a9e397db832558798e804eab40ac335880483496ad7c3844a3e03c2b5ecaf0bebf6417c664e2e82b535183a21c542d5948e8869c83463e30474d4b39fb1bccf35e70ca337fe8221165a0ad5874ee9d247c6f5e9cef51b48727a565e8821198c67165b373569a88ce26cea3f733b00f9b691b1928508a485c243ea2c364bca30f8c00d53518f4e9702c8db2fbf805f8bb50064eaded9cd501be6881bfde0062355c2b80ce1fa778f7b711706732b399b93eb85904456444c6adb7489e01016a9a4bfc5142ed966a787713e083aa73728c0f8b91c11fddb0e7461f15d29a31820a34256e3f27bcd18d2a78c740a2946568aa3432d7383eda1b2d60e6bc6320df7d28ab91833980c7e2f9d2fbb8d8725e55c9d6121d18cd2388501f600bad4726f57377649819ef1800339a6f1952d7b19ee55888d0986171ff2f228572f58b133abf645b88ee58a360bb35eaf7ffe89114a12a450f625c2dbabb9511d2627216cea47b710c28cab6993073e1200a52252bcb2d358a552f2ef6b7afbcbbbfe91cfce2a772e7691dff590e85ed296102b0b3fa3a1734c7f1e570a087db9d46d10fe0676d8ad879433278fb5611154e940c85e87eeb3d6fcc96174d67a77a3b6c6481a87dcd351f9b0e8f05cf42341c3a8d17f855c3c70a0f897e5c4930a5af8369f231a4341c9f4ec66792f17793f144726e220ed82cfddc9c9d9de85527a3a91649ea22a75ca4d3e1e153ace2b3f022e866491c205f897d6a200ba92234c495581c4c425d57d0246b5be2604191d5d52528a4bcf3fbe4de71b0125b828a64ab6051b3b2b24057adc43ea4cb40ea9e3f089691c62696354b0329a89ae093876c2485240d81cf3ea667269998349121875461845a930ca867f39e391254f394fc0da734ecf7089eb79c53d23791e7afd5886aa0a999d0674e27356ac25665ce4ed687868429e9d3bc04522db222f1a4eeec1c00bc7bea347ec7b526a09f4ee347dad6398d06de0a4f8a217d0a2754bc6ffadf538064d39caea948b5028d5d0a097edf79d9beac414326f93cd8ed05bba540bfc46e7ac5717dbfa14d6b172560c350595964681c41eefe167ed92455c9b0b272def6182e8cd53b0149fe2fbf97bb32e5e7cc08413d9935fda6ef231237776db40c82966d707565b96d5861ac9c549069f2fcd02d1ac903fb1daedd8611ef410b2e1adefddf1e43d22883020f0c372be4ef166cb7605bd6ddc76df70d0747d9d7ed61059948d0e866c413e59c3723f8c02f443954acde1c529494d54c9eaddcad53e764f3169cf980ecb677edcaff256d3e24f5a4b6e8ef6491d535919423db170fb2d8a2855dbded3e195a695adff2361edacb95cbb872184def2ee4f5ed228b84d5b4b63eb2ea822f80a7fb599394390e49544f82b8fd135556d679e22e8ea3297d8977a3e450605eb383f58669a77528056bb998812452810cb480a4a639b48bcb0bc3eaac70853c185e48da20efdb04c3cef16439ad9273b0453a0aea939fdbe47458d1966c29c18af45ab6f9a1420a447c445eef7bef1b423c7465fdb18db17f00504b030414000000080000002100701509c0f5070000a7160000080000007468656d652e6a73ad586f6fdbc6197fbf4f71e38056c26842feb32c53a0044b8a18c56c7788b3bd293ae3449e242e14491c8f8e3d418087ca83db1a6bbcb88d33d89e8b658d1d7880e668ab02187bb18fb29722f51dfadcf1af2452b6810a1220de1d7fbfe7fff390859a6baa4cb7cc8221e3624b721d821c467595497754cb7418322b2d5d2b4bcea6c34873066b4ddd9464133749591af4bbdedbfe707bd77bbd23c91a7154aadb1c0cb67a5bdeb7e7fef133347cb9ef9df550701605871534fcebaeffe967c8ef9cf8470768b8778806176770dc7fb98586bbbbdef116f2ff7e0947fca30ef29ff7bc2f5e2992bc4ea823e0e79439a524c98ef6a42cfd6e56992df12b663d21a6536ed5a9e5da4ef96321b76a19169564035789519600506acb81420d6c9378c37b73ea7fbd17edb1cdd4d6a0bf0582455b1a50e86c33b9b1bbe57dd991da9fc83ad807d8258734b1c97455b1a9dec474532ab738de8428423d4916d2c69b1aa961d76065e92725fcf3dbda6da09d005cb56a6c2a68c13fd81e5cec16f3c1b5dbe417353c02eeb8b4865592030c2ecc47ab89cf089a8acd75ece48175f7879f7e85febfb58fbca34befe214f9effae87fdf2190db3fda42837f9ffb2ffe39856fbeb650bb35c2d7205823348fefb40fc18852b43ce0c255a01dee1ef92fb6917f72e8bd39f35f7572995b63fab54764a85a345f061ef87bcf80305f2d557c32205719b5ccfa55c005fff5cbe95ebf253e19040fb16ee685540a3f88aad8807ea7ef7d7308299ccf486e134cc80823231b795461a6e5a2cd8bcf04da54f30498916d84ec819fb9e383e8bb86bb39cda8b3f9cab2cb88369d7778c44d7763b768d8ace786927fd819be3898921ea5053c5fe578146bbaeb284e3346328859678d91b2d73914ce3dde4b0c74bced9dfc23cc49ef8b53ff3ffb315b583663b6057b23c5d44ccc91cff46a6fd0ed8461f4e525e7187c07a978794d0e2371752ec7f08fc2e68136ef7adef3c3abc06159b39ea615085612870a19b94f07ddaffc6fba216ee2d771e0129ab537d01cfc68bd8a0b732579be24ffac242ba55b451905bbfc37bebb50e4f2d42c9341766a49fbe02b490c740efd8ba424070d2ba27e5ffa35258c981aa69a24a3196cdb0699093ab88cee1bbaf96419ababe2fa21a0ca485ac646dd35d1a2c51aba0af748bfe4f7a0d50fc225b4422cbebc62310bad62d341bf7ac4af5749dd22e8371fc27f0756671c42f5dafb203f4864d529b61b9b420b854bbfaaff21e92fe3be7bdbf7ce613e00c7f5bb397a49b3f3a1b36ce8548a6bea49251983830883814204ef6127e8346f4ebde727c87f71ee75ffe51ff510ff0dba7fe1f387d7edfa3b4946c53d7e3448da6d59b59ab665129341a35f2562702ab7d631d5216da38923bc295509f8e413cd0f0d42c190516d3ddef1bfee41118d769ba2a2c44e160597cf1621e66f03a684a32d3f001fdf50841ac1cca5299e20a0a3eda02518c471267b0098ef4ffed115227d80195ea400f5838ac54d8f612c8d8dd33b80ef7449eebb8cddd843d1d8969aa9e29991c04c0c59951affdef6523286657bac50879bf586e5249cc39d73efcdf674f19720516f28fccd03e81154556b5104fe389543ea4d88f554d1e9f32a787a39fc3c26e445390968de50f7f7fd8357599c111c046d83a84faad64636ad1aee26bc173da80b1e84c3e7001c864343b79303efceb2086320c85c036f5a2e4f5bc7addab84eca2d4aea90be1169ddacc6708b2bf7231a23b5bc942c5729cc9b2a759bc9aed7dff54e76a0237051ff760997f1d384ce8ce47162f8e703a83cfe6b78c011730808ce2b8b5e3114905f37c93236f51a7158c12ccad50aa9dcc5caef9d0da72069faba24b720c8189e795a9db13185f227d5283c8b4932d8c3d02831cb1f87c70d6549a8fc48a8198620d7063bbc0a8971591e071307c6a00abcdcc233df04b361d5c1f312b7f64c43d7a06ac222a36e5a1a69e9a3c58fa476510ea14c9ca503d0aef08d004b180a56b91b12a410c035b2ef5fd27972c5a789026b4a13db05161ab020197af6ad1f421b9c208accc773108c0747ca2ccb5c7c3f6547d5a580017b4c09ffde0b4c028ec28603a370b12d3345d78a45f8179a057c9b6362781c072f5dd721781daeb957335c92b8003c9cc9b3321a47c9233cdcfb89f8c6d26647a29856ae178822ad78206247d7807522b432e23097170e3fc655e856d343f1aa68162859ae9c8869ef6cdffbac9732e9cd2183604861fadf3e1b5c9cfaddfff2f127b0365100e0c7958ae91ac67bef4536083368245378659a5434d75ae1e432922eb0ac8842156ba50561ef849bd159a8b2366b94e72682a2090f91197cd03161144de7e6b4c04817561e1f42db5165330aed44fca461ae1b00e3c7a5e1cb1dee63a2308a75431493029369312a28565c170cecb032ad542ad1d9601a9d998d723db653a6d26183108579765299703be5acc85124f64ae00bf8de895ee821ab408ad0e460a632516871ac3ca4583461b97523b3ac1268b65754fabb572604041218ea5e00f920ce8571c313859b355212746ac73a695ca7e0bd24ab2c63d650e075648140e7849894178a77d2fa66378bf030386bee9ec8500a2f28445a3c08059810059e6bc1f734e9c4999d041056ac91622688a0154c84604673a15935503417b02a8dfd1c46d6dd525810922c4dce84191a2afad3596e4380087b4e603db5d26acb4e259e86aa6dd98e2790c70dd2248516bc8b1083485997d775f2d429abf114e540a0d50dab8a8dc70ddd51d6d69eea94542dd7d4d6a80b6f309a646d4de103163c62d2820dbc85ec33f00657cede01e51e0517c53b3ffa1e504b03041400000008000000210064dfc318841a00006fda0000090000007468656d652e637373dd3ddb6ee3c895effb15820701da1dcb2bd9b2dd2dc38d9dcca46707734123de4d1e827ea0244a624c915a9272b763ccfec4beeed7e54b72ea46168ba7aea27c8907d3b0c962d5a9aa53e77e4e4d8b3caf1e87c32fb361196fa2ac4ae6c36d916ca2e2613af866145dbd5bbcbb465fdfe6cb0a9a2cdec5ef9791d2a4dc15cb681ec3eb25fd515ecfa3ec3e2ac9dbf3e56479a9bc5dc7d1222ea683fba878837d77acb49fe5056dffcd9cfea06f6fab22cf56d0e692fea06d3e4649466614bf8ba338569a54f157f2ee9cfe20efc4005da0c95b1564f2ec975d152f74102da26c45e7b41c4da2f3197b5b448b64570ecbcd7430d97e6d3ddb404feab314c0a99f95eb68917fa1ed4683f1f6ebe00cfe2f56b3e8cdd9e8e47c7472313a391d5d1e9ff0b7e47ff5ed84cf629967152cd90210e4e853115771b6888ac5d1c960186db7693c2c1fca2ade9c0cfe9026d9dd2fd1fc96fefd11be3a191cfd12a5ab5d36f821afd6c91cbe39fa967c33b8fd9e3f1afc1ae7e4f1af79950f6ea3ac1cfcf427f2f76dbccae3c17fff08bf97f01456aa48385a550fdb7c5544dbf503858ac2779bfc1db06f7c5e4f7f0be838dc65096c62bd2649b6dd55c302d02dcf5282ee323ab2978ba48c6629dda778125fc57c27c8fe0db729f4b9ce53867cefe98f3cda783a9847e9fc4d83123510c783b783b1400afaf4ccdcf8acd5f8dcdcf8bcd578626e2c76953dbd3037be6835be3437be6c35be3237be6a357e676efcaed5786c81632c005945dbe13689095d32b63f15d39c032615793adc24d97fc6c96a0dc8639c43f3619c3a7f351ed59f6df22ac9b3e12c2a01c4d3f145d94170c047403b19c7db5debcec2f1e0f783f1c5f62b1f08e9110e6b2cc01d9f9e5d1887fe0b6f78351a75daadc741d0bdc78083beda7071d2db1dce08d1591044e872415f0a44dd95e2e319413a0f0209e81902d2b902d244379c11a2491044c0461088262a44c822b1f18c205d84e1390ad285021202111bce08d1a504911d18ec7b2b146c08131474105b3f3524a2a709d2d33cda528ae3bfcc437c99458736e8e4818d00720a2cb7bb10edc84b90d9e262b889befe255954ebe920cb332ebaad8a644148be2c9331562bc02ee218d8fc2226529fd24650e4655e6c8669348b53deff783212e20310c31c448455361333bd54dfa5d98c7f77867d4764a2f003d78c11d24fb37dbc9f79b1db04f4341c9c1242f9db5f175115b15dd96c6113b2eaf323951497d12601e9aaeeaa161fb16f6e3e45abf873fdbcac8addbcda15f1cd225e46bb14fa9ce7695e34bd296236edbc241370389d044941dba07ba76dde60320aef6d3c27888c812cd073f1f97116cdef5645becb1608e45c593abede468b4592ad8655be959a3189af793bcbab2adfa80dc646e83ed4efb65151dd24191c9acf8f706a865f287ad69d758fd4f135287bab048e740cfa5eb4ab72f1a0a00b479f08d8681b053290ecc46bf645e7bd160f3e4cb3bc7a6398d709f2eebf00113e1f636f8cabf1e12dda59342bd5f6db288b534dfb4ff976b7553f2078a469ff1d684e0deec0ca248013f001d147d3b8ec8ccdbb82ada35b40306524f603478c3337b41543afe322b7e0aba4ff1b7196c8dd16a4bdf4036e4354660b74dc46e077569b47a47534073a639a58675e236cb88f69fcd548ca087372daad1f8095b9f724181fda551be19aae40b44f325742c5f093db199a86b5dda16ec1a80bb01af1a0ac1ed2785ae669b2108f74049dbdae971a5f633a1de58c30fbd1e747aeb04c97b00fd7e49fe117a0eb53f2cf759426ab6c98805da29c12758b5079fe9090402212cce19fb80028bf12864220e000c3936bd0ed3a9ca3adf43580371b23f4cf6355dc00f20ecbb0db645460413eb82ec078a37b57c3457191986ee80223b628bea69e2b893c857901ff8045603b3c4217b49f61b464d3b9973f660be75e96600e25c8a359ebfda744807954b0f16fbbb24a964cda25a8475f8359adc37afb5951e571955469cc8535ade824e96276c1a9a56c71a1ec8bb17923dfd393a095f0989975cf6d287733a739abda917de25df5c73efbae2a645e026a37765e012a30086606e7d4283ebb762a0e8982c61d8227781a42ee38cd22dc751f82d51111967144f819911208e1a6566f09206105af01d0ad0717723c46968436998d560598ab61d5e0c336571c296c54cfdf3ce443c1fb24fe346a382818f7bbba709b7bf4028582747d7429504e8f63303b19abf4a3b6950a64e863a3d0dd55cdfa1e699a9498d2f3116c11a08f00ddc298d9f7f084ca89b8e61315f335e9e0f3b19846df0b345d264509668475922ec2a62043a9e5d73d00675a3d9555ccc1fa94b63e07c222908c3266717edb0693461616a632e933aa073b7ed7f72ea5d1cbdd2409b6803d6abe165bc4685ac82ef12ff7dd28cc7c902625686c2de504510441c7ec45acd742a00a81d1cc445c9527e0346c1b1d86928ec71f1107330358668176c9e6b0363cbb38d6b138efbdae7f25f80f534dc1fe102f6e40e706d1d326782898686d6e15b265bf82f39498adcb640c0109c2c518521f5e9319c3c7fae072201c0c15cf684eb66e99e2c241374d47148920c865e027305ea096ac7e0898718220947928eae6aebacf6e2bf84d7aa1d89811fe46c4ded7ae47eb56c92e811f42cbaba11974e82a51e0392d00c9df8574f84cf7654a7eaf500632efe087b71faaa23d19138a1963a4481c8d37cda979043d56f60f6894604f1345b68b816166a14affc2c805ddbf35b350d6d2893278ca13d734228e1a8185e1fc3e2ea0cf28e54f37c96291a22661ddbc98325c15d3750e7d057b7d74dd533e01b69a1006d27445f8e64d069e73421a3b8ba073e67c478dfd922c04ece0a65ce704f99975e832de503e5dffe5d5d5268683b9117d8d47adcec89f5ebda58010755f6dc0c89f96be144a55c4ffb34ba881aee546eeaa3f3a2465a1b15a3f193e6a49975636a77707f43406fb9380e66105cd61bfe13482ae0c5a78b53ea916c7bda3f87c1dcfef40e2331b8c948f08510717b05050938c4a29b3349fdfe167fa9aa30289abe5c20cfd1d173e9da5774188da323cca80cacdf1e0df498cecfe5200be186d182e46bff3e923de6cabc61c8ae95010cf6a769443832e810d7312e8a02cef403f05bc6c769e6d39db5c1ae5c137f7f4ea02688059b5821d316f86e0be39cc2fa91ea6631f58814a7b3ae8bb0d42d6539e52116fc1d540835ee07c4405b8dd61ead0d39bf1f9c5225e9d48560fb04d5f6ebf9e685781bc1d5c79ca4f823d2a44855b193c62387a1c74d03229ea689074b22c344f358638184d6aa74f9295315979f21fc4cd227426842068168091f2de09383eda22d90083771bcd05ab83cea011b49ef0a09d8311b4728d1cb04cbe3a87e2858ba9ea783e9cd7885bfd77ccf7ca6f857a43e29a66f88ddf1be1ba83c8df9b2aaf2212caf75c6ad33e32245dad1ba241b67cdd8cec117b3ca57c3d1a5bda230ff3e5d20e0d09c7763307630efcda78d4f812fc3cf50ec3042bd3ad30c89030023d702208d1db6212280c0558332a9a002839ec800062ee3b069e6b8c41a0c3dc04be14e54c73030263300e00196ec253740d1422088e4e32103ef1b873737ce9737a3c2c73e9f89e56c23ea337fb11b52fa45b12ce515b31ce409f71b2dd48bdaad6249ab7401d7df35d41847ef6c898af60b0c2eb47229b734b99674749a7ce643912d33f8655cd78443c41826a6863897a70cd59f5c7da1be81dd0a6c70c50d8c88e7d59c3e2b139c1a927916da8b714b287b0d3c7128a3e3f1267300f77a6744744dd34d158afdef7489740c1ce2c5fc012b6a21b1084c4031ef6d4e88d59268d3b528f71ae73acf2d58a389ff68e6570b229aa881655f1ff4a1a37b6fc7b49d0e8784207fbfc2894c5d34bece39fe2873f4729c437202783bbec84117af43b49ab4fa32de43c8b5f1c8ffecb3a21fe94a85e2c6513ef6230172a89594a22e2b130c6691df81aebebbe268340f790bfd3d88989484c9b18f57d16f99e3ec4b468dd17cb244dc31ce0a1ce6f29d60ee534045dddf35ceaac82270eb381686bcbe4d44883244e1720f9992646fe9c8e07e301cb4894325150a917d91a8f6d0c021f91fd59c43c057b7c56b41c69a89caf1f03b443601cea1ae912840e3655c1093b3bc5e64868bc9adbc2069ac5d59738cef61456f78a59f288d379c20496fef44c69d7844ee9a1f4fe11f480071de5a17ce86720b8d8195d807797622761e7e08aa558e918a02309c787263fcd04d5284e3239bb08fb5468ea1fd0e2ccbe5f40909ad7ce400ea433c269a354ddd237b430e084579bc067a3c89d849cf3bed88ff40d59140962921f7c4d9384019fe10928bbbc0d776a369616a24e000291a1a800cadb9d40f1aac69ba98aa603c07530babd199d8c97c5316004e107c4164dad38842988f2138c323467be1511424cd8fdcc5c0eb3ea86adf733c6ef35686266866aa227d17ce550fa3d0227fda74082690956b0bf09a3ced8969d41705d1b25d8f9266800890092ec15101bea1a77d7533871c0b2602932a4add389825c53fa56e620c048e36abeeea0bf08663d34dc4a074c136aedfd19d85587a83bb8490ed26bf80ecb42a4f6369de866b8d794fbb5ebf9cd9a69b235e5a51fd3a5bfb6891f66b1dab9b2840d343c55fcb54b189eb3aed3f64d0aa9b708e092dbaf05342a1362e86b214e1b671ab2acb72169c9b59b9d284044d747375ba60acca9a5f27b75412470e24992299c975ae2c78e4573bab5817cca3217aa264ed751f9e6c3db63089e31700e4b4f2d47d86be0e0b6f9e8b25a29eb53828fb849eff82939f921e04755584bf66edf6284a237b3e851cf923a020b83d46813a6f66af6d673b5a63ca40357936b417a1bd4ff75ce1e2a8d3e31ee7211789b9709352414311cfde49e448b3c39aabec88dd52e24e341d86aeaf226bf8582db1a8af5d82617e07b2c509f4ecf96d266f28f4209798a4020ab5af0624d8ccfb9385cf26d5bb469bd7aa9008c7f99b9e79c12174fe5e2352d1112318c21e517026a24f505790b3cb51ea547f91f6fc002aca0542f830a7549c96210fc6167840f317f40155dc2d15145d1c5480d312c1687a049f07a31a249a0fbabb3ac34f0a44e1744273d9dc5a0d4c66090601ce3e8ede008c66ffe0063ca1179e29d4a6812135c1dee58b0936c0030eff58f24f90115846a2e8a4b49343450931e101b7a4d36fcad5ff856ab106590b4d48d39ecb17ca83dced02bc071ff98c4270fb195b1b8b9b2a463c553ef34b1e4053154698e6b93c16cc04a43c233ecfe1b48263e2144193d91d8803ccfd979c4765e3419720cb1bf7e63d26c68e711e5dc6932ded9c4633c9aa32292cb750646cf7e34c8d0a9e9adc90970232046ebb4b967e7bd91866b3e797f0ab9a9fa6f9a6114cabe4a1fb66bcbacd04f1c824071770ec515d5bc4ecacab4ed9c2dea4912cc9629a4d5ac21f11accfcdd4865161157b703f12cd982a86300611a2d81a4371cf488f96b79ae0446cf193490ae2a6210c9af3cbc7948322d49b6ce8841dfd666c94d015add424eb36d2b24ae9fd18c5b62e4864bcd88f4f06642127171e4112c540e47ed04cb510554e659c45d65bc7969747cd27e4fdda5044648048e86a05e82f31c7cfcf496a178038ef02ed721b73d4940d78210bba60a8fee6d5f65e544cb58b709d8be6061cd7286cf471d2a68ffa439955ed0d50753f795d0a802c43fbce33a0ada6bb58c5f6996cbf88d7ebdcc006a17ac89ee76c8c20d2d4eccf37f7f80deb77e80ff89a4085bbeb34a33384c89a94b73a87b7b4216b8f7d21974f228986e1ce5e99725902a4ba730c19ce644d81614ffc83521caa7ba3b8eb7c26451a7b52bc1e2c00fef9c915974c672e1b19e34b6c086556b6bb0bcc46a2bc16be05085c57dbf58b21ef95b14e554906aaf3d74ebddc6a29ac2168e65327a2a7fe1ba8a5ae2d9df71f01ac2b69eb55520acda8409da325e6d688c3f730637345e9f43e8d29d86d0e1f440d5bb38b96b7408e34594dcfec8e987e5b64e4304ab4f60881c05c3221fdd53bff6afe21bbe01adba90f224e422f4adaa8b688aabb646a3637ae21e13e8d61eec14a8b4836c6b1e0e73977e62eed95e8b07e91a84b232311994500949455721c3a5632d69d4118dc3513d0328c84e1af7ad6b087048b40dd93b2b9303edc0eb222087febcc8f99353e3be92f27b22cf6e0bea8b5f4f42175c400fa20ba16bd27195fde3ffffef28748027223c7b82f282090fa12c21baaa5aecc04817a050a373c5e400f200d7dddbe43597d03aef220921b7706977a1539d7603c6f350abfeb74b2883d5eb15b56eb548d8b8f50b5a5f8ddf95b9cf44947271d45aaaef915b5315908b4d94ba8ec009aefd6e0cefacc1fd72786a40cc996ee8158e3517ee9eec1e67111a85c703ee4430b326dcee8981c2c35b8cc561f0088e34feb6aaa2f9da5a24abc76ce39e0a171d38e74971245a964f9702eb5c6e401f7dd8d72d217668319cfbc30ec6446ba851105ad7e899f8e825e1a3768e4c8ca6767efc4cdc50bf82ec5a235a75f06db7f889b4b7aea2466d2271de73fda50b36b02b124cfbac572304414d4eac5252112660afa22875ac68178b226f8a661bb1f902b6cabe976182851ebedaa42c3cf2afb99cbc697f370976c389ff3172cf46eba94cf4f31326a4ac345dcfef6072724c52f3864002628e4d66954ff4d5c876b29ec37d6e65558edaa4c643a0bb81708fba917d4841fb046f1ae374ec8cd620628d4f272116ae3ea35a69a8133386d78d36393d4ee4f6f5201412f7ecb8406088e3568711d69a5abb7b7ee39c0ec432866d5bd88154f3826dbbe55d314007a0d0c17b814e10bf80f0281d7cab754e0b801bafbf66e3b95c0a6ad2f7bbd8ec15bda3f93ccdd915f9cdd7efb0af7f4eb23ba35669455b1a9fb4007c2b6829da29ac15e4130191b10f27167b2f0b8f6b9579f739e389520c483d077e9edaf93dcd8a53cc10f455c7d5226f0753748e018ed1d3653e07de789f94097485855cd0a1dbcd1e79ea9253a1fd6bde98dc00003126e41b5d886dd0197935e58fd14b40b91c66cbc7e2cd3ce620bef099863cca9ee959f86cd7636be2d9d827f16cec9778c6fa3eccccceac333bf399d999dfcc58df8799d9b97566e73e333bf79b19ebfb30339b586736f199d9c46f66acefc3ccece2f55f2cac99d9e5eb4f5d0dbf0efae5f2316e9db14da017b38f5d9b964671d92b7fb997df06abbdecdb78dd16769f38266c6a7b32641b7b4144d3eaf16a127ef0584a53683be3a190b871fa17c8be6ca5c7d495cc37f4aa14fbb76a45f622dad8823af62856a6ad277c9dcffe06593b70e91518d0880ae00cf1bfc0a9926b9576bd79edfa094e3508bf4feea1a44761d415f002d62151de9a0864cd95db2a6835d7ca8be4efb06c707bdca3b00a8241af4926f4ea4d5cab2b0ae0c0ed1ecbbab658632e940caf347b101be39394d46b5c50646968aea2943305a644d1e804392efc64d9ec9a8ba85cc73ac3667748a9193628df35ed21ed74c81a485d35c7b883ed9d8fb56034c701d5543b1dd56da4ce4ce7fdc90ebc330eb1f516de86aee5dab72362c650fad15936e46ed40234cc8da1e79276034492ade32241035f3ee5db76cea1d3313aec551a2f3d6e84ad19563776169152b77eb5d9d578918985a80b377e2f4125e6a91cac34ee93a9a87bcf799ee625ccb9c942dccf09692a37600dbff10dd3698a74fa4574b9f82d14a7b92031b68dd7595dc6d770a56009236d730883d1dc4ce8bf6f873701a34031b5d8f9c4779fe0e17ee858cb3c87f5b247aad9422e3032d47f104633ad2d99cc90a937186b6393952fda85127864e32623f8e79bf1641c9f9f9d2f7e9b7e01c48bb1929cac87563c05abc903f1ba72e958b96ccef131a6f739555d0e8da97d093350ee456005da5f0460f8fd64ad0c92a70033a00adfcb478abdefcfe0785237832d01aa790365a4e9c5b06aa7cc94e15038d0564e8df6440271f81bb8a56334ba876aef94fb2ca34d923ec82b0d0f09497e5ec1d28f3cba2ca55aad299b61d79451a94553f707115529dd778d8962500e6164b52c6b274b8f04f5f9847484c8b5818ba6c62fe6abdc6921b94c878a659d95190cd98540d6b009040b9bce3ea217b6bd1b8daed3b80260e86293f53f1d4165b1be57061efd1add8bf25d7875c75e47ea3efd99040f1b4bcde8535448f27ff78a62e51663ed4c143327c0f22360015f0c904d943b1bac5fd3180524e17bef5bd91c11b139a9d630c2b0c8590c6bb1488feb2f308de10c1263eea67771bc85db4ed35a0d671b1b650f941ffa2e6fc3c0f885e52c45d2ed0c62c1b2fb0cdb2d43576f7e34031a070b09a718ea2b748d07fafb9e299104b1585021a883a2287bd68a13dd189e7ecef0ae9445353b1dc593cafaa1ae16db04ef2f9551d59497684683e81efe82a933da782eef0ef9bd53e3c7c9deb3d7ee308514b9c214bdeaa32fbaaed4b466cc9508296ee51791dde197fa780912ced70cb86e2fc0011a8b7a3f627f620b3a5ccd74f5560535e7a8b172781a74a42ba7d5344e27503554b75d562538ea59174ee941a701ce5ba67168ad349367bda8d426f0c15cbbbbb427cf249b47eec56f34486b7b482f4f17b0c38d5f7b7fb9aad5ad87db3b3cd3ce0a0f93d4dab7fe849ad51cf2ce7a403c36457f7517e383a8c8b637aafd0aeec386502ce26db5be393a3f42d8059793796e3415904c2bf84e4a1f6b911a9908fa68fafb4e6ad2c3a4c6e00cb7cf6a2f317d5e40f1ec7ad77d4f072b442282bb2d62b60a4f10019786156c86b674cabdb9cd9786e3e1ad06840a43c2b52b78bbfd72010db7baec108d2b339d195ff420505a1dd5ac2929d94cb1abbf6b2538b781ba8f5d9de8194e019b9d2be3a4adbf63380b4a42efca2fedff3606e7897bc1601f881db80a3f3397073c33b86f5a8f19163386a3e35a8ef4f70cddf74c0cd0e0c07f108b7ef4063c059c26bcbf047fd8f1236ade6722aeb252499611bdbcc57bba6b255ea3960799783c9597ac2fa7d6617c502fc16574400f4f17ed2e891b16453bd70435288e44d2c06a1b1849104be6727d5f6db05404679c0aa3c6c0a5367fb174a42c0f2151b0212c7c02eeaa56afd4c2c33bf02d083d8520f71b4fe1b9fe46373ca45977e7b332b9204472e924b47e157e2c9cae56d7d44d72b8e1dd61502f5ad2bed42ff4eecb90eb76952bb4fb9e184a6c03efafde0f097a1d10bf17add7397ab193be26f29c17274b4eaa5a95c1ab9dd56ff1287bfc583feffd9cf4864e0cac9fe2873f53ecd1121b6c37ec5fb1124a6dbb94717c852113aaeb521bb03e6357503ad241e8d08d7717830f82ad16bd38896382ee18e9ba7972f9ebf052966e09fa3c914f38b97d69aa5dda0c8d8ed18984fd8647f0507855683c8c7f552ecc6f8c4070f713a2415987f1044ae4a02519f9d7cf3b9c3dcbc745f4db6ffff64f504b0102140014000000080000002100e9a7bfd56f0500008e1800000d00000000000000000000000000000000006d616e69666573742e6a736f6e504b0102140014000000080000002100701509c0f5070000a716000008000000000000000000000000009a0500007468656d652e6a73504b010214001400000008000000210064dfc318841a00006fda00000900000000000000000000000000b50d00007468656d652e637373504b05060000000003000300a8000000602800000000', 10526, '28d5ed7154d09f8647491cbc520d09b4c27455a22bf4883c35415125961cda87', NULL, '2026-12-25 06:33:24.946883+00', NULL);
INSERT INTO public.theme_packages VALUES ('sample', '1.0.0', '샘플', NULL, '^1.0.0', '{"id":"sample","name":"샘플","version":"1.0.0","sdk":"^1.0.0","tokens":{"items":{"color.primary":{"type":"color","label":"주색","default":"#e11d48"}}},"components":{"Card":{"variants":[{"id":"plain","label":"보통"},{"id":"loud","label":"큼"}],"defaultVariant":"plain"}}}', '\x504b03041400000008000000210039edf1f9e7000000e30100000d0000006d616e69666573742e6a736f6e7590bbaa02311086fb7d8a25a73d2c2e9ce260eb3bd888c2684608e646761544b61041102c2dec7d04b5f38d74df41277b4b6393cbff4ffef9269b288e99e0ac1fb30c9495c87e49d1a090b4d7ee5c9e8e95b6429709a3494e935ed2abd48c2f489904526e16a8b38f4ae1149fa3eaae1f6166a471897542815b0706bd5d5bdfd897f8b8da903045e9912e8fd7ee105a1ce7b09439993f98a6fcef9fd566e1775a0b4f3633ca1a8d3a0fe806e068fc166e054e4055316a7b7484ed77590942071821e3f37a2bf7f786a2eefe35499a25ff12546e1f414a7d1a37b5cde4c30ab9a3eac68e8ae80d504b03041400000008000000210085c9bccba801000096020000080000007468656d652e6a736d92b16edb301086f73e85715d28801162b4434123cdd0b91dd2a04b900a3475b6afa14881a49c06848622408102ddda2143b63c42922140de28f63b84922d4f9e883b1ebffbef3fb2596354206b1871cc22341e473e38520126ca1a1f46f208f3126764f0b33434431f58a452809755ad11b891150a585ddfacffff05be44e7134dc0383fcc0f81fbf242c0f76d10ec051a2f2205acd201ca6aebf2da5125dd158818aeea84eab3c0b59ca24ee0bbe7d5f51fe049826c7410f016c7e3f2fd0768db962b5bd5d6a00989f649ba52c4a57424bbf8ac17596b4966c77ab97f58ff7e8496f777da36e5ee6afdeb19daf3a1cbb70d65789f5a65dc241f9684978cc5dad9da0bcdd58274e9d008d766471f29ffe17f7a86f989b58147e9054817487526292dbdffd23bb5f1ed4025b9293f10cefad70c16ef80c75df66bda8499339d070a1a8f8f01b2a4645b5a77957bb907c686aee980d96e67b47a7a78f9770b09e1cedb2ce37eb7dad30556c862b5ddb090bc1b7570d5a4f927736da7529f2ec8e74571490ea7b63165e11a13a8c2a2c81dcec90774cc27916c7f4d127eb209f8fe82f45fb2c99b57504b0304140000000800000021005128ba475d00000061000000090000007468656d652e63737305403b0e83300cdd7b0a46181c54752a1d7b0846e4c41142041c3df315e2eec8194f39450a0cb9bc42229a773e0ad33448b1314aa2dd53d0a4a08c61629cd5cf73187be83a4bb32295ae66b3b8582dbad07fefcef6235f675b5fddaf07504b0304140000000800000021003e96a31b6400000070000000170000006173736574732f646f742d43775f79573364392e7376671d8c3b0ec3201005fb9c62f5d27bc17111452c97c10490c84718659ddbfb53cd14a371cb2fd1faaaef45907bff3e985575d0dbf0698947630cef0548cbdcb36002e55852ee877a174a0b355258052328fc4f3481053d4bad826bb4769eee60ef8e8fbf6c504b010214001400000008000000210039edf1f9e7000000e30100000d00000000000000000000000000000000006d616e69666573742e6a736f6e504b010214001400000008000000210085c9bccba8010000960200000800000000000000000000000000120100007468656d652e6a73504b01021400140000000800000021005128ba475d000000610000000900000000000000000000000000e00200007468656d652e637373504b01021400140000000800000021003e96a31b64000000700000001700000000000000000000000000640300006173736574732f646f742d43775f79573364392e737667504b05060000000004000400ed000000fd0300000000', 1280, '0356cdb87988a43acead0a1ec5909c5adb05be0758e5dc22c9c2dda94704fe45', '906424e0-b189-4cd0-917c-4d230c339bfd', '2026-12-25 06:33:25.544592+00', NULL);
INSERT INTO public.users VALUES ('906424e0-b189-4cd0-917c-4d230c339bfd', 'me@example.com', '관리자', 'scrypt$1024$8$1$kp9fXFsA2n-wkvCWsmWy_g$vSPRPCX1Mu8W7wEsPW-MnW4Oc5riJPt67eXkWLskC_8', '2026-12-25 06:33:23.974396+00', true, NULL, NULL, '2026-12-25 06:33:25.126407+00');
INSERT INTO public.users VALUES ('2c2b6153-170a-4c36-b2f3-6a93ba242654', 'mate-my2m6ohe1rzp@example.com', '동료', 'scrypt$32768$8$1$QzQeDkEVvI7v2598p2B_3g$lgoG6SvxIH7crd0bIIwigxb2nfOi3RE66-fo8Brm5mQ', '2026-12-25 06:33:25.17451+00', false, '2026-12-25 06:33:25.815888+00', '2027c76d-80dd-453d-bcca-e806feea2807', '2026-12-25 06:33:25.235022+00');
INSERT INTO public.users VALUES ('26629628-54bf-49c1-9f44-18a0faaa7389', 'mate-my2m6p251rzq@example.com', '동료', 'scrypt$32768$8$1$B6OC0rbMN49lwClTre90FQ$2HwqNXDeygA5D_1eRrVe-gqYxYF0uGmDlOqC4dmwV58', '2026-12-25 06:33:25.916843+00', false, '2026-12-25 06:33:26.36813+00', '68c59e32-4a9c-401e-b20a-9eb981226ae1', '2026-12-25 06:33:25.970221+00');
ALTER TABLE ONLY public.admin_audit
    ADD CONSTRAINT admin_audit_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.api_tokens
    ADD CONSTRAINT api_tokens_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.api_tokens
    ADD CONSTRAINT api_tokens_token_hash_key UNIQUE (token_hash);
ALTER TABLE ONLY public.asset_blobs
    ADD CONSTRAINT asset_blobs_pkey PRIMARY KEY (sha256);
ALTER TABLE ONLY public.code_groups
    ADD CONSTRAINT code_groups_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.code_groups
    ADD CONSTRAINT code_groups_project_key_unique UNIQUE (project_id, key);
ALTER TABLE ONLY public.code_items
    ADD CONSTRAINT code_items_group_value_unique UNIQUE (group_id, value);
ALTER TABLE ONLY public.code_items
    ADD CONSTRAINT code_items_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.comment_tombstones
    ADD CONSTRAINT comment_tombstones_pkey PRIMARY KEY (comment_id);
ALTER TABLE ONLY public.comments
    ADD CONSTRAINT comments_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_token_hash_key UNIQUE (token_hash);
ALTER TABLE ONLY public.kysely_migration_lock
    ADD CONSTRAINT kysely_migration_lock_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.kysely_migration
    ADD CONSTRAINT kysely_migration_pkey PRIMARY KEY (name);
ALTER TABLE ONLY public.menu_nodes
    ADD CONSTRAINT menu_nodes_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.modules
    ADD CONSTRAINT modules_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.page_seq_floors
    ADD CONSTRAINT page_seq_floors_pkey PRIMARY KEY (page_id);
ALTER TABLE ONLY public.pages
    ADD CONSTRAINT pages_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.password_resets
    ADD CONSTRAINT password_resets_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.password_resets
    ADD CONSTRAINT password_resets_token_hash_key UNIQUE (token_hash);
ALTER TABLE ONLY public.personal_assets
    ADD CONSTRAINT personal_assets_pkey PRIMARY KEY (owner_id, sha256);
ALTER TABLE ONLY public.personal_modules
    ADD CONSTRAINT personal_modules_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.project_assets
    ADD CONSTRAINT project_assets_pkey PRIMARY KEY (project_id, sha256);
ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_pk PRIMARY KEY (project_id, user_id);
ALTER TABLE ONLY public.project_menu_revs
    ADD CONSTRAINT project_menu_revs_pkey PRIMARY KEY (project_id);
ALTER TABLE ONLY public.project_view_prefs
    ADD CONSTRAINT project_view_prefs_pkey PRIMARY KEY (user_id, project_id);
ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_slug_key UNIQUE (slug);
ALTER TABLE ONLY public.revisions
    ADD CONSTRAINT revisions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.snapshots
    ADD CONSTRAINT snapshots_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.theme_packages
    ADD CONSTRAINT theme_packages_pkey PRIMARY KEY (theme_id, version);
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);
CREATE INDEX admin_audit_at_idx ON public.admin_audit USING btree (at DESC, id DESC);
CREATE INDEX api_tokens_project_user_created_idx ON public.api_tokens USING btree (project_id, user_id, created_at);
CREATE INDEX api_tokens_user_created_idx ON public.api_tokens USING btree (user_id, created_at);
CREATE UNIQUE INDEX comment_tombstones_page_author_key_idx ON public.comment_tombstones USING btree (page_id, author_id, idempotency_key);
CREATE INDEX comment_tombstones_project_idx ON public.comment_tombstones USING btree (project_id);
CREATE UNIQUE INDEX comments_page_author_idempotency_key_idx ON public.comments USING btree (page_id, author_id, idempotency_key);
CREATE INDEX comments_page_node_idx ON public.comments USING btree (page_id, node_id);
CREATE INDEX invites_created_by_idx ON public.invites USING btree (created_by);
CREATE INDEX menu_nodes_project_parent_sort_idx ON public.menu_nodes USING btree (project_id, parent_id, sort_order);
CREATE INDEX modules_project_created_idx ON public.modules USING btree (project_id, created_at);
CREATE INDEX page_seq_floors_project_idx ON public.page_seq_floors USING btree (project_id);
CREATE INDEX pages_project_menu_sort_idx ON public.pages USING btree (project_id, menu_node_id, sort_order);
CREATE INDEX password_resets_created_by_idx ON public.password_resets USING btree (created_by);
CREATE INDEX password_resets_user_idx ON public.password_resets USING btree (user_id);
CREATE INDEX personal_assets_sha256_idx ON public.personal_assets USING btree (sha256);
CREATE INDEX personal_modules_owner_created_idx ON public.personal_modules USING btree (owner_id, created_at);
CREATE INDEX project_assets_sha256_idx ON public.project_assets USING btree (sha256);
CREATE INDEX project_members_user_id_idx ON public.project_members USING btree (user_id);
CREATE INDEX project_view_prefs_project_idx ON public.project_view_prefs USING btree (project_id);
CREATE INDEX revisions_page_actor_seq_idx ON public.revisions USING btree (page_id, actor_id, seq DESC);
CREATE UNIQUE INDEX revisions_page_seq_idx ON public.revisions USING btree (page_id, seq);
CREATE INDEX sessions_expires_at_idx ON public.sessions USING btree (expires_at);
CREATE INDEX sessions_user_id_idx ON public.sessions USING btree (user_id);
CREATE UNIQUE INDEX snapshots_project_tag_key ON public.snapshots USING btree (project_id, tag);
CREATE INDEX users_invite_id_idx ON public.users USING btree (invite_id);
CREATE TRIGGER personal_assets_release AFTER DELETE ON public.personal_assets FOR EACH ROW EXECUTE FUNCTION public.wb_release_asset_blob();
CREATE TRIGGER project_assets_release AFTER DELETE ON public.project_assets FOR EACH ROW EXECUTE FUNCTION public.wb_release_asset_blob();
ALTER TABLE ONLY public.admin_audit
    ADD CONSTRAINT admin_audit_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);
ALTER TABLE ONLY public.api_tokens
    ADD CONSTRAINT api_tokens_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.api_tokens
    ADD CONSTRAINT api_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.code_groups
    ADD CONSTRAINT code_groups_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.code_items
    ADD CONSTRAINT code_items_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.code_groups(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.comment_tombstones
    ADD CONSTRAINT comment_tombstones_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.comment_tombstones
    ADD CONSTRAINT comment_tombstones_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.comments
    ADD CONSTRAINT comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.comments
    ADD CONSTRAINT comments_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.pages(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);
ALTER TABLE ONLY public.menu_nodes
    ADD CONSTRAINT menu_nodes_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.menu_nodes(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.menu_nodes
    ADD CONSTRAINT menu_nodes_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.modules
    ADD CONSTRAINT modules_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.modules
    ADD CONSTRAINT modules_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.page_seq_floors
    ADD CONSTRAINT page_seq_floors_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.pages
    ADD CONSTRAINT pages_menu_node_id_fkey FOREIGN KEY (menu_node_id) REFERENCES public.menu_nodes(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.pages
    ADD CONSTRAINT pages_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.password_resets
    ADD CONSTRAINT password_resets_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);
ALTER TABLE ONLY public.password_resets
    ADD CONSTRAINT password_resets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.personal_assets
    ADD CONSTRAINT personal_assets_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.personal_assets
    ADD CONSTRAINT personal_assets_sha256_fkey FOREIGN KEY (sha256) REFERENCES public.asset_blobs(sha256) ON DELETE RESTRICT;
ALTER TABLE ONLY public.personal_modules
    ADD CONSTRAINT personal_modules_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.project_assets
    ADD CONSTRAINT project_assets_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.project_assets
    ADD CONSTRAINT project_assets_sha256_fkey FOREIGN KEY (sha256) REFERENCES public.asset_blobs(sha256) ON DELETE RESTRICT;
ALTER TABLE ONLY public.project_assets
    ADD CONSTRAINT project_assets_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.project_view_prefs
    ADD CONSTRAINT project_view_prefs_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.project_view_prefs
    ADD CONSTRAINT project_view_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_theme_fk FOREIGN KEY (theme_id, theme_version) REFERENCES public.theme_packages(theme_id, version) ON DELETE RESTRICT;
ALTER TABLE ONLY public.revisions
    ADD CONSTRAINT revisions_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.pages(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.snapshots
    ADD CONSTRAINT snapshots_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.snapshots
    ADD CONSTRAINT snapshots_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.theme_packages
    ADD CONSTRAINT theme_packages_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_invite_id_fkey FOREIGN KEY (invite_id) REFERENCES public.invites(id) ON DELETE SET NULL;
