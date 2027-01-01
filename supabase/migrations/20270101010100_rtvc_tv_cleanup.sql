CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.schedule('rtvc-prune-view-data', '19 6 * * *', $job$
    DELETE FROM rtvc_private.view_receipts
        WHERE day < (now() AT TIME ZONE 'America/Bogota')::date - 1;
    DELETE FROM rtvc_private.daily_views
        WHERE day < (now() AT TIME ZONE 'America/Bogota')::date - 45;
$job$);
