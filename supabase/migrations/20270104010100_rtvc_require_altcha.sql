-- Verified posting remains available through its SECURITY DEFINER entry point.
REVOKE EXECUTE ON FUNCTION public.rtvc_post_discussion(text, bigint, text, uuid, text),
    public.rtvc_add_comment(text, text, uuid, text)
    FROM PUBLIC, anon, authenticated;
