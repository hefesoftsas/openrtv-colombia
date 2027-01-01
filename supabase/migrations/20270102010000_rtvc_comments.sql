CREATE TABLE rtvc_private.comments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title_id text NOT NULL REFERENCES rtvc_private.titles,
    author_marker text NOT NULL CHECK (author_marker ~ '^[0-9a-f]{64}$'),
    request_id uuid NOT NULL,
    body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    UNIQUE (title_id, author_marker, request_id)
);

ALTER TABLE rtvc_private.comments ENABLE ROW LEVEL SECURITY;
CREATE INDEX comments_title_page ON rtvc_private.comments (title_id, id DESC);
CREATE INDEX comments_author_recent ON rtvc_private.comments (author_marker, title_id, created_at DESC);

CREATE FUNCTION public.rtvc_comments(p_title text, p_before bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'items', COALESCE(jsonb_agg(jsonb_build_object('id', id::text, 'body', body, 'createdAt', created_at)
            ORDER BY id DESC) FILTER (WHERE row_number <= 12), '[]'::jsonb),
        'next', CASE WHEN count(*) > 12 THEN (min(id) FILTER (WHERE row_number <= 12))::text ELSE null END
    )
    FROM (
        SELECT id, body, created_at, row_number() OVER (ORDER BY id DESC) AS row_number
        FROM rtvc_private.comments
        WHERE title_id = p_title AND (p_before IS NULL OR id < p_before)
        ORDER BY id DESC LIMIT 13
    ) AS page;
$$;

CREATE FUNCTION public.rtvc_add_comment(p_title text, p_marker text, p_request uuid, p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    clean_body text := regexp_replace(replace(p_body, chr(13), ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
BEGIN
    IF p_title IS NULL OR p_title !~ '^[1-9][0-9]{0,8}$'
        OR p_marker IS NULL OR p_marker !~ '^[0-9a-f]{64}$'
        OR p_request IS NULL OR clean_body IS NULL
        OR char_length(clean_body) NOT BETWEEN 1 AND 500
        OR replace(clean_body, chr(10), '') ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'Invalid comment' USING ERRCODE = '22023';
    END IF;

    IF rtvc_private.ensure_title(p_title) IS NULL THEN
        RAISE EXCEPTION 'Unknown title' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(p_title || ':' || p_marker, 0));
    IF EXISTS (SELECT 1 FROM rtvc_private.comments
        WHERE title_id = p_title AND author_marker = p_marker AND request_id = p_request) THEN
        RETURN jsonb_build_object('published', true);
    END IF;

    IF EXISTS (SELECT 1 FROM rtvc_private.comments
        WHERE title_id = p_title AND author_marker = p_marker AND created_at > now() - interval '15 seconds')
        OR (SELECT count(*) FROM rtvc_private.comments
            WHERE title_id = p_title AND author_marker = p_marker AND created_at > now() - interval '1 day') >= 8 THEN
        RETURN jsonb_build_object('published', false, 'reason', 'rate_limit');
    END IF;

    INSERT INTO rtvc_private.comments (title_id, author_marker, request_id, body)
    VALUES (p_title, p_marker, p_request, clean_body);
    RETURN jsonb_build_object('published', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rtvc_comments(text, bigint), public.rtvc_add_comment(text, text, uuid, text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rtvc_comments(text, bigint), public.rtvc_add_comment(text, text, uuid, text)
    TO anon, authenticated, service_role;
