# ---------------------------------------------------------------------------
# 1. Workgroup
# ---------------------------------------------------------------------------
resource "aws_athena_workgroup" "eventpass" {
  name = "eventpass-wg"

  configuration {
    enforce_workgroup_configuration    = true
    publish_cloudwatch_metrics_enabled = true

    bytes_scanned_cutoff_per_query = 104857600

    result_configuration {
      output_location = "s3://${aws_s3_bucket.eventpass_pipeline_bucket.id}/athena-results/"
    }
  }

  force_destroy = true
}

# ===========================================================================
# 2. Views
# ===========================================================================

# View 1: enriched visits
resource "aws_athena_named_query" "v_visits_enriched" {
  name      = "v_visits_enriched"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_visits_enriched AS
    SELECT v.visit_id, v.visited_at, e.name AS event_name, b.name AS booth_name,
           p.company, p.job_role, p.pass_type, p.status AS pass_status
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_visits v
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events  e ON v.event_id = e.event_id
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_booths  b ON v.booth_id = b.booth_id
    JOIN ${aws_glue_catalog_database.eventpass.name}.fact_passes p ON v.pass_id  = p.pass_id;
  SQL
}

# View 2: survey ratings only
resource "aws_athena_named_query" "v_survey_ratings" {
  name      = "v_survey_ratings"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_survey_ratings AS
    SELECT a.response_id, e.name AS event_name,
           CAST(a.value AS double) AS rating, a.submitted_at
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers a
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_questions q ON a.question_id = q.question_id
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events    e ON a.event_id    = e.event_id
    WHERE q.type = 'rating';
  SQL
}

# View 3: all survey answers, kept as text
resource "aws_athena_named_query" "v_survey_answers" {
  name      = "v_survey_answers"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_survey_answers AS
    SELECT a.response_id, e.name AS event_name,
           q.question_id, q.label AS question, q.type AS question_type,
           a.value AS answer, a.submitted_at
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers a
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_questions q ON a.question_id = q.question_id
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events    e ON a.event_id    = e.event_id;
  SQL
}

# View 4: base lead record (enriched pass + lead temperature)
resource "aws_athena_named_query" "v_lead_profile" {
  name      = "v_lead_profile"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_lead_profile AS
    WITH ans AS (
      SELECT a.guest_id, a.event_id,
        MAX(CASE WHEN lower(q.label) LIKE '%partner%' THEN a.value END) AS partner_interest,
        MAX(CASE WHEN lower(q.label) LIKE '%timeline%' OR lower(q.label) LIKE '%month%'
                  OR lower(q.label) LIKE '%migrat%' OR lower(q.label) LIKE '%how soon%' THEN a.value END) AS cloud_timeline,
        MAX(CASE WHEN q.type = 'rating' THEN CAST(a.value AS double) END) AS satisfaction
      FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers a
      JOIN ${aws_glue_catalog_database.eventpass.name}.dim_questions q ON a.question_id = q.question_id
      GROUP BY a.guest_id, a.event_id)
    SELECT p.pass_id, p.guest_id, p.event_id, e.name AS event_name,
           p.company, p.job_role, p.pass_type, p.status AS pass_status, p.reward_claimed,
           ans.cloud_timeline, ans.partner_interest, ans.satisfaction,
           CASE
             WHEN ans.cloud_timeline = '1-3 months' THEN 'Hot'
             WHEN ans.cloud_timeline = '3-6 months' THEN 'Warm'
             WHEN ans.cloud_timeline = '7-12 months' THEN 'Cool'
             WHEN ans.cloud_timeline = 'Already using Cloud Services' THEN 'Existing'
             WHEN ans.cloud_timeline = 'Not Planning' THEN 'Cold'
             ELSE 'Unknown' END AS lead_temp,
           CASE
             WHEN ans.cloud_timeline = '1-3 months' THEN 1
             WHEN ans.cloud_timeline = '3-6 months' THEN 2
             WHEN ans.cloud_timeline = '7-12 months' THEN 3
             WHEN ans.cloud_timeline = 'Already using Cloud Services' THEN 4
             WHEN ans.cloud_timeline = 'Not Planning' THEN 5
             ELSE 6 END AS lead_temp_order
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_passes p
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events e ON p.event_id = e.event_id
    LEFT JOIN ans ON ans.guest_id = p.guest_id AND ans.event_id = p.event_id;
  SQL
}

