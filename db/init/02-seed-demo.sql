-- Demo login + minimum reference data for local development.
--
--     email:    demo@howlx.local
--     password: demo1234
--
-- Why a seeded account rather than bypassing auth: every gated page calls
-- auth() and then getUserRoleFromDb() (web/src/app/api/roles/utils.ts), which
-- resolves the role by looking up `consultant` by user_id and then checking the
-- `administration` / `supervision` join tables. A session with no matching
-- consultant row returns a null role, so skipping login would leave the app
-- just as unusable. This seeds the whole chain instead.
--
-- Idempotent: safe to re-run by hand with
--     docker compose exec -T db psql -U howlx -d howlx < db/init/02-seed-demo.sql

BEGIN;

-- 1. next-auth user. The hash is bcrypt(demo1234, 10), verified against the
--    same bcryptjs the credentials provider uses.
INSERT INTO "User" ("id", "name", "email", "hashedPassword")
VALUES (
    'demo-user-00000000000000000',
    'Demo Admin',
    'demo@howlx.local',
    '$2b$10$TxnG8gAlrSovL3/hZSLvbO6q.ulgCjLFl2eelZGkSSFgIzIKp9uTK'
)
ON CONFLICT ("id") DO UPDATE
    SET "hashedPassword" = EXCLUDED."hashedPassword",
        "email"          = EXCLUDED."email";

-- 2. The consultant row getUserRoleFromDb() looks up by user_id. Without this
--    the role is null and every gated page bounces.
INSERT INTO "consultant" ("firstname", "lastname", "email", "rating", "user_id")
VALUES ('Demo', 'Admin', 'demo@howlx.local', 5.0, 'demo-user-00000000000000000')
ON CONFLICT ("email") DO UPDATE
    SET "user_id" = EXCLUDED."user_id";

-- 3. Make that consultant an administrator. The role check is
--    `SELECT 1 FROM administration WHERE administrator_id = $1`, so a
--    self-referential row is enough — mirroring how the supervisor branch in
--    roleManagement/access/route.ts writes VALUES ($1, $1).
INSERT INTO "administration" ("administrator_id", "administrated_id")
SELECT c.id, c.id FROM "consultant" c WHERE c.email = 'demo@howlx.local'
ON CONFLICT ("administrator_id", "administrated_id") DO NOTHING;

-- 4. A few companies and clients so the call-assignment dropdowns aren't empty.
--    Keyed on the name: "company" has no unique constraint for ON CONFLICT to
--    use, so a bare ON CONFLICT DO NOTHING added all six again on every replay.
INSERT INTO "company" ("name", "client_since", "satisfaction")
SELECT v.name, v.client_since, v.satisfaction
FROM (VALUES
    ('AlphaTech',      DATE '2018-06-29', 8),
    ('BetaSoft',       DATE '2017-09-24', 7),
    ('DeltaCorp',      DATE '2023-07-18', 9),
    ('GammaWorks',     DATE '2022-01-09', 7),
    ('Innovate Inc.',  DATE '2019-08-21', 8),
    ('Solutions Ltd.', DATE '2021-03-14', 8)
) AS v(name, client_since, satisfaction)
WHERE NOT EXISTS (SELECT 1 FROM "company" c WHERE c.name = v.name);

INSERT INTO "client" ("firstname", "lastname", "email", "company_id")
SELECT v.firstname, v.lastname, v.email, co.id
FROM (VALUES
    ('Eric',   'Adams',     'eric.adams@solutions.example',   'Solutions Ltd.'),
    ('Max',    'Verstappen','max.v@deltacorp.example',        'DeltaCorp'),
    ('Lewis',  'Hamilton',  'lewis.h@gammaworks.example',     'GammaWorks'),
    ('Miguel', 'Cuesta',    'miguel.cuesta@alphatech.example','AlphaTech'),
    ('Dana',   'Dominguez', 'dana.d@betasoft.example',        'BetaSoft'),
    ('Oscar',  'Piastri',   'oscar.p@innovate.example',       'Innovate Inc.')
) AS v(firstname, lastname, email, company_name)
JOIN "company" co ON co.name = v.company_name
WHERE NOT EXISTS (SELECT 1 FROM "client" c WHERE c.email = v.email);

COMMIT;

\echo ''
\echo '  Demo login seeded:  demo@howlx.local / demo1234  (administrator)'
\echo ''
