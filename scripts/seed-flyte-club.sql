-- Create Flyte club
INSERT INTO clubs (id, slug, name, description, contact_name, contact_email, status, approved_at, created_at)
VALUES (
  gen_random_uuid(),
  'flyte',
  'Flyte Members-Only',
  'Competitive pickleball ladder for Flyte members.',
  'Sophie Stevens',
  'sophie@sophieathletics.com',
  'approved',
  now(),
  now()
)
ON CONFLICT (slug) DO NOTHING;

-- Link all unassigned ladders to Flyte
UPDATE ladders
SET club_id = (SELECT id FROM clubs WHERE slug = 'flyte')
WHERE club_id IS NULL;

-- Add Sophie as club admin (if her player account exists)
INSERT INTO club_members (id, club_id, player_id, role, joined_at)
SELECT gen_random_uuid(), c.id, p.id, 'admin', now()
FROM clubs c, players p
WHERE c.slug = 'flyte'
  AND p.email = 'sophie@sophieathletics.com'
ON CONFLICT DO NOTHING;