# View 5: master lead table (depends on v_lead_profile)
resource "aws_athena_named_query" "v_leads" {
  name      = "v_leads"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_leads AS
    WITH booths AS (
      SELECT v.pass_id, count(DISTINCT v.booth_id) AS booths_visited_n,
             array_join(array_agg(DISTINCT b.name), ', ') AS booths_visited
      FROM ${aws_glue_catalog_database.eventpass.name}.fact_visits v
      JOIN ${aws_glue_catalog_database.eventpass.name}.dim_booths b ON v.booth_id = b.booth_id
      GROUP BY v.pass_id)
    SELECT lp.company, lp.job_role, lp.pass_type, lp.event_name,
           lp.lead_temp, lp.lead_temp_order, lp.cloud_timeline, lp.partner_interest,
           lp.satisfaction, lp.reward_claimed,
           coalesce(b.booths_visited_n, 0) AS booths_visited_n, b.booths_visited,
           lp.pass_id, lp.guest_id, lp.event_id
    FROM ${aws_glue_catalog_database.eventpass.name}.v_lead_profile lp
    LEFT JOIN booths b ON b.pass_id = lp.pass_id;
  SQL
}

# View 6: event funnel, wide (depends on v_lead_profile)
resource "aws_athena_named_query" "v_event_funnel" {
  name      = "v_event_funnel"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_event_funnel AS
    WITH reg AS (SELECT event_id, count(*) registered FROM ${aws_glue_catalog_database.eventpass.name}.fact_passes GROUP BY event_id),
         chk AS (SELECT event_id, count(*) checked_in FROM ${aws_glue_catalog_database.eventpass.name}.fact_passes WHERE status='used' GROUP BY event_id),
         eng AS (SELECT event_id, count(DISTINCT pass_id) engaged FROM ${aws_glue_catalog_database.eventpass.name}.fact_visits GROUP BY event_id),
         srv AS (SELECT event_id, count(DISTINCT guest_id) surveyed FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers GROUP BY event_id),
         hot AS (SELECT event_id, count(DISTINCT guest_id) hot FROM ${aws_glue_catalog_database.eventpass.name}.v_lead_profile WHERE lead_temp='Hot' GROUP BY event_id)
    SELECT e.event_id, e.name AS event_name, r.registered,
           coalesce(c.checked_in,0) checked_in, coalesce(g.engaged,0) engaged,
           coalesce(s.surveyed,0) surveyed, coalesce(h.hot,0) hot_leads
    FROM reg r
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events e ON e.event_id=r.event_id
    LEFT JOIN chk c ON c.event_id=r.event_id
    LEFT JOIN eng g ON g.event_id=r.event_id
    LEFT JOIN srv s ON s.event_id=r.event_id
    LEFT JOIN hot h ON h.event_id=r.event_id;
  SQL
}

# View 7: event funnel, tidy for QuickSight (depends on v_event_funnel; Athena engine v3)
resource "aws_athena_named_query" "v_funnel_long" {
  name      = "v_funnel_long"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_funnel_long AS
    SELECT f.event_id, f.event_name, s.stage, s.ord,
           CASE s.ord
             WHEN 1 THEN f.registered
             WHEN 2 THEN f.checked_in
             WHEN 3 THEN f.engaged
             WHEN 4 THEN f.surveyed
             WHEN 5 THEN f.hot_leads
           END AS cnt
    FROM ${aws_glue_catalog_database.eventpass.name}.v_event_funnel f
    CROSS JOIN (VALUES
      ('1 Registered',      1),
      ('2 Checked in',      2),
      ('3 Engaged (booth)', 3),
      ('4 Surveyed',        4),
      ('5 Hot (<=3mo)',     5)
    ) AS s(stage, ord);
  SQL
}

# View 8: engagement and check-in rate by event
resource "aws_athena_named_query" "v_engagement_by_event" {
  name      = "v_engagement_by_event"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_engagement_by_event AS
    WITH v AS (SELECT event_id, count(*) visits, count(DISTINCT pass_id) unique_visitors
               FROM ${aws_glue_catalog_database.eventpass.name}.fact_visits GROUP BY event_id),
         p AS (SELECT event_id, count(*) registered,
                      count(CASE WHEN status='used' THEN 1 END) checked_in
               FROM ${aws_glue_catalog_database.eventpass.name}.fact_passes GROUP BY event_id)
    SELECT e.name AS event_name, e.event_id, p.registered, p.checked_in,
           round(100.0*p.checked_in/nullif(p.registered,0),1) AS checkin_rate_pct,
           coalesce(v.visits,0) AS visits, coalesce(v.unique_visitors,0) AS unique_visitors,
           round(1.0*coalesce(v.visits,0)/nullif(p.checked_in,0),2) AS visits_per_checked_in,
           round(100.0*coalesce(v.unique_visitors,0)/nullif(p.checked_in,0),1) AS pct_engaged_of_checked_in
    FROM p
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events e ON e.event_id=p.event_id
    LEFT JOIN v ON v.event_id=p.event_id;
  SQL
}

