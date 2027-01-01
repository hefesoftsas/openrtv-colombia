ALTER TABLE rtvc_private.comments
    ADD COLUMN parent_id bigint REFERENCES rtvc_private.comments (id);

CREATE INDEX comments_replies ON rtvc_private.comments (parent_id, id DESC) WHERE parent_id IS NOT NULL;
CREATE INDEX comments_roots ON rtvc_private.comments (title_id, id DESC) WHERE parent_id IS NULL;

CREATE TABLE rtvc_private.comment_reactions (
    comment_id bigint NOT NULL REFERENCES rtvc_private.comments (id) ON DELETE CASCADE,
    viewer text NOT NULL CHECK (viewer ~ '^[0-9a-f]{64}$'),
    reaction text NOT NULL CHECK (reaction IN ('like', 'dislike')),
    PRIMARY KEY (comment_id, viewer)
);
ALTER TABLE rtvc_private.comment_reactions ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.rtvc_discussion(p_title text, p_thread bigint, p_before bigint, p_viewer text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    WITH page AS (
        SELECT c.id, c.body, c.created_at, c.author_marker, row_number() OVER (ORDER BY c.id DESC) AS position
        FROM rtvc_private.comments c
        WHERE c.title_id = p_title AND c.parent_id IS NOT DISTINCT FROM p_thread
            AND (p_before IS NULL OR c.id < p_before)
        ORDER BY c.id DESC LIMIT 13
    )
    SELECT jsonb_build_object(
        'items', COALESCE(jsonb_agg(jsonb_build_object(
            'id', page.id::text, 'body', page.body, 'createdAt', page.created_at,
            'mine', page.author_marker = p_viewer, 'likes', reactions.likes,
            'reaction', reactions.mine, 'replies', replies.total
        ) ORDER BY page.id DESC) FILTER (WHERE position <= 12), '[]'::jsonb),
        'next', CASE WHEN count(*) > 12 THEN (min(page.id) FILTER (WHERE position <= 12))::text END
    )
    FROM page
    CROSS JOIN LATERAL (
        SELECT count(*) FILTER (WHERE r.reaction = 'like') AS likes,
               max(r.reaction) FILTER (WHERE r.viewer = p_viewer) AS mine
        FROM rtvc_private.comment_reactions r WHERE r.comment_id = page.id
    ) reactions
    CROSS JOIN LATERAL (
        SELECT count(*) AS total FROM rtvc_private.comments c WHERE c.parent_id = page.id
    ) replies;
$$;

CREATE FUNCTION public.rtvc_post_discussion(p_title text, p_parent bigint, p_viewer text, p_request uuid, p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    clean_body text := regexp_replace(replace(p_body, chr(13), ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
BEGIN
    IF p_title IS NULL OR p_title !~ '^[1-9][0-9]{0,8}$'
        OR p_viewer IS NULL OR p_viewer !~ '^[0-9a-f]{64}$'
        OR p_request IS NULL OR clean_body IS NULL
        OR char_length(clean_body) NOT BETWEEN 1 AND 500
        OR replace(clean_body, chr(10), '') ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'Invalid comment' USING ERRCODE = '22023';
    END IF;

    IF p_parent IS NULL THEN
        IF rtvc_private.ensure_title(p_title) IS NULL THEN
            RAISE EXCEPTION 'Unknown title' USING ERRCODE = '22023';
        END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM rtvc_private.comments
        WHERE id = p_parent AND title_id = p_title AND parent_id IS NULL) THEN
        RAISE EXCEPTION 'Unknown thread' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(p_title || ':' || p_viewer, 0));
    IF EXISTS (SELECT 1 FROM rtvc_private.comments
        WHERE title_id = p_title AND author_marker = p_viewer AND request_id = p_request) THEN
        RETURN jsonb_build_object('published', true);
    END IF;

    IF EXISTS (SELECT 1 FROM rtvc_private.comments
        WHERE title_id = p_title AND author_marker = p_viewer AND created_at > now() - interval '15 seconds')
        OR (SELECT count(*) FROM rtvc_private.comments
            WHERE title_id = p_title AND author_marker = p_viewer AND created_at > now() - interval '1 day') >= 8 THEN
        RETURN jsonb_build_object('published', false, 'reason', 'rate_limit');
    END IF;

    INSERT INTO rtvc_private.comments (title_id, parent_id, author_marker, request_id, body)
    VALUES (p_title, p_parent, p_viewer, p_request, clean_body);
    RETURN jsonb_build_object('published', true);
END;
$$;

CREATE FUNCTION public.rtvc_react_to_comment(p_title text, p_comment bigint, p_viewer text, p_reaction text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF p_viewer IS NULL OR p_viewer !~ '^[0-9a-f]{64}$'
        OR (p_reaction IS NOT NULL AND p_reaction NOT IN ('like', 'dislike'))
        OR NOT EXISTS (SELECT 1 FROM rtvc_private.comments WHERE id = p_comment AND title_id = p_title) THEN
        RAISE EXCEPTION 'Invalid comment reaction' USING ERRCODE = '22023';
    END IF;
    IF p_reaction IS NULL THEN
        DELETE FROM rtvc_private.comment_reactions WHERE comment_id = p_comment AND viewer = p_viewer;
    ELSE
        INSERT INTO rtvc_private.comment_reactions (comment_id, viewer, reaction)
        VALUES (p_comment, p_viewer, p_reaction)
        ON CONFLICT (comment_id, viewer) DO UPDATE SET reaction = EXCLUDED.reaction;
    END IF;
    RETURN (
        SELECT jsonb_build_object('likes', count(*) FILTER (WHERE reaction = 'like'),
            'reaction', max(reaction) FILTER (WHERE viewer = p_viewer))
        FROM rtvc_private.comment_reactions WHERE comment_id = p_comment
    );
END;
$$;

-- Earlier TVs continue to see and publish top-level comments.
CREATE OR REPLACE FUNCTION public.rtvc_comments(p_title text, p_before bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT public.rtvc_discussion(p_title, null, p_before, null); $$;

CREATE OR REPLACE FUNCTION public.rtvc_add_comment(p_title text, p_marker text, p_request uuid, p_body text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$ SELECT public.rtvc_post_discussion(p_title, null, p_marker, p_request, p_body); $$;

REVOKE EXECUTE ON FUNCTION public.rtvc_discussion(text, bigint, bigint, text),
    public.rtvc_post_discussion(text, bigint, text, uuid, text),
    public.rtvc_react_to_comment(text, bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rtvc_discussion(text, bigint, bigint, text),
    public.rtvc_post_discussion(text, bigint, text, uuid, text),
    public.rtvc_react_to_comment(text, bigint, text, text) TO anon, authenticated, service_role;
