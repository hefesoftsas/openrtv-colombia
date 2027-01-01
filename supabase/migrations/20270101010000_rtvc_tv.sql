CREATE SCHEMA rtvc_private;
REVOKE ALL ON SCHEMA rtvc_private FROM PUBLIC, anon, authenticated;
CREATE EXTENSION IF NOT EXISTS http WITH SCHEMA extensions;

CREATE TABLE rtvc_private.titles (
    title_id text PRIMARY KEY CHECK (title_id ~ '^[1-9][0-9]{0,8}$'),
    is_video boolean NOT NULL
);

CREATE TABLE rtvc_private.daily_views (
    day date NOT NULL,
    title_id text NOT NULL REFERENCES rtvc_private.titles,
    views bigint NOT NULL CHECK (views > 0),
    PRIMARY KEY (day, title_id)
);

CREATE TABLE rtvc_private.view_receipts (
    day date NOT NULL,
    title_id text NOT NULL REFERENCES rtvc_private.titles,
    viewer text NOT NULL CHECK (viewer ~ '^[0-9a-f]{64}$'),
    PRIMARY KEY (day, title_id, viewer)
);

CREATE TABLE rtvc_private.reactions (
    title_id text NOT NULL REFERENCES rtvc_private.titles,
    voter text NOT NULL CHECK (voter ~ '^[0-9a-f]{64}$'),
    vote text NOT NULL CHECK (vote IN ('like', 'dislike')),
    PRIMARY KEY (title_id, voter)
);
CREATE INDEX reactions_counts ON rtvc_private.reactions (title_id, vote);

ALTER TABLE rtvc_private.titles ENABLE ROW LEVEL SECURITY;
ALTER TABLE rtvc_private.daily_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE rtvc_private.view_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE rtvc_private.reactions ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION rtvc_private.ensure_title(p_title text)
RETURNS boolean LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
    video boolean;
    production jsonb;
    result extensions.http_response;
BEGIN
    IF p_title IS NULL OR p_title !~ '^[1-9][0-9]{0,8}$' THEN
        RAISE EXCEPTION 'Invalid title' USING ERRCODE = '22023';
    END IF;

    SELECT is_video INTO video FROM rtvc_private.titles WHERE title_id = p_title;
    IF FOUND THEN RETURN video; END IF;

    -- An uncached title is verified once against the official catalogue.
    PERFORM set_config('http.curlopt_timeout_msec', '4000', true);
    SELECT * INTO result FROM extensions.http_get('https://cms.rtvcplay.co/api/v1/node/production/' || p_title);
    IF result.status = 404 THEN RETURN NULL; END IF;
    IF result.status <> 200 THEN RAISE EXCEPTION 'Catalog unavailable'; END IF;
    production := result.content::jsonb;
    IF production->>'id' IS DISTINCT FROM p_title OR COALESCE(production->>'title', '') = '' THEN
        RETURN NULL;
    END IF;
    video := COALESCE(production->>'type', '') !~* 'audio'
        AND (COALESCE(production->'video'->>'assetid', '') NOT IN ('', 'null') OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(production->'widgets', '[]'::jsonb)) AS widget
                WHERE widget->>'type' = 'seasonList' AND widget->'contents' <> '[]'::jsonb
        ));
    INSERT INTO rtvc_private.titles (title_id, is_video) VALUES (p_title, video)
    ON CONFLICT (title_id) DO NOTHING;
    RETURN video;
END;
$$;

CREATE FUNCTION public.rtvc_record_view(p_title text, p_day date, p_viewer text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE local_now timestamp := now() AT TIME ZONE 'America/Bogota';
BEGIN
    IF p_day IS NULL OR p_day NOT IN (local_now::date, (local_now - interval '5 minutes')::date)
        OR p_viewer IS NULL OR p_viewer !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'Invalid view' USING ERRCODE = '22023';
    END IF;
    IF rtvc_private.ensure_title(p_title) IS DISTINCT FROM true THEN
        RETURN;
    END IF;

    INSERT INTO rtvc_private.view_receipts (day, title_id, viewer)
    VALUES (p_day, p_title, p_viewer)
    ON CONFLICT DO NOTHING;

    IF FOUND THEN
        INSERT INTO rtvc_private.daily_views AS totals (day, title_id, views)
        VALUES (p_day, p_title, 1)
        ON CONFLICT (day, title_id) DO UPDATE SET views = totals.views + 1;
    END IF;
END;
$$;

CREATE FUNCTION rtvc_private.top_since(p_start date, p_today date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', title_id, 'views', views)
         ORDER BY views DESC, title_id), '[]'::jsonb)
    FROM (
        SELECT title_id, SUM(views) AS views FROM rtvc_private.daily_views
        WHERE day BETWEEN p_start AND p_today
        GROUP BY title_id ORDER BY views DESC, title_id LIMIT 10
    ) AS top;
$$;

CREATE FUNCTION public.rtvc_rankings()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    WITH bounds AS (
        SELECT local_day AS today, date_trunc('week', local_day)::date AS week,
            date_trunc('month', local_day)::date AS month
        FROM (SELECT (now() AT TIME ZONE 'America/Bogota')::date AS local_day) AS local_time
    )
    SELECT jsonb_build_object('timezone', 'America/Bogota', 'today', today,
        'week', jsonb_build_object('from', week, 'items', rtvc_private.top_since(week, today)),
        'month', jsonb_build_object('from', month, 'items', rtvc_private.top_since(month, today)))
    FROM bounds;
$$;

CREATE FUNCTION public.rtvc_reaction(p_title text, p_voter text, p_write boolean, p_vote text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF p_title IS NULL OR p_title !~ '^[1-9][0-9]{0,8}$'
        OR p_voter IS NULL OR p_voter !~ '^[0-9a-f]{64}$' OR p_write IS NULL
        OR (p_vote IS NOT NULL AND p_vote NOT IN ('like', 'dislike')) THEN
        RAISE EXCEPTION 'Invalid vote' USING ERRCODE = '22023';
    END IF;
    IF p_write THEN
        IF rtvc_private.ensure_title(p_title) IS NULL THEN
            RAISE EXCEPTION 'Unknown title' USING ERRCODE = '22023';
        END IF;
        IF p_vote IS NULL THEN
            DELETE FROM rtvc_private.reactions WHERE title_id = p_title AND voter = p_voter;
        ELSE
            INSERT INTO rtvc_private.reactions AS existing (title_id, voter, vote)
            VALUES (p_title, p_voter, p_vote)
            ON CONFLICT (title_id, voter) DO UPDATE SET vote = EXCLUDED.vote
            WHERE existing.vote IS DISTINCT FROM EXCLUDED.vote;
        END IF;
    END IF;

    RETURN (
        SELECT jsonb_build_object(
            'like', COUNT(*) FILTER (WHERE vote = 'like'),
            'dislike', COUNT(*) FILTER (WHERE vote = 'dislike'),
            'vote', MAX(vote) FILTER (WHERE voter = p_voter)
        )
        FROM rtvc_private.reactions WHERE title_id = p_title
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rtvc_record_view(text, date, text), public.rtvc_rankings(),
    public.rtvc_reaction(text, text, boolean, text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rtvc_record_view(text, date, text), public.rtvc_rankings(),
    public.rtvc_reaction(text, text, boolean, text)
    TO anon, authenticated, service_role;