# View 9: booth to hot-lead attribution (depends on v_lead_profile)
resource "aws_athena_named_query" "v_booth_attribution" {
  name      = "v_booth_attribution"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_booth_attribution AS
    SELECT b.name AS booth, e.name AS event,
           count(DISTINCT v.pass_id) AS visitors,
           count(DISTINCT CASE WHEN lp.lead_temp='Hot' THEN v.pass_id END) AS hot_visitors,
           round(100.0*count(DISTINCT CASE WHEN lp.lead_temp='Hot' THEN v.pass_id END)
                 /nullif(count(DISTINCT v.pass_id),0),1) AS hot_rate_pct
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_visits v
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_booths b ON v.booth_id=b.booth_id
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events e ON v.event_id=e.event_id
    LEFT JOIN ${aws_glue_catalog_database.eventpass.name}.v_lead_profile lp ON lp.pass_id=v.pass_id
    GROUP BY b.name, e.name;
  SQL
}

# View 10: dead booths (zero traffic)
resource "aws_athena_named_query" "v_dead_booths" {
  name      = "v_dead_booths"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_dead_booths AS
    SELECT b.name AS booth, e.name AS event, count(v.visit_id) AS visits
    FROM ${aws_glue_catalog_database.eventpass.name}.dim_booths b
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events e ON b.event_id=e.event_id
    LEFT JOIN ${aws_glue_catalog_database.eventpass.name}.fact_visits v ON v.booth_id=b.booth_id
    GROUP BY b.name, e.name;  -- filter QuickSight to visits = 0
  SQL
}

# View 11: audience mix by pass type
resource "aws_athena_named_query" "v_pass_type_mix" {
  name      = "v_pass_type_mix"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_pass_type_mix AS
    SELECT pass_type, count(*) AS passes,
           round(100.0*count(*)/sum(count(*)) OVER (),1) AS pct
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_passes
    GROUP BY pass_type;
  SQL
}

# View 12: decision-maker analysis (depends on v_lead_profile)
resource "aws_athena_named_query" "v_hot_lead_roles" {
  name      = "v_hot_lead_roles"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_hot_lead_roles AS
    SELECT job_role, lead_temp, count(*) AS leads
    FROM ${aws_glue_catalog_database.eventpass.name}.v_lead_profile
    GROUP BY job_role, lead_temp;  -- filter to Hot, or stack by lead_temp
  SQL
}

# View 13: account view - company engagement (depends on v_lead_profile)
resource "aws_athena_named_query" "v_company_engagement" {
  name      = "v_company_engagement"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_company_engagement AS
    SELECT lp.company,
           count(DISTINCT lp.guest_id) AS attendees,
           count(DISTINCT CASE WHEN lp.lead_temp='Hot' THEN lp.guest_id END) AS hot_leads,
           count(DISTINCT lp.event_id) AS events_attended,
           arbitrary(pr.partner_interest) AS top_partner
    FROM ${aws_glue_catalog_database.eventpass.name}.v_lead_profile lp
    LEFT JOIN (
      SELECT company, partner_interest FROM (
        SELECT company, partner_interest,
               row_number() OVER (PARTITION BY company ORDER BY count(*) DESC) rn
        FROM ${aws_glue_catalog_database.eventpass.name}.v_lead_profile
        WHERE partner_interest IS NOT NULL
        GROUP BY company, partner_interest) x WHERE rn=1
    ) pr ON pr.company=lp.company
    GROUP BY lp.company;
  SQL
}

# View 14: multi-event accounts
resource "aws_athena_named_query" "v_multi_event_accounts" {
  name      = "v_multi_event_accounts"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_multi_event_accounts AS
    SELECT company, count(DISTINCT event_id) AS events_attended,
           count(DISTINCT guest_id) AS total_attendees
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_passes
    GROUP BY company HAVING count(DISTINCT event_id) > 1;
  SQL
}

# View 15: actionable feedback (deduped and counted)
resource "aws_athena_named_query" "v_feedback" {
  name      = "v_feedback"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_feedback AS
    SELECT a.value AS comment, count(*) AS mentions, count(DISTINCT a.event_id) AS events
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers a
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_questions q ON a.question_id=q.question_id
    WHERE q.type IN ('textarea','text') AND trim(a.value) <> ''
    GROUP BY a.value;
  SQL
}

# View 16: rating distribution (1-5 histogram)
resource "aws_athena_named_query" "v_rating_distribution" {
  name      = "v_rating_distribution"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_rating_distribution AS
    SELECT CAST(a.value AS integer) AS rating, count(*) AS responses
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers a
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_questions q ON a.question_id=q.question_id
    WHERE q.type='rating'
    GROUP BY CAST(a.value AS integer);
  SQL
}

