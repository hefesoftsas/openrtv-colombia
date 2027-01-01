CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS rtvc_private.altcha_secrets (
    id smallint PRIMARY KEY CHECK (id = 1),
    hmac_secret text NOT NULL
);
ALTER TABLE rtvc_private.altcha_secrets ENABLE ROW LEVEL SECURITY;

INSERT INTO rtvc_private.altcha_secrets (id, hmac_secret)
VALUES (1, encode(extensions.gen_random_bytes(32), 'hex'))
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS rtvc_private.altcha_used_challenges (
    challenge text PRIMARY KEY,
    expires_at timestamptz NOT NULL
);
ALTER TABLE rtvc_private.altcha_used_challenges ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS altcha_used_challenges_expires_idx
    ON rtvc_private.altcha_used_challenges (expires_at);

CREATE OR REPLACE FUNCTION public.rtvc_altcha_challenge()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_secret text;
    v_salt text;
    v_number int;
    v_max int := 60000;
    v_challenge text;
    v_signature text;
BEGIN
    SELECT hmac_secret INTO v_secret FROM rtvc_private.altcha_secrets WHERE id = 1;
    IF v_secret IS NULL OR v_secret = '' THEN
        INSERT INTO rtvc_private.altcha_secrets (id, hmac_secret)
        VALUES (1, encode(extensions.gen_random_bytes(32), 'hex'))
        ON CONFLICT (id) DO NOTHING;
        SELECT hmac_secret INTO v_secret FROM rtvc_private.altcha_secrets WHERE id = 1;
    END IF;

    v_salt := encode(extensions.gen_random_bytes(12), 'hex')
        || '?expires=' || extract(epoch FROM now() + interval '5 minutes')::bigint::text || '&';
    v_number := 15000 + floor(random() * 45000)::int;
    v_challenge := encode(extensions.digest(v_salt || v_number::text, 'sha256'), 'hex');
    v_signature := encode(extensions.hmac(v_challenge, v_secret, 'sha256'), 'hex');

    RETURN jsonb_build_object(
        'algorithm', 'SHA-256',
        'challenge', v_challenge,
        'maxnumber', v_max,
        'salt', v_salt,
        'signature', v_signature
    );
END;
$$;

CREATE OR REPLACE FUNCTION rtvc_private.verify_altcha(p_payload jsonb)
RETURNS boolean LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
    v_secret text;
    v_alg text;
    v_challenge text;
    v_salt text;
    v_signature text;
    v_number_text text;
    v_number int;
    v_expires_text text;
    v_expires_at timestamptz;
    v_expected_sig text;
    v_computed_challenge text;
BEGIN
    IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
        RETURN false;
    END IF;

    v_alg := p_payload->>'algorithm';
    v_challenge := p_payload->>'challenge';
    v_salt := p_payload->>'salt';
    v_signature := p_payload->>'signature';
    v_number_text := p_payload->>'number';

    IF v_alg IS DISTINCT FROM 'SHA-256'
        OR v_salt IS NULL OR v_salt !~ '^[0-9a-f]{24}[?]expires=[0-9]{10}&$'
        OR v_challenge IS NULL OR v_challenge !~ '^[0-9a-f]{64}$'
        OR v_signature IS NULL OR v_signature !~ '^[0-9a-f]{64}$'
        OR v_number_text IS NULL OR v_number_text !~ '^[0-9]{1,6}$' THEN
        RETURN false;
    END IF;

    v_number := v_number_text::int;
    IF v_number < 0 OR v_number > 200000 THEN
        RETURN false;
    END IF;

    v_expires_text := substring(v_salt FROM 'expires=([0-9]+)');
    IF v_expires_text IS NULL THEN
        RETURN false;
    END IF;
    v_expires_at := to_timestamp(v_expires_text::bigint);
    IF v_expires_at < now() THEN
        RETURN false;
    END IF;

    SELECT hmac_secret INTO v_secret FROM rtvc_private.altcha_secrets WHERE id = 1;
    IF v_secret IS NULL OR v_secret = '' THEN
        RETURN false;
    END IF;

    v_expected_sig := encode(extensions.hmac(v_challenge, v_secret, 'sha256'), 'hex');
    -- Double-HMAC constant-time comparison
    IF encode(extensions.hmac(v_expected_sig, v_secret, 'sha256'), 'hex')
        IS DISTINCT FROM encode(extensions.hmac(v_signature, v_secret, 'sha256'), 'hex') THEN
        RETURN false;
    END IF;

    v_computed_challenge := encode(extensions.digest(v_salt || v_number::text, 'sha256'), 'hex');
    IF v_computed_challenge IS DISTINCT FROM v_challenge THEN
        RETURN false;
    END IF;

    DELETE FROM rtvc_private.altcha_used_challenges WHERE expires_at < now();
    INSERT INTO rtvc_private.altcha_used_challenges (challenge, expires_at)
    VALUES (v_challenge, v_expires_at)
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
        RETURN false;
    END IF;

    RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.rtvc_post_discussion_verified(
    p_title text,
    p_parent bigint,
    p_viewer text,
    p_request uuid,
    p_body text,
    p_altcha jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT rtvc_private.verify_altcha(p_altcha) THEN
        RETURN jsonb_build_object('published', false, 'reason', 'captcha_invalid');
    END IF;
    RETURN public.rtvc_post_discussion(p_title, p_parent, p_viewer, p_request, p_body);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rtvc_altcha_challenge(),
    public.rtvc_post_discussion_verified(text, bigint, text, uuid, text, jsonb)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rtvc_altcha_challenge(),
    public.rtvc_post_discussion_verified(text, bigint, text, uuid, text, jsonb)
    TO anon, authenticated, service_role;
