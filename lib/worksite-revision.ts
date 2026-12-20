// This expression is evaluated against the current app_members row, both on
// authorization and inside each guarded password UPDATE. A new or untouched
// member starts at the current revision. Any non-password revision breaks
// continuity. Never grant access based on a less-than revision comparison.
export const WORKSITE_APPROVAL_SQL = `CASE
  WHEN worksite_revision IS NULL AND worksite_member_revision IS NULL THEN revision
  WHEN typeof(worksite_revision)='integer' AND typeof(worksite_member_revision)='integer'
    AND worksite_revision >= 0 AND worksite_revision < worksite_member_revision
    AND worksite_member_revision <= revision
  THEN CASE WHEN worksite_member_revision = revision THEN worksite_revision ELSE revision END
  ELSE NULL END`;

// SQLite uses the pre-update values for every assignment. Change the login
// revision as before, retaining only the approval version, never the grants.
export const PASSWORD_REVISION_SQL = `
  worksite_revision = CASE WHEN role='maintenance_lead' THEN ${WORKSITE_APPROVAL_SQL} END,
  worksite_member_revision = CASE WHEN role='maintenance_lead' THEN revision+1 END,
  revision = revision+1`;