# View 17: average rating by event
resource "aws_athena_named_query" "v_avg_rating_by_event" {
  name      = "v_avg_rating_by_event"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    CREATE OR REPLACE VIEW ${aws_glue_catalog_database.eventpass.name}.v_avg_rating_by_event AS
    SELECT e.name AS event_name, round(avg(cast(a.value AS double)),2) AS avg_rating, count(*) AS ratings
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers a
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_questions q ON a.question_id=q.question_id
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events e ON a.event_id=e.event_id
    WHERE q.type='rating' GROUP BY e.name;
  SQL
}

# Validation: orphan visits (expect 0 rows)
resource "aws_athena_named_query" "validate_orphans" {
  name      = "validate_orphan_visits"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    SELECT v.visit_id
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_visits v
    LEFT JOIN ${aws_glue_catalog_database.eventpass.name}.fact_passes p ON v.pass_id  = p.pass_id
    LEFT JOIN ${aws_glue_catalog_database.eventpass.name}.dim_booths  b ON v.booth_id = b.booth_id
    WHERE p.pass_id IS NULL OR b.booth_id IS NULL;
  SQL
}

# Business Q1: unique check-in rate by event
resource "aws_athena_named_query" "q_checkin_rate" {
  name      = "biz_checkin_rate_by_event"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    WITH issued AS (
      SELECT event_id, count(*) passes
      FROM ${aws_glue_catalog_database.eventpass.name}.fact_passes GROUP BY event_id),
    shown AS (
      SELECT event_id, count(DISTINCT pass_id) attended
      FROM ${aws_glue_catalog_database.eventpass.name}.fact_visits GROUP BY event_id)
    SELECT e.name,
           i.passes,
           coalesce(s.attended,0) AS attended,
           round(100.0*coalesce(s.attended,0)/i.passes,1) AS checkin_rate_pct
    FROM issued i
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events e ON e.event_id = i.event_id
    LEFT JOIN shown s ON s.event_id = i.event_id
    ORDER BY checkin_rate_pct DESC;
  SQL
}

# Business Q2: pass-type distribution (audience mix)
resource "aws_athena_named_query" "q_pass_type_mix" {
  name      = "biz_pass_type_distribution"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    SELECT pass_type,
           count(*) AS passes,
           round(100.0*count(*)/sum(count(*)) OVER (),1) AS pct
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_passes
    GROUP BY pass_type
    ORDER BY passes DESC;
  SQL
}

# Business Q3: top booths / sponsors by traffic
resource "aws_athena_named_query" "q_top_booths" {
  name      = "biz_top_booths_by_visits"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    SELECT b.name AS booth, e.name AS event, count(*) AS visits
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_visits v
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_booths b ON v.booth_id = b.booth_id
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events e ON v.event_id = e.event_id
    GROUP BY b.name, e.name
    ORDER BY visits DESC
    LIMIT 15;
  SQL
}

# Business Q4: average survey rating by event
resource "aws_athena_named_query" "q_avg_rating" {
  name      = "biz_avg_rating_by_event"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    SELECT e.name,
           round(avg(cast(a.value AS double)),2) AS avg_rating,
           count(*) AS ratings
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers a
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_questions q ON a.question_id = q.question_id
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events    e ON a.event_id    = e.event_id
    WHERE q.type = 'rating'
    GROUP BY e.name
    ORDER BY avg_rating DESC;
  SQL
}

# Business Q5: survey response rate by event
resource "aws_athena_named_query" "q_response_rate" {
  name      = "biz_response_rate_by_event"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    WITH resp AS (
      SELECT event_id, count(DISTINCT guest_id) responders
      FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers GROUP BY event_id),
    iss AS (
      SELECT event_id, count(DISTINCT guest_id) guests
      FROM ${aws_glue_catalog_database.eventpass.name}.fact_passes GROUP BY event_id)
    SELECT e.name,
           round(100.0*resp.responders/iss.guests,1) AS response_rate_pct
    FROM resp
    JOIN iss ON resp.event_id = iss.event_id
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_events e ON e.event_id = resp.event_id
    ORDER BY response_rate_pct DESC;
  SQL
}

# Business Q6: lead signal - partner interest
resource "aws_athena_named_query" "q_lead_signals" {
  name      = "biz_partner_interest"
  workgroup = aws_athena_workgroup.eventpass.id
  database  = aws_glue_catalog_database.eventpass.name
  query     = <<-SQL
    SELECT a.value AS partner_interest, count(*) AS mentions
    FROM ${aws_glue_catalog_database.eventpass.name}.fact_survey_answers a
    JOIN ${aws_glue_catalog_database.eventpass.name}.dim_questions q ON a.question_id = q.question_id
    WHERE q.type = 'multiple-choice' AND lower(q.label) LIKE '%partner%'
    GROUP BY a.value
    ORDER BY mentions DESC;
  SQL
}

# ===========================================================================
# 4. Output
# ===========================================================================
output "workgroup_name" {
  value = aws_athena_workgroup.eventpass.name
}
